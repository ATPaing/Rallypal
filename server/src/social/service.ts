import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../errors.js";
import { orderedFriendshipIds } from "../lib/game.js";

type AuthedUser = { id: string; username: string; email: string };

export function createSocialService(prisma: PrismaClient, now: () => Date = () => new Date()) {
  return {
    async sendFriendRequest(user: AuthedUser, userId: string) {
      if (userId === user.id) {
        throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value.", { fields: ["userId"] });
      }
      const target = await prisma.user.findUnique({ where: { id: userId } });
      if (!target) {
        throw new HttpError(404, "USER_NOT_FOUND", "User not found");
      }
      const friendship = orderedFriendshipIds(user.id, userId);
      if (await prisma.friendship.findUnique({ where: { firstUserId_secondUserId: friendship } })) {
        throw new HttpError(409, "ALREADY_FRIENDS", "You are already friends.");
      }
      const incoming = await prisma.friendRequest.findFirst({
        where: { senderId: userId, recipientId: user.id, status: "PENDING" },
      });
      if (incoming) {
        throw new HttpError(409, "INCOMING_FRIEND_REQUEST_EXISTS", "This player already sent you a friend request.", {
          requestId: incoming.id,
        });
      }
      const existing = await prisma.friendRequest.findFirst({
        where: { senderId: user.id, recipientId: userId, status: "PENDING" },
      });
      if (existing) {
        return { message: "friend request successful" as const, requestId: existing.id };
      }
      const request = await prisma.$transaction(async (tx) => {
        const created = await tx.friendRequest.create({
          data: { senderId: user.id, recipientId: userId },
        });
        await tx.notification.create({
          data: {
            recipientId: userId,
            type: "FRIEND_REQUEST_RECEIVED",
            friendRequestId: created.id,
          },
        });
        return created;
      });
      return { message: "friend request successful" as const, requestId: request.id };
    },

    async respondToFriendRequest(user: AuthedUser, requestId: string, body: unknown) {
      const response = readAcceptReject(body);
      const request = await prisma.friendRequest.findUnique({ where: { id: requestId } });
      if (!request) {
        throw new HttpError(404, "FRIEND_REQUEST_NOT_FOUND", "Friend request not found.");
      }
      if (request.recipientId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "Only the recipient can respond to this friend request.");
      }
      if (request.status !== "PENDING") {
        throw new HttpError(409, "FRIEND_REQUEST_ALREADY_RESPONDED", "You’ve already responded to this friend request.");
      }
      if (response === "reject") {
        await prisma.friendRequest.update({
          where: { id: requestId },
          data: { status: "REJECTED", respondedAt: now() },
        });
        return { message: "Friend request rejected." as const };
      }
      const friendship = orderedFriendshipIds(request.senderId, request.recipientId);
      await prisma.$transaction(async (tx) => {
        await tx.friendRequest.update({
          where: { id: requestId },
          data: { status: "ACCEPTED", respondedAt: now() },
        });
        await tx.friendship.upsert({
          where: { firstUserId_secondUserId: friendship },
          create: friendship,
          update: {},
        });
        await tx.notification.create({
          data: {
            recipientId: request.senderId,
            type: "FRIEND_REQUEST_ACCEPTED",
            friendRequestId: requestId,
          },
        });
      });
      return { message: "Friend request accepted." as const };
    },

    async listFriends(user: AuthedUser) {
      const rows = await prisma.friendship.findMany({
        where: { OR: [{ firstUserId: user.id }, { secondUserId: user.id }] },
        include: {
          firstUser: { select: { id: true, username: true, email: true } },
          secondUser: { select: { id: true, username: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return {
        message: "Friends list fetched successfully" as const,
        data: rows.map((row) => (row.firstUserId === user.id ? row.secondUser : row.firstUser)),
      };
    },

    async listFriendRequests(user: AuthedUser) {
      const rows = await prisma.friendRequest.findMany({
        where: { recipientId: user.id, status: "PENDING" },
        include: { sender: { select: { id: true, username: true, email: true } } },
        orderBy: { createdAt: "desc" },
      });
      return {
        message: "Friend requests fetched successfully" as const,
        data: rows.map((row) => ({
          id: row.id,
          createdAt: row.createdAt.toISOString(),
          sender: row.sender,
        })),
      };
    },

    async searchUsers(user: AuthedUser, usernameRaw: unknown) {
      const username = readQueryString(usernameRaw).trim();
      if (!username) {
        throw new HttpError(400, "INVALID_PARAM_VALUE", "Username is required.");
      }
      const users = await prisma.$queryRaw<Array<{ id: string; username: string; email: string }>>`
        SELECT id, username, email
        FROM User
        WHERE id <> ${user.id}
          AND LOWER(username) LIKE LOWER(${`%${username}%`})
        ORDER BY username ASC
        LIMIT 20
      `;
      return { message: "Users fetched successfully" as const, data: users };
    },

    async listNotifications(user: AuthedUser) {
      const rows = await prisma.notification.findMany({
        where: { recipientId: user.id },
        include: {
          game: {
            select: {
              id: true,
              gameTitle: true,
              location: true,
              startTime: true,
              endTime: true,
              host: { select: { username: true } },
            },
          },
          friendRequest: {
            include: {
              sender: { select: { id: true, username: true } },
              recipient: { select: { id: true, username: true } },
            },
          },
          gameInvitation: { select: { id: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return {
        message: "Notifications fetched successfully" as const,
        data: rows.map((row) => ({
          id: row.id,
          type: row.type,
          createdAt: row.createdAt.toISOString(),
          readAt: row.readAt?.toISOString() ?? null,
          game: row.game,
          gameInvitationId: row.gameInvitationId,
          friendRequest: row.friendRequest
            ? {
                id: row.friendRequest.id,
                sender: row.friendRequest.sender,
                recipient: row.friendRequest.recipient,
              }
            : null,
        })),
      };
    },

    async markNotificationRead(user: AuthedUser, notificationId: string) {
      const notification = await prisma.notification.findUnique({ where: { id: notificationId } });
      if (!notification || notification.recipientId !== user.id) {
        throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found.");
      }
      await prisma.notification.update({
        where: { id: notificationId },
        data: { readAt: notification.readAt ?? now() },
      });
      return { message: "Notification marked as read." as const };
    },

    async markAllNotificationsRead(user: AuthedUser) {
      await prisma.notification.updateMany({
        where: { recipientId: user.id, readAt: null },
        data: { readAt: now() },
      });
      return { message: "All notifications marked as read." as const };
    },
  };
}

function readQueryString(value: unknown) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return "";
}

function readAcceptReject(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Choose accept or reject.", { fields: ["response"] });
  }
  const response = (body as Record<string, unknown>).response;
  if (response !== "accept" && response !== "reject") {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Choose accept or reject.", { fields: ["response"] });
  }
  return response;
}
