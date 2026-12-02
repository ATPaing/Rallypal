export type ApiErrorBody = {
  code: string;
  message: string;
  fields?: string[];
  requestId?: string;
  invitationId?: string;
  retryAfterSeconds?: number;
};

export type SignUpSuccess = {
  verificationId: string;
  expiresInSeconds: number;
};

export type VerifySuccess = {
  message: "Account created";
};

export type SignInSuccess = {
  message: "authorization_success";
};

export type SessionUser = {
  id: string;
  username: string;
  email: string;
};

export class AuthApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fields?: string[];
  readonly requestId?: string;

  constructor(status: number, message: string, extras?: Partial<ApiErrorBody>) {
    super(message);
    this.name = "AuthApiError";
    this.status = status;
    this.code = extras?.code;
    this.fields = extras?.fields;
    this.requestId = extras?.requestId;
  }
}

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export async function apiRequest(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      credentials: "include",
    });
  } catch {
    throw new AuthApiError(0, "Could not reach the server. Please try again");
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = readError(data);
    throw new AuthApiError(response.status, error?.message ?? "Something went wrong. Please try again", error ?? undefined);
  }
  return data;
}

function readError(data: unknown): ApiErrorBody | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (typeof record.message !== "string") return null;
  return {
    code: typeof record.code === "string" ? record.code : "",
    message: record.message,
    fields: Array.isArray(record.fields) ? record.fields.map(String) : undefined,
    requestId: typeof record.requestId === "string" ? record.requestId : undefined,
    invitationId: typeof record.invitationId === "string" ? record.invitationId : undefined,
    retryAfterSeconds: typeof record.retryAfterSeconds === "number" ? record.retryAfterSeconds : undefined,
  };
}

function readRecord(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object") {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return data as Record<string, unknown>;
}

export async function signUp(input: {
  username: string;
  email: string;
  password: string;
  confirmedPassword: string;
}): Promise<SignUpSuccess> {
  const data = readRecord(
    await apiRequest("/auth/signUp", {
      method: "POST",
      body: JSON.stringify({
        username: input.username,
        password: input.password,
        "confirmed password": input.confirmedPassword,
        email: input.email,
      }),
    }),
  );

  const verificationId = data.verificationId;
  const expiresInSeconds = Number(data.expiresInSeconds);
  if (typeof verificationId !== "string" || !verificationId || !Number.isFinite(expiresInSeconds)) {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { verificationId, expiresInSeconds };
}

export async function verifyAccount(input: {
  verificationId: string;
  otp: string;
}): Promise<VerifySuccess> {
  const data = readRecord(
    await apiRequest("/auth/verify", {
      method: "POST",
      body: JSON.stringify({
        verificationId: input.verificationId,
        OTP: input.otp,
      }),
    }),
  );
  if (data.message !== "Account created") {
    throw new AuthApiError(201, "Unexpected response from the server");
  }
  return { message: "Account created" };
}

export async function signIn(input: {
  username: string;
  password: string;
}): Promise<SignInSuccess> {
  const data = readRecord(
    await apiRequest("/auth/signIn", {
      method: "POST",
      body: JSON.stringify({
        username: input.username,
        password: input.password,
      }),
    }),
  );
  if (data.message !== "authorization_success") {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { message: "authorization_success" };
}

export type MessageSuccess = {
  message: string;
};

export async function forgotPassword(email: string): Promise<MessageSuccess> {
  const data = readRecord(
    await apiRequest("/auth/forgotPassword", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  );
  if (typeof data.message !== "string" || !data.message) {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { message: data.message };
}

export async function resetPassword(input: {
  token: string;
  password: string;
  confirmPassword: string;
}): Promise<MessageSuccess> {
  const data = readRecord(
    await apiRequest("/auth/resetPassword", {
      method: "POST",
      body: JSON.stringify({
        token: input.token,
        password: input.password,
        confirmPassword: input.confirmPassword,
      }),
    }),
  );
  if (typeof data.message !== "string" || !data.message) {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { message: data.message };
}

export async function validateResetToken(token: string): Promise<{ valid: true }> {
  const data = readRecord(
    await apiRequest("/auth/validateResetToken", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  );
  if (data.valid !== true) {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { valid: true };
}

export async function fetchSession(): Promise<SessionUser> {
  const data = readRecord(await apiRequest("/auth/session"));
  if (typeof data.id !== "string" || typeof data.username !== "string" || typeof data.email !== "string") {
    throw new AuthApiError(200, "Unexpected response from the server");
  }
  return { id: data.id, username: data.username, email: data.email };
}

export async function signOut(): Promise<void> {
  await apiRequest("/auth/signOut", { method: "POST", body: "{}" });
}
