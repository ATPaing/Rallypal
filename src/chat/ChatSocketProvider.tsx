import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { io, type Socket } from "socket.io-client";
import { API_BASE_URL } from "../api/auth";
import type { ChatMessage, ChatReceipt } from "../api/chat";

type PresenceMap = Record<string, boolean>;

type ChatSocketContextValue = {
  socket: Socket | null;
  onlineByUserId: PresenceMap;
  typingFromUserId: string | null;
  typingSeq: number;
  lastMessageEvent: ChatMessage | null;
  lastEditedEvent: ChatMessage | null;
  lastDeletedEvent: ChatMessage | null;
  lastConversationClearedEvent: { conversationId: string } | null;
  lastReceiptEvent: ChatReceipt | null;
  emitTyping: (payload: { conversationId?: string; peerUserId?: string }) => void;
  emitTypingStop: (payload: { conversationId?: string; peerUserId?: string }) => void;
  emitDelivered: (payload: { conversationId: string; messageId: string }) => void;
  refreshUnread: () => void;
  unreadTotal: number;
  setUnreadTotal: (value: number) => void;
};

const ChatSocketContext = createContext<ChatSocketContextValue | null>(null);

export function ChatSocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [onlineByUserId, setOnlineByUserId] = useState<PresenceMap>({});
  const [typingFromUserId, setTypingFromUserId] = useState<string | null>(null);
  const [typingSeq, setTypingSeq] = useState(0);
  const [lastMessageEvent, setLastMessageEvent] = useState<ChatMessage | null>(null);
  const [lastEditedEvent, setLastEditedEvent] = useState<ChatMessage | null>(null);
  const [lastDeletedEvent, setLastDeletedEvent] = useState<ChatMessage | null>(null);
  const [lastConversationClearedEvent, setLastConversationClearedEvent] = useState<{
    conversationId: string;
  } | null>(null);
  const [lastReceiptEvent, setLastReceiptEvent] = useState<ChatReceipt | null>(null);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const typingTimer = useRef<number | null>(null);

  useEffect(() => {
    const instance = io(API_BASE_URL || undefined, {
      withCredentials: true,
      transports: ["websocket", "polling"],
    });
    setSocket(instance);

    instance.on("presence:snapshot", (payload: { onlineUserIds: string[] }) => {
      const next: PresenceMap = {};
      for (const id of payload.onlineUserIds ?? []) next[id] = true;
      setOnlineByUserId(next);
    });
    instance.on("presence:update", (payload: { userId: string; online: boolean }) => {
      setOnlineByUserId((current) => ({ ...current, [payload.userId]: payload.online }));
    });
    instance.on("typing", (payload: { fromUserId: string }) => {
      setTypingFromUserId(payload.fromUserId);
      setTypingSeq((value) => value + 1);
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      typingTimer.current = window.setTimeout(() => {
        setTypingFromUserId(null);
      }, 2500);
    });
    instance.on("typing:stop", (payload: { fromUserId: string }) => {
      setTypingFromUserId((current) => (current === payload.fromUserId ? null : current));
    });
    instance.on("message:new", (message: ChatMessage) => {
      setLastMessageEvent(message);
      setTypingFromUserId((current) => (current === message.senderId ? null : current));
    });
    instance.on("message:edited", (message: ChatMessage) => setLastEditedEvent(message));
    instance.on("message:deleted", (message: ChatMessage) => setLastDeletedEvent(message));
    instance.on("conversation:cleared", (payload: { conversationId: string }) => {
      setLastConversationClearedEvent(payload);
    });
    instance.on("receipt:updated", (receipt: ChatReceipt) => setLastReceiptEvent(receipt));

    return () => {
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      instance.disconnect();
      setSocket(null);
    };
  }, []);

  const emitTyping = useCallback(
    (payload: { conversationId?: string; peerUserId?: string }) => {
      socket?.emit("typing", payload);
    },
    [socket],
  );
  const emitTypingStop = useCallback(
    (payload: { conversationId?: string; peerUserId?: string }) => {
      socket?.emit("typing:stop", payload);
    },
    [socket],
  );
  const emitDelivered = useCallback(
    (payload: { conversationId: string; messageId: string }) => {
      socket?.emit("message:delivered", payload);
    },
    [socket],
  );
  const refreshUnread = useCallback(() => {
    // Consumers reload; kept for API symmetry.
  }, []);

  const value = useMemo(
    () => ({
      socket,
      onlineByUserId,
      typingFromUserId,
      typingSeq,
      lastMessageEvent,
      lastEditedEvent,
      lastDeletedEvent,
      lastConversationClearedEvent,
      lastReceiptEvent,
      emitTyping,
      emitTypingStop,
      emitDelivered,
      refreshUnread,
      unreadTotal,
      setUnreadTotal,
    }),
    [
      socket,
      onlineByUserId,
      typingFromUserId,
      typingSeq,
      lastMessageEvent,
      lastEditedEvent,
      lastDeletedEvent,
      lastConversationClearedEvent,
      lastReceiptEvent,
      emitTyping,
      emitTypingStop,
      emitDelivered,
      refreshUnread,
      unreadTotal,
    ],
  );

  return <ChatSocketContext.Provider value={value}>{children}</ChatSocketContext.Provider>;
}

export function useChatSocket() {
  const value = useContext(ChatSocketContext);
  if (!value) throw new Error("useChatSocket must be used within ChatSocketProvider");
  return value;
}
