import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../errors.js";
import { orderedFriendshipIds } from "../lib/game.js";
import { noopRealtime, type ChatMessagePayload, type ChatRealtime, type ChatReceiptPayload } from "./realtime.js";

type AuthedUser = { id: string; username: string; email: string };

const MAX_MESSAGE_LENGTH = 4000;
const DEFAULT_PAGE_SIZE = 30;
const MAX_PAGE_SIZE = 50;

const messageWithReplyInclude = {
  replyTo: {
    select: {
      id: true,
      senderId: true,
      body: true,
      deletedAt: true,
    },
  },
} as const;

type MessageRow = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  clientMessageId: string;
  replyToMessageId: string | null;
  sequence: number;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  replyTo?: {
    id: string;
    senderId: string;
    body: string;
    deletedAt: Date | null;
  } | null;
};

export function createChatService(
  prisma: PrismaClient,
  realtime: ChatRealtime = noopRealtime,
  now: () => Date = () => new Date(),
) {
  return {
    async inbox(user: AuthedUser) {
      const rows = await prisma.conversation.findMany({
        where: { OR: [{ firstUserId: user.id }, { secondUserId: user.id }] },
        include: {
          firstUser: { select: { id: true, username: true } },
          secondUser: { select: { id: true, username: true } },
          receipts: true,
        },
        orderBy: [{ lastMessageAt: "desc" }, { createdAt: "desc" }],
      });

      const data = (
        await Promise.all(
          rows.map(async (row) => {
            const peer = row.firstUserId === user.id ? row.secondUser : row.firstUser;
            const ownReceipt = row.receipts.find((r) => r.userId === user.id) ?? null;
            const cutoff = ownReceipt?.clearedThroughSequence ?? null;
            const last = await prisma.message.findFirst({
              where: afterCutoffWhere(row.id, cutoff),
              orderBy: [{ sequence: "desc" }],
              include: messageWithReplyInclude,
            });
            if (!last) return null;

            const peerReceipt = row.receipts.find((r) => r.userId === peer.id) ?? null;
            const cursors = await loadReceiptCursors(prisma, row.id, peerReceipt);
            const canSend = await areFriends(prisma, user.id, peer.id);
            const unreadCount = await countUnread(
              prisma,
              row.id,
              user.id,
              ownReceipt?.lastReadMessageId ?? null,
              cutoff,
            );
            return {
              id: row.id,
              peer,
              canSend,
              unreadCount,
              lastMessage: serializeMessage(last, user.id, cursors),
              lastMessageAt: last.createdAt.toISOString(),
            };
          }),
        )
      ).filter((row): row is NonNullable<typeof row> => row !== null);

      return { message: "Inbox fetched successfully" as const, data };
    },

    async unreadCount(user: AuthedUser) {
      const inbox = await this.inbox(user);
      const total = inbox.data.reduce((sum, row) => sum + row.unreadCount, 0);
      return { message: "Unread count fetched successfully" as const, data: { total } };
    },

    async threadWith(user: AuthedUser, peerUserId: string) {
      if (peerUserId === user.id) {
        throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value.", { fields: ["userId"] });
      }
      const peer = await prisma.user.findUnique({
        where: { id: peerUserId },
        select: { id: true, username: true },
      });
      if (!peer) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

      const pair = orderedFriendshipIds(user.id, peerUserId);
      const canSend = await areFriends(prisma, user.id, peerUserId);
      const conversation = await prisma.conversation.findUnique({
        where: { firstUserId_secondUserId: pair },
        include: { receipts: true },
      });

      if (!conversation && !canSend) {
        throw new HttpError(403, "NOT_FRIENDS", "You can only message accepted friends.");
      }

      return {
        message: "Thread fetched successfully" as const,
        data: {
          conversationId: conversation?.id ?? null,
          peer,
          canSend,
          receipts: conversation ? conversation.receipts.map((r) => serializeReceipt(r)) : [],
        },
      };
    },

    async listMessages(user: AuthedUser, conversationId: string, beforeRaw: unknown, limitRaw: unknown) {
      const conversation = await requireParticipant(prisma, conversationId, user.id);
      const cutoff = await loadClearCutoff(prisma, conversationId, user.id);
      const limit = readLimit(limitRaw);
      const beforeId = typeof beforeRaw === "string" && beforeRaw.trim() ? beforeRaw.trim() : null;

      let beforeMessage: { createdAt: Date; id: string; sequence: number } | null = null;
      if (beforeId) {
        beforeMessage = await prisma.message.findFirst({
          where: { id: beforeId, conversationId, ...sequenceAfterFilter(cutoff) },
          select: { createdAt: true, id: true, sequence: true },
        });
        if (!beforeMessage) throw new HttpError(400, "INVALID_PARAM_VALUE", "Invalid cursor.");
      }

      const rows = await prisma.message.findMany({
        where: {
          ...afterCutoffWhere(conversationId, cutoff),
          ...(beforeMessage
            ? {
                OR: [
                  { createdAt: { lt: beforeMessage.createdAt } },
                  { createdAt: beforeMessage.createdAt, id: { lt: beforeMessage.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: limit + 1,
        include: messageWithReplyInclude,
      });

      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      page.reverse();

      const peerId = otherParticipant(conversation, user.id);
      const peerReceipt = await prisma.conversationReceipt.findUnique({
        where: { conversationId_userId: { conversationId, userId: peerId } },
      });
      const cursors = await loadReceiptCursors(prisma, conversationId, peerReceipt);

      return {
        message: "Messages fetched successfully" as const,
        data: {
          messages: page.map((row) => serializeMessage(row, user.id, cursors)),
          hasMore,
          nextCursor: page[0]?.id ?? null,
        },
      };
    },

    async changes(user: AuthedUser, conversationId: string, sinceRaw: unknown) {
      const conversation = await requireParticipant(prisma, conversationId, user.id);
      const since = readSince(sinceRaw);
      const peerId = otherParticipant(conversation, user.id);
      const cutoff = await loadClearCutoff(prisma, conversationId, user.id);

      const [messages, receipts] = await Promise.all([
        prisma.message.findMany({
          where: {
            ...afterCutoffWhere(conversationId, cutoff),
            OR: [{ createdAt: { gte: since } }, { editedAt: { gte: since } }, { deletedAt: { gte: since } }],
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: messageWithReplyInclude,
        }),
        prisma.conversationReceipt.findMany({
          where: { conversationId, updatedAt: { gte: since } },
        }),
      ]);

      const peerReceipt =
        receipts.find((r) => r.userId === peerId) ??
        (await prisma.conversationReceipt.findUnique({
          where: { conversationId_userId: { conversationId, userId: peerId } },
        }));
      const cursors = await loadReceiptCursors(prisma, conversationId, peerReceipt);
      return {
        message: "Changes fetched successfully" as const,
        data: {
          messages: messages.map((row) => serializeMessage(row, user.id, cursors)),
          receipts: receipts.map(serializeReceipt),
        },
      };
    },

    async sendToUser(user: AuthedUser, peerUserId: string, body: unknown) {
      const input = readSendBody(body);
      if (peerUserId === user.id) {
        throw new HttpError(400, "INVALID_FIELD_VALUE", "Invalid field value.", { fields: ["userId"] });
      }
      const peer = await prisma.user.findUnique({ where: { id: peerUserId }, select: { id: true } });
      if (!peer) throw new HttpError(404, "USER_NOT_FOUND", "User not found");
      if (!(await areFriends(prisma, user.id, peerUserId))) {
        throw new HttpError(403, "NOT_FRIENDS", "You can only message accepted friends.");
      }
      return sendMessage(prisma, realtime, now, user, orderedFriendshipIds(user.id, peerUserId), input);
    },

    async sendToConversation(user: AuthedUser, conversationId: string, body: unknown) {
      const input = readSendBody(body);
      const conversation = await requireParticipant(prisma, conversationId, user.id);
      const peerId = otherParticipant(conversation, user.id);
      if (!(await areFriends(prisma, user.id, peerId))) {
        throw new HttpError(403, "NOT_FRIENDS", "You can only message accepted friends.");
      }
      return sendMessage(
        prisma,
        realtime,
        now,
        user,
        { firstUserId: conversation.firstUserId, secondUserId: conversation.secondUserId },
        input,
        conversation.id,
      );
    },

    async markReceived(user: AuthedUser, conversationId: string, body: unknown) {
      const messageId = readMessageId(body);
      const receipt = await advanceReceipt(prisma, user, conversationId, messageId, "received");
      const conversation = await requireParticipant(prisma, conversationId, user.id);
      realtime.receiptUpdated([conversation.firstUserId, conversation.secondUserId], receipt);
      return { message: "Receipt updated." as const, data: receipt };
    },

    async markRead(user: AuthedUser, conversationId: string, body: unknown) {
      const messageId = readMessageId(body);
      const receipt = await advanceReceipt(prisma, user, conversationId, messageId, "read");
      const conversation = await requireParticipant(prisma, conversationId, user.id);
      realtime.receiptUpdated([conversation.firstUserId, conversation.secondUserId], receipt);
      return { message: "Receipt updated." as const, data: receipt };
    },

    async editMessage(user: AuthedUser, messageId: string, body: unknown) {
      const text = readEditBody(body);
      const existing = await prisma.message.findUnique({ where: { id: messageId } });
      if (!existing) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
      if (existing.senderId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "You can only edit your own messages.");
      }
      if (existing.deletedAt) {
        throw new HttpError(409, "MESSAGE_DELETED", "Deleted messages cannot be edited.");
      }
      const conversation = await requireParticipant(prisma, existing.conversationId, user.id);
      const updated = await prisma.message.update({
        where: { id: messageId },
        data: { body: text, editedAt: now() },
        include: messageWithReplyInclude,
      });
      const peerId = otherParticipant(conversation, user.id);
      const peerReceipt = await prisma.conversationReceipt.findUnique({
        where: { conversationId_userId: { conversationId: conversation.id, userId: peerId } },
      });
      const cursors = await loadReceiptCursors(prisma, conversation.id, peerReceipt);
      const payload = serializeMessage(updated, user.id, cursors);
      realtime.messageEdited([conversation.firstUserId, conversation.secondUserId], payload);
      return { message: "Message updated." as const, data: payload };
    },

    async deleteMessage(user: AuthedUser, messageId: string) {
      const existing = await prisma.message.findUnique({
        where: { id: messageId },
        include: messageWithReplyInclude,
      });
      if (!existing) throw new HttpError(404, "MESSAGE_NOT_FOUND", "Message not found.");
      if (existing.senderId !== user.id) {
        throw new HttpError(403, "UNAUTHORIZED_ACCESS", "You can only delete your own messages.");
      }
      if (existing.deletedAt) {
        const conversation = await requireParticipant(prisma, existing.conversationId, user.id);
        const peerId = otherParticipant(conversation, user.id);
        const peerReceipt = await prisma.conversationReceipt.findUnique({
          where: { conversationId_userId: { conversationId: conversation.id, userId: peerId } },
        });
        const cursors = await loadReceiptCursors(prisma, conversation.id, peerReceipt);
        return {
          message: "Message deleted." as const,
          data: serializeMessage(existing, user.id, cursors),
        };
      }
      const conversation = await requireParticipant(prisma, existing.conversationId, user.id);
      const updated = await prisma.message.update({
        where: { id: messageId },
        data: { body: "", deletedAt: now() },
        include: messageWithReplyInclude,
      });
      const peerId = otherParticipant(conversation, user.id);
      const peerReceipt = await prisma.conversationReceipt.findUnique({
        where: { conversationId_userId: { conversationId: conversation.id, userId: peerId } },
      });
      const cursors = await loadReceiptCursors(prisma, conversation.id, peerReceipt);
      const payload = serializeMessage(updated, user.id, cursors);
      realtime.messageDeleted([conversation.firstUserId, conversation.secondUserId], payload);
      return { message: "Message deleted." as const, data: payload };
    },

    async deleteConversation(user: AuthedUser, conversationId: string) {
      await requireParticipant(prisma, conversationId, user.id);
      const latest = await prisma.message.findFirst({
        where: { conversationId },
        orderBy: [{ sequence: "desc" }],
        select: { sequence: true },
      });
      const latestSequence = latest?.sequence ?? 0;

      await prisma.$transaction(async (tx) => {
        const current = await tx.conversationReceipt.findUnique({
          where: { conversationId_userId: { conversationId, userId: user.id } },
        });
        const nextCutoff = Math.max(current?.clearedThroughSequence ?? 0, latestSequence);
        await tx.conversationReceipt.upsert({
          where: { conversationId_userId: { conversationId, userId: user.id } },
          create: {
            conversationId,
            userId: user.id,
            lastReceivedMessageId: current?.lastReceivedMessageId ?? null,
            lastReadMessageId: current?.lastReadMessageId ?? null,
            clearedThroughSequence: nextCutoff,
          },
          update: {
            clearedThroughSequence: nextCutoff,
          },
        });
      });

      const payload = { conversationId };
      realtime.conversationCleared(user.id, payload);
      return { message: "Conversation cleared." as const, data: payload };
    },
  };
}

async function sendMessage(
  prisma: PrismaClient,
  realtime: ChatRealtime,
  now: () => Date,
  user: AuthedUser,
  pair: { firstUserId: string; secondUserId: string },
  input: { text: string; clientMessageId: string; replyToMessageId: string | null },
  knownConversationId?: string,
) {
  const existing = await prisma.message.findUnique({
    where: { senderId_clientMessageId: { senderId: user.id, clientMessageId: input.clientMessageId } },
    include: messageWithReplyInclude,
  });
  if (existing) {
    const conversation = await requireParticipant(prisma, existing.conversationId, user.id);
    const peerId = otherParticipant(conversation, user.id);
    const peerReceipt = await prisma.conversationReceipt.findUnique({
      where: { conversationId_userId: { conversationId: conversation.id, userId: peerId } },
    });
    const cursors = await loadReceiptCursors(prisma, conversation.id, peerReceipt);
    return {
      message: "Message sent." as const,
      data: serializeMessage(existing, user.id, cursors),
    };
  }

  const createdAt = now();
  const result = await prisma.$transaction(async (tx) => {
    const conversation = knownConversationId
      ? await tx.conversation.findUniqueOrThrow({ where: { id: knownConversationId } })
      : await tx.conversation.upsert({
          where: { firstUserId_secondUserId: pair },
          create: { ...pair, lastMessageAt: createdAt },
          update: {},
        });

    let replyToMessageId: string | null = null;
    if (input.replyToMessageId) {
      const parent = await tx.message.findFirst({
        where: { id: input.replyToMessageId, conversationId: conversation.id },
        select: { id: true },
      });
      if (!parent) {
        throw new HttpError(400, "INVALID_FIELD_VALUE", "Reply target is not part of this conversation.", {
          fields: ["replyToMessageId"],
        });
      }
      replyToMessageId = parent.id;
    }

    const last = await tx.message.findFirst({
      where: { conversationId: conversation.id },
      orderBy: [{ sequence: "desc" }],
      select: { sequence: true },
    });
    const sequence = (last?.sequence ?? 0) + 1;

    try {
      const message = await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderId: user.id,
          body: input.text,
          clientMessageId: input.clientMessageId,
          replyToMessageId,
          sequence,
          createdAt,
        },
        include: messageWithReplyInclude,
      });
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { lastMessageAt: createdAt },
      });
      return { conversation, message };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const raced = await tx.message.findUnique({
        where: { senderId_clientMessageId: { senderId: user.id, clientMessageId: input.clientMessageId } },
        include: messageWithReplyInclude,
      });
      if (raced) return { conversation, message: raced };
      throw error;
    }
  });

  const peerId = otherParticipant(result.conversation, user.id);
  const peerReceipt = await prisma.conversationReceipt.findUnique({
    where: { conversationId_userId: { conversationId: result.conversation.id, userId: peerId } },
  });
  const cursors = await loadReceiptCursors(prisma, result.conversation.id, peerReceipt);
  const payload = serializeMessage(result.message, user.id, cursors);
  realtime.messageNew([result.conversation.firstUserId, result.conversation.secondUserId], payload);
  return { message: "Message sent." as const, data: payload };
}

async function advanceReceipt(
  prisma: PrismaClient,
  user: AuthedUser,
  conversationId: string,
  messageId: string,
  mode: "received" | "read",
): Promise<ChatReceiptPayload> {
  await requireParticipant(prisma, conversationId, user.id);
  const message = await prisma.message.findFirst({ where: { id: messageId, conversationId } });
  if (!message) {
    throw new HttpError(400, "INVALID_FIELD_VALUE", "Message is not part of this conversation.", {
      fields: ["messageId"],
    });
  }

  const current = await prisma.conversationReceipt.findUnique({
    where: { conversationId_userId: { conversationId, userId: user.id } },
  });

  let nextReceived = current?.lastReceivedMessageId ?? null;
  let nextRead = current?.lastReadMessageId ?? null;

  if (await isForward(prisma, conversationId, nextReceived, message)) {
    nextReceived = message.id;
  }
  if (mode === "read") {
    if (await isForward(prisma, conversationId, nextRead, message)) {
      nextRead = message.id;
    }
    if (await isForward(prisma, conversationId, nextReceived, message)) {
      nextReceived = message.id;
    }
  }

  const saved = await prisma.conversationReceipt.upsert({
    where: { conversationId_userId: { conversationId, userId: user.id } },
    create: {
      conversationId,
      userId: user.id,
      lastReceivedMessageId: nextReceived,
      lastReadMessageId: nextRead,
      clearedThroughSequence: current?.clearedThroughSequence ?? null,
    },
    update: {
      lastReceivedMessageId: nextReceived,
      lastReadMessageId: nextRead,
    },
  });

  return serializeReceipt(saved);
}

async function isForward(
  prisma: PrismaClient,
  conversationId: string,
  currentId: string | null,
  candidate: { id: string; createdAt: Date },
) {
  if (!currentId) return true;
  if (currentId === candidate.id) return false;
  const current = await prisma.message.findFirst({
    where: { id: currentId, conversationId },
    select: { createdAt: true, id: true },
  });
  if (!current) return true;
  if (candidate.createdAt.getTime() > current.createdAt.getTime()) return true;
  if (candidate.createdAt.getTime() < current.createdAt.getTime()) return false;
  return candidate.id > current.id;
}

async function areFriends(prisma: PrismaClient, a: string, b: string) {
  const pair = orderedFriendshipIds(a, b);
  return Boolean(await prisma.friendship.findUnique({ where: { firstUserId_secondUserId: pair } }));
}

async function requireParticipant(prisma: PrismaClient, conversationId: string, userId: string) {
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (!conversation || (conversation.firstUserId !== userId && conversation.secondUserId !== userId)) {
    throw new HttpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found.");
  }
  return conversation;
}

function otherParticipant(conversation: { firstUserId: string; secondUserId: string }, userId: string) {
  return conversation.firstUserId === userId ? conversation.secondUserId : conversation.firstUserId;
}

async function loadClearCutoff(prisma: PrismaClient, conversationId: string, userId: string) {
  const receipt = await prisma.conversationReceipt.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    select: { clearedThroughSequence: true },
  });
  return receipt?.clearedThroughSequence ?? null;
}

