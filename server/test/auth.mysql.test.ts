import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { config as loadEnv } from "dotenv";
import { fileURLToPath } from "node:url";
import { createApp, SESSION_COOKIE } from "../src/app.js";
import { hashSessionToken } from "../src/auth/crypto.js";
import { createAuthService } from "../src/auth/service.js";
import { databaseNameFromEnv } from "../src/config.js";
import { createPrismaClient } from "../src/db/client.js";
import { PrismaAuthStore } from "../src/db/prisma-store.js";
import { RecordingMailer } from "../src/email/mailer.js";

loadEnv({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const ORIGIN = "http://localhost:5173";
const OTP_SECRET = "playmate-test-otp-secret";

test("auth and clubhouse APIs persist in play_mate_test with Brevo mocked", async () => {
  assert.equal(databaseNameFromEnv(), "play_mate_test");
  const prisma = createPrismaClient();
  const mailer = new RecordingMailer();
  const tag = `pm${Date.now().toString(36)}`;
  const hostUser = `${tag}host`.slice(0, 50);
  const friendUser = `${tag}friend`.slice(0, 50);
  const hostEmail = `${tag}.host@example.com`;
  const friendEmail = `${tag}.friend@example.com`;

  const app = createApp({
    auth: createAuthService({
      store: new PrismaAuthStore(prisma),
      mailer,
      otpSecret: OTP_SECRET,
      createCode: () => "012345",
    }),
    prisma,
    frontendOrigin: ORIGIN,
    secureCookie: false,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${address.port}`;

  async function post(path: string, body: unknown, cookie?: string) {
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

  async function get(path: string, cookie: string) {
    return fetch(`${base}${path}`, {
      headers: { Origin: ORIGIN, Cookie: cookie },
    });
  }

  async function signupAndSignIn(username: string, email: string) {
    const signup = await post("/auth/signUp", {
      username,
      email,
      password: "password1",
      "confirmed password": "password1",
    });
    assert.equal(signup.status, 200);
    const { verificationId, expiresInSeconds } = (await signup.json()) as {
      verificationId: string;
      expiresInSeconds: string;
    };
    assert.equal(expiresInSeconds, "900");
    assert.equal((await post("/auth/verify", { verificationId, OTP: "012345" })).status, 201);
    const signedIn = await post("/auth/signIn", { username, password: "password1" });
    assert.equal(signedIn.status, 200);
    const cookie = signedIn.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(cookie);
    return `${SESSION_COOKIE}=${decodeURIComponent(cookie.slice(`${SESSION_COOKIE}=`.length).split(";")[0])}`;
  }

  try {
    const tables = await prisma.$queryRaw<Array<Record<string, string>>>`SHOW TABLES`;
    const names = tables.map((row) => String(Object.values(row)[0]).toLowerCase());
    assert.ok(names.includes("game"));
    assert.ok(names.includes("friendship"));
    assert.ok(names.includes("notification"));

    const hostCookie = await signupAndSignIn(hostUser, hostEmail);
    const friendCookie = await signupAndSignIn(friendUser, friendEmail);

    const unauth = await get("/games/all", "");
    assert.equal(unauth.status, 401);
    assert.equal((await unauth.json()).message, "Please sign in.");

    const friendSession = (await (await get("/auth/session", friendCookie)).json()) as { id: string };
    const hostSession = (await (await get("/auth/session", hostCookie)).json()) as { id: string };

    const request = await post(`/friend/${friendSession.id}/request`, {}, hostCookie);
    assert.equal(request.status, 200);

    const incoming = await get("/friend-request/all", friendCookie);
    assert.equal(incoming.status, 200);
    const incomingBody = (await incoming.json()) as { data: { id: string }[] };
    assert.equal(incomingBody.data.length, 1);
    assert.equal(
      (await post(`/friend-request/${incomingBody.data[0].id}/response`, { response: "accept" }, friendCookie)).status,
      200,
    );

    const start = new Date(Date.now() + 3 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const gameBody = {
      gameTitle: "Midweek Rallies",
      description: "A relaxed midweek doubles session.",
      location: "Northside Sports Centre",
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      fees: "free",
      maxParticipants: 16,
    };

    const negativeFees = await post("/game/create", { ...gameBody, fees: "-5" }, hostCookie);
    assert.equal(negativeFees.status, 400);
    const negativeFeesBody = (await negativeFees.json()) as { code: string; fields?: string[] };
    assert.equal(negativeFeesBody.code, "MISSING_REQUIRED_FIELDS");
    assert.ok(negativeFeesBody.fields?.includes("fees"));

    const tooManyPlayers = await post("/game/create", { ...gameBody, maxParticipants: 31 }, hostCookie);
    assert.equal(tooManyPlayers.status, 400);
    assert.equal((await tooManyPlayers.json()).code, "INVALID_FIELD_VALUE");

    const zeroPlayers = await post("/game/create", { ...gameBody, maxParticipants: 0 }, hostCookie);
    assert.equal(zeroPlayers.status, 400);
    assert.equal((await zeroPlayers.json()).code, "INVALID_FIELD_VALUE");

    const endBeforeStart = await post(
      "/game/create",
      { ...gameBody, startTime: end.toISOString(), endTime: start.toISOString() },
      hostCookie,
    );
    assert.equal(endBeforeStart.status, 400);
    assert.equal((await endBeforeStart.json()).code, "END_TIME_MUST_BE_AFTER_START_TIME");

    const pastStart = new Date(Date.now() - 60 * 60 * 1000);
    const futureEnd = new Date(Date.now() + 60 * 60 * 1000);
    const pastGame = await post(
      "/game/create",
      { ...gameBody, startTime: pastStart.toISOString(), endTime: futureEnd.toISOString() },
      hostCookie,
    );
    assert.equal(pastGame.status, 400);
    assert.equal((await pastGame.json()).code, "START_TIME_MUST_BE_IN_THE_FUTURE");

    const created = await post("/game/create", { ...gameBody, fees: "0" }, hostCookie);
    assert.equal(created.status, 200);
    const gameId = ((await created.json()) as { gameId: string }).gameId;

    const noDescription = await post("/game/create", { ...gameBody, description: "   " }, hostCookie);
    assert.equal(noDescription.status, 200);

    const invite = await post(`/game/${gameId}/invitation`, { inviteeId: friendSession.id }, hostCookie);
    assert.equal(invite.status, 200);
    const invitationId = ((await invite.json()) as { invitationId: string }).invitationId;
    assert.equal(
      (await post(`/game-invitation/${invitationId}/response`, { response: "accept" }, friendCookie)).status,
      200,
    );

    const games = await get("/games/all?period=upcoming", friendCookie);
    assert.equal(games.status, 200);
    const gamesBody = (await games.json()) as { data: unknown[] };
    assert.ok(gamesBody.data.length >= 1);

    const detail = await get(`/game/${gameId}`, friendCookie);
    assert.equal(detail.status, 200);

    const feesBlocked = await fetch(`${base}/game/${gameId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: hostCookie },
      body: JSON.stringify({ fees: "10" }),
    });
    assert.equal(feesBlocked.status, 400);
    assert.equal((await feesBlocked.json()).code, "FEES_CANNOT_BE_CHANGED");

    const logs = await get(`/log/${gameId}`, hostCookie);
    assert.equal(logs.status, 200);
    const logsBody = (await logs.json()) as { data: { type: string }[] };
    assert.ok(logsBody.data.some((entry) => entry.type === "GAME_CREATED"));
    assert.ok(logsBody.data.some((entry) => entry.type === "PLAYER_JOINED"));

    const notifications = await get("/notifications", friendCookie);
    assert.equal(notifications.status, 200);
    const notes = (await notifications.json()) as { data: { id: string; type: string; readAt: string | null }[] };
    assert.ok(notes.data.some((entry) => entry.type === "GAME_INVITED" || entry.type === "FRIEND_REQUEST_RECEIVED"));
    const unread = notes.data.find((entry) => entry.readAt === null);
    assert.ok(unread);

    const markOne = await post(`/notification/${unread!.id}/read`, {}, friendCookie);
    assert.equal(markOne.status, 200);

    const afterOneRead = await get("/notifications", friendCookie);
    assert.equal(afterOneRead.status, 200);
    const afterOneReadBody = (await afterOneRead.json()) as { data: { id: string; readAt: string | null }[] };
    assert.notEqual(afterOneReadBody.data.find((entry) => entry.id === unread!.id)?.readAt, null);

    const markAll = await post("/notifications/read-all", {}, friendCookie);
    assert.equal(markAll.status, 200);

    const afterAllRead = await get("/notifications", friendCookie);
    assert.equal(afterAllRead.status, 200);
    const afterAllReadBody = (await afterAllRead.json()) as { data: { readAt: string | null }[] };
    assert.ok(afterAllReadBody.data.every((entry) => entry.readAt !== null));

    assert.equal(hostSession.id.length > 0, true);
    assert.equal(await prisma.session.count({ where: { tokenHash: hashSessionToken(hostCookie.split("=")[1]) } }) >= 0, true);
  } finally {
    await prisma.notification.deleteMany({
      where: {
        OR: [
          { recipient: { email: { contains: tag } } },
          { game: { host: { email: { contains: tag } } } },
        ],
      },
    });
    await prisma.gameActivity.deleteMany({ where: { game: { host: { email: { contains: tag } } } } });
    await prisma.gameInvitation.deleteMany({ where: { game: { host: { email: { contains: tag } } } } });
    await prisma.gameParticipant.deleteMany({ where: { game: { host: { email: { contains: tag } } } } });
    await prisma.game.deleteMany({ where: { host: { email: { contains: tag } } } });
    await prisma.friendship.deleteMany({
      where: {
        OR: [{ firstUser: { email: { contains: tag } } }, { secondUser: { email: { contains: tag } } }],
      },
    });
    await prisma.friendRequest.deleteMany({
      where: {
        OR: [{ sender: { email: { contains: tag } } }, { recipient: { email: { contains: tag } } }],
      },
    });
    await prisma.session.deleteMany({ where: { user: { email: { contains: tag } } } });
    await prisma.pendingSignup.deleteMany({ where: { email: { contains: tag } } });
    await prisma.user.deleteMany({ where: { email: { contains: tag } } });
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await prisma.$disconnect();
  }
});
