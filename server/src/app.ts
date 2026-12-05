import { randomUUID } from "node:crypto";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type ErrorRequestHandler, type Request } from "express";
import type { AuthService } from "./auth/service.js";
import type { AuthStore } from "./db/types.js";
import { HttpError } from "./errors.js";
import { createChatService } from "./chat/service.js";
import type { ChatRealtime } from "./chat/realtime.js";
import { noopRealtime } from "./chat/realtime.js";
import { createGameService } from "./games/service.js";
import { logUnexpectedError } from "./log.js";
import { createSocialService } from "./social/service.js";
import { mountRoutes } from "./routes.js";
import type { PrismaClient } from "../generated/prisma/client.js";

export { SESSION_COOKIE } from "./constants.js";

export function createApp(deps: {
  auth: AuthService;
  frontendOrigin: string;
  secureCookie: boolean;
  prisma?: PrismaClient;
  store?: AuthStore;
  chatRealtime?: ChatRealtime;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    cors({
      origin: deps.frontendOrigin,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "Accept", "x-request-id"],
    }),
  );
  app.use(express.json({ limit: "40kb" }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    const requestId = incomingRequestId(req.get("x-request-id")) ?? randomUUID();
    res.locals.requestId = requestId;
    res.setHeader("x-request-id", requestId);
    next();
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  if (deps.prisma) {
    mountRoutes(app, {
      auth: deps.auth,
      games: createGameService(deps.prisma),
      social: createSocialService(deps.prisma),
      chat: createChatService(deps.prisma, deps.chatRealtime ?? noopRealtime),
      secureCookie: deps.secureCookie,
    });
  } else {
    mountRoutes(app, {
      auth: deps.auth,
      games: createMemoryGameStub(),
      social: createMemorySocialStub(),
      chat: createMemoryChatStub(),
      secureCookie: deps.secureCookie,
    });
  }

  const handleError: ErrorRequestHandler = (error, req, res, _next) => {
    const route = routePattern(req);
    logUnexpectedError({
      operation: `${req.method} ${route}`,
      method: req.method,
      route,
      status: error instanceof HttpError ? error.status : 500,
      requestId: typeof res.locals.requestId === "string" ? res.locals.requestId : undefined,
      error,
    });
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof HttpError) {
      res.status(error.status).json({ code: error.code, message: error.message, ...error.details });
      return;
    }
    res.status(500).json({
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong. Please try again",
    });
  };
  app.use(handleError);
  return app;
}

function incomingRequestId(header: string | undefined) {
  const value = header?.trim() ?? "";
  return /^[\w.-]{8,128}$/.test(value) ? value : undefined;
}

function routePattern(req: Request) {
  const pattern = req.route?.path;
  if (typeof pattern === "string") return `${req.baseUrl}${pattern}`;
  return req.path || "unknown";
}

function createMemoryGameStub() {
  const unavailable = async () => {
    throw new HttpError(501, "NOT_IMPLEMENTED", "Game APIs require Prisma.");
  };
  return {
    create: unavailable,
    update: unavailable,
    remove: unavailable,
    invite: unavailable,
    respondToInvitation: unavailable,
    list: unavailable,
    get: unavailable,
    logs: unavailable,
    pendingInvitations: unavailable,
  } as ReturnType<typeof createGameService>;
}

function createMemorySocialStub() {
  const unavailable = async () => {
    throw new HttpError(501, "NOT_IMPLEMENTED", "Social APIs require Prisma.");
  };
  return {
    sendFriendRequest: unavailable,
    respondToFriendRequest: unavailable,
    listFriends: unavailable,
    listFriendRequests: unavailable,
    searchUsers: unavailable,
    listNotifications: unavailable,
    markNotificationRead: unavailable,
    markAllNotificationsRead: unavailable,
  } as ReturnType<typeof createSocialService>;
}

function createMemoryChatStub() {
  const unavailable = async () => {
    throw new HttpError(501, "NOT_IMPLEMENTED", "Chat APIs require Prisma.");
  };
  return {
    inbox: unavailable,
    unreadCount: unavailable,
    threadWith: unavailable,
    listMessages: unavailable,
    changes: unavailable,
    sendToUser: unavailable,
    sendToConversation: unavailable,
    markReceived: unavailable,
    markRead: unavailable,
    editMessage: unavailable,
    deleteMessage: unavailable,
  } as ReturnType<typeof createChatService>;
}
