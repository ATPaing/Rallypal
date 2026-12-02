import type { AuthStore, PendingSignup } from "../db/types.js";
import type { Mailer } from "../email/mailer.js";
import { HttpError } from "../errors.js";
import {
  createOtpCode,
  createPasswordResetToken,
  createSessionToken,
  hashPassword,
  hashPasswordResetToken,
  hashSessionToken,
  OTP_TTL_SECONDS,
  otpDigest,
  otpMatches,
  PASSWORD_RESET_TTL_SECONDS,
  passwordMatches,
} from "./crypto.js";
import {
  readForgotPasswordBody,
  readResetPasswordBody,
  readResetTokenBody,
  readSignInBody,
  readSignUpBody,
  readVerifyBody,
} from "./validate.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FORGOT_PASSWORD_MESSAGE =
  "If there’s a Rally Pal account with that email, we’ll send you a password reset link.";
const RESET_PASSWORD_MESSAGE = "Password updated. Sign in with your new password.";
const RESET_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RESET_RATE_LIMIT_MAX = 3;
const DEFAULT_MIN_FORGOT_RESPONSE_MS = 250;

export type AuthService = {
  signUp(body: unknown): Promise<{ verificationId: string; expiresInSeconds: string }>;
  verify(body: unknown): Promise<{ message: "Account created" }>;
  signIn(body: unknown): Promise<{ sessionToken: string; message: "authorization_success" }>;
  currentUser(sessionToken: string | undefined): Promise<{ id: string; username: string; email: string } | null>;
  signOut(sessionToken: string | undefined): Promise<{ message: "signed_out" }>;
  forgotPassword(body: unknown, requestKey?: string): Promise<{ message: string }>;
  resetPassword(body: unknown): Promise<{ message: string }>;
  validateResetToken(body: unknown): Promise<{ valid: true }>;
};