function sequenceAfterFilter(cutoff: number | null) {
  return cutoff == null ? {} : { sequence: { gt: cutoff } };
}

function afterCutoffWhere(conversationId: string, cutoff: number | null) {
  return {
    conversationId,
    ...sequenceAfterFilter(cutoff),
  };
}

async function countUnread(
  prisma: PrismaClient,
  conversationId: string,
  userId: string,
  lastReadMessageId: string | null,
  cutoff: number | null,
) {
  const base = {
    ...afterCutoffWhere(conversationId, cutoff),
    senderId: { not: userId },
    deletedAt: null,
  };

  if (!lastReadMessageId) {
    return prisma.message.count({ where: base });
  }
  const lastRead = await prisma.message.findFirst({
    where: { id: lastReadMessageId, conversationId },
    select: { createdAt: true, id: true },
  });
  if (!lastRead) {
    return prisma.message.count({ where: base });
  }
  return prisma.message.count({
    where: {
      ...base,
      OR: [
        { createdAt: { gt: lastRead.createdAt } },
        { createdAt: lastRead.createdAt, id: { gt: lastRead.id } },
      ],
    },
  });
}

type ReceiptCursors = {
  read: { id: string; createdAt: Date } | null;
  received: { id: string; createdAt: Date } | null;
};

