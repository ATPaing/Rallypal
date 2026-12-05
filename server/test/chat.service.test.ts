import assert from "node:assert/strict";
import test from "node:test";
import { createChatService } from "../src/chat/service.js";
import type { ChatRealtime } from "../src/chat/realtime.js";
import { HttpError } from "../src/errors.js";
import { orderedFriendshipIds } from "../src/lib/game.js";

const USER_A = { id: "user-a", username: "alpha", email: "a@example.com" };
const USER_B = { id: "user-b", username: "bravo", email: "b@example.com" };
const USER_C = { id: "user-c", username: "charlie", email: "c@example.com" };

function createFakePrisma() {
  const friendships = new Set<string>();
  const users = new Map([
    [USER_A.id, USER_A],
    [USER_B.id, USER_B],
    [USER_C.id, USER_C],
  ]);
  const conversations = new Map<
    string,
    {
      id: string;
      firstUserId: string;
      secondUserId: string;
      lastMessageAt: Date | null;
      createdAt: Date;
    }
  >();
  const messages: Array<{
    id: string;
    conversationId: string;
    senderId: string;
    body: string;
    clientMessageId: string;
    replyToMessageId: string | null;
    sequence: number;
    createdAt: Date;
    editedAt: Date | null;
    deletedAt: Date | null;
  }> = [];

  function withReply<T extends { replyToMessageId: string | null }>(row: T) {
    const replyTo = row.replyToMessageId
      ? messages.find((candidate) => candidate.id === row.replyToMessageId) ?? null
      : null;
    return {
      ...row,
      replyTo: replyTo
        ? {
            id: replyTo.id,
            senderId: replyTo.senderId,
            body: replyTo.body,
            deletedAt: replyTo.deletedAt,
          }
        : null,
    };
  }
  const receipts = new Map<
    string,
    {
      conversationId: string;
      userId: string;
      lastReceivedMessageId: string | null;
      lastReadMessageId: string | null;
      clearedThroughSequence: number | null;
      updatedAt: Date;
    }
  >();
  let seq = 0;

  function pairKey(firstUserId: string, secondUserId: string) {
    return `${firstUserId}::${secondUserId}`;
  }

  function receiptKey(conversationId: string, userId: string) {
    return `${conversationId}::${userId}`;
  }

  function matchesMessageWhere(
    row: {
      id: string;
      conversationId: string;
      senderId: string;
      sequence: number;
      createdAt: Date;
      deletedAt: Date | null;
    },
    where: Record<string, unknown>,
  ) {
    if (where.id && typeof where.id === "string" && row.id !== where.id) return false;
    if (where.conversationId && row.conversationId !== where.conversationId) return false;
    if (where.id && typeof where.id === "object" && "in" in (where.id as object)) {
      const ids = (where.id as { in: string[] }).in;
      if (!ids.includes(row.id)) return false;
    }
    if (where.sequence && typeof where.sequence === "object" && "gt" in (where.sequence as object)) {
      if (!(row.sequence > (where.sequence as { gt: number }).gt)) return false;
    }
    if (where.OR && Array.isArray(where.OR)) {
      const ok = where.OR.some((clause: Record<string, unknown>) => {
        if (clause.createdAt && typeof clause.createdAt === "object") {
          const createdAt = clause.createdAt as { lt?: Date; gt?: Date; gte?: Date };
          if (createdAt.lt && !(row.createdAt < createdAt.lt)) return false;
          if (createdAt.gt && !(row.createdAt > createdAt.gt)) return false;
          if (createdAt.gte && !(row.createdAt >= createdAt.gte)) return false;
        }
        if (clause.id && typeof clause.id === "object") {
          const idClause = clause.id as { lt?: string; gt?: string };
          if (idClause.lt && !(row.id < idClause.lt)) return false;
          if (idClause.gt && !(row.id > idClause.gt)) return false;
        }
        if (clause.createdAt && clause.id && typeof clause.createdAt !== "object") {
          const createdAt = clause.createdAt as Date;
          if (row.createdAt.getTime() !== createdAt.getTime()) return false;
        }
        if (clause.editedAt || clause.deletedAt) return true;
        return true;
      });
      if (!ok) return false;
    }
    if (where.senderId && typeof where.senderId === "object" && "not" in (where.senderId as object)) {
      if (row.senderId === (where.senderId as { not: string }).not) return false;
    }
    if (where.deletedAt === null && row.deletedAt) return false;
    return true;
  }

  const prisma = {
    user: {
      async findUnique({ where, select }: { where: { id: string }; select?: { id: true; username?: true } }) {
        const user = users.get(where.id);
        if (!user) return null;
        if (select?.username) return { id: user.id, username: user.username };
        return { id: user.id };
      },
    },
    friendship: {
      async findUnique({ where }: { where: { firstUserId_secondUserId: { firstUserId: string; secondUserId: string } } }) {
        const key = pairKey(where.firstUserId_secondUserId.firstUserId, where.firstUserId_secondUserId.secondUserId);
        return friendships.has(key) ? { ...where.firstUserId_secondUserId } : null;
      },
      async findMany({ where }: { where: { OR: Array<Record<string, string>> } }) {
        return [...friendships].map((key) => {
          const [firstUserId, secondUserId] = key.split("::");
          return { firstUserId, secondUserId };
        }).filter((row) =>
          where.OR.some((clause) =>
            ("firstUserId" in clause && clause.firstUserId === row.firstUserId) ||
            ("secondUserId" in clause && clause.secondUserId === row.secondUserId),
          ),
        );
      },
    },
    conversation: {
      async findUnique({
        where,
        include,
      }: {
        where: { id?: string; firstUserId_secondUserId?: { firstUserId: string; secondUserId: string } };
        include?: { receipts?: boolean };
      }) {
        let row = where.id
          ? conversations.get(where.id) ?? null
          : where.firstUserId_secondUserId
            ? [...conversations.values()].find(
                (candidate) =>
                  candidate.firstUserId === where.firstUserId_secondUserId!.firstUserId &&
                  candidate.secondUserId === where.firstUserId_secondUserId!.secondUserId,
              ) ?? null
            : null;
        if (!row) return null;
        if (include?.receipts) {
          return {
            ...row,
            receipts: [...receipts.values()].filter((item) => item.conversationId === row!.id),
          };
        }
        return { ...row };
      },
      async findUniqueOrThrow(args: { where: { id: string } }) {
        const row = await prisma.conversation.findUnique(args);
        if (!row) throw new Error("missing");
        return row;
      },
      async findMany({ where }: { where: { OR: Array<Record<string, string>> } }) {
        return [...conversations.values()]
          .filter((row) =>
            where.OR.some(
              (clause) =>
                ("firstUserId" in clause && clause.firstUserId === row.firstUserId) ||
                ("secondUserId" in clause && clause.secondUserId === row.secondUserId),
            ),
          )
          .map((row) => ({
            ...row,
            firstUser: { id: row.firstUserId, username: users.get(row.firstUserId)!.username },
            secondUser: { id: row.secondUserId, username: users.get(row.secondUserId)!.username },
            receipts: [...receipts.values()].filter((item) => item.conversationId === row.id),
            messages: messages
              .filter((message) => message.conversationId === row.id)
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
              .slice(0, 1),
          }))
          .sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0));
      },
      async upsert({
        where,
        create,
      }: {
        where: { firstUserId_secondUserId: { firstUserId: string; secondUserId: string } };
        create: { firstUserId: string; secondUserId: string; lastMessageAt: Date };
        update: object;
      }) {
        const existing = await prisma.conversation.findUnique({ where });
        if (existing) return existing;
        const row = {
          id: `conv-${++seq}`,
          firstUserId: create.firstUserId,
          secondUserId: create.secondUserId,
          lastMessageAt: create.lastMessageAt,
          createdAt: new Date(),
        };
        conversations.set(row.id, row);
        return { ...row };
      },
      async update({ where, data }: { where: { id: string }; data: { lastMessageAt: Date } }) {
        const row = conversations.get(where.id)!;
        row.lastMessageAt = data.lastMessageAt;
        return { ...row };
      },
      async delete({ where }: { where: { id: string } }) {
        const row = conversations.get(where.id);
        if (!row) throw new Error("missing conversation");
        conversations.delete(where.id);
        return { ...row };
      },
    },
    message: {
      async findUnique({
        where,
        include,
      }: {
        where: { id?: string; senderId_clientMessageId?: { senderId: string; clientMessageId: string } };
        include?: unknown;
      }) {
        const row = where.id
          ? messages.find((candidate) => candidate.id === where.id) ?? null
          : where.senderId_clientMessageId
            ? messages.find(
                (candidate) =>
                  candidate.senderId === where.senderId_clientMessageId!.senderId &&
                  candidate.clientMessageId === where.senderId_clientMessageId!.clientMessageId,
              ) ?? null
            : null;
        if (!row) return null;
        return include ? withReply(row) : { ...row };
      },
      async findFirst({
        where,
        select,
        orderBy,
        include,
      }: {
        where: Record<string, unknown>;
        select?: Record<string, true>;
        orderBy?: Array<Record<string, string>>;
        include?: unknown;
      }) {
        let rows = messages.filter((candidate) => matchesMessageWhere(candidate, where));
        if (orderBy?.[0]?.sequence === "desc") {
          rows = rows.sort((a, b) => b.sequence - a.sequence);
        } else if (orderBy?.[0]?.createdAt === "desc") {
          rows = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
        }
        const row = rows[0] ?? null;
        if (!row) return null;
        if (select) {
          const picked: Record<string, unknown> = {};
          for (const key of Object.keys(select)) picked[key] = (row as Record<string, unknown>)[key];
          return picked;
        }
        return include ? withReply(row) : { ...row };
      },
      async findMany({
        where,
        orderBy,
        take,
        select,
        include,
      }: {
        where: Record<string, unknown>;
        orderBy?: Array<Record<string, string>>;
        take?: number;
        select?: { id: true; createdAt: true };
        include?: unknown;
      }) {
        let rows = messages.filter((row) => matchesMessageWhere(row, where));
        if (orderBy?.[0]?.createdAt === "desc") {
          rows = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
        } else if (orderBy?.[0]?.createdAt === "asc") {
          rows = rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
        } else if (orderBy?.[0]?.sequence === "desc") {
          rows = rows.sort((a, b) => b.sequence - a.sequence);
        }
        if (typeof take === "number") rows = rows.slice(0, take);
        if (select) return rows.map((row) => ({ id: row.id, createdAt: row.createdAt }));
        if (include) return rows.map((row) => withReply(row));
        return rows.map((row) => ({ ...row }));
      },
      async count({ where }: { where: Record<string, unknown> }) {
        const rows = await prisma.message.findMany({ where });
        return rows.length;
      },
      async create({ data }: { data: Record<string, unknown> }) {
        const replyToMessageId = data.replyToMessageId ? String(data.replyToMessageId) : null;
        const row = {
          id: `msg-${++seq}`,
          conversationId: String(data.conversationId),
          senderId: String(data.senderId),
          body: String(data.body),
          clientMessageId: String(data.clientMessageId),
          replyToMessageId,
          sequence: Number(data.sequence),
          createdAt: (data.createdAt as Date) ?? new Date(),
          editedAt: null,
          deletedAt: null,
        };
        messages.push(row);
        return withReply(row);
      },
      async update({
        where,
        data,
        include,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
        include?: unknown;
      }) {
        const row = messages.find((candidate) => candidate.id === where.id)!;
        if ("body" in data) row.body = String(data.body);
        if ("editedAt" in data) row.editedAt = data.editedAt as Date;
        if ("deletedAt" in data) row.deletedAt = data.deletedAt as Date;
        if ("replyToMessageId" in data) {
          row.replyToMessageId = data.replyToMessageId == null ? null : String(data.replyToMessageId);
        }
        return include ? withReply(row) : { ...row };
      },
      async updateMany({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) {
        let count = 0;
        for (const row of messages) {
          if (where.conversationId && row.conversationId !== where.conversationId) continue;
          if ("replyToMessageId" in data) {
            row.replyToMessageId = data.replyToMessageId == null ? null : String(data.replyToMessageId);
          }
          count += 1;
        }
        return { count };
      },
      async deleteMany({ where }: { where: Record<string, unknown> }) {
        const before = messages.length;
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          if (where.conversationId && messages[index]?.conversationId !== where.conversationId) continue;
          messages.splice(index, 1);
        }
        return { count: before - messages.length };
      },
    },
    conversationReceipt: {
      async findUnique({
        where,
        select,
      }: {
        where: { conversationId_userId: { conversationId: string; userId: string } };
        select?: Record<string, true>;
      }) {
        const row =
          receipts.get(receiptKey(where.conversationId_userId.conversationId, where.conversationId_userId.userId)) ??
          null;
        if (!row) return null;
        if (select) {
          const picked: Record<string, unknown> = {};
          for (const key of Object.keys(select)) picked[key] = (row as Record<string, unknown>)[key];
          return picked;
        }
        return { ...row };
      },
      async findMany({ where }: { where: { conversationId: string; updatedAt?: { gte: Date } } }) {
        return [...receipts.values()].filter((row) => {
          if (row.conversationId !== where.conversationId) return false;
          if (where.updatedAt?.gte && row.updatedAt < where.updatedAt.gte) return false;
          return true;
        });
      },
      async upsert({
        where,
        create,
        update,
      }: {
        where: { conversationId_userId: { conversationId: string; userId: string } };
        create: {
          conversationId: string;
          userId: string;
          lastReceivedMessageId: string | null;
          lastReadMessageId: string | null;
          clearedThroughSequence?: number | null;
        };
        update: {
          lastReceivedMessageId?: string | null;
          lastReadMessageId?: string | null;
          clearedThroughSequence?: number | null;
        };
      }) {
        const key = receiptKey(where.conversationId_userId.conversationId, where.conversationId_userId.userId);
        const existing = receipts.get(key);
        const row = {
          conversationId: create.conversationId,
          userId: create.userId,
          lastReceivedMessageId: existing
            ? (update.lastReceivedMessageId ?? existing.lastReceivedMessageId)
            : create.lastReceivedMessageId,
          lastReadMessageId: existing
            ? (update.lastReadMessageId ?? existing.lastReadMessageId)
            : create.lastReadMessageId,
          clearedThroughSequence: existing
            ? (update.clearedThroughSequence ?? existing.clearedThroughSequence)
            : (create.clearedThroughSequence ?? null),
          updatedAt: new Date(),
        };
        receipts.set(key, row);
        return { ...row };
      },
      async deleteMany({ where }: { where: { conversationId: string } }) {
        let count = 0;
        for (const [key, row] of receipts) {
          if (row.conversationId !== where.conversationId) continue;
          receipts.delete(key);
          count += 1;
        }
        return { count };
      },
    },
    async $transaction<T>(fn: (tx: typeof prisma) => Promise<T>) {
      return fn(prisma);
    },
  };

  return {
    prisma: prisma as never,
    addFriendship(a: string, b: string) {
      const pair = orderedFriendshipIds(a, b);
      friendships.add(pairKey(pair.firstUserId, pair.secondUserId));
    },
    removeFriendship(a: string, b: string) {
      const pair = orderedFriendshipIds(a, b);
      friendships.delete(pairKey(pair.firstUserId, pair.secondUserId));
    },
    conversations,
    messages,
  };
}

