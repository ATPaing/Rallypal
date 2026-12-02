import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { createApp, SESSION_COOKIE } from "../src/app.js";
import { hashSessionToken } from "../src/auth/crypto.js";
import { createAuthService } from "../src/auth/service.js";
import { MemoryAuthStore } from "../src/db/memory.js";
import { BrevoMailer, RecordingMailer } from "../src/email/mailer.js";

const ORIGIN = "http://localhost:5173";
const OTP_SECRET = "test-otp-secret";

async function start(options?: {
  code?: string;
  mailer?: RecordingMailer;
  store?: MemoryAuthStore;
  now?: () => Date;
}) {
  const store = options?.store ?? new MemoryAuthStore();
  const mailer = options?.mailer ?? new RecordingMailer();
  const app = createApp({
    auth: createAuthService({
      store,
      mailer,
      otpSecret: OTP_SECRET,
      now: options?.now,
      createCode: options?.code ? () => options.code! : undefined,
    }),
    store,
    frontendOrigin: ORIGIN,
    secureCookie: false,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  return {
    store,
    mailer,
    base: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}

async function post(base: string, path: string, body: unknown, cookie?: string) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

const signupBody = {
  username: "courtklm",
  email: "kim@example.com",
  password: "password1",
  "confirmed password": "password1",
};

test("sign up validates fields and rejects camelCase confirmPassword", async () => {
  const api = await start();
  try {
    const invalid = await post(api.base, "/auth/signUp", {
      ...signupBody,
      password: "short",
      "confirmed password": "short",
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { code: "VALIDATION_ERROR", message: "Invalid data" });

    const oldKey = await post(api.base, "/auth/signUp", {
      username: "courtklm",
      email: "kim@example.com",
      password: "password1",
      confirmPassword: "password1",
    });
    assert.equal(oldKey.status, 400);
    assert.equal(api.mailer.sent.length, 0);
  } finally {
    await api.close();
  }
});

test("sign up stores a pending account and returns expiresInSeconds as a string", async () => {
  const api = await start({ code: "012345" });
  try {
    const response = await post(api.base, "/auth/signUp", { ...signupBody, email: "Kim@Example.com" });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { verificationId: string; expiresInSeconds: string };
    assert.equal(typeof body.verificationId, "string");
    assert.equal(body.expiresInSeconds, "900");
    assert.deepEqual(api.mailer.sent[0], { to: "kim@example.com", code: "012345" });
  } finally {
    await api.close();
  }
});

test("a rejected Brevo send stays retryable and does not create a user", async () => {
  const mailer = new RecordingMailer();
  mailer.fail = true;
  const api = await start({ mailer });
  try {
    const failed = await post(api.base, "/auth/signUp", signupBody);
    assert.equal(failed.status, 502);
    mailer.fail = false;
    assert.equal((await post(api.base, "/auth/signUp", signupBody)).status, 200);
  } finally {
    await api.close();
  }
});

test("verify accepts OTP with leading zeros, then sign-in sets an HttpOnly session cookie", async () => {
  const api = await start({ code: "012345" });
  try {
    const signedUp = await post(api.base, "/auth/signUp", signupBody);
    const { verificationId } = (await signedUp.json()) as { verificationId: string };

    const wrong = await post(api.base, "/auth/verify", { verificationId, OTP: "000000" });
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.json()).code, "INVALID_VERIFICATION_CODE");

    const oldField = await post(api.base, "/auth/verify", { verificationId, code: "012345" });
    assert.equal(oldField.status, 400);

    const created = await post(api.base, "/auth/verify", { verificationId, OTP: "012345" });
    assert.equal(created.status, 201);
    assert.deepEqual(await created.json(), { message: "Account created" });

    const badPassword = await post(api.base, "/auth/signIn", { username: "courtklm", password: "wrong-password" });
    assert.equal(badPassword.status, 401);
    assert.deepEqual(await badPassword.json(), {
      code: "INVALID_CREDENTIALS",
      message: "Incorrect username or password",
    });

    const signedIn = await post(api.base, "/auth/signIn", { username: "courtklm", password: "password1" });
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(cookie);
    const token = cookie.slice(`${SESSION_COOKIE}=`.length).split(";")[0];
    assert.equal(api.store.sessions.has(hashSessionToken(token)), true);

    const session = await fetch(`${api.base}/auth/session`, { headers: { Cookie: `${SESSION_COOKIE}=${token}` } });
    assert.equal(session.status, 200);
    const sessionBody = (await session.json()) as { id: string; username: string; email: string };
    assert.equal(sessionBody.username, "courtklm");
    assert.equal(sessionBody.email, "kim@example.com");
    assert.equal(typeof sessionBody.id, "string");
  } finally {
    await api.close();
  }
});

test("an expired code deletes the pending row", async () => {
  const api = await start({ code: "654321" });
  try {
    const signedUp = await post(api.base, "/auth/signUp", signupBody);
    const { verificationId } = (await signedUp.json()) as { verificationId: string };
    api.store.expirePending(verificationId, new Date(Date.now() - 1000));
    const expired = await post(api.base, "/auth/verify", { verificationId, OTP: "654321" });
    assert.equal(expired.status, 400);
    assert.equal((await expired.json()).code, "VERIFICATION_CODE_EXPIRED");
    assert.equal(api.store.pending.has(verificationId), false);
  } finally {
    await api.close();
  }
});

test("a new signup deletes expired codes and keeps codes that are still valid", async () => {
  let now = new Date("2026-01-01T00:00:00.000Z");
  const api = await start({ code: "333333", now: () => now });
  try {
    const older = await post(api.base, "/auth/signUp", signupBody);
    const olderId = ((await older.json()) as { verificationId: string }).verificationId;
    now = new Date(now.getTime() + 10 * 60 * 1000);
    const current = await post(api.base, "/auth/signUp", {
      ...signupBody,
      username: "othername",
      email: "other@example.com",
    });
    const currentId = ((await current.json()) as { verificationId: string }).verificationId;
    now = new Date(now.getTime() + 6 * 60 * 1000);
    const fresh = await post(api.base, "/auth/signUp", {
      ...signupBody,
      username: "freshname",
      email: "fresh@example.com",
    });
    const freshId = ((await fresh.json()) as { verificationId: string }).verificationId;
    assert.equal(api.store.pending.has(olderId), false);
    assert.equal(api.store.pending.has(currentId), true);
    assert.equal(api.store.pending.has(freshId), true);
  } finally {
    await api.close();
  }
});

test("five wrong codes start a one-minute cooldown", async () => {
  let now = new Date("2026-01-01T00:00:00.000Z");
  const api = await start({ code: "111111", now: () => now });
  try {
    const signedUp = await post(api.base, "/auth/signUp", signupBody);
    const { verificationId } = (await signedUp.json()) as { verificationId: string };
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      assert.equal((await post(api.base, "/auth/verify", { verificationId, OTP: "000000" })).status, 400);
    }
    const locked = await post(api.base, "/auth/verify", { verificationId, OTP: "000000" });
    assert.equal(locked.status, 429);
    now = new Date(now.getTime() + 61_000);
    assert.equal((await post(api.base, "/auth/verify", { verificationId, OTP: "111111" })).status, 201);
  } finally {
    await api.close();
  }
});

test("registered email and username conflicts return 409", async () => {
  const api = await start({ code: "222222" });
  try {
    const first = await post(api.base, "/auth/signUp", signupBody);
    const second = await post(api.base, "/auth/signUp", { ...signupBody, username: "othername" });
    const sameName = await post(api.base, "/auth/signUp", { ...signupBody, email: "other@example.com" });
    const firstId = ((await first.json()) as { verificationId: string }).verificationId;
    const secondId = ((await second.json()) as { verificationId: string }).verificationId;
    const sameNameId = ((await sameName.json()) as { verificationId: string }).verificationId;
    assert.equal((await post(api.base, "/auth/verify", { verificationId: firstId, OTP: "222222" })).status, 201);
    assert.equal((await post(api.base, "/auth/verify", { verificationId: secondId, OTP: "222222" })).status, 409);
    assert.equal((await post(api.base, "/auth/verify", { verificationId: sameNameId, OTP: "222222" })).status, 409);
  } finally {
    await api.close();
  }
});

test("the Brevo client posts html and text content", async () => {
  const calls: { body: string }[] = [];
  const mailer = new BrevoMailer("test-key", "hello@Rally Pal.test", "Rally Pal", async (_url, init) => {
    calls.push({ body: String(init?.body) });
    return new Response("{}", { status: 201 });
  });
  await mailer.sendOtp("kim@example.com", "012345");
  const payload = JSON.parse(calls[0]?.body ?? "{}") as { textContent: string; htmlContent: string };
  assert.match(payload.textContent, /012345/);
  assert.match(payload.htmlContent, /#d5d184/);
});

const FORGOT_MESSAGE = "If there’s a Rally Pal account with that email, we’ll send you a password reset link.";

async function registerVerifiedUser(api: Awaited<ReturnType<typeof start>>) {
  const signedUp = await post(api.base, "/auth/signUp", signupBody);
  assert.equal(signedUp.status, 200);
  const { verificationId } = (await signedUp.json()) as { verificationId: string };
  const code = api.mailer.sent.at(-1)?.code ?? "";
  const created = await post(api.base, "/auth/verify", { verificationId, OTP: code });
  assert.equal(created.status, 201);
}

function tokenFromResetUrl(resetUrl: string) {
  const token = new URL(resetUrl).searchParams.get("token");
  assert.ok(token);
  return token;
}

test("forgot password answers the same for registered and unknown emails and stores only a token hash", async () => {
  const api = await start({ code: "012345" });
  try {
    await registerVerifiedUser(api);
    const registered = await post(api.base, "/auth/forgotPassword", { email: "Kim@Example.com" });
    const unknown = await post(api.base, "/auth/forgotPassword", { email: "nobody@example.com" });
    assert.equal(registered.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(await registered.json(), { message: FORGOT_MESSAGE });
    assert.deepEqual(await unknown.json(), { message: FORGOT_MESSAGE });

    assert.equal(api.mailer.passwordResetSent.length, 1);
    assert.equal(api.mailer.passwordResetSent[0]?.to, "kim@example.com");
    const token = tokenFromResetUrl(api.mailer.passwordResetSent[0]?.resetUrl ?? "");
    const stored = [...api.store.passwordResetTokens.values()];
    assert.equal(stored.length, 1);
    assert.equal(stored[0]?.tokenHash, hashSessionToken(token));
    assert.equal(JSON.stringify(stored).includes(token), false);
    const lifetimeMs = (stored[0]?.expiresAt.getTime() ?? 0) - (stored[0]?.createdAt.getTime() ?? 0);
    assert.equal(lifetimeMs, 15 * 60 * 1000);
  } finally {
    await api.close();
  }
});

test("reset password updates the password, revokes sessions and other tokens, and confirms by email", async () => {
  const api = await start({ code: "012345" });
  try {
    await registerVerifiedUser(api);
    const signedIn = await post(api.base, "/auth/signIn", { username: "courtklm", password: "password1" });
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE}=`)) ?? "";
    const sessionCookie = cookie.split(";")[0];

    assert.equal((await post(api.base, "/auth/forgotPassword", { email: "kim@example.com" })).status, 200);
    const token = tokenFromResetUrl(api.mailer.passwordResetSent[0]?.resetUrl ?? "");
    const user = api.store.users[0];
    assert.ok(user);
    api.store.passwordResetTokens.set("other-token-row", {
      id: "other-token-row",
      userId: user.id,
      tokenHash: hashSessionToken("other-token"),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      usedAt: null,
      createdAt: new Date(),
    });

    const mismatch = await post(api.base, "/auth/resetPassword", {
      token,
      password: "newpassword1",
      confirmPassword: "different1",
    });
    assert.equal(mismatch.status, 400);
    assert.equal((await mismatch.json()).code, "VALIDATION_ERROR");

    const reset = await post(api.base, "/auth/resetPassword", {
      token,
      password: "newpassword1",
      confirmPassword: "newpassword1",
    });
    assert.equal(reset.status, 200);
    assert.deepEqual(await reset.json(), { message: "Password updated. Sign in with your new password." });
    assert.deepEqual(api.mailer.passwordChangedSent, [{ to: "kim@example.com" }]);

    const oldSession = await fetch(`${api.base}/auth/session`, { headers: { Cookie: sessionCookie } });
    assert.equal(oldSession.status, 401);
    assert.equal((await post(api.base, "/auth/signIn", { username: "courtklm", password: "password1" })).status, 401);
    assert.equal(
      (await post(api.base, "/auth/signIn", { username: "courtklm", password: "newpassword1" })).status,
      200,
    );

    const reused = await post(api.base, "/auth/resetPassword", {
      token,
      password: "anotherpass1",
      confirmPassword: "anotherpass1",
    });
    assert.equal(reused.status, 400);
    assert.equal((await reused.json()).code, "PASSWORD_RESET_TOKEN_INVALID");

    const otherToken = await post(api.base, "/auth/resetPassword", {
      token: "other-token",
      password: "anotherpass1",
      confirmPassword: "anotherpass1",
    });
    assert.equal(otherToken.status, 400);
    assert.equal((await otherToken.json()).code, "PASSWORD_RESET_TOKEN_INVALID");
  } finally {
    await api.close();
  }
});

test("a reset link validates until the password is reset, then it is expired", async () => {
  const api = await start({ code: "012345" });
  try {
    await registerVerifiedUser(api);
    assert.equal((await post(api.base, "/auth/forgotPassword", { email: "kim@example.com" })).status, 200);
    const token = tokenFromResetUrl(api.mailer.passwordResetSent[0]?.resetUrl ?? "");

    const before = await post(api.base, "/auth/validateResetToken", { token });
    assert.equal(before.status, 200);
    assert.deepEqual(await before.json(), { valid: true });
    // Checking the link must not consume it.
    const stillBefore = await post(api.base, "/auth/validateResetToken", { token });
    assert.equal(stillBefore.status, 200);

    const reset = await post(api.base, "/auth/resetPassword", {
      token,
      password: "newpassword1",
      confirmPassword: "newpassword1",
    });
    assert.equal(reset.status, 200);

    const after = await post(api.base, "/auth/validateResetToken", { token });
    assert.equal(after.status, 400);
    assert.equal((await after.json()).code, "PASSWORD_RESET_TOKEN_INVALID");

    const tampered = await post(api.base, "/auth/validateResetToken", { token: "not-a-real-token" });
    assert.equal(tampered.status, 400);
    assert.equal((await tampered.json()).code, "PASSWORD_RESET_TOKEN_INVALID");
  } finally {
    await api.close();
  }
});

test("an expired reset link is rejected", async () => {
  let now = new Date("2026-01-01T00:00:00.000Z");
  const api = await start({ code: "012345", now: () => now });
  try {
    await registerVerifiedUser(api);
    assert.equal((await post(api.base, "/auth/forgotPassword", { email: "kim@example.com" })).status, 200);
    const token = tokenFromResetUrl(api.mailer.passwordResetSent[0]?.resetUrl ?? "");
    now = new Date(now.getTime() + 16 * 60 * 1000);
    const reset = await post(api.base, "/auth/resetPassword", {
      token,
      password: "newpassword1",
      confirmPassword: "newpassword1",
    });
    assert.equal(reset.status, 400);
    assert.equal((await reset.json()).code, "PASSWORD_RESET_TOKEN_INVALID");
  } finally {
    await api.close();
  }
});

test("forgot password is rate limited per email", async () => {
  const api = await start();
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      assert.equal((await post(api.base, "/auth/forgotPassword", { email: "nobody@example.com" })).status, 200);
    }
    const limited = await post(api.base, "/auth/forgotPassword", { email: "nobody@example.com" });
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).code, "TOO_MANY_ATTEMPTS");
  } finally {
    await api.close();
  }
});

test("the Brevo client sends the reset link and the password-changed confirmation", async () => {
  const calls: { body: string }[] = [];
  const mailer = new BrevoMailer("test-key", "hello@Rally Pal.test", "Rally Pal", async (_url, init) => {
    calls.push({ body: String(init?.body) });
    return new Response("{}", { status: 201 });
  });
  await mailer.sendPasswordReset("kim@example.com", "http://localhost:5173/reset-password?token=abc123");
  const resetPayload = JSON.parse(calls[0]?.body ?? "{}") as {
    subject: string;
    textContent: string;
    htmlContent: string;
  };
  assert.equal(resetPayload.subject, "Reset your Rally Pal password");
  assert.match(resetPayload.textContent, /reset-password\?token=abc123/);
  assert.match(resetPayload.htmlContent, /Reset password/);

  await mailer.sendPasswordChanged("kim@example.com");
  const changedPayload = JSON.parse(calls[1]?.body ?? "{}") as { subject: string; textContent: string };
  assert.equal(changedPayload.subject, "Your Rally Pal password was changed");
  assert.match(changedPayload.textContent, /password was changed/);
});
