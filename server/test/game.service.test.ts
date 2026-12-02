import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "../generated/prisma/client.js";
import { HttpError } from "../src/errors.js";
import { createGameService } from "../src/games/service.js";

const NOW = new Date("2030-01-01T12:00:00.000Z");
const HOST = { id: "host-1", username: "courtkim", email: "court@example.com" };
const PLAYER = { id: "player-1", username: "minalobs", email: "mina@example.com" };
const INVITEE = { id: "invitee-1", username: "rallyalex", email: "alex@example.com" };
const UNAVAILABLE_MESSAGE = "This game is marked unavailable by the host, unable to proceed.";

function isUnavailable(error: unknown) {
  return (
    error instanceof HttpError &&
    error.status === 409 &&
    error.code === "GAME_UNAVAILABLE" &&
    error.message === UNAVAILABLE_MESSAGE
  );
}

function createFakePrisma() {
  const game: Record<string, unknown> = {
    id: "game-1",
    hostId: HOST.id,
    gameTitle: "Saturday social",
    description: "Friendly doubles.",
    location: "Riverside Sports Hall",
    startTime: new Date("2030-01-10T18:30:00.000Z"),
    endTime: new Date("2030-01-10T20:30:00.000Z"),
    feePence: 800,
    maxParticipants: 12,
    deletedAt: null,
    deletionReason: null,
    host: { id: HOST.id, username: HOST.username },
    participants: [
      { userId: HOST.id, user: { id: HOST.id, username: HOST.username } },
      { userId: PLAYER.id, user: { id: PLAYER.id, username: PLAYER.username } },
    ],
    invitations: [{ id: "inv-1", inviteeId: INVITEE.id }],
    _count: { participants: 2 },
  };
  const invitation: Record<string, unknown> = {
    id: "inv-1",
    gameId: "game-1",
    inviteeId: INVITEE.id,
    status: "PENDING",
    createdAt: new Date("2030-01-01T10:00:00.000Z"),
    respondedAt: null,
    game,
  };
  const notifications: Array<{ recipientId: string; type: string; gameId: string }> = [];

  const prisma = {
    game: {
      findUnique: async () => game,
      findMany: async () => [game],
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(game, data),
    },
    gameParticipant: {
      count: async () => 2,
    },
    gameInvitation: {
      findUnique: async () => invitation,
      findMany: async () => [{ id: "inv-1", createdAt: new Date("2030-01-01T10:00:00.000Z"), game }],
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(invitation, data),
    },
    notification: {
      createMany: async ({ data }: { data: typeof notifications }) => {
        notifications.push(...data);
        return { count: data.length };
      },
    },
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        game: prisma.game,
        gameParticipant: {
          findMany: async () => [{ userId: PLAYER.id }],
        },
        gameInvitation: {
          findMany: async () => [{ inviteeId: INVITEE.id }],
        },
        notification: prisma.notification,
      }),
  };

  return { prisma: prisma as unknown as PrismaClient, game, invitation, notifications };
}

test("deleting a game stops it without removing it, and blocks later actions", async () => {
  const { prisma, game, invitation, notifications } = createFakePrisma();
  const service = createGameService(prisma, () => NOW);

  const removed = await service.remove(HOST, "game-1", { reason: "Court unavailable" });
  assert.equal(removed.deleted, true);
  assert.equal((game.deletedAt as Date).toISOString(), NOW.toISOString());
  assert.equal(game.deletionReason, "Court unavailable");
  assert.deepEqual(
    notifications.map((notification) => notification.recipientId).sort(),
    [INVITEE.id, PLAYER.id].sort(),
  );
  assert.ok(notifications.every((notification) => notification.type === "GAME_DELETED"));

  // The game is still visitable and listed, now marked deleted.
  const detail = await service.get(PLAYER, "game-1");
  assert.equal(detail.data.deleted, true);
  assert.equal(detail.data.deletedAt, NOW.toISOString());
  assert.equal(detail.data.deletionReason, "Court unavailable");

  const listed = await service.list(PLAYER, undefined);
  assert.equal(listed.data.length, 1);
  assert.equal(listed.data[0].deleted, true);

  const upcoming = await service.list(PLAYER, "upcoming");
  assert.equal(upcoming.data.length, 0);

  const deleted = await service.list(PLAYER, "deleted");
  assert.equal(deleted.data.length, 1);
  assert.equal(deleted.data[0].deleted, true);

  const pending = await service.pendingInvitations(INVITEE);
  assert.equal(pending.data.length, 1);
  assert.equal(pending.data[0].game.deleted, true);

  // Responding to an invitation sent before the deletion is rejected as unavailable.
  await assert.rejects(() => service.respondToInvitation(INVITEE, "inv-1", { response: "accept" }), isUnavailable);
  assert.equal(invitation.status, "REJECTED");

  invitation.status = "PENDING";
  invitation.respondedAt = null;
  await assert.rejects(() => service.respondToInvitation(INVITEE, "inv-1", { response: "reject" }), isUnavailable);
  assert.equal(invitation.status, "REJECTED");

  // A stopped game cannot be edited, re-deleted, or used for new invitations.
  await assert.rejects(() => service.update(HOST, "game-1", { gameTitle: "New title" }), isUnavailable);
  await assert.rejects(() => service.invite(HOST, "game-1", { inviteeId: PLAYER.id }), isUnavailable);
  await assert.rejects(() => service.remove(HOST, "game-1", {}), isUnavailable);
});
