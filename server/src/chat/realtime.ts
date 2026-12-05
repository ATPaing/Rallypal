export type ChatReplyPreview = {
  id: string;
  senderId: string;
  body: string;
  deletedAt: string | null;
};

export type ChatMessagePayload = {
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

export type ChatReceiptPayload = {
  conversationId: string;
  userId: string;
  lastReceivedMessageId: string | null;
  lastReadMessageId: string | null;
};

export type ChatConversationClearedPayload = {
  conversationId: string;
};

export type ChatRealtime = {
  messageNew(participantIds: string[], message: ChatMessagePayload): void;
  messageEdited(participantIds: string[], message: ChatMessagePayload): void;
  messageDeleted(participantIds: string[], message: ChatMessagePayload): void;
  conversationCleared(userId: string, payload: ChatConversationClearedPayload): void;
  receiptUpdated(participantIds: string[], receipt: ChatReceiptPayload): void;
};

export const noopRealtime: ChatRealtime = {
  messageNew() {},
  messageEdited() {},
  messageDeleted() {},
  conversationCleared() {},
  receiptUpdated() {},
};
