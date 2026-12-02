import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "../../api/clubhouse";
import styles from "./app.module.css";

function notificationLabel(item: NotificationItem) {
  if (item.type === "FRIEND_REQUEST_RECEIVED" && item.friendRequest) {
    return `Friend request from ${item.friendRequest.sender.username}`;
  }
  if (item.type === "FRIEND_REQUEST_ACCEPTED" && item.friendRequest) {
    return `Friend request accepted by ${item.friendRequest.recipient.username}`;
  }
  if (item.type === "GAME_INVITED" && item.game?.host) {
    return `Invited by ${item.game.host.username} to ${item.game.gameTitle}`;
  }
  if (item.type === "GAME_INVITED") return "Game invitation";
  if (item.type === "GAME_UPDATED") return "Game updated";
  if (item.type === "GAME_DELETED") return "Game deleted";
  return item.type.replaceAll("_", " ");
}

function ordinalDay(day: number) {
  const rem100 = day % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

function formatGroupDate(date: Date) {
  const dayName = date.toLocaleDateString(undefined, { weekday: "long" });
  const month = date.toLocaleDateString(undefined, { month: "long" });
  return `${ordinalDay(date.getDate())} ${month}, ${date.getFullYear()} (${dayName})`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: true });
}

function formatGameDate(iso: string) {
  const date = new Date(iso);
  const month = date.toLocaleDateString(undefined, { month: "long" });
  return `${ordinalDay(date.getDate())} ${month}, ${date.getFullYear()}`;
}

type NotificationGroup = { key: string; date: Date; items: NotificationItem[] };
type SortOrder = "newest" | "oldest";

function groupNotifications(items: NotificationItem[], sortOrder: SortOrder): NotificationGroup[] {
  const direction = sortOrder === "newest" ? -1 : 1;
  const sorted = [...items].sort(
    (a, b) => direction * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
  );
  const groups = new Map<string, NotificationGroup>();
  for (const item of sorted) {
    const created = new Date(item.createdAt);
    const key = `${created.getFullYear()}-${created.getMonth()}-${created.getDate()}`;
    const group = groups.get(key);
    if (group) {
      group.items.push(item);
    } else {
      groups.set(key, {
        key,
        date: new Date(created.getFullYear(), created.getMonth(), created.getDate()),
        items: [item],
      });
    }
  }
  return [...groups.values()].sort((a, b) => direction * (a.date.getTime() - b.date.getTime()));
}

function notificationMetaName(item: NotificationItem) {
  if (item.type === "FRIEND_REQUEST_RECEIVED" || item.type === "FRIEND_REQUEST_ACCEPTED") {
    return null;
  }
  return item.friendRequest ? item.friendRequest.sender.username : null;
}

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pendingAll, setPendingAll] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");

  useEffect(() => {
    let active = true;
    listNotifications()
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load notifications.");
      });
    return () => {
      active = false;
    };
  }, []);

  const groups = groupNotifications(items, sortOrder);

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <nav className={styles.crumbNav} aria-label="Breadcrumb">
            <Link className={styles.crumbLink} to="/app">
              Club
            </Link>
            <span className={styles.crumbSep} aria-hidden="true">
              /
            </span>
            <span className={styles.crumbCurrent}>Notifications</span>
          </nav>
          <h1 className={styles.title}>Updates</h1>
          <p className={styles.lede}>Invites, friend requests, and game changes.</p>
        </div>
        <div className={styles.headerActions}>
          <button
            className={styles.ghost}
            type="button"
            disabled={pendingAll || items.every((item) => item.readAt)}
            onClick={async () => {
              setError(null);
              setPendingAll(true);
              try {
                await markAllNotificationsRead();
                const readAt = new Date().toISOString();
                setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? readAt })));
              } catch (err) {
                setError(err instanceof AuthApiError ? err.message : "Could not mark notifications as read.");
              } finally {
                setPendingAll(false);
              }
            }}
          >
            Read all
          </button>
        </div>
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
      {items.length === 0 ? (
        <p className={styles.empty}>No notifications yet.</p>
      ) : (
        <>
          <div className={styles.activityMeta}>
            <span>{sortOrder === "newest" ? "Newest first" : "Oldest first"}</span>
            <div className={styles.mailboxFilter} role="group" aria-label="Sort notifications">
              <button
                className={
                  sortOrder === "oldest"
                    ? `${styles.mailboxFilterButton} ${styles.mailboxFilterButtonActive}`
                    : styles.mailboxFilterButton
                }
                type="button"
                aria-pressed={sortOrder === "oldest"}
                onClick={() => setSortOrder("oldest")}
              >
                Oldest
              </button>
              <button
                className={
                  sortOrder === "newest"
                    ? `${styles.mailboxFilterButton} ${styles.mailboxFilterButtonActive}`
                    : styles.mailboxFilterButton
                }
                type="button"
                aria-pressed={sortOrder === "newest"}
                onClick={() => setSortOrder("newest")}
              >
                Newest
              </button>
            </div>
          </div>
          <div className={styles.mailboxGroups}>
            {groups.map((group) => (
              <section key={group.key} className={styles.mailboxGroup}>
                <div className={styles.mailboxGroupHead}>
                  <span>{formatGroupDate(group.date)}</span>
                  <span>
                    {group.items.length} {group.items.length === 1 ? "notification" : "notifications"}
                  </span>
                </div>
                <div className={`${styles.activityList} ${styles.mailboxList}`}>
                  {group.items.map((item) => (
                    <article key={item.id} className={styles.activityItem}>
                      <button
                        className={`${styles.notificationButton} ${styles.mailboxButton}`}
                        type="button"
                        onClick={async () => {
                          if (item.readAt) return;
                          setError(null);
                          try {
                            await markNotificationRead(item.id);
                            const readAt = new Date().toISOString();
                            setItems((current) =>
                              current.map((entry) => (entry.id === item.id ? { ...entry, readAt } : entry)),
                            );
                          } catch (err) {
                            setError(
                              err instanceof AuthApiError ? err.message : "Could not mark notification as read.",
                            );
                          }
                        }}
                      >
                        <span className={styles.mailboxItemHead}>
                          <span>{formatTime(item.createdAt)}</span>
                          {item.readAt ? null : <span className={styles.mailboxUnread}>Unread</span>}
                        </span>
                        <strong className={styles.activityItemTitle}>{notificationLabel(item)}</strong>
                        {item.game && item.type !== "GAME_INVITED" ? (
                          <>
                            <span className={styles.activityLine}>{item.game.gameTitle}</span>
                            {item.game.location ? (
                              <span className={styles.activityLine}>{item.game.location}</span>
                            ) : null}
                          </>
                        ) : null}
                        {item.type === "GAME_INVITED" && item.game ? (
                          <>
                            {item.game.location ? (
                              <span className={styles.activityLine}>Location: {item.game.location}</span>
                            ) : null}
                            {item.game.startTime ? (
                              <span className={styles.activityLine}>Date: {formatGameDate(item.game.startTime)}</span>
                            ) : null}
                            {item.game.startTime ? (
                              <span className={styles.activityLine}>
                                Time: {formatTime(item.game.startTime)}
                                {item.game.endTime ? ` – ${formatTime(item.game.endTime)}` : ""}
                              </span>
                            ) : null}
                          </>
                        ) : null}
                        {notificationMetaName(item) ? (
                          <span className={styles.activityLine}>{notificationMetaName(item)}</span>
                        ) : null}
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
