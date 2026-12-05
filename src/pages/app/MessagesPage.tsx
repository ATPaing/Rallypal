import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import type { AppOutletContext } from "../../components/AppShell/AppShell";
import {
  deleteChatMessage,
  deleteConversation,
  editChatMessage,
  fetchChanges,
  fetchThreadWith,
  fetchUnreadCount,
  listInbox,
  listMessages,
  markConversationRead,
  sendMessageToConversation,
  sendMessageToUser,
  type ChatMessage,
  type InboxItem,
} from "../../api/chat";
import { listFriends, type Friend } from "../../api/clubhouse";
import { useChatSocket } from "../../chat/ChatSocketProvider";
import styles from "./MessagesPage.module.css";
import appStyles from "./app.module.css";

function newClientMessageId() {
  return crypto.randomUUID();
}

function formatDay(iso: string) {
  const date = new Date(iso);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTime(iso: string) {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function dayKey(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function isToday(iso: string) {
  return dayKey(iso) === dayKey(new Date().toISOString());
}

function formatActionTime(actionIso: string, sentIso: string) {
  if (dayKey(actionIso) === dayKey(sentIso)) return formatTime(actionIso);
  return `${formatDay(actionIso)} ${formatTime(actionIso)}`;
}

function previewText(message: ChatMessage | null) {
  if (!message) return "No messages yet";
  if (message.deletedAt) return "Message deleted";
  return message.body;
}

function upsertMessage(list: ChatMessage[], message: ChatMessage) {
  const index = list.findIndex((row) => row.id === message.id);
  if (index === -1) return [...list, message].sort(compareMessages);
  const next = [...list];
  next[index] = message;
  return next;
}

function compareMessages(a: ChatMessage, b: ChatMessage) {
  const byTime = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function MessagesPage() {
  const { user } = useOutletContext<AppOutletContext>();
  const { userId: routeUserId } = useParams();
  const navigate = useNavigate();
  const {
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
    setUnreadTotal,
  } = useChatSocket();

  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [peerId, setPeerId] = useState<string | null>(routeUserId ?? null);
  const [peerName, setPeerName] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [canSend, setCanSend] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [deletingConversation, setDeletingConversation] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<{
    conversationId: string;
    peerUserId: string;
    peerUsername: string;
  } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [inboxMenuFor, setInboxMenuFor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginal, setEditingOriginal] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [playerQuery, setPlayerQuery] = useState("");
  const listRef = useRef<HTMLDivElement | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const syncedSince = useRef(new Date().toISOString());
  const typingThrottle = useRef(0);

  async function reloadInbox() {
    const [rows, friendRows, unread] = await Promise.all([listInbox(), listFriends(), fetchUnreadCount()]);
    setInbox(rows);
    setFriends(friendRows);
    setUnreadTotal(unread.total);
  }

  useEffect(() => {
    let active = true;
    reloadInbox().catch((err) => {
      if (active) setError(err instanceof AuthApiError ? err.message : "Could not load messages.");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setPeerId(routeUserId ?? null);
  }, [routeUserId]);

  useEffect(() => {
    if (!menuFor && !inboxMenuFor) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as HTMLElement | null;
      if (menuFor && target?.closest(`[data-message-menu="${menuFor}"]`)) return;
      if (inboxMenuFor && target?.closest(`[data-inbox-menu="${inboxMenuFor}"]`)) return;
      setMenuFor(null);
      setInboxMenuFor(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuFor(null);
        setInboxMenuFor(null);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuFor, inboxMenuFor]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (editingId) cancelEdit();
      else if (replyTo) cancelReply();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [editingId, replyTo]);

  useEffect(() => {
    setEditingId(null);
    setEditingOriginal("");
    setReplyTo(null);
    setDraft("");
    setMenuFor(null);
    if (!peerId) {
      setConversationId(null);
      setMessages([]);
      setPeerName("");
      setCanSend(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const thread = await fetchThreadWith(peerId);
        if (!active) return;
        setPeerName(thread.peer.username);
        setCanSend(thread.canSend);
        setConversationId(thread.conversationId);
        if (thread.conversationId) {
          const page = await listMessages(thread.conversationId);
          if (!active) return;
          setMessages(page.messages);
          setHasMore(page.hasMore);
          syncedSince.current = new Date().toISOString();
          for (const message of page.messages) {
            if (message.senderId !== peerId) continue;
            emitDelivered({ conversationId: thread.conversationId, messageId: message.id });
          }
          await maybeMarkRead(thread.conversationId, page.messages);
        } else {
          setMessages([]);
          setHasMore(false);
        }
      } catch (err) {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not open chat.");
      }
    })();
    return () => {
      active = false;
    };
  }, [peerId]);

  useEffect(() => {
    if (!lastMessageEvent) return;
    void reloadInbox();
    if (!conversationId || lastMessageEvent.conversationId !== conversationId) return;
    setMessages((current) => upsertMessage(current, lastMessageEvent));
    emitDelivered({ conversationId, messageId: lastMessageEvent.id });
    void maybeMarkRead(conversationId, [lastMessageEvent]);
  }, [lastMessageEvent]);

  useEffect(() => {
    if (!lastEditedEvent || !conversationId || lastEditedEvent.conversationId !== conversationId) return;
    setMessages((current) => upsertMessage(current, lastEditedEvent));
    void reloadInbox();
  }, [lastEditedEvent]);

  useEffect(() => {
    if (!lastDeletedEvent || !conversationId || lastDeletedEvent.conversationId !== conversationId) return;
    setMessages((current) => upsertMessage(current, lastDeletedEvent));
    void reloadInbox();
  }, [lastDeletedEvent]);

  useEffect(() => {
    if (!lastConversationClearedEvent) return;
    void reloadInbox();
    if (conversationId && lastConversationClearedEvent.conversationId === conversationId) {
      setConversationId(null);
      setMessages([]);
      navigate("/app/messages");
    }
  }, [lastConversationClearedEvent]);

  useEffect(() => {
    if (!lastReceiptEvent || !conversationId || lastReceiptEvent.conversationId !== conversationId) return;
    setMessages((current) =>
      current.map((message) => {
        if (message.senderId === lastReceiptEvent.userId) return message;
        return {
          ...message,
          status: statusFromReceipt(message, lastReceiptEvent),
        };
      }),
    );
  }, [lastReceiptEvent]);

  useEffect(() => {
    if (!conversationId) return;
    function onReconnect() {
      const since = syncedSince.current;
      fetchChanges(conversationId!, since)
        .then((changes) => {
          setMessages((current) => {
            let next = current;
            for (const message of changes.messages) next = upsertMessage(next, message);
            return next;
          });
          syncedSince.current = new Date().toISOString();
          void reloadInbox();
        })
        .catch(() => undefined);
    }
    window.addEventListener("online", onReconnect);
    return () => window.removeEventListener("online", onReconnect);
  }, [conversationId]);

  async function maybeMarkRead(activeConversationId: string, rows: ChatMessage[]) {
    if (document.visibilityState !== "visible") return;
    const incoming = [...rows].reverse().find((row) => !row.deletedAt && row.senderId !== undefined);
    // Mark the latest message in the open thread as read when tab is visible.
    const latest = rows[rows.length - 1];
    if (!latest) return;
    try {
      await markConversationRead(activeConversationId, latest.id);
      await reloadInbox();
    } catch {
      // Ignore if message belongs to self-only edge cases.
    }
    void incoming;
  }

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "visible" && conversationId && messages.length > 0) {
        void maybeMarkRead(conversationId, messages);
      }
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [conversationId, messages]);

  async function loadEarlier() {
    if (!conversationId || messages.length === 0) return;
    const page = await listMessages(conversationId, messages[0]?.id);
    setMessages((current) => {
      const merged = [...page.messages, ...current];
      const seen = new Set<string>();
      return merged.filter((row) => {
        if (seen.has(row.id)) return false;
        seen.add(row.id);
        return true;
      });
    });
    setHasMore(page.hasMore);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditingOriginal("");
    setDraft("");
  }

  function cancelReply() {
    setReplyTo(null);
  }

  function startReply(message: ChatMessage) {
    cancelEdit();
    setReplyTo(message);
    setMenuFor(null);
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }

  function startEdit(message: ChatMessage) {
    cancelReply();
    setEditingId(message.id);
    setEditingOriginal(message.body);
    setDraft(message.body);
    setMenuFor(null);
    requestAnimationFrame(() => composerInputRef.current?.focus());
  }

  async function onSend(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    if (editingId) {
      setSending(true);
      setError(null);
      try {
        const updated = await editChatMessage(editingId, text);
        setMessages((current) => upsertMessage(current, updated));
        cancelEdit();
        setMenuFor(null);
        await reloadInbox();
      } catch (err) {
        setError(err instanceof AuthApiError ? err.message : "Could not update message.");
      } finally {
        setSending(false);
      }
      return;
    }

    if (!peerId || !canSend) return;
    setSending(true);
    setError(null);
    const clientMessageId = newClientMessageId();
    const replyToMessageId = replyTo?.id ?? null;
    try {
      const saved = conversationId
        ? await sendMessageToConversation(conversationId, text, clientMessageId, replyToMessageId)
        : await sendMessageToUser(peerId, text, clientMessageId, replyToMessageId);
      setConversationId(saved.conversationId);
      setMessages((current) => upsertMessage(current, saved));
      setDraft("");
      cancelReply();
      typingThrottle.current = 0;
      emitTypingStop({ conversationId: saved.conversationId, peerUserId: peerId });
      await reloadInbox();
      requestAnimationFrame(() => {
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
      });
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Could not send message.");
    } finally {
      setSending(false);
    }
  }

  async function onDelete(messageId: string) {
    const updated = await deleteChatMessage(messageId);
    setMessages((current) => upsertMessage(current, updated));
    setMenuFor(null);
    await reloadInbox();
  }

  function requestDeleteConversation(targetConversationId: string, peerUserId: string, peerUsername: string) {
    setInboxMenuFor(null);
    setPendingDelete({ conversationId: targetConversationId, peerUserId, peerUsername });
  }

  async function confirmDeleteConversation() {
    if (!pendingDelete || deletingConversation) return;
    setDeletingConversation(true);
    setError(null);
    try {
      await deleteConversation(pendingDelete.conversationId);
      if (conversationId === pendingDelete.conversationId || peerId === pendingDelete.peerUserId) {
        setConversationId(null);
        setMessages([]);
        navigate("/app/messages");
      }
      setPendingDelete(null);
      await reloadInbox();
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : "Could not delete conversation.");
    } finally {
      setDeletingConversation(false);
    }
  }

  const showThread = Boolean(peerId);
  const peerTyping = Boolean(peerId && typingFromUserId === peerId);
  const showFullEmpty = inbox.length === 0 && friends.length === 0 && !showThread;
  const showFriendStarter = inbox.length === 0 && friends.length > 0;
  const findQuery = playerQuery.trim().toLowerCase();
  const findResults = useMemo(() => {
    if (!findQuery) return null;
    return friends.filter((friend) => friend.username.toLowerCase().includes(findQuery));
  }, [friends, findQuery]);

  const threadItems = useMemo(() => {
    const items: Array<
      | { type: "day"; key: string; label: string; dateLabel: string; today: boolean }
      | { type: "message"; key: string; message: ChatMessage }
    > = [];
    let lastDay = "";
    for (const message of messages) {
      const key = dayKey(message.createdAt);
      if (key !== lastDay) {
        const dateLabel = formatDay(message.createdAt);
        const today = isToday(message.createdAt);
        items.push({
          type: "day",
          key: `day-${key}`,
          label: today ? "Today" : dateLabel,
          dateLabel,
          today,
        });
        lastDay = key;
      }
      items.push({ type: "message", key: message.id, message });
    }
    return items;
  }, [messages]);

  return (
    <div className={styles.page} data-messages-page>
      <div className={styles.header}>
        <nav className={appStyles.crumbNav} aria-label="Breadcrumb">
          <Link className={appStyles.crumbLink} to="/app">
            Club
          </Link>
          <span className={appStyles.crumbSep} aria-hidden="true">
            /
          </span>
          <span className={appStyles.crumbCurrent}>Messages</span>
        </nav>
      </div>
      {error ? <p className={appStyles.error}>{error}</p> : null}

      {showFullEmpty ? (
        <div className={styles.emptyState}>
          <img className={styles.emptyArt} src="/images/club-map/chat_desk.svg" alt="" aria-hidden="true" />
          <h2 className={styles.emptyTitle}>No conversations yet</h2>
          <p className={styles.emptyCopy}>Message a friend to start your first chat.</p>
          <Link className={appStyles.button} to="/app/friends">
            Find friends
          </Link>
        </div>
      ) : (
      <div className={`${styles.layout} ${showThread ? styles.layoutThread : ""}`}>
        <section className={`${styles.inbox} ${showThread ? styles.inboxHiddenMobile : ""}`}>
          <form
            className={styles.inboxFind}
            onSubmit={(event) => {
              event.preventDefault();
              const first = findResults?.[0];
              if (!first) return;
              setPlayerQuery("");
              navigate(`/app/messages/with/${first.id}`);
            }}
          >
            <label className={styles.inboxFindLabel} htmlFor="messages-find-player">
              Find a player
            </label>
            <input
              id="messages-find-player"
              value={playerQuery}
              placeholder="Search friends to chat"
              autoComplete="off"
              onChange={(event) => setPlayerQuery(event.target.value)}
            />
          </form>
          <div className={styles.inboxList}>
            {findResults ? (
              findResults.length === 0 ? (
                <p className={styles.findEmpty}>No friends match “{playerQuery.trim()}”.</p>
              ) : (
                findResults.map((friend) => (
                  <button
                    key={friend.id}
                    type="button"
                    className={`${styles.inboxRow} ${peerId === friend.id ? styles.inboxRowActive : ""}`}
                    onClick={() => {
                      setPlayerQuery("");
                      navigate(`/app/messages/with/${friend.id}`);
                    }}
                  >
                    <span className={styles.avatarWrap}>
                      <span className={styles.avatar}>{friend.username.slice(0, 1).toUpperCase()}</span>
                      {onlineByUserId[friend.id] ? (
                        <span className={styles.onlineDot} aria-label="Online" />
                      ) : (
                        <span className={styles.offlineDot} aria-label="Offline" />
                      )}
                    </span>
                    <span className={styles.inboxCopy}>
                      <strong>{friend.username}</strong>
                      <span className={styles.preview}>Start chat</span>
                    </span>
                  </button>
                ))
              )
            ) : showFriendStarter ? (
              friends.map((friend) => (
                <button
                  key={friend.id}
                  type="button"
                  className={`${styles.inboxRow} ${peerId === friend.id ? styles.inboxRowActive : ""}`}
                  onClick={() => navigate(`/app/messages/with/${friend.id}`)}
                >
                  <span className={styles.avatarWrap}>
                    <span className={styles.avatar}>{friend.username.slice(0, 1).toUpperCase()}</span>
                    {onlineByUserId[friend.id] ? (
                      <span className={styles.onlineDot} aria-label="Online" />
                    ) : (
                      <span className={styles.offlineDot} aria-label="Offline" />
                    )}
                  </span>
                  <span className={styles.inboxCopy}>
                    <strong>{friend.username}</strong>
                    <span className={styles.preview}>Tap to start chatting</span>
                  </span>
                </button>
              ))
            ) : (
              inbox.map((item) => (
                <div
                  key={item.id}
                  className={`${styles.inboxRow} ${peerId === item.peer.id ? styles.inboxRowActive : ""}`}
                >
                  <button
                    type="button"
                    className={styles.inboxRowMain}
                    onClick={() => navigate(`/app/messages/with/${item.peer.id}`)}
                  >
                    <span className={styles.avatarWrap}>
                      <span className={styles.avatar}>{item.peer.username.slice(0, 1).toUpperCase()}</span>
                      {onlineByUserId[item.peer.id] ? (
                        <span className={styles.onlineDot} aria-label="Online" />
                      ) : null}
                    </span>
                    <span className={styles.inboxCopy}>
                      <strong>{item.peer.username}</strong>
                      <span className={styles.preview}>{previewText(item.lastMessage)}</span>
                    </span>
                    {item.unreadCount > 0 ? <span className={styles.unread}>{item.unreadCount}</span> : null}
                  </button>
                  <div className={styles.inboxMenuWrap} data-inbox-menu={item.id}>
                    <button
                      type="button"
                      className={styles.inboxMenuButton}
                      aria-label={`Chat options for ${item.peer.username}`}
                      aria-expanded={inboxMenuFor === item.id}
                      disabled={deletingConversation}
                      onClick={(event) => {
                        event.stopPropagation();
                        setMenuFor(null);
                        setInboxMenuFor((current) => (current === item.id ? null : item.id));
                      }}
                    >
                      ···
                    </button>
                    {inboxMenuFor === item.id ? (
                      <div className={styles.inboxMenu} role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={deletingConversation}
                          onClick={() => requestDeleteConversation(item.id, item.peer.id, item.peer.username)}
                        >
                          Delete chat
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className={`${styles.thread} ${showThread ? "" : styles.threadHiddenMobile}`}>
          {!showThread ? (
            <div className={styles.threadEmpty}>
              <p className={styles.threadEmptyTitle}>{showFriendStarter ? "Start a chat" : "Pick a chat"}</p>
              <p>
                {showFriendStarter
                  ? "Tap on a friend to chat."
                  : "Select a conversation from the left to keep talking."}
              </p>
            </div>
          ) : (
            <>
              <div className={styles.threadHeader}>
                <button
                  className={styles.back}
                  type="button"
                  aria-label="Back to messages"
                  onClick={() => navigate("/app/messages")}
                >
                  ←
                </button>
                <div className={styles.threadTitle}>
                  <span className={styles.avatarWrap}>
                    <span className={styles.avatar}>{peerName.slice(0, 1).toUpperCase() || "?"}</span>
                    {peerId ? (
                      <span
                        className={onlineByUserId[peerId] ? styles.onlineDot : styles.offlineDot}
                        aria-label={onlineByUserId[peerId] ? "Online" : "Offline"}
                      />
                    ) : null}
                  </span>
                  <div>
                    <strong>{peerName || "Chat"}</strong>
                    {peerId ? (
                      <p className={onlineByUserId[peerId] ? styles.onlineLabel : styles.offlineLabel}>
                        {onlineByUserId[peerId] ? "Online" : "Offline"}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className={styles.messageList} ref={listRef}>
                {hasMore ? (
                  <button className={styles.loadEarlier} type="button" onClick={() => void loadEarlier()}>
                    Load earlier messages
                  </button>
                ) : null}
                {threadItems.map((item) =>
                  item.type === "day" ? (
                    <div key={item.key} className={styles.dayDivider}>
                      <span className={styles.dayDividerLabel}>{item.label}</span>
                      {item.today ? <span className={styles.dayDividerDate}>{item.dateLabel}</span> : null}
                    </div>
                  ) : (
                    <div
                      key={item.key}
                      className={`${styles.messageRow} ${
                        item.message.senderId === user.id ? styles.messageRowMine : styles.messageRowTheirs
                      }`}
                    >
                      <article
                        data-message-id={item.message.id}
                        className={`${styles.bubble} ${item.message.senderId === user.id ? styles.bubbleMine : ""} ${
                          item.message.deletedAt ? styles.bubbleDeleted : ""
                        } ${
                          replyTo?.id === item.message.id || editingId === item.message.id ? styles.focusedBubble : ""
                        }`}
                      >
                        {item.message.deletedAt ? (
                          <p className={styles.deleted}>Message deleted</p>
                        ) : (
                          <>
                            {item.message.replyTo ? (
                              <button
                                type="button"
                                className={styles.replyQuote}
                                onClick={() => scrollToMessage(item.message.replyTo!.id)}
                              >
                                <span className={styles.replyQuoteLabel}>
                                  {item.message.replyTo.senderId === user.id ? "You" : peerName || "Reply"}
                                </span>
                                <span className={styles.replyQuoteBody}>
                                  {item.message.replyTo.deletedAt ? "Message deleted" : item.message.replyTo.body}
                                </span>
                              </button>
                            ) : null}
                            <p>{item.message.body}</p>
                          </>
                        )}
                        <footer className={styles.meta}>
                          <time dateTime={item.message.createdAt}>{formatTime(item.message.createdAt)}</time>
                          {item.message.editedAt && !item.message.deletedAt ? (
                            <span>
                              Edited{" "}
                              <time dateTime={item.message.editedAt}>
                                {formatActionTime(item.message.editedAt, item.message.createdAt)}
                              </time>
                            </span>
                          ) : null}
                          {item.message.deletedAt ? (
                            <span>
                              Deleted{" "}
                              <time dateTime={item.message.deletedAt}>
                                {formatActionTime(item.message.deletedAt, item.message.createdAt)}
                              </time>
                            </span>
                          ) : null}
                          {item.message.senderId === user.id && !item.message.deletedAt && item.message.status ? (
                            <span className={styles.status}>{item.message.status}</span>
                          ) : null}
                          {item.message.senderId === user.id && !item.message.deletedAt ? (
                            <div className={styles.menuWrap} data-message-menu={item.message.id}>
                              <button
                                type="button"
                                className={styles.menuButton}
                                aria-label="Message options"
                                aria-expanded={menuFor === item.message.id}
                                onClick={() =>
                                  setMenuFor((current) => (current === item.message.id ? null : item.message.id))
                                }
                              >
                                ···
                              </button>
                              {menuFor === item.message.id ? (
                                <div className={styles.menu} role="menu">
                                  <button type="button" role="menuitem" onClick={() => startEdit(item.message)}>
                                    Edit
                                  </button>
                                  <button type="button" role="menuitem" onClick={() => void onDelete(item.message.id)}>
                                    Delete
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </footer>
                      </article>
                      {!item.message.deletedAt ? (
                        <button
                          type="button"
                          className={styles.replyAction}
                          aria-label="Reply"
                          onClick={() => startReply(item.message)}
                        >
                          ↩
                        </button>
                      ) : null}
                    </div>
                  ),
                )}
              </div>

              {peerTyping ? (
                <p className={styles.typing} key={typingSeq}>
                  {peerName || "They"} is typing ...
                </p>
              ) : null}

              {editingId ? (
                <div className={styles.editBanner}>
                  <div className={styles.editBannerCopy}>
                    <p className={styles.editBannerLabel}>Editing message</p>
                    <p className={styles.editBannerOriginal}>{editingOriginal}</p>
                  </div>
                  <button className={styles.editBannerClose} type="button" aria-label="Cancel edit" onClick={cancelEdit}>
                    ×
                  </button>
                </div>
              ) : replyTo ? (
                <div className={styles.editBanner}>
                  <div className={styles.editBannerCopy}>
                    <p className={styles.editBannerLabel}>
                      Replying to {replyTo.senderId === user.id ? "yourself" : peerName || "message"}
                    </p>
                    <p className={styles.editBannerOriginal}>
                      {replyTo.deletedAt ? "Message deleted" : replyTo.body}
                    </p>
                  </div>
                  <button className={styles.editBannerClose} type="button" aria-label="Cancel reply" onClick={cancelReply}>
                    ×
                  </button>
                </div>
              ) : null}

              <form className={styles.composer} onSubmit={onSend}>
                <input
                  ref={composerInputRef}
                  value={draft}
                  disabled={sending || (!editingId && !canSend)}
                  placeholder={
                    editingId
                      ? "Edit your message"
                      : replyTo
                        ? "Write a reply"
                        : canSend
                          ? "Write a message"
                          : "Messaging is disabled"
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft(value);
                    if (editingId || !peerId) return;
                    if (!value.trim()) {
                      emitTypingStop({ conversationId: conversationId ?? undefined, peerUserId: peerId });
                      return;
                    }
                    const now = Date.now();
                    if (now - typingThrottle.current > 700) {
                      typingThrottle.current = now;
                      emitTyping({ conversationId: conversationId ?? undefined, peerUserId: peerId });
                    }
                  }}
                />
                <button
                  className={appStyles.button}
                  type="submit"
                  disabled={sending || !draft.trim() || (!editingId && !canSend)}
                >
                  {editingId ? "Update" : "Send"}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
      )}

      {pendingDelete ? (
        <div
          className={appStyles.modalBackdrop}
          role="presentation"
          onClick={() => {
            if (!deletingConversation) setPendingDelete(null);
          }}
        >
          <div
            className={`${appStyles.modal} ${styles.deleteModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-chat-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={appStyles.modalHeader}>
              <h2 id="delete-chat-title" className={appStyles.modalTitle}>
                Delete chat
              </h2>
              <button
                type="button"
                className={appStyles.modalClose}
                aria-label="Close"
                disabled={deletingConversation}
                onClick={() => setPendingDelete(null)}
              >
                ×
              </button>
            </div>
            <p className={styles.deleteModalCopy}>
              Clear your chat with <strong>{pendingDelete.peerUsername}</strong>? This removes the history only for
              you. They keep their copy, and this cannot be undone on your side.
            </p>
            <div className={`${appStyles.modalActionsEnd} ${styles.deleteModalActions}`}>
              <button
                type="button"
                className={appStyles.ghost}
                disabled={deletingConversation}
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={appStyles.dangerSolid}
                disabled={deletingConversation}
                onClick={() => void confirmDeleteConversation()}
              >
                {deletingConversation ? "Clearing…" : "Clear for me"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function statusFromReceipt(
  message: ChatMessage,
  receipt: { lastReceivedMessageId: string | null; lastReadMessageId: string | null },
): ChatMessage["status"] {
  if (receipt.lastReadMessageId === message.id) return "read";
  if (receipt.lastReceivedMessageId === message.id) return "received";
  return message.status ?? "sent";
}

function scrollToMessage(messageId: string) {
  document.querySelector(`[data-message-id="${messageId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}
