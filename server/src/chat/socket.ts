import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type { AuthService } from "../auth/service.js";
import { SESSION_COOKIE } from "../constants.js";
import { orderedFriendshipIds } from "../lib/game.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { createChatService } from "./service.js";
import type { ChatMessagePayload, ChatRealtime, ChatReceiptPayload } from "./realtime.js";

export type ChatSocketHub = {
  realtime: ChatRealtime;
  io: Server;
};

export function attachChatSocket(deps: {
  httpServer: HttpServer;
  frontendOrigin: string;
  auth: AuthService;
  prisma: PrismaClient;
  chat: ReturnType<typeof createChatService>;
}): ChatSocketHub {
  const io = new Server(deps.httpServer, {
    cors: {
      origin: deps.frontendOrigin,
      credentials: true,
    },
  });

  const presence = new Map<string, Set<string>>();

  const realtime: ChatRealtime = {
    messageNew(participantIds, message) {
      for (const userId of participantIds) io.to(userRoom(userId)).emit("message:new", message);
    },
    messageEdited(participantIds, message) {
      for (const userId of participantIds) io.to(userRoom(userId)).emit("message:edited", message);
    },
    messageDeleted(participantIds, message) {
      for (const userId of participantIds) io.to(userRoom(userId)).emit("message:deleted", message);
    },
    conversationCleared(userId, payload) {
      io.to(userRoom(userId)).emit("conversation:cleared", payload);
    },
    receiptUpdated(participantIds, receipt) {
      for (const userId of participantIds) io.to(userRoom(userId)).emit("receipt:updated", receipt);
    },
  };

  io.use(async (socket, next) => {
    try {
      const token = readCookieValue(socket.handshake.headers.cookie ?? "", SESSION_COOKIE);
      const user = await deps.auth.currentUser(token);
      if (!user) {
        next(new Error("UNAUTHENTICATED"));
        return;
      }
      socket.data.user = user;
      next();
    } catch (error) {
      next(error instanceof Error ? error : new Error("UNAUTHENTICATED"));
    }
  });

  io.on("connection", async (socket) => {
    const user = socket.data.user as { id: string; username: string; email: string };
    socket.join(userRoom(user.id));

    const wasOffline = !presence.has(user.id) || presence.get(user.id)!.size === 0;
    if (!presence.has(user.id)) presence.set(user.id, new Set());
    presence.get(user.id)!.add(socket.id);
    if (wasOffline) {
      await emitPresence(deps.prisma, io, user.id, true);
    }

    const onlineFriends = await listOnlineFriendIds(deps.prisma, presence, user.id);
    socket.emit("presence:snapshot", { onlineUserIds: onlineFriends });

    socket.on("typing", async (payload: { conversationId?: string; peerUserId?: string }) => {
      const peerId = await resolvePeer(deps.prisma, user.id, payload);
      if (!peerId) return;
      io.to(userRoom(peerId)).emit("typing", {
        fromUserId: user.id,
        conversationId: payload.conversationId ?? null,
      });
    });

    socket.on("typing:stop", async (payload: { conversationId?: string; peerUserId?: string }) => {
      const peerId = await resolvePeer(deps.prisma, user.id, payload);
      if (!peerId) return;
      io.to(userRoom(peerId)).emit("typing:stop", {
        fromUserId: user.id,
        conversationId: payload.conversationId ?? null,
      });
    });

    socket.on("message:delivered", async (payload: { conversationId?: string; messageId?: string }) => {
      if (!payload?.conversationId || !payload?.messageId) return;
      try {
        const result = await deps.chat.markReceived(user, payload.conversationId, {
          messageId: payload.messageId,
        });
        // markReceived already broadcasts via realtime when wired; if chat was created before hub,
        // ensure emit here only when needed. Service uses injected realtime.
        void result;
      } catch {
        // Ignore unauthorized or invalid delivery acks.
      }
    });

    socket.on("disconnect", async () => {
      const sockets = presence.get(user.id);
      if (!sockets) return;
      sockets.delete(socket.id);
      if (sockets.size === 0) {
        presence.delete(user.id);
        await emitPresence(deps.prisma, io, user.id, false);
      }
    });
  });

  return { realtime, io };
}

function userRoom(userId: string) {
  return `user:${userId}`;
}

async function emitPresence(prisma: PrismaClient, io: Server, userId: string, online: boolean) {
  const friendIds = await listFriendIds(prisma, userId);
  for (const friendId of friendIds) {
    io.to(userRoom(friendId)).emit("presence:update", { userId, online });
  }
}

async function listFriendIds(prisma: PrismaClient, userId: string) {
  const rows = await prisma.friendship.findMany({
    where: { OR: [{ firstUserId: userId }, { secondUserId: userId }] },
  });
  return rows.map((row) => (row.firstUserId === userId ? row.secondUserId : row.firstUserId));
}

async function listOnlineFriendIds(
  prisma: PrismaClient,
  presence: Map<string, Set<string>>,
  userId: string,
) {
  const friendIds = await listFriendIds(prisma, userId);
  return friendIds.filter((id) => (presence.get(id)?.size ?? 0) > 0);
}

async function resolvePeer(
  prisma: PrismaClient,
  userId: string,
  payload: { conversationId?: string; peerUserId?: string },
) {
  if (payload.peerUserId && payload.peerUserId !== userId) {
    const pair = orderedFriendshipIds(userId, payload.peerUserId);
    const friends = await prisma.friendship.findUnique({ where: { firstUserId_secondUserId: pair } });
    return friends ? payload.peerUserId : null;
  }
  if (!payload.conversationId) return null;
  const conversation = await prisma.conversation.findUnique({ where: { id: payload.conversationId } });
  if (!conversation) return null;
  if (conversation.firstUserId !== userId && conversation.secondUserId !== userId) return null;
  return conversation.firstUserId === userId ? conversation.secondUserId : conversation.firstUserId;
}

function readCookieValue(header: string, name: string) {
  const parts = header.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${name}=`)) continue;
    return decodeURIComponent(trimmed.slice(name.length + 1));
  }
  return undefined;
}

export type { ChatMessagePayload, ChatReceiptPayload };
