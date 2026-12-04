import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { inspect } from "node:util";
import { PrismaClientKnownRequestError } from "@prisma/client-runtime-utils";
import { DriverAdapterError } from "@prisma/driver-adapter-utils";
import type { PrismaClient } from "../generated/prisma/client.js";
import { createApp, SESSION_COOKIE } from "../src/app.js";
import { createSessionToken } from "../src/auth/crypto.js";
import { createAuthService } from "../src/auth/service.js";
import { MemoryAuthStore } from "../src/db/memory.js";
import { HttpError } from "../src/errors.js";
import { logUnexpectedError, runBackgroundJob } from "../src/log.js";
import { RecordingMailer } from "../src/email/mailer.js";

const ORIGIN = "http://localhost:5173";

let tail = Promise.resolve();

function queuedTest(name: string, fn: () => Promise<void>) {
  test(name, () => {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  });
}

function prismaConnectionFailure(message = "connect ECONNREFUSED 127.0.0.1:3306") {
  const driver = new DriverAdapterError({
    kind: "mysql",
    code: 45028,
    message,
    state: "HY000",
    originalCode: "45028",
    originalMessage: message,
  });
  return new PrismaClientKnownRequestError(`Database error. Code: \`45028\`. Message: \`${message}\``, {
    code: "P2039",
    clientVersion: "7.10.1",
    meta: { driverAdapterError: driver },
  });
}

function failingPrisma(createError: () => unknown): PrismaClient {
  const reject = () => Promise.reject(createError());
  const model: unknown = new Proxy(
    {},
    {
      get() {
        return reject;
      },
    },
  );
  return new Proxy({} as PrismaClient, {
    get(_target, property) {
      if (property === "$transaction") {
        return async () => {
          throw createError();
        };
      }
      return model;
    },
  });
}

async function captureStderr(fn: () => Promise<void>) {
  const chunks: string[] = [];
  const original = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string | Uint8Array, encoding?: BufferEncoding | ((error?: Error) => void), callback?: (error?: Error) => void) => {
    chunks.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    return original(chunk, encoding as never, callback as never);
  }) as typeof process.stderr.write;
  try {
    await fn();
  } finally {
    process.stderr.write = original;
  }
  return chunks.join("");
}

function unexpectedEntries(output: string) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes('"event":"unexpected_error"'))
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

