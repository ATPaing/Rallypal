import { randomUUID } from "node:crypto";
import { OTP_COOLDOWN_SECONDS, OTP_MAX_ATTEMPTS } from "../auth/crypto.js";
import type {
  AuthStore,
  NewPasswordResetToken,
  NewPendingSignup,
  PasswordResetToken,
  PendingSignup,
  ResetPasswordResult,
  SessionRecord,
  SessionUser,
  StoredUser,
} from "./types.js";

export class MemoryAuthStore implements AuthStore {
  readonly users: StoredUser[] = [];
  readonly pending = new Map<string, PendingSignup>();
  readonly sessions = new Map<string, SessionRecord>();
  readonly passwordResetTokens = new Map<string, PasswordResetToken>();
  failCreate = false;

  async findUserByEmail(email: string) {
    return this.users.find((user) => user.email === email) ?? null;
  }

  async findUserByUsername(username: string) {
    return this.users.find((user) => user.username === username) ?? null;
  }

  async insertPending(pending: NewPendingSignup) {
    const row: PendingSignup = {
      id: randomUUID(),
      ...pending,
      failedAttempts: 0,
      cooldownUntil: null,
    };
    this.pending.set(row.id, row);
    return { ...row };
  }

  async findPending(id: string) {
    const row = this.pending.get(id);
    return row ? { ...row } : null;
  }

  async deletePending(id: string) {
    this.pending.delete(id);
  }

  async deleteExpiredPending(now: Date) {
    for (const [id, row] of this.pending) {
      if (row.expiresAt.getTime() <= now.getTime()) this.pending.delete(id);
    }
  }

  async registerFailedAttempt(id: string, now: Date) {
    const row = this.pending.get(id);
    if (!row) return null;
    row.failedAttempts += 1;
    if (row.failedAttempts >= OTP_MAX_ATTEMPTS) {
      row.cooldownUntil = new Date(now.getTime() + OTP_COOLDOWN_SECONDS * 1000);
    }
    return { ...row };
  }

  async clearExpiredCooldown(id: string) {
    const row = this.pending.get(id);
    if (!row) return;
    row.failedAttempts = 0;
    row.cooldownUntil = null;
  }

  async createUserFromPending(pendingId: string) {
    if (this.failCreate) {
      throw new Error("database write failed");
    }
    const pending = this.pending.get(pendingId);
    if (!pending) return "missing";
    if (this.users.some((user) => user.email === pending.email)) return "email_taken";
    if (this.users.some((user) => user.username === pending.username)) return "username_taken";
    this.users.push({
      id: randomUUID(),
      username: pending.username,
      email: pending.email,
      passwordHash: pending.passwordHash,
    });
    this.pending.delete(pendingId);
    return "created";
  }

  async createSession(session: SessionRecord) {
    this.sessions.set(session.tokenHash, { ...session });
  }

  async deleteSession(tokenHash: string) {
    this.sessions.delete(tokenHash);
  }

  async findSessionUser(tokenHash: string, now: Date): Promise<SessionUser | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || session.expiresAt.getTime() <= now.getTime()) return null;
    const user = this.users.find((candidate) => candidate.id === session.userId);
    if (!user) return null;
    return { id: user.id, username: user.username, email: user.email };
  }

  async createPasswordResetToken(data: NewPasswordResetToken): Promise<PasswordResetToken> {
    for (const [id, token] of this.passwordResetTokens) {
      if (token.userId === data.userId) this.passwordResetTokens.delete(id);
    }
    const token: PasswordResetToken = { id: randomUUID(), ...data, usedAt: null };
    this.passwordResetTokens.set(token.id, token);
    return { ...token };
  }

  async findPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetToken | null> {
    const token = [...this.passwordResetTokens.values()].find((candidate) => candidate.tokenHash === tokenHash);
    return token ? { ...token } : null;
  }

  async deletePasswordResetTokenByHash(tokenHash: string): Promise<void> {
    for (const [id, token] of this.passwordResetTokens) {
      if (token.tokenHash === tokenHash) this.passwordResetTokens.delete(id);
    }
  }

  async deleteExpiredPasswordResetTokens(now: Date): Promise<void> {
    for (const [id, token] of this.passwordResetTokens) {
      if (token.expiresAt.getTime() <= now.getTime()) this.passwordResetTokens.delete(id);
    }
  }

  async resetPassword(input: { tokenHash: string; passwordHash: string; now: Date }): Promise<ResetPasswordResult> {
    const token = [...this.passwordResetTokens.values()].find((candidate) => candidate.tokenHash === input.tokenHash);
    if (!token || token.usedAt || token.expiresAt.getTime() <= input.now.getTime()) return { status: "invalid" };
    const user = this.users.find((candidate) => candidate.id === token.userId);
    if (!user) return { status: "invalid" };
    user.passwordHash = input.passwordHash;
    token.usedAt = input.now;
    for (const [id, candidate] of this.passwordResetTokens) {
      if (candidate.userId === user.id && candidate.id !== token.id) this.passwordResetTokens.delete(id);
    }
    for (const [hash, session] of this.sessions) {
      if (session.userId === user.id) this.sessions.delete(hash);
    }
    return { status: "reset", user: { ...user } };
  }

  expirePending(id: string, at: Date) {
    const row = this.pending.get(id);
    if (row) row.expiresAt = at;
  }
}