async function loadReceiptCursors(
  prisma: PrismaClient,
  conversationId: string,
  peerReceipt: { lastReceivedMessageId: string | null; lastReadMessageId: string | null } | null,
): Promise<ReceiptCursors> {
  if (!peerReceipt) return { read: null, received: null };
  const ids = [peerReceipt.lastReadMessageId, peerReceipt.lastReceivedMessageId].filter(Boolean) as string[];
  if (ids.length === 0) return { read: null, received: null };
  const rows = await prisma.message.findMany({
    where: { conversationId, id: { in: ids } },
    select: { id: true, createdAt: true },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    read: peerReceipt.lastReadMessageId ? byId.get(peerReceipt.lastReadMessageId) ?? null : null,
    received: peerReceipt.lastReceivedMessageId
      ? byId.get(peerReceipt.lastReceivedMessageId) ?? null
      : null,
  };
}

function serializeMessage(row: MessageRow, viewerId: string, cursors: ReceiptCursors | null): ChatMessagePayload {
  const deleted = Boolean(row.deletedAt);
  const replyTo = row.replyTo
    ? {
        id: row.replyTo.id,
        senderId: row.replyTo.senderId,
        body: row.replyTo.deletedAt ? "" : row.replyTo.body,
        deletedAt: row.replyTo.deletedAt?.toISOString() ?? null,
      }
    : null;
  const payload: ChatMessagePayload = {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    body: deleted ? "" : row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    clientMessageId: row.clientMessageId,
    replyToMessageId: row.replyToMessageId ?? null,
    replyTo,
  };
  if (row.senderId === viewerId) {
    payload.status = statusFromCursors(row, cursors);
  }
  return payload;
}

function statusFromCursors(
  message: { id: string; createdAt: Date },
  cursors: ReceiptCursors | null,
): "sent" | "received" | "read" {
  if (!cursors) return "sent";
  if (cursors.read && compareMessageOrder(message, cursors.read) <= 0) return "read";
  if (cursors.received && compareMessageOrder(message, cursors.received) <= 0) return "received";
  return "sent";
}

function compareMessageOrder(a: { id: string; createdAt: Date }, b: { id: string; createdAt: Date }) {
  const byTime = a.createdAt.getTime() - b.createdAt.getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function serializeReceipt(row: {
  conversationId: string;
  userId: string;
  lastReceivedMessageId: string | null;
  lastReadMessageId: string | null;
}): ChatReceiptPayload {
  return {
    conversationId: row.conversationId,
    userId: row.userId,
    lastReceivedMessageId: row.lastReceivedMessageId,
    lastReadMessageId: row.lastReadMessageId,
  };
}

function readSendBody(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data");
  }
  const record = body as Record<string, unknown>;
  const text = typeof record.text === "string" ? record.text.trim() : "";
  const clientMessageId = typeof record.clientMessageId === "string" ? record.clientMessageId.trim() : "";
  const replyRaw = record.replyToMessageId;
  const replyToMessageId =
    replyRaw == null || replyRaw === "" ? null : typeof replyRaw === "string" ? replyRaw.trim() : null;
  if (replyRaw != null && replyRaw !== "" && !replyToMessageId) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data", { fields: ["replyToMessageId"] });
  }
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data", { fields: ["text"] });
  }
  if (!clientMessageId || clientMessageId.length > 64) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data", { fields: ["clientMessageId"] });
  }
  return { text, clientMessageId, replyToMessageId };
}

function readEditBody(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data");
  }
  const text =
    typeof (body as Record<string, unknown>).text === "string"
      ? String((body as Record<string, unknown>).text).trim()
      : "";
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data", { fields: ["text"] });
  }
  return text;
}

function readMessageId(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data");
  }
  const messageId =
    typeof (body as Record<string, unknown>).messageId === "string"
      ? String((body as Record<string, unknown>).messageId).trim()
      : "";
  if (!messageId) {
    throw new HttpError(400, "VALIDATION_ERROR", "Invalid data", { fields: ["messageId"] });
  }
  return messageId;
}

function readLimit(value: unknown) {
  const raw = typeof value === "string" ? Number(value) : typeof value === "number" ? value : DEFAULT_PAGE_SIZE;
  if (!Number.isFinite(raw) || raw < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.floor(raw));
}

function readSince(value: unknown) {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, "INVALID_PARAM_VALUE", "since is required.");
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, "INVALID_PARAM_VALUE", "since must be a valid ISO timestamp.");
  }
  return date;
}
