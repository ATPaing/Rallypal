import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import type { AuthService } from "./auth/service.js";
import type { AuthStore } from "./db/types.js";
import { HttpError } from "./errors.js";
import { createGameService } from "./games/service.js";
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
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    cors({
      origin: deps.frontendOrigin,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "Accept"],
    }),
  );
  app.use(express.json({ limit: "40kb" }));
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  if (deps.prisma) {
    mountRoutes(app, {
      auth: deps.auth,
      games: createGameService(deps.prisma),
      social: createSocialService(deps.prisma),
      secureCookie: deps.secureCookie,
    });
  } else {
    mountRoutes(app, {
      auth: deps.auth,
      games: createMemoryGameStub(),
      social: createMemorySocialStub(),
      secureCookie: deps.secureCookie,
    });
  }

  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ code: error.code, message: error.message, ...error.details });
      return;
    }
    console.error(error);
    res.status(500).json({
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong. Please try again",
    });
  };
  app.use(handleError);
  return app;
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
