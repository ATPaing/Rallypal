import assert from "node:assert/strict";
import test from "node:test";
import {
  formatFees,
  gamePeriod,
  isGameLocked,
  orderedFriendshipIds,
  parseFees,
} from "../src/lib/game.js";

test("parseFees accepts free, zero, and positive amounts", () => {
  assert.equal(parseFees("free"), 0);
  assert.equal(parseFees("FREE"), 0);
  assert.equal(parseFees("0"), 0);
  assert.equal(parseFees(0), 0);
  assert.equal(parseFees("8"), 800);
  assert.equal(parseFees("8.00"), 800);
  assert.equal(parseFees("£8.50"), 850);
  assert.equal(parseFees(8.5), 850);
});

test("parseFees rejects negative and invalid values", () => {
  assert.equal(parseFees("-1"), null);
  assert.equal(parseFees("-8.00"), null);
  assert.equal(parseFees(-5), null);
  assert.equal(parseFees("abc"), null);
  assert.equal(parseFees(""), null);
  assert.equal(parseFees("   "), null);
  assert.equal(parseFees(null), null);
  assert.equal(parseFees(undefined), null);
  assert.equal(parseFees({}), null);
  assert.equal(parseFees(Number.NaN), null);
});

test("formatFees renders free and decimal pounds", () => {
  assert.equal(formatFees(0), "free");
  assert.equal(formatFees(800), "8.00");
  assert.equal(formatFees(850), "8.50");
});

test("isGameLocked locks two hours before start and after end", () => {
  const start = new Date("2030-01-01T12:00:00.000Z");
  const end = new Date("2030-01-01T14:00:00.000Z");
  assert.equal(isGameLocked(start, end, new Date("2030-01-01T09:59:59.000Z")), false);
  assert.equal(isGameLocked(start, end, new Date("2030-01-01T10:00:00.000Z")), true);
  assert.equal(isGameLocked(start, end, new Date("2030-01-01T13:00:00.000Z")), true);
  assert.equal(isGameLocked(start, end, new Date("2030-01-01T14:00:00.000Z")), true);
});

test("gamePeriod classifies upcoming, current, and past", () => {
  const start = new Date("2030-01-01T12:00:00.000Z");
  const end = new Date("2030-01-01T14:00:00.000Z");
  assert.equal(gamePeriod(start, end, new Date("2030-01-01T11:00:00.000Z")), "upcoming");
  assert.equal(gamePeriod(start, end, new Date("2030-01-01T13:00:00.000Z")), "current");
  assert.equal(gamePeriod(start, end, new Date("2030-01-01T15:00:00.000Z")), "past");
});

test("orderedFriendshipIds sorts user ids stably", () => {
  assert.deepEqual(orderedFriendshipIds("b", "a"), { firstUserId: "a", secondUserId: "b" });
  assert.deepEqual(orderedFriendshipIds("a", "b"), { firstUserId: "a", secondUserId: "b" });
});
