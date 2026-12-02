import type { NextFunction, Request, Response } from "express";
import type { AuthService } from "../auth/service.js";
import { SESSION_COOKIE } from "../constants.js";
import { HttpError } from "../errors.js";

export type AuthedRequest = Request & {
  user: { id: string; username: string; email: string };
};

export function requireAuth(auth: AuthService) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = readSessionCookie(req.cookies);
      const user = await auth.currentUser(token);
      if (!user) {
        throw new HttpError(401, "UNAUTHENTICATED", "Please sign in.");
      }
      (req as AuthedRequest).user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function readSessionCookie(cookies: unknown) {
  if (!cookies || typeof cookies !== "object") return undefined;
  const value = (cookies as Record<string, unknown>)[SESSION_COOKIE];
  return typeof value === "string" ? value : undefined;
}
