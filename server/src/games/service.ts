import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../errors.js";
import { formatFees, gamePeriod, isGameLocked, parseFees } from "../lib/game.js";

type AuthedUser = { id: string; username: string; email: string };

const GAME_UNAVAILABLE_CODE = "GAME_UNAVAILABLE";
const GAME_UNAVAILABLE_MESSAGE = "This game is marked unavailable by the host, unable to proceed.";

export function createGameService(prisma: PrismaClient, now: () => Date = () => new Date()) {
  return {
    async create(user: AuthedUser, body: unknown) {
      const input = readCreateBody(body, now());
      const game = await prisma.$transaction(async (tx) => {
        const created = await tx.game.create({
          data: {
            hostId: user.id,
            gameTitle: input.gameTitle,
            description: input.description,
            location: input.location,
            startTime: input.startTime,
            endTime: input.endTime,
            feePence: input.feePence,
            maxParticipants: input.maxParticipants,
            participants: { create: { userId: user.id } },
            activities: {
              create: {
                actorId: user.id,
                type: "GAME_CREATED",
              },
            },
          },
        });
        return created;
      });
      return { message: "game_created" as const, gameId: game.id };
    },

    async update(user: AuthedUser, gameId: string, body: unknown) {
      const game = await requireAnyGame(prisma, gameId);
      if (game.hostId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Only host can update the game");
      }
      assertGameAvailable(game);
      if (isGameLocked(game.startTime, game.endTime, now())) {
        throw new HttpError(409, "GAME_LOCKED", "Game updates close two hours before the start time.");
      }
      const patch = readUpdateBody(body, game, now());
      if (patch.maxParticipants !== undefined) {
        const participantCount = await prisma.gameParticipant.count({ where: { gameId } });
        if (patch.maxParticipants < participantCount) {
          throw new HttpError(
            400,
            "INVALID_FIELD_VALUE",
            "Max participants can’t be lower than the current player count.",
            { fields: ["maxParticipants"] },
          );
        }
      }
      const updated = await prisma.$transaction(async (tx) => {
        const next = await tx.game.update({
          where: { id: gameId },
          data: {
            ...(patch.gameTitle !== undefined ? { gameTitle: patch.gameTitle } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.location !== undefined ? { location: patch.location } : {}),
            ...(patch.startTime ? { startTime: patch.startTime } : {}),
            ...(patch.endTime ? { endTime: patch.endTime } : {}),
            ...(patch.maxParticipants !== undefined ? { maxParticipants: patch.maxParticipants } : {}),
          },
        });
        await tx.gameActivity.create({
          data: {
            gameId,
            actorId: user.id,
            type: "GAME_UPDATED",
            reason: patch.reason,
            changes: patch.changes as object,
          },
        });
        const participants = await tx.gameParticipant.findMany({
          where: { gameId, userId: { not: user.id } },
          select: { userId: true },
        });
        if (participants.length > 0) {
          await tx.notification.createMany({
            data: participants.map((participant) => ({
              recipientId: participant.userId,
              type: "GAME_UPDATED" as const,
              gameId,
            })),
          });
        }
        return next;
      });
      return { message: "Game updated" as const, data: serializeGame(updated, user.id, 0) };
    },

    async remove(user: AuthedUser, gameId: string, body: unknown) {
      const game = await requireAnyGame(prisma, gameId);
      if (game.hostId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Only host can delete the game");
      }
      if (game.deletedAt) {
        throw new HttpError(409, GAME_UNAVAILABLE_CODE, GAME_UNAVAILABLE_MESSAGE);
      }
      const reason = readOptionalReason(body);
      await prisma.$transaction(async (tx) => {
        await tx.game.update({
          where: { id: gameId },
          data: { deletedAt: now(), deletionReason: reason },
        });
        const participants = await tx.gameParticipant.findMany({
          where: { gameId, userId: { not: user.id } },
          select: { userId: true },
        });
        const pendingInvitations = await tx.gameInvitation.findMany({
          where: { gameId, status: "PENDING" },
          select: { inviteeId: true },
        });
        const recipientIds = [
          ...new Set([
            ...participants.map((participant) => participant.userId),
            ...pendingInvitations.map((invitation) => invitation.inviteeId),
          ]),
        ].filter((recipientId) => recipientId !== user.id);
        if (recipientIds.length > 0) {
          await tx.notification.createMany({
            data: recipientIds.map((recipientId) => ({
              recipientId,
              type: "GAME_DELETED" as const,
              gameId,
            })),
          });
        }
      });
      return { message: "game deleted" as const, deleted: true as const };
    },

    async invite(user: AuthedUser, gameId: string, body: unknown) {
      const inviteeId = readInviteeId(body);
      const game = await requireAnyGame(prisma, gameId);
      if (game.hostId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Only host can invite players.");
      }
      assertGameAvailable(game);
      if (isGameLocked(game.startTime, game.endTime, now())) {
        throw new HttpError(409, "GAME_LOCKED", "You can’t invite players while the game is locked.");
      }
      const participantCount = await prisma.gameParticipant.count({ where: { gameId } });
      if (participantCount >= game.maxParticipants) {
        throw new HttpError(409, "GAME_FULL", "This game is full. You can’t invite more players.");
      }
      if (!(await areFriends(prisma, user.id, inviteeId))) {
        throw new HttpError(409, "INVITEE_NOT_FRIEND", "You can only invite friends to the game.");
      }
      const alreadyPlaying = await prisma.gameParticipant.findUnique({
        where: { gameId_userId: { gameId, userId: inviteeId } },
      });
      if (alreadyPlaying) {
        throw new HttpError(409, "ALREADY_IN_GAME", "That player is already in this game.");
      }
      const existingInvite = await prisma.gameInvitation.findFirst({
        where: { gameId, inviteeId, status: "PENDING" },
      });
      if (existingInvite) {
        return { message: "Invitation successful" as const, invitationId: existingInvite.id };
      }
      const invitation = await prisma.$transaction(async (tx) => {
        const created = await tx.gameInvitation.create({
          data: { gameId, inviteeId },
        });
        await tx.notification.create({
          data: {
            recipientId: inviteeId,
            type: "GAME_INVITED",
            gameId,
            gameInvitationId: created.id,
          },
        });
        return created;
      });
      return { message: "Invitation successful" as const, invitationId: invitation.id };
    },

    async respondToInvitation(user: AuthedUser, invitationId: string, body: unknown) {
      const response = readAcceptReject(body);
      const invitation = await prisma.gameInvitation.findUnique({
        where: { id: invitationId },
        include: { game: true },
      });
      if (!invitation) {
        throw new HttpError(404, "INVITATION_NOT_FOUND", "Invitation not found.");
      }
      if (invitation.inviteeId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Unauthorized access");
      }
      if (invitation.status !== "PENDING") {
        throw new HttpError(409, "INVITATION_ALREADY_RESPONDED", "You’ve already responded to this invitation.");
      }
      if (invitation.game.deletedAt) {
        await prisma.gameInvitation.update({
          where: { id: invitationId },
          data: { status: "REJECTED", respondedAt: now() },
        });
        throw new HttpError(409, GAME_UNAVAILABLE_CODE, GAME_UNAVAILABLE_MESSAGE);
      }
      if (response === "reject") {
        await prisma.gameInvitation.update({
          where: { id: invitationId },
          data: { status: "REJECTED", respondedAt: now() },
        });
        return { message: "Invitation rejected." as const };
      }
      if (isGameLocked(invitation.game.startTime, invitation.game.endTime, now())) {
        throw new HttpError(409, "GAME_LOCKED", "You can’t accept this invitation because the game is locked.");
      }
      const participantCount = await prisma.gameParticipant.count({ where: { gameId: invitation.gameId } });
      if (participantCount >= invitation.game.maxParticipants) {
        throw new HttpError(409, "GAME_FULL", "This game is full.");
      }
      await prisma.$transaction(async (tx) => {
        await tx.gameInvitation.update({
          where: { id: invitationId },
          data: { status: "ACCEPTED", respondedAt: now() },
        });
        await tx.gameParticipant.create({
          data: { gameId: invitation.gameId, userId: user.id },
        });
        await tx.gameActivity.create({
          data: {
            gameId: invitation.gameId,
            actorId: user.id,
            type: "PLAYER_JOINED",
          },
        });
      });
      return { message: "Invitation accepted." as const };
    },

    async list(user: AuthedUser, periodRaw: unknown) {
      const period = readPeriod(periodRaw);
      const games = await prisma.game.findMany({
        where: {
          OR: [{ hostId: user.id }, { participants: { some: { userId: user.id } } }],
        },
        include: {
          host: { select: { id: true, username: true } },
          participants: { include: { user: { select: { id: true, username: true } } } },
          _count: { select: { participants: true } },
        },
        orderBy: { startTime: "asc" },
      });
      const filtered = games.filter((game) => {
        if (!period) return true;
        if (period === "deleted") return Boolean(game.deletedAt);
        return !game.deletedAt && gamePeriod(game.startTime, game.endTime, now()) === period;
      });
      return {
        message: "Games fetched successfully" as const,
        data: filtered.map((game) => serializeDetailedGame(game, user.id)),
      };
    },

    async get(user: AuthedUser, gameId: string) {
      const game = await prisma.game.findUnique({
        where: { id: gameId },
        include: {
          host: { select: { id: true, username: true } },
          participants: {
            include: { user: { select: { id: true, username: true } } },
            orderBy: { joinedAt: "asc" },
          },
          invitations: {
            where: { status: "PENDING" },
            select: { id: true, inviteeId: true },
          },
          _count: { select: { participants: true } },
        },
      });
      if (!game) {
        throw new HttpError(404, "GAME_NOT_FOUND", "Game not found");
      }
      const isHost = game.hostId === user.id;
      const isParticipant = game.participants.some((participant) => participant.userId === user.id);
      const myPendingInvite = game.invitations.find((invitation) => invitation.inviteeId === user.id);
      if (!isHost && !isParticipant && !myPendingInvite) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "You don’t have access to this game.");
      }
      return {
        message: "Game fetched successfully" as const,
        data: {
          ...serializeDetailedGame(game, user.id),
          pendingInvitationId: myPendingInvite?.id ?? null,
          pendingInviteeIds: isHost ? game.invitations.map((invitation) => invitation.inviteeId) : [],
        },
      };
    },

    async logs(user: AuthedUser, gameId: string) {
      const game = await requireAnyGame(prisma, gameId);
      const isHost = game.hostId === user.id;
      const isParticipant = Boolean(
        await prisma.gameParticipant.findUnique({ where: { gameId_userId: { gameId, userId: user.id } } }),
      );
      if (!isHost && !isParticipant) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Unauthorized access");
      }
      const logs = await prisma.gameActivity.findMany({
        where: { gameId },
        include: { actor: { select: { id: true, username: true } } },
        orderBy: { createdAt: "desc" },
      });
      return {
        message: "Logs fetched successfully" as const,
        data: logs.map((log) => ({
          id: log.id,
          type: log.type,
          reason: log.reason,
          changes: log.changes,
          createdAt: log.createdAt.toISOString(),
          actor: log.actor,
        })),
      };
    },

    async pendingInvitations(user: AuthedUser) {
      const invitations = await prisma.gameInvitation.findMany({
        where: { inviteeId: user.id, status: "PENDING" },
        include: {
          game: {
            include: {
              host: { select: { id: true, username: true } },
              _count: { select: { participants: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      });
      return {
        message: "Invitations fetched successfully" as const,
        data: invitations.map((invitation) => ({
          id: invitation.id,
          createdAt: invitation.createdAt.toISOString(),
          game: serializeDetailedGame(
            {
              ...invitation.game,
              participants: [],
            },
            user.id,
          ),
        })),
      };
    },
  };
}

async function requireAnyGame(prisma: PrismaClient, gameId: string) {
  const game = await prisma.game.findUnique({ where: { id: gameId } });
  if (!game) {
    throw new HttpError(404, "GAME_NOT_FOUND", "Game not found");
  }
  return game;
}

function assertGameAvailable(game: { deletedAt: Date | null }) {
  if (game.deletedAt) {
    throw new HttpError(409, GAME_UNAVAILABLE_CODE, GAME_UNAVAILABLE_MESSAGE);
  }
}

async function areFriends(prisma: PrismaClient, a: string, b: string) {
  const [firstUserId, secondUserId] = a < b ? [a, b] : [b, a];
  return Boolean(await prisma.friendship.findUnique({ where: { firstUserId_secondUserId: { firstUserId, secondUserId } } }));
}

function readCreateBody(body: unknown, now: Date) {
  const record = asObject(body);
  const missing: string[] = [];
  const gameTitle = readString(record.gameTitle)?.trim() ?? "";
  const description = readString(record.description)?.trim() ?? "";
  const location = readString(record.location)?.trim() ?? "";
  const startTime = readDate(record.startTime);
  const endTime = readDate(record.endTime);
  const feePence = parseFees(record.fees);
  const maxParticipants = Number(record.maxParticipants);
  if (!gameTitle) missing.push("gameTitle");
  if (!location) missing.push("location");
  if (!startTime) missing.push("startTime");
  if (!endTime) missing.push("endTime");
  if (feePence === null) missing.push("fees");
  if (!Number.isInteger(maxParticipants)) missing.push("maxParticipants");
  if (missing.length > 0) {
    throw new HttpError(400, "MISSING_REQUIRED_FIELDS", "Fill all the required fields", { fields: missing });
  }
  if (!startTime || startTime.getTime() < now.getTime()) {
    throw new HttpError(400, "START_TIME_MUST_BE_IN_THE_FUTURE", "Start time must be in the future.", {
      fields: ["startTime"],
    });
  }
  if (!endTime || endTime.getTime() <= startTime.getTime()) {
    throw new HttpError(400, "END_TIME_MUST_BE_AFTER_START_TIME", "End time must be after the start time.", {
      fields: ["endTime"],
    });
  }
  if (maxParticipants < 1 || maxParticipants > 30) {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value.", { fields: ["maxParticipants"] });
  }
  return { gameTitle, description, location, startTime, endTime, feePence: feePence!, maxParticipants };
}

function readUpdateBody(
  body: unknown,
  game: { startTime: Date; endTime: Date; maxParticipants: number },
  now: Date,
) {
  const record = asObject(body);
  if ("fees" in record) {
    throw new HttpError(400, "FEES_CANNOT_BE_CHANGED", "The fee cannot be changed once the game is created", {
      fields: ["fees"],
    });
  }
  const invalid: string[] = [];
  const gameTitle = record.gameTitle === undefined ? undefined : readString(record.gameTitle)?.trim();
  const description = record.description === undefined ? undefined : (readString(record.description)?.trim() ?? "");
  const location = record.location === undefined ? undefined : readString(record.location)?.trim();
  const startTime = record.startTime === undefined ? undefined : readDate(record.startTime);
  const endTime = record.endTime === undefined ? undefined : readDate(record.endTime);
  const maxParticipants =
    record.maxParticipants === undefined ? undefined : Number(record.maxParticipants);
  if (record.gameTitle !== undefined && !gameTitle) invalid.push("gameTitle");
  if (record.location !== undefined && !location) invalid.push("location");
  if (record.startTime !== undefined && !startTime) invalid.push("startTime");
  if (record.endTime !== undefined && !endTime) invalid.push("endTime");
  if (
    record.maxParticipants !== undefined &&
    (!Number.isInteger(maxParticipants) || (maxParticipants ?? 0) < 1 || (maxParticipants ?? 0) > 30)
  ) {
    invalid.push("maxParticipants");
  }
  if (invalid.length > 0) {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value", { fields: invalid });
  }
  const nextStart = startTime ?? game.startTime;
  const nextEnd = endTime ?? game.endTime;
  if (startTime && startTime.getTime() < now.getTime()) {
    throw new HttpError(400, "START_TIME_MUST_BE_IN_THE_FUTURE", "Start time must be in the future.", {
      fields: ["startTime"],
    });
  }
  if (nextEnd.getTime() <= nextStart.getTime()) {
    throw new HttpError(400, "END_TIME_MUST_BE_AFTER_START_TIME", "End time must be after the start time.", {
      fields: ["endTime"],
    });
  }
  const changes: Record<string, unknown> = {};
  if (gameTitle !== undefined) changes.gameTitle = gameTitle;
  if (description !== undefined) changes.description = description;
  if (location !== undefined) changes.location = location;
  if (startTime) changes.startTime = startTime.toISOString();
  if (endTime) changes.endTime = endTime.toISOString();
  if (maxParticipants !== undefined) changes.maxParticipants = maxParticipants;
  return {
    gameTitle,
    description,
    location,
    startTime,
    endTime,
    maxParticipants,
    reason: readOptionalReason(body),
    changes,
  };
}

function readInviteeId(body: unknown) {
  const inviteeId = readString(asObject(body).inviteeId)?.trim() ?? "";
  if (!inviteeId) {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value.", { fields: ["inviteeId"] });
  }
  return inviteeId;
}

function readAcceptReject(body: unknown) {
  const response = readString(asObject(body).response)?.trim().toLowerCase() ?? "";
  if (response !== "accept" && response !== "reject") {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Choose accept or reject.", { fields: ["response"] });
  }
  return response;
}

function readPeriod(periodRaw: unknown) {
  if (periodRaw === undefined || periodRaw === null || periodRaw === "") return null;
  if (periodRaw === "upcoming" || periodRaw === "current" || periodRaw === "past" || periodRaw === "deleted")
    return periodRaw;
  throw new HttpError(400, "INVALID_PARAM_VALUE", "Period must be upcoming, current, past, or deleted.");
}

function readOptionalReason(body: unknown) {
  if (!body || typeof body !== "object") return null;
  const reason = (body as Record<string, unknown>).reason;
  if (reason === undefined || reason === null || reason === "") return null;
  if (typeof reason !== "string") {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value", { fields: ["reason"] });
  }
  return reason.trim();
}

function serializeGame(
  game: {
    id: string;
    hostId: string;
    gameTitle: string;
    description: string;
    location: string;
    startTime: Date;
    endTime: Date;
    feePence: number;
    maxParticipants: number;
    deletedAt?: Date | null;
    deletionReason?: string | null;
  },
  userId: string,
  participantCount: number,
) {
  return {
    id: game.id,
    gameTitle: game.gameTitle,
    description: game.description,
    location: game.location,
    startTime: game.startTime.toISOString(),
    endTime: game.endTime.toISOString(),
    fees: formatFees(game.feePence),
    feePence: game.feePence,
    maxParticipants: game.maxParticipants,
    participantCount,
    role: game.hostId === userId ? "host" : "participant",
    locked: Boolean(game.deletedAt) || isGameLocked(game.startTime, game.endTime),
    deleted: Boolean(game.deletedAt),
    deletedAt: game.deletedAt?.toISOString() ?? null,
    deletionReason: game.deletionReason ?? null,
    period: gamePeriod(game.startTime, game.endTime),
  };
}

function serializeDetailedGame(
  game: {
    id: string;
    hostId: string;
    gameTitle: string;
    description: string;
    location: string;
    startTime: Date;
    endTime: Date;
    feePence: number;
    maxParticipants: number;
    deletedAt?: Date | null;
    deletionReason?: string | null;
    host?: { id: string; username: string };
    participants?: { userId: string; user: { id: string; username: string } }[];
    _count?: { participants: number };
  },
  userId: string,
) {
  const participantCount = game._count?.participants ?? game.participants?.length ?? 0;
  return {
    ...serializeGame(game, userId, participantCount),
    host: game.host ?? { id: game.hostId, username: "" },
    participants: (game.participants ?? []).map((participant, index) => ({
      id: participant.user.id,
      username: participant.user.username,
      index: index + 1,
      status: "Confirmed",
    })),
  };
}

function asObject(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data");
  }
  return body as Record<string, unknown>;
}

function readString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function readDate(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