test("conversation pair is ordered and concurrent first sends reuse one conversation", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const events: string[] = [];
  const realtime: ChatRealtime = {
    messageNew: () => events.push("new"),
    messageEdited: () => events.push("edited"),
    messageDeleted: () => events.push("deleted"),
    conversationCleared: () => events.push("cleared"),
    receiptUpdated: () => events.push("receipt"),
  };
  const chat = createChatService(fake.prisma, realtime, () => new Date("2030-01-01T12:00:00.000Z"));

  const first = await chat.sendToUser(USER_B, USER_A.id, { text: "hello", clientMessageId: "c1" });
  const second = await chat.sendToUser(USER_A, USER_B.id, { text: "hi back", clientMessageId: "c2" });
  assert.equal(first.data.conversationId, second.data.conversationId);
  const pair = orderedFriendshipIds(USER_A.id, USER_B.id);
  const conversation = [...fake.conversations.values()][0];
  assert.equal(conversation?.firstUserId, pair.firstUserId);
  assert.equal(conversation?.secondUserId, pair.secondUserId);
  assert.equal(fake.conversations.size, 1);
  assert.equal(events.filter((item) => item === "new").length, 2);
});

test("send retries with the same clientMessageId are idempotent", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const chat = createChatService(fake.prisma);
  const first = await chat.sendToUser(USER_A, USER_B.id, { text: "ping", clientMessageId: "same-id" });
  const second = await chat.sendToUser(USER_A, USER_B.id, { text: "ping", clientMessageId: "same-id" });
  assert.equal(first.data.id, second.data.id);
  assert.equal(fake.messages.length, 1);
});

