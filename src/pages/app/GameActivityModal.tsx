import { useEffect, useState } from "react";
import { AuthApiError } from "../../api/auth";
import { listGameLogs, type GameLog, type GameSummary } from "../../api/clubhouse";
import styles from "./app.module.css";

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

function formatLogDate(iso: string) {
  const date = new Date(iso);
  const dayName = date.toLocaleDateString(undefined, { weekday: "long" });
  const month = date.toLocaleDateString(undefined, { month: "long" });
  return `${ordinalDay(date.getDate())} ${month}, ${date.getFullYear()} (${dayName})`;
}

function formatLogTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
}

function activityTitle(type: string) {
  switch (type) {
    case "GAME_CREATED":
      return "Game created";
    case "GAME_UPDATED":
      return "Game updated";
    case "PLAYER_JOINED":
      return "Player joined";
    default:
      return type
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/^./, (ch) => ch.toUpperCase());
  }
}

type SortOrder = "oldest" | "newest";

const CHANGE_LABELS: Record<string, string> = {
  gameTitle: "the title",
  description: "the description",
  location: "the location",
  startTime: "the start time",
  endTime: "the end time",
  maxParticipants: "the maximum participants",
};

function activityLines(log: GameLog, game: GameSummary): string[] {
  const actor = log.actor.username;
  if (log.type === "GAME_CREATED") {
    const start = new Date(game.startTime);
    const end = new Date(game.endTime);
    const day = `${start.getDate()} ${start.toLocaleDateString(undefined, { month: "long" })}`;
    const time = `${start.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}–${end.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}`;
    const fee = game.fees === "free" ? "Free" : `£${game.fees} per player`;
    return [`${actor} created ${game.gameTitle}.`, `${day} · ${time} · ${fee}`];
  }
  if (log.type === "GAME_UPDATED") {
    const changes =
      log.changes && typeof log.changes === "object" && !Array.isArray(log.changes)
        ? (log.changes as Record<string, unknown>)
        : {};
    const keys = Object.keys(changes).filter((key) => key in CHANGE_LABELS);
    const what = keys.length > 0 ? keys.map((key) => CHANGE_LABELS[key]).join(", ") : "the game";
    const lines = [`${actor} updated ${what}.`];
    for (const key of keys) {
      const value = changes[key];
      if ((key === "location" || key === "gameTitle" || key === "description") && typeof value === "string" && value) {
        lines.push(value);
      }
      if (key === "maxParticipants" && typeof value === "number") {
        lines.push(`${value} places`);
      }
    }
    if (log.reason) lines.push(log.reason);
    return lines;
  }
  if (log.type === "PLAYER_JOINED") {
    const lines = [`${actor} joined the game.`, "Place confirmed."];
    if (log.reason) lines.push(log.reason);
    return lines;
  }
  const lines = [`${actor} · ${activityTitle(log.type)}`];
  if (log.reason) lines.push(log.reason);
  return lines;
}

export function GameActivityModal({
  game,
  open,
  onClose,
}: {
  game: GameSummary;
  open: boolean;
  onClose: () => void;
}) {
  const [logs, setLogs] = useState<GameLog[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("oldest");
  const sortedLogs = [...logs].sort((a, b) => {
    const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    return sortOrder === "oldest" ? diff : -diff;
  });

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(null);
    listGameLogs(game.id)
      .then((data) => {
        if (active) setLogs(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load activity.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, game.id]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className={styles.modalBackdrop} role="presentation" onClick={onClose}>
      <div
        className={`${styles.modal} ${styles.activityModal}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-activity-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.modalHeader}>
          <div>
            <p className={styles.eyebrow}>{game.gameTitle}</p>
            <h2 id="game-activity-title" className={styles.modalTitle}>
              Game activity
            </h2>
            <p className={styles.lede}>Every change, in one place.</p>
          </div>
          <button className={styles.modalClose} type="button" onClick={onClose} aria-label="Close activity">
            ×
          </button>
        </div>

        <div className={styles.activityMeta}>
          <span>{sortOrder === "oldest" ? "Oldest first" : "Newest first"}</span>
          <div className={styles.activitySort}>
            <div className={styles.mailboxFilter} role="group" aria-label="Sort activity">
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
            <span>
              {logs.length} {logs.length === 1 ? "event" : "events"}
            </span>
          </div>
        </div>

        {error ? <p className={styles.error}>{error}</p> : null}
        {loading ? <p className={styles.empty}>Loading activity…</p> : null}
        {!loading && !error && logs.length === 0 ? <p className={styles.empty}>No activity yet.</p> : null}

        {logs.length > 0 ? (
          <div className={styles.activityList}>
            {sortedLogs.map((log) => (
              <article key={log.id} className={styles.activityItem}>
                <div className={styles.activityItemHead}>
                  <span>{formatLogDate(log.createdAt)}</span>
                  <span>{formatLogTime(log.createdAt)}</span>
                </div>
                <strong className={styles.activityItemTitle}>{activityTitle(log.type)}</strong>
                {activityLines(log, game).map((line, index) => (
                  <p key={index} className={styles.activityLine}>
                    {line}
                  </p>
                ))}
              </article>
            ))}
          </div>
        ) : null}

        <div className={styles.activityFooter}>
          <span>Press Esc to close</span>
          <button className={styles.button} type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
