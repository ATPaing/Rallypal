import type { Express } from "express";
import type { AuthService } from "./auth/service.js";
import type { createChatService } from "./chat/service.js";
import { SESSION_COOKIE } from "./constants.js";
import type { createGameService } from "./games/service.js";
import { requireAuth, readSessionCookie, type AuthedRequest } from "./middleware/auth.js";
import type { createSocialService } from "./social/service.js";

export function mountRoutes(
  app: Express,
  deps: {
    auth: AuthService;
    games: ReturnType<typeof createGameService>;
    social: ReturnType<typeof createSocialService>;
    chat: ReturnType<typeof createChatService>;
    secureCookie: boolean;
  },
) {
  const authed = requireAuth(deps.auth);

  app.post("/auth/signUp", async (req, res, next) => {
    try {
      res.status(200).json(await deps.auth.signUp(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/verify", async (req, res, next) => {
    try {
      res.status(201).json(await deps.auth.verify(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/signIn", async (req, res, next) => {
    try {
      const result = await deps.auth.signIn(req.body);
      res.cookie(SESSION_COOKIE, result.sessionToken, {
        httpOnly: true,
        secure: deps.secureCookie,
        sameSite: deps.secureCookie ? "none" : "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.status(200).json({ message: result.message });
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/forgotPassword", async (req, res, next) => {
    try {
      res.status(200).json(await deps.auth.forgotPassword(req.body, req.ip));
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/validateResetToken", async (req, res, next) => {
    try {
      res.status(200).json(await deps.auth.validateResetToken(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/resetPassword", async (req, res, next) => {
    try {
      res.status(200).json(await deps.auth.resetPassword(req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/auth/signOut", async (req, res, next) => {
    try {
      const result = await deps.auth.signOut(readSessionCookie(req.cookies));
      res.clearCookie(SESSION_COOKIE, {
        httpOnly: true,
        secure: deps.secureCookie,
        sameSite: deps.secureCookie ? "none" : "lax",
        path: "/",
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  app.get("/auth/session", async (req, res, next) => {
    try {
      const user = await deps.auth.currentUser(readSessionCookie(req.cookies));
      if (!user) {
        res.status(401).json({ code: "UNAUTHENTICATED", message: "Please sign in." });
        return;
      }
      res.status(200).json(user);
    } catch (error) {
      next(error);
    }
  });

  app.post("/game/create", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.create((req as AuthedRequest).user, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.patch("/game/:gameId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.update((req as AuthedRequest).user, req.params.gameId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.delete("/game/:gameId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.remove((req as AuthedRequest).user, req.params.gameId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/game/:gameId/invitation", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.invite((req as AuthedRequest).user, req.params.gameId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/game-invitation/:invitationId/response", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await deps.games.respondToInvitation((req as AuthedRequest).user, req.params.invitationId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.get("/games/all", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.list((req as AuthedRequest).user, req.query.period));
    } catch (error) {
      next(error);
    }
  });

  app.get("/game/:gameId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.get((req as AuthedRequest).user, req.params.gameId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/log/:gameId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.logs((req as AuthedRequest).user, req.params.gameId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/game-invitations/pending", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.games.pendingInvitations((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.post("/friend/:userId/request", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.sendFriendRequest((req as AuthedRequest).user, req.params.userId));
    } catch (error) {
      next(error);
    }
  });

  app.post("/friend-request/:requestId/response", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await deps.social.respondToFriendRequest((req as AuthedRequest).user, req.params.requestId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.get("/friends/all", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.listFriends((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.get("/friend-request/all", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.listFriendRequests((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.get("/users/search", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.searchUsers((req as AuthedRequest).user, req.query.username));
    } catch (error) {
      next(error);
    }
  });

  app.get("/notifications", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.listNotifications((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.post("/notification/:notificationId/read", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.markNotificationRead((req as AuthedRequest).user, req.params.notificationId));
    } catch (error) {
      next(error);
    }
  });

  app.post("/notifications/read-all", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.social.markAllNotificationsRead((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.get("/chat/inbox", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.inbox((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.get("/chat/unread-count", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.unreadCount((req as AuthedRequest).user));
    } catch (error) {
      next(error);
    }
  });

  app.get("/chat/with/:userId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.threadWith((req as AuthedRequest).user, req.params.userId));
    } catch (error) {
      next(error);
    }
  });

  app.get("/chat/conversations/:conversationId/messages", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(
          await deps.chat.listMessages(
            (req as AuthedRequest).user,
            req.params.conversationId,
            req.query.before,
            req.query.limit,
          ),
        );
    } catch (error) {
      next(error);
    }
  });

  app.get("/chat/conversations/:conversationId/changes", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await deps.chat.changes((req as AuthedRequest).user, req.params.conversationId, req.query.since));
    } catch (error) {
      next(error);
    }
  });

  app.post("/chat/with/:userId/messages", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.sendToUser((req as AuthedRequest).user, req.params.userId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/chat/conversations/:conversationId/messages", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await deps.chat.sendToConversation((req as AuthedRequest).user, req.params.conversationId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/chat/conversations/:conversationId/received", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.markReceived((req as AuthedRequest).user, req.params.conversationId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.post("/chat/conversations/:conversationId/read", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.markRead((req as AuthedRequest).user, req.params.conversationId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.patch("/chat/messages/:messageId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.editMessage((req as AuthedRequest).user, req.params.messageId, req.body));
    } catch (error) {
      next(error);
    }
  });

  app.delete("/chat/messages/:messageId", authed, async (req, res, next) => {
    try {
      res.status(200).json(await deps.chat.deleteMessage((req as AuthedRequest).user, req.params.messageId));
    } catch (error) {
      next(error);
    }
  });

  app.delete("/chat/conversations/:conversationId", authed, async (req, res, next) => {
    try {
      res
        .status(200)
        .json(await deps.chat.deleteConversation((req as AuthedRequest).user, req.params.conversationId));
    } catch (error) {
      next(error);
    }
  });
}