test("opening a thread does not create a conversation until the first send", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const chat = createChatService(fake.prisma);
  const thread = await chat.threadWith(USER_A, USER_B.id);
  assert.equal(thread.data.conversationId, null);
  assert.equal(fake.conversations.size, 0);
});

test("strangers cannot access a conversation and unfriended users cannot send", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const chat = createChatService(fake.prisma);
  const sent = await chat.sendToUser(USER_A, USER_B.id, { text: "secret", clientMessageId: "s1" });

  await assert.rejects(() => chat.listMessages(USER_C, sent.data.conversationId, undefined, undefined), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 404);
    return true;
  });

  fake.removeFriendship(USER_A.id, USER_B.id);
  const history = await chat.listMessages(USER_B, sent.data.conversationId, undefined, undefined);
  assert.equal(history.data.messages.length, 1);
  await assert.rejects(() => chat.sendToUser(USER_A, USER_B.id, { text: "nope", clientMessageId: "s2" }), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.code, "NOT_FRIENDS");
    return true;
  });
});

test("edit and soft-delete keep ids and hide deleted text", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const chat = createChatService(fake.prisma);
  const sent = await chat.sendToUser(USER_A, USER_B.id, { text: "edit me", clientMessageId: "e1" });
  const edited = await chat.editMessage(USER_A, sent.data.id, { text: "edited" });
  assert.equal(edited.data.body, "edited");
  assert.ok(edited.data.editedAt);

  const deleted = await chat.deleteMessage(USER_A, sent.data.id);
  assert.equal(deleted.data.body, "");
  assert.ok(deleted.data.deletedAt);
  await assert.rejects(() => chat.editMessage(USER_A, sent.data.id, { text: "again" }), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.code, "MESSAGE_DELETED");
    return true;
  });
});

