import { validationError } from "../errors.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type SignUpInput = {
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
};

export function readSignUpBody(body: unknown): SignUpInput {
  const record = readObject(body);
  const username = readString(record.username)?.trim() ?? "";
  const email = readString(record.email)?.trim().toLowerCase() ?? "";
  const password = readString(record.password) ?? "";
  const confirmPassword = readString(record["confirmed password"]) ?? "";

  if (
    username.length < 1 ||
    username.length > 50 ||
    /\s/.test(username) ||
    email.length > 254 ||
    !EMAIL_PATTERN.test(email) ||
    password.length < 8 ||
    password.length > 72 ||
    password !== confirmPassword
  ) {
    throw validationError();
  }

  return { username, email, password, confirmPassword };
}

export function readVerifyBody(body: unknown) {
  const record = readObject(body);
  const verificationId = readString(record.verificationId)?.trim() ?? "";
  const code = readString(record.OTP)?.trim() ?? "";
  if (!verificationId || !code) throw validationError();
  return { verificationId, code };
}

export function readSignInBody(body: unknown) {
  const record = readObject(body);
  const username = readString(record.username)?.trim() ?? "";
  const password = readString(record.password) ?? "";
  if (!username || !password) throw validationError();
  return { username, password };
}

export function readForgotPasswordBody(body: unknown) {
  const record = readObject(body);
  const email = readString(record.email)?.trim().toLowerCase() ?? "";
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) throw validationError();
  return { email };
}

export function readResetTokenBody(body: unknown) {
  const record = readObject(body);
  const token = readString(record.token)?.trim() ?? "";
  if (!token || token.length > 512) throw validationError();
  return { token };
}

export function readResetPasswordBody(body: unknown) {
  const record = readObject(body);
  const token = readString(record.token)?.trim() ?? "";
  const password = readString(record.password) ?? "";
  const confirmPassword = readString(record.confirmPassword) ?? "";
  if (!token || token.length > 512 || password.length < 8 || password.length > 72) throw validationError();
  return { token, password, confirmPassword };
}

function readObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw validationError();
  return body as Record<string, unknown>;
}

function readString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}
