export type StoredUser = {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
};

export type PendingSignup = {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  otpDigest: string;
  expiresAt: Date;
  failedAttempts: number;
  cooldownUntil: Date | null;
};

export type NewPendingSignup = {
  username: string;
  email: string;
  passwordHash: string;
  otpDigest: string;
  expiresAt: Date;
};

export type SessionRecord = {
  tokenHash: string;
  userId: string;
  expiresAt: Date;
};

export type SessionUser = {
  id: string;
  username: string;
  email: string;
};

export type PasswordResetToken = {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

export type NewPasswordResetToken = {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
};

export type ResetPasswordResult = { status: "reset"; user: StoredUser } | { status: "invalid" };

export type CreateUserResult = "created" | "email_taken" | "username_taken" | "missing";

export interface AuthStore {
  findUserByEmail(email: string): Promise<StoredUser | null>;
  findUserByUsername(username: string): Promise<StoredUser | null>;
  insertPending(pending: NewPendingSignup): Promise<PendingSignup>;
  findPending(id: string): Promise<PendingSignup | null>;
  deletePending(id: string): Promise<void>;
  deleteExpiredPending(now: Date): Promise<void>;
  registerFailedAttempt(id: string, now: Date): Promise<PendingSignup | null>;
  clearExpiredCooldown(id: string): Promise<void>;
  createUserFromPending(pendingId: string): Promise<CreateUserResult>;
  createSession(session: SessionRecord): Promise<void>;
  findSessionUser(tokenHash: string, now: Date): Promise<SessionUser | null>;
  deleteSession(tokenHash: string): Promise<void>;
  createPasswordResetToken(token: NewPasswordResetToken): Promise<PasswordResetToken>;
  findPasswordResetTokenByHash(tokenHash: string): Promise<PasswordResetToken | null>;
  deletePasswordResetTokenByHash(tokenHash: string): Promise<void>;
  deleteExpiredPasswordResetTokens(now: Date): Promise<void>;
  resetPassword(input: { tokenHash: string; passwordHash: string; now: Date }): Promise<ResetPasswordResult>;
}