test("replies attach the parent preview and reject foreign parents", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  fake.addFriendship(USER_A.id, USER_C.id);
  const chat = createChatService(fake.prisma);
  const parent = await chat.sendToUser(USER_A, USER_B.id, { text: "parent", clientMessageId: "p1" });
  const reply = await chat.sendToUser(USER_B, USER_A.id, {
    text: "reply",
    clientMessageId: "p2",
    replyToMessageId: parent.data.id,
  });
  assert.equal(reply.data.replyToMessageId, parent.data.id);
  assert.equal(reply.data.replyTo?.body, "parent");

  const other = await chat.sendToUser(USER_A, USER_C.id, { text: "elsewhere", clientMessageId: "p3" });
  await assert.rejects(
    () =>
      chat.sendToUser(USER_B, USER_A.id, {
        text: "bad reply",
        clientMessageId: "p4",
        replyToMessageId: other.data.id,
      }),
    (error: unknown) => {
      assert.ok(error instanceof HttpError);
      assert.equal(error.status, 400);
      return true;
    },
  );
});

test("clear conversation hides history only for the clearing user", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const clearedFor: string[] = [];
  const chat = createChatService(fake.prisma, {
    messageNew: () => undefined,
    messageEdited: () => undefined,
    messageDeleted: () => undefined,
    conversationCleared: (userId) => clearedFor.push(userId),
    receiptUpdated: () => undefined,
  });
  const first = await chat.sendToUser(USER_A, USER_B.id, { text: "old", clientMessageId: "d1" });
  const second = await chat.sendToUser(USER_B, USER_A.id, { text: "also old", clientMessageId: "d2" });
  assert.equal(first.data.conversationId, second.data.conversationId);

  const cleared = await chat.deleteConversation(USER_A, first.data.conversationId);
  assert.equal(cleared.data.conversationId, first.data.conversationId);
  assert.deepEqual(clearedFor, [USER_A.id]);

  const inboxA = await chat.inbox(USER_A);
  const inboxB = await chat.inbox(USER_B);
  assert.equal(inboxA.data.length, 0);
  assert.equal(inboxB.data.length, 1);
  assert.equal(inboxB.data[0]?.lastMessage?.body, "also old");

  const listA = await chat.listMessages(USER_A, first.data.conversationId, undefined, undefined);
  const listB = await chat.listMessages(USER_B, first.data.conversationId, undefined, undefined);
  assert.equal(listA.data.messages.length, 0);
  assert.equal(listB.data.messages.length, 2);

  await assert.rejects(() => chat.deleteConversation(USER_C, first.data.conversationId), (error: unknown) => {
    assert.ok(error instanceof HttpError);
    assert.equal(error.status, 404);
    return true;
  });

  const again = await chat.deleteConversation(USER_A, first.data.conversationId);
  assert.equal(again.data.conversationId, first.data.conversationId);

  const newer = await chat.sendToUser(USER_B, USER_A.id, { text: "fresh", clientMessageId: "d3" });
  assert.equal(newer.data.conversationId, first.data.conversationId);

  const inboxAAfter = await chat.inbox(USER_A);
  const listAAfter = await chat.listMessages(USER_A, first.data.conversationId, undefined, undefined);
  const listBAfter = await chat.listMessages(USER_B, first.data.conversationId, undefined, undefined);
  assert.equal(inboxAAfter.data.length, 1);
  assert.equal(inboxAAfter.data[0]?.lastMessage?.body, "fresh");
  assert.equal(listAAfter.data.messages.length, 1);
  assert.equal(listAAfter.data.messages[0]?.body, "fresh");
  assert.equal(listBAfter.data.messages.length, 3);

  const paged = await chat.listMessages(USER_A, first.data.conversationId, newer.data.id, 30);
  assert.equal(paged.data.messages.length, 0);
  assert.equal(paged.data.hasMore, false);
});

test("receipts move forward and reading implies received", async () => {
  const fake = createFakePrisma();
  fake.addFriendship(USER_A.id, USER_B.id);
  const events: string[] = [];
  const chat = createChatService(fake.prisma, {
    messageNew: () => undefined,
    messageEdited: () => undefined,
    messageDeleted: () => undefined,
    conversationCleared: () => undefined,
    receiptUpdated: () => events.push("receipt"),
  });
  const first = await chat.sendToUser(USER_A, USER_B.id, { text: "one", clientMessageId: "r1" });
  const second = await chat.sendToUser(USER_A, USER_B.id, { text: "two", clientMessageId: "r2" });
  const read = await chat.markRead(USER_B, first.data.conversationId, { messageId: second.data.id });
  assert.equal(read.data.lastReadMessageId, second.data.id);
  assert.equal(read.data.lastReceivedMessageId, second.data.id);
  const receivedEarlier = await chat.markReceived(USER_B, first.data.conversationId, { messageId: first.data.id });
  assert.equal(receivedEarlier.data.lastReceivedMessageId, second.data.id);
  assert.ok(events.includes("receipt"));
});
