import { OTP_COOLDOWN_SECONDS, OTP_MAX_ATTEMPTS } from "../auth/crypto.js";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import type {
  AuthStore,
  CreateUserResult,
  NewPasswordResetToken,
  NewPendingSignup,
  PasswordResetToken,
  PendingSignup,
  ResetPasswordResult,
  SessionRecord,
  SessionUser,
  StoredUser,
} from "./types.js";

type PendingRow = {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  otpDigest: string;
  expiresAt: Date;
  failedAttempts: number;
  cooldownUntil: Date | null;
};

export class PrismaAuthStore implements AuthStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string) {
    return this.toUser(await this.prisma.user.findUnique({ where: { email } }));
  }

  async findUserByUsername(username: string) {
    return this.toUser(await this.prisma.user.findUnique({ where: { username } }));
  }

  async insertPending(pending: NewPendingSignup) {
    const row = await this.prisma.pendingSignup.create({ data: pending });
    return toPending(row);
  }

  async findPending(id: string) {
    const row = await this.prisma.pendingSignup.findUnique({ where: { id } });
    return row ? toPending(row) : null;
  }

  async deletePending(id: string) {
    await this.prisma.pendingSignup.delete({ where: { id } }).catch((error: unknown) => {
      if (!isNotFound(error)) throw error;
    });
  }

  async deleteExpiredPending(now: Date) {
    await this.prisma.pendingSignup.deleteMany({
      where: { expiresAt: { lte: now } },
    });
  }

  async registerFailedAttempt(id: string, now: Date) {
    const current = await this.prisma.pendingSignup.findUnique({ where: { id } });
    if (!current) return null;
    const failedAttempts = current.failedAttempts + 1;
    const cooldownUntil =
      failedAttempts >= OTP_MAX_ATTEMPTS
        ? new Date(now.getTime() + OTP_COOLDOWN_SECONDS * 1000)
        : current.cooldownUntil;
    const updated = await this.prisma.pendingSignup.update({
      where: { id },
      data: { failedAttempts, cooldownUntil },
    });
    return toPending(updated);
  }

  async clearExpiredCooldown(id: string) {
    await this.prisma.pendingSignup
      .update({ where: { id }, data: { failedAttempts: 0, cooldownUntil: null } })
      .catch((error: unknown) => {
        if (!isNotFound(error)) throw error;
      });
  }

  async createUserFromPending(pendingId: string): Promise<CreateUserResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const pending = await tx.pendingSignup.findUnique({ where: { id: pendingId } });
        if (!pending) return "missing";
        const emailOwner = await tx.user.findUnique({ where: { email: pending.email } });
        if (emailOwner) return "email_taken";
        const usernameOwner = await tx.user.findUnique({ where: { username: pending.username } });
        if (usernameOwner) return "username_taken";
        await tx.user.create({
          data: {
            username: pending.username,
            email: pending.email,
            passwordHash: pending.passwordHash,
          },
        });
        await tx.pendingSignup.delete({ where: { id: pending.id } });
        return "created";
      });
    } catch (error) {
      if (uniqueTarget(error)?.includes("email")) return "email_taken";
      if (uniqueTarget(error)?.includes("username")) return "username_taken";
      throw error;
    }
  }

  async createSession(session: SessionRecord) {
    await this.prisma.session.create({ data: session });
  }

  async deleteSession(tokenHash: string) {
    await this.prisma.session.deleteMany({ where: { tokenHash } });
  }

  async findSessionUser(tokenHash: string, now: Date): Promise<SessionUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
    if (!session || session.expiresAt.getTime() <= now.getTime()) return null;
    return { id: session.user.id, username: session.user.username, email: session.user.email };
  }

  async createPasswordResetToken(data: NewPasswordResetToken): Promise<PasswordResetToken> {
    return await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.deleteMany({ where: { userId: data.userId } });
      const row = await tx.passwordResetToken.create({ data });
      return { ...row };
    });
  }

  async findPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetToken | null> {
    const row = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    return row ? { ...row } : null;
  }

  async deletePasswordResetTokenByHash(tokenHash: string): Promise<void> {
    await this.prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
  }

  async deleteExpiredPasswordResetTokens(now: Date): Promise<void> {
    await this.prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lte: now } } });
  }

  async resetPassword(input: { tokenHash: string; passwordHash: string; now: Date }): Promise<ResetPasswordResult> {
    return await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { tokenHash: input.tokenHash, usedAt: null, expiresAt: { gt: input.now } },
        data: { usedAt: input.now },
      });
      if (consumed.count === 0) return { status: "invalid" as const };
      const reset = await tx.passwordResetToken.findUnique({
        where: { tokenHash: input.tokenHash },
        include: { user: true },
      });
      if (!reset) return { status: "invalid" as const };
      await tx.user.update({ where: { id: reset.userId }, data: { passwordHash: input.passwordHash } });
      await tx.passwordResetToken.deleteMany({
        where: { userId: reset.userId, id: { not: reset.id } },
      });
      await tx.session.deleteMany({ where: { userId: reset.userId } });
      return { status: "reset" as const, user: { id: reset.user.id, username: reset.user.username, email: reset.user.email, passwordHash: input.passwordHash } };
    });
  }

  private toUser(user: { id: string; username: string; email: string; passwordHash: string } | null): StoredUser | null {
    if (!user) return null;
    return {
      id: user.id,
      username: user.username,
      email: user.email,
      passwordHash: user.passwordHash,
    };
  }
}

function toPending(row: PendingRow): PendingSignup {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    passwordHash: row.passwordHash,
    otpDigest: row.otpDigest,
    expiresAt: row.expiresAt,
    failedAttempts: row.failedAttempts,
    cooldownUntil: row.cooldownUntil,
  };
}

function isNotFound(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

function uniqueTarget(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.map((part) => String(part).toLowerCase()).join(" ");
  return String(target ?? "").toLowerCase();
}