queuedTest("a Prisma connection failure logs the driver code and message once", async () => {
  const sample = prismaConnectionFailure();
  assert.match(inspect(sample), /cause:\s*\[Object\]/);

  const store = new MemoryAuthStore();
  store.users.push({
    id: "user-1",
    username: "courtklm",
    email: "kim@example.com",
    passwordHash: "not-a-real-hash",
  });
  const session = createSessionToken();
  await store.createSession({
    tokenHash: session.tokenHash,
    userId: "user-1",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  const app = createApp({
    auth: createAuthService({
      store,
      mailer: new RecordingMailer(),
      otpSecret: "test-otp-secret",
    }),
    store,
    prisma: failingPrisma(() => prismaConnectionFailure()),
    frontendOrigin: ORIGIN,
    secureCookie: false,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${address.port}`;
  const output = await captureStderr(async () => {
    try {
      const ignored = await fetch(`${base}/auth/signIn`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({ username: "courtklm", password: "pw-should-not-be-logged" }),
      });
      assert.equal(ignored.status, 401);

      const failed = await fetch(`${base}/games/all`, {
        headers: {
          Accept: "application/json",
          Origin: ORIGIN,
          Cookie: `${SESSION_COOKIE}=${session.token}`,
          "x-request-id": "req-prisma-conn-1",
          Authorization: "Bearer header-token-should-not-leak",
        },
      });
      assert.equal(failed.status, 500);
      assert.equal(failed.headers.get("x-request-id"), "req-prisma-conn-1");
      assert.deepEqual(await failed.json(), {
        code: "INTERNAL_SERVER_ERROR",
        message: "Something went wrong. Please try again",
      });

      const created = await fetch(`${base}/game/create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Origin: ORIGIN,
          Cookie: `${SESSION_COOKIE}=${session.token}`,
          "x-request-id": "req-prisma-conn-2",
        },
        body: JSON.stringify({
          gameTitle: "Saturday social",
          description: "body-secret-do-not-log",
          location: "Riverside",
          startTime: "2030-01-10T18:30:00.000Z",
          endTime: "2030-01-10T20:30:00.000Z",
          fees: "8.00",
          maxParticipants: 8,
          password: "body-password-do-not-log",
          token: "body-token-do-not-log",
        }),
      });
      assert.equal(created.status, 500);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  assert.doesNotMatch(output, /pw-should-not-be-logged/);
  assert.doesNotMatch(output, /body-secret-do-not-log/);
  assert.doesNotMatch(output, /body-password-do-not-log/);
  assert.doesNotMatch(output, /body-token-do-not-log/);
  assert.doesNotMatch(output, /header-token-should-not-leak/);
  assert.doesNotMatch(output, new RegExp(session.token));
  assert.doesNotMatch(output, /\[Object\]/);

  const entries = unexpectedEntries(output);
  assert.equal(entries.length, 2);
  const [listed, created] = entries;
  assert.equal(listed?.operation, "GET /games/all");
  assert.equal(listed?.method, "GET");
  assert.equal(listed?.route, "/games/all");
  assert.equal(listed?.status, 500);
  assert.equal(listed?.requestId, "req-prisma-conn-1");
  assert.equal(listed?.code, "INTERNAL_SERVER_ERROR");
  assert.equal(listed?.errorName, "PrismaClientKnownRequestError");
  assert.equal(listed?.errorCode, "P2039");
  assert.match(String(listed?.message), /45028/);
  assert.match(String(listed?.message), /ECONNREFUSED/);
  assert.match(String(listed?.stack), /at /);
  const cause = listed?.cause as Record<string, unknown>;
  assert.equal(cause.name, "DriverAdapterError");
  assert.equal(cause.kind, "mysql");
  assert.equal(cause.code, "45028");
  assert.equal(cause.state, "HY000");
  assert.equal(cause.originalCode, "45028");
  assert.equal(cause.originalMessage, "connect ECONNREFUSED 127.0.0.1:3306");
  assert.equal(typeof cause.message, "string");
  for (const value of Object.values(cause)) assert.equal(typeof value, "string");

  assert.equal(created?.operation, "POST /game/create");
  assert.equal(created?.method, "POST");
  assert.equal(created?.route, "/game/create");
  assert.equal(created?.requestId, "req-prisma-conn-2");
  assert.equal((created?.cause as { originalCode?: string }).originalCode, "45028");
});

queuedTest("expected business errors are not written to the unexpected log", async () => {
  const output = await captureStderr(async () => {
    logUnexpectedError({
      operation: "POST /game/:gameId/invitation",
      method: "POST",
      route: "/game/:gameId/invitation",
      status: 409,
      requestId: "req-full-game",
      error: new HttpError(409, "GAME_FULL", "This game is full. You can’t invite more players."),
    });
    logUnexpectedError({
      operation: "POST /game-invitation/:invitationId/response",
      method: "POST",
      route: "/game-invitation/:invitationId/response",
      status: 409,
      error: new HttpError(409, "INVITATION_ALREADY_RESPONDED", "You’ve already responded to this invitation."),
    });
    const invalidJson = new SyntaxError("Unexpected token");
    Object.assign(invalidJson, { status: 400 });
    logUnexpectedError({
      operation: "POST /auth/signIn",
      method: "POST",
      route: "/auth/signIn",
      status: 400,
      error: invalidJson,
    });
  });
  assert.deepEqual(unexpectedEntries(output), []);
});

queuedTest("the same failure is logged once as it passes through layers", async () => {
  const failure = prismaConnectionFailure();
  const output = await captureStderr(async () => {
    logUnexpectedError({ operation: "game.list", error: failure });
    logUnexpectedError({
      operation: "GET /games/all",
      method: "GET",
      route: "/games/all",
      status: 500,
      requestId: "req-layer",
      error: failure,
    });
    const wrapped = new Error("request failed", { cause: failure });
    logUnexpectedError({ operation: "outer", error: wrapped });
  });
  const entries = unexpectedEntries(output);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.operation, "game.list");
  assert.equal((entries[0]?.cause as { originalMessage?: string }).originalMessage, "connect ECONNREFUSED 127.0.0.1:3306");
});

queuedTest("background job failures use the job name and keep the driver cause", async () => {
  const failure = prismaConnectionFailure();
  const output = await captureStderr(async () => {
    await assert.rejects(() => runBackgroundJob("purge-expired-signups", async () => Promise.reject(failure)));
    logUnexpectedError({ operation: "purge-expired-signups", error: failure });
  });
  const entries = unexpectedEntries(output);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.operation, "purge-expired-signups");
  assert.equal(entries[0]?.method, undefined);
  assert.equal(entries[0]?.route, undefined);
  assert.equal(entries[0]?.requestId, undefined);
  assert.equal(entries[0]?.errorCode, "P2039");
  assert.equal((entries[0]?.cause as { originalCode?: string }).originalCode, "45028");
});

queuedTest("credentials, tokens, cookies, connection strings, and raw SQL are redacted", async () => {
  const secret = [
    "connect failed mysql://rally:s3cret-db-pass@127.0.0.1:3306/play_mate",
    "Bearer header-token-should-not-leak",
    "password=hunter2secret",
    "?token=query-token-value",
    "SELECT email, password_hash FROM users WHERE id = 1",
    "Cookie: playmate.sid=session-token-should-not-leak",
  ].join("\n");
  const failure = prismaConnectionFailure(secret);
  const output = await captureStderr(async () => {
    logUnexpectedError({ operation: "db.connect", error: failure });
  });
  const entries = unexpectedEntries(output);
  assert.equal(entries.length, 1);
  const line = JSON.stringify(entries[0]);
  assert.doesNotMatch(line, /s3cret-db-pass/);
  assert.doesNotMatch(line, /header-token-should-not-leak/);
  assert.doesNotMatch(line, /session-token-should-not-leak/);
  assert.doesNotMatch(line, /hunter2secret/);
  assert.doesNotMatch(line, /query-token-value/);
  assert.doesNotMatch(line, /SELECT email/);
  assert.doesNotMatch(line, /password_hash/);
  assert.match(line, /\[redacted connection string\]/);
  assert.match(line, /\[redacted sql\]/);
  assert.equal((entries[0]?.cause as { originalCode?: string }).originalCode, "45028");
  assert.equal(entries[0]?.errorCode, "P2039");
});
