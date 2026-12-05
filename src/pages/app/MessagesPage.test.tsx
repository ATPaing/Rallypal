import { render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/chat", () => ({
  listInbox: vi.fn(),
  fetchUnreadCount: vi.fn(),
  fetchThreadWith: vi.fn(),
  listMessages: vi.fn(),
  fetchChanges: vi.fn(),
  sendMessageToUser: vi.fn(),
  sendMessageToConversation: vi.fn(),
  markConversationReceived: vi.fn(),
  markConversationRead: vi.fn(),
  editChatMessage: vi.fn(),
  deleteChatMessage: vi.fn(),
  deleteConversation: vi.fn(),
}));

vi.mock("../../api/clubhouse", () => ({
  listFriends: vi.fn(),
}));

vi.mock("../../chat/ChatSocketProvider", () => ({
  useChatSocket: () => ({
    onlineByUserId: {},
    typingFromUserId: null,
    typingSeq: 0,
    lastMessageEvent: null,
    lastEditedEvent: null,
    lastDeletedEvent: null,
    lastConversationClearedEvent: null,
    lastReceiptEvent: null,
    emitTyping: vi.fn(),
    emitTypingStop: vi.fn(),
    emitDelivered: vi.fn(),
    setUnreadTotal: vi.fn(),
    unreadTotal: 0,
    socket: null,
    refreshUnread: vi.fn(),
  }),
}));

import {
  fetchThreadWith,
  fetchUnreadCount,
  listInbox,
  listMessages,
  markConversationRead,
} from "../../api/chat";
import { listFriends } from "../../api/clubhouse";
import { MessagesPage } from "./MessagesPage";

const listInboxMock = vi.mocked(listInbox);
const listFriendsMock = vi.mocked(listFriends);
const fetchUnreadCountMock = vi.mocked(fetchUnreadCount);
const fetchThreadWithMock = vi.mocked(fetchThreadWith);
const listMessagesMock = vi.mocked(listMessages);
const markConversationReadMock = vi.mocked(markConversationRead);

function Shell() {
  return <Outlet context={{ user: { id: "me", username: "courtkim", email: "court@example.com" } }} />;
}

describe("MessagesPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listInboxMock.mockResolvedValue([
      {
        id: "conv-1",
        peer: { id: "friend-1", username: "rallyalex" },
        canSend: true,
        unreadCount: 1,
        lastMessage: {
          id: "m1",
          conversationId: "conv-1",
          senderId: "friend-1",
          body: "See you on court",
          createdAt: "2030-01-02T10:00:00.000Z",
          editedAt: null,
          deletedAt: null,
          clientMessageId: "c1",
          replyToMessageId: null,
          replyTo: null,
        },
        lastMessageAt: "2030-01-02T10:00:00.000Z",
      },
    ]);
    fetchUnreadCountMock.mockResolvedValue({ total: 1 });
    listFriendsMock.mockResolvedValue([{ id: "friend-1", username: "rallyalex", email: "alex@example.com" }]);
    fetchThreadWithMock.mockResolvedValue({
      conversationId: "conv-1",
      peer: { id: "friend-1", username: "rallyalex" },
      canSend: true,
      receipts: [],
    });
    listMessagesMock.mockResolvedValue({
      messages: [
        {
          id: "m0",
          conversationId: "conv-1",
          senderId: "me",
          body: "Hello",
          createdAt: "2030-01-01T12:00:00.000Z",
          editedAt: null,
          deletedAt: null,
          clientMessageId: "c0",
          replyToMessageId: null,
          replyTo: null,
          status: "read",
        },
        {
          id: "m1",
          conversationId: "conv-1",
          senderId: "friend-1",
          body: "See you on court",
          createdAt: "2030-01-02T10:00:00.000Z",
          editedAt: null,
          deletedAt: null,
          clientMessageId: "c1",
          replyToMessageId: null,
          replyTo: null,
        },
        {
          id: "m2",
          conversationId: "conv-1",
          senderId: "friend-1",
          body: "",
          createdAt: "2030-01-02T11:00:00.000Z",
          editedAt: null,
          deletedAt: "2030-01-02T11:01:00.000Z",
          clientMessageId: "c2",
          replyToMessageId: null,
          replyTo: null,
        },
      ],
      hasMore: false,
      nextCursor: null,
    });
    markConversationReadMock.mockResolvedValue({
      conversationId: "conv-1",
      userId: "me",
      lastReceivedMessageId: "m2",
      lastReadMessageId: "m2",
    });
  });

  it("shows inbox preview and day dividers with deleted placeholder in a thread", async () => {
    render(
      <MemoryRouter initialEntries={["/app/messages/with/friend-1"]}>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/app/messages/with/:userId" element={<MessagesPage />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findAllByText("See you on court")).toHaveLength(2);
    expect(screen.getByText("Hello")).toBeInTheDocument();
    expect(screen.getByText("Message deleted")).toBeInTheDocument();
    expect(screen.getByText("01/01/2030")).toBeInTheDocument();
    expect(screen.getByText("02/01/2030")).toBeInTheDocument();
    expect(screen.getByText("Club")).toBeInTheDocument();
    expect(screen.getByText("Messages")).toBeInTheDocument();
  });
});