export function createAuthService(deps: {
  store: AuthStore;
  mailer: Mailer;
  otpSecret: string;
  now?: () => Date;
  createCode?: () => string;
  appBaseUrl?: string;
  createResetToken?: () => { token: string; tokenHash: string };
  minimumForgotResponseMs?: number;
}): AuthService {
  const now = deps.now ?? (() => new Date());
  const createCode = deps.createCode ?? createOtpCode;
  const appBaseUrl = (deps.appBaseUrl ?? "http://localhost:5173").replace(/\/$/, "");
  const minimumForgotResponseMs = deps.minimumForgotResponseMs ?? DEFAULT_MIN_FORGOT_RESPONSE_MS;
  const resetRequestLog = new Map<string, number[]>();
  if (!deps.otpSecret) {
    throw new Error("OTP_HMAC_SECRET is required");
  }

  function checkResetRateLimit(keys: string[]) {
    const currentMs = now().getTime();
    const windowStart = currentMs - RESET_RATE_LIMIT_WINDOW_MS;
    const keptByKey = keys.map((key) => {
      const kept = (resetRequestLog.get(key) ?? []).filter((at) => at > windowStart);
      resetRequestLog.set(key, kept);
      return kept;
    });
    const limited = keptByKey.find((kept) => kept.length >= RESET_RATE_LIMIT_MAX);
    if (limited) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(((limited[0] ?? currentMs) + RESET_RATE_LIMIT_WINDOW_MS - currentMs) / 1000),
      );
      throw new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Try again shortly.", {
        retryAfterSeconds,
      });
    }
    for (const kept of keptByKey) kept.push(currentMs);
  }

  async function waitForMinimumForgotDuration(startedAt: number) {
    const elapsed = Date.now() - startedAt;
    if (elapsed < minimumForgotResponseMs) {
      await new Promise((resolve) => setTimeout(resolve, minimumForgotResponseMs - elapsed));
    }
  }

  return {
    async signUp(body) {
      const input = readSignUpBody(body);
      await deps.store.deleteExpiredPending(now());
      if (await deps.store.findUserByEmail(input.email)) {
        throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "Account already exist");
      }
      if (await deps.store.findUserByUsername(input.username)) {
        throw new HttpError(409, "USERNAME_ALREADY_REGISTERED", "That username is already taken.");
      }

      const code = createCode();
      const pending = await deps.store.insertPending({
        username: input.username,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        otpDigest: otpDigest(deps.otpSecret, code),
        expiresAt: new Date(now().getTime() + OTP_TTL_SECONDS * 1000),
      });

      try {
        await deps.mailer.sendOtp(input.email, code);
      } catch {
        await deps.store.deletePending(pending.id);
        throw new HttpError(
          502,
          "EMAIL_DELIVERY_FAILED",
          "Could not send the verification email. Please try again.",
        );
      }

      return { verificationId: pending.id, expiresInSeconds: String(OTP_TTL_SECONDS) };
    },

    async verify(body) {
      const input = readVerifyBody(body);
      const pending = await deps.store.findPending(input.verificationId);
      if (!pending) {
        throw new HttpError(400, "INVALID_VERIFICATION_CODE", "Incorrect code. Try again");
      }
      if (pending.expiresAt.getTime() <= now().getTime()) {
        await deps.store.deletePending(pending.id);
        throw new HttpError(400, "VERIFICATION_CODE_EXPIRED", "Code expired. Request new code");
      }
      if (pending.cooldownUntil && pending.cooldownUntil.getTime() > now().getTime()) {
        throw cooldownError(pending, now());
      }
      if (pending.cooldownUntil) {
        await deps.store.clearExpiredCooldown(pending.id);
      }
      if (!otpMatches(deps.otpSecret, pending.otpDigest, input.code)) {
        const updated = await deps.store.registerFailedAttempt(pending.id, now());
        if (updated?.cooldownUntil && updated.cooldownUntil.getTime() > now().getTime()) {
          throw cooldownError(updated, now());
        }
        throw new HttpError(400, "INVALID_VERIFICATION_CODE", "Incorrect code. Try again");
      }

      let result: Awaited<ReturnType<AuthStore["createUserFromPending"]>>;
      try {
        result = await deps.store.createUserFromPending(pending.id);
      } catch {
        throw new HttpError(500, "INTERNAL_SERVER_ERROR", "Account couldn't be created. Try again");
      }
      if (result === "email_taken") {
        throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "Account already exist");
      }
      if (result === "username_taken") {
        throw new HttpError(409, "USERNAME_ALREADY_REGISTERED", "That username is already taken.");
      }
      if (result === "missing") {
        if (await deps.store.findUserByEmail(pending.email)) {
          throw new HttpError(409, "EMAIL_ALREADY_REGISTERED", "Account already exist");
        }
        if (await deps.store.findUserByUsername(pending.username)) {
          throw new HttpError(409, "USERNAME_ALREADY_REGISTERED", "That username is already taken.");
        }
        throw new HttpError(500, "INTERNAL_SERVER_ERROR", "Account couldn't be created. Try again");
      }
      return { message: "Account created" };
    },

    async signIn(body) {
      const input = readSignInBody(body);
      const user = await deps.store.findUserByUsername(input.username);
      if (!user || !(await passwordMatches(input.password, user.passwordHash))) {
        throw new HttpError(401, "INVALID_CREDENTIALS", "Incorrect username or password");
      }

      const session = createSessionToken();
      await deps.store.createSession({
        tokenHash: session.tokenHash,
        userId: user.id,
        expiresAt: new Date(now().getTime() + SESSION_TTL_MS),
      });
      return { sessionToken: session.token, message: "authorization_success" };
    },

    async currentUser(sessionToken) {
      if (!sessionToken) return null;
      return deps.store.findSessionUser(hashSessionToken(sessionToken), now());
    },

    async signOut(sessionToken) {
      if (sessionToken) {
        await deps.store.deleteSession(hashSessionToken(sessionToken));
      }
      return { message: "signed_out" as const };
    },

    async forgotPassword(body, requestKey) {
      const startedAt = Date.now();
      const input = readForgotPasswordBody(body);
      checkResetRateLimit(
        requestKey ? [`email:${input.email}`, `ip:${requestKey}:${input.email}`] : [`email:${input.email}`],
      );
      const current = now();
      await deps.store.deleteExpiredPasswordResetTokens(current);
      const user = await deps.store.findUserByEmail(input.email);
      // Always do the token work so registered and unregistered emails take a similar path.
      const reset = (deps.createResetToken ?? createPasswordResetToken)();
      if (user) {
        await deps.store.createPasswordResetToken({
          userId: user.id,
          tokenHash: reset.tokenHash,
          expiresAt: new Date(current.getTime() + PASSWORD_RESET_TTL_SECONDS * 1000),
          createdAt: current,
        });
        const resetUrl = `${appBaseUrl}/reset-password?token=${encodeURIComponent(reset.token)}`;
        try {
          await deps.mailer.sendPasswordReset(user.email, resetUrl);
        } catch {
          await deps.store.deletePasswordResetTokenByHash(reset.tokenHash).catch(() => undefined);
        }
      }
      await waitForMinimumForgotDuration(startedAt);
      return { message: FORGOT_PASSWORD_MESSAGE };
    },

    async resetPassword(body) {
      const input = readResetPasswordBody(body);
      if (input.password !== input.confirmPassword) {
        throw new HttpError(400, "VALIDATION_ERROR", "Passwords don’t match.", {
          fields: ["confirmPassword"],
        });
      }
      const passwordHash = await hashPassword(input.password);
      const result = await deps.store.resetPassword({
        tokenHash: hashPasswordResetToken(input.token),
        passwordHash,
        now: now(),
      });
      if (result.status === "invalid") {
        throw invalidResetTokenError();
      }
      try {
        await deps.mailer.sendPasswordChanged(result.user.email);
      } catch {
        // The password is already changed; a failed confirmation email must not undo that.
      }
      return { message: RESET_PASSWORD_MESSAGE };
    },

    async validateResetToken(body) {
      const input = readResetTokenBody(body);
      const token = await deps.store.findPasswordResetTokenByHash(hashPasswordResetToken(input.token));
      if (!token || token.usedAt || token.expiresAt.getTime() <= now().getTime()) {
        throw invalidResetTokenError();
      }
      return { valid: true as const };
    },
  };
}

function invalidResetTokenError() {
  return new HttpError(
    400,
    "PASSWORD_RESET_TOKEN_INVALID",
    "This reset link is invalid or has expired. Request a new link.",
  );
}

function cooldownError(pending: PendingSignup, now: Date) {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil(((pending.cooldownUntil?.getTime() ?? now.getTime()) - now.getTime()) / 1000),
  );
  return new HttpError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Try again shortly.", {
    retryAfterSeconds,
  });
}
