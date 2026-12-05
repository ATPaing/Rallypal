import { apiRequest } from "./auth";

export type ChatPeer = { id: string; username: string };

export type ChatReplyPreview = {
  id: string;
  senderId: string;
  body: string;
  deletedAt: string | null;
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  clientMessageId: string;
  replyToMessageId: string | null;
  replyTo: ChatReplyPreview | null;
  status?: "sent" | "received" | "read";
};

export type InboxItem = {
  id: string;
  peer: ChatPeer;
  canSend: boolean;
  unreadCount: number;
  lastMessage: ChatMessage | null;
  lastMessageAt: string | null;
};

export type ThreadBootstrap = {
  conversationId: string | null;
  peer: ChatPeer;
  canSend: boolean;
  receipts: ChatReceipt[];
};

export type ChatReceipt = {
  conversationId: string;
  userId: string;
  lastReceivedMessageId: string | null;
  lastReadMessageId: string | null;
};

function data<T>(payload: unknown): T {
  if (!payload || typeof payload !== "object") throw new Error("Unexpected response");
  return (payload as { data: T }).data;
}

export async function listInbox() {
  return data<InboxItem[]>(await apiRequest("/chat/inbox"));
}

export async function fetchUnreadCount() {
  return data<{ total: number }>(await apiRequest("/chat/unread-count"));
}

export async function fetchThreadWith(userId: string) {
  return data<ThreadBootstrap>(await apiRequest(`/chat/with/${userId}`));
}

export async function listMessages(conversationId: string, before?: string, limit = 30) {
  const params = new URLSearchParams();
  if (before) params.set("before", before);
  params.set("limit", String(limit));
  return data<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: string | null }>(
    await apiRequest(`/chat/conversations/${conversationId}/messages?${params}`),
  );
}

export async function fetchChanges(conversationId: string, since: string) {
  return data<{ messages: ChatMessage[]; receipts: ChatReceipt[] }>(
    await apiRequest(`/chat/conversations/${conversationId}/changes?since=${encodeURIComponent(since)}`),
  );
}

export async function sendMessageToUser(
  userId: string,
  text: string,
  clientMessageId: string,
  replyToMessageId?: string | null,
) {
  return data<ChatMessage>(
    await apiRequest(`/chat/with/${userId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        text,
        clientMessageId,
        ...(replyToMessageId ? { replyToMessageId } : {}),
      }),
    }),
  );
}

export async function sendMessageToConversation(
  conversationId: string,
  text: string,
  clientMessageId: string,
  replyToMessageId?: string | null,
) {
  return data<ChatMessage>(
    await apiRequest(`/chat/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify({
        text,
        clientMessageId,
        ...(replyToMessageId ? { replyToMessageId } : {}),
      }),
    }),
  );
}

export async function markConversationReceived(conversationId: string, messageId: string) {
  return data<ChatReceipt>(
    await apiRequest(`/chat/conversations/${conversationId}/received`, {
      method: "POST",
      body: JSON.stringify({ messageId }),
    }),
  );
}

export async function markConversationRead(conversationId: string, messageId: string) {
  return data<ChatReceipt>(
    await apiRequest(`/chat/conversations/${conversationId}/read`, {
      method: "POST",
      body: JSON.stringify({ messageId }),
    }),
  );
}

export async function editChatMessage(messageId: string, text: string) {
  return data<ChatMessage>(
    await apiRequest(`/chat/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ text }),
    }),
  );
}

export async function deleteChatMessage(messageId: string) {
  return data<ChatMessage>(await apiRequest(`/chat/messages/${messageId}`, { method: "DELETE" }));
}

export async function deleteConversation(conversationId: string) {
  return data<{ conversationId: string }>(
    await apiRequest(`/chat/conversations/${conversationId}`, { method: "DELETE" }),
  );
}
