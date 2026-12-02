import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import {
  listGameInvitations,
  respondToGameInvitation,
  type GameInvitation,
} from "../../api/clubhouse";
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

function formatGroupDate(date: Date) {
  const dayName = date.toLocaleDateString(undefined, { weekday: "long" });
  const month = date.toLocaleDateString(undefined, { month: "long" });
  return `${ordinalDay(date.getDate())} ${month}, ${date.getFullYear()} (${dayName})`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: true });
}

function formatGameSchedule(invitation: GameInvitation) {
  const start = new Date(invitation.game.startTime);
  const month = start.toLocaleDateString(undefined, { month: "long" });
  return `${ordinalDay(start.getDate())} ${month}, ${start.getFullYear()} · ${formatTime(invitation.game.startTime)} – ${formatTime(invitation.game.endTime)}`;
}

type InvitationGroup = { key: string; date: Date; items: GameInvitation[] };
type SortOrder = "newest" | "oldest";

function groupInvitations(invitations: GameInvitation[], sortOrder: SortOrder): InvitationGroup[] {
  const direction = sortOrder === "newest" ? -1 : 1;
  const sorted = [...invitations].sort(
    (a, b) => direction * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
  );
  const groups = new Map<string, InvitationGroup>();
  for (const invitation of sorted) {
    const created = new Date(invitation.createdAt);
    const key = `${created.getFullYear()}-${created.getMonth()}-${created.getDate()}`;
    const group = groups.get(key);
    if (group) {
      group.items.push(invitation);
    } else {
      groups.set(key, {
        key,
        date: new Date(created.getFullYear(), created.getMonth(), created.getDate()),
        items: [invitation],
      });
    }
  }
  return [...groups.values()].sort((a, b) => direction * (a.date.getTime() - b.date.getTime()));
}

export function InvitationsPage() {
  const [invitations, setInvitations] = useState<GameInvitation[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");

  async function reload() {
    setInvitations(await listGameInvitations());
  }

  async function respond(invitation: GameInvitation, response: "accept" | "reject") {
    setError(null);
    setRespondingId(invitation.id);
    try {
      await respondToGameInvitation(invitation.id, response);
      await reload();
    } catch (err) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : response === "accept"
            ? "Could not accept."
            : "Could not reject.",
      );
      try {
        await reload();
      } catch {
        if (err instanceof AuthApiError && err.code === "GAME_UNAVAILABLE") {
          setInvitations((current) => current.filter((item) => item.id !== invitation.id));
        }
      }
    } finally {
      setRespondingId(null);
    }
  }

  useEffect(() => {
    let active = true;
    reload().catch((err) => {
      if (active) setError(err instanceof AuthApiError ? err.message : "Could not load invitations.");
    });
    return () => {
      active = false;
    };
  }, []);

  const groups = groupInvitations(invitations, sortOrder);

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
            <span className={styles.crumbCurrent}>Invitations</span>
          </nav>
          <h1 className={styles.title}>Game invites</h1>
          <p className={styles.lede}>Accept or reject invitations from your friends.</p>
        </div>
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
      {invitations.length === 0 ? (
        <p className={styles.empty}>No pending invitations.</p>
      ) : (
        <>
          <div className={styles.activityMeta}>
            <span>{sortOrder === "newest" ? "Newest first" : "Oldest first"}</span>
            <div className={styles.mailboxFilter} role="group" aria-label="Sort invitations">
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
                    {group.items.length} {group.items.length === 1 ? "invitation" : "invitations"}
                  </span>
                </div>
                <div className={`${styles.activityList} ${styles.mailboxList}`}>
                  {group.items.map((invitation) => (
                    <article key={invitation.id} className={`${styles.activityItem} ${styles.invitationItem}`}>
                      <div className={styles.invitationContent}>
                        <span className={styles.mailboxItemHead}>
                          <span>{formatTime(invitation.createdAt)}</span>
                          {invitation.game.deleted ? (
                            <span className={styles.invitationDeleted}>Deleted by host</span>
                          ) : null}
                        </span>
                        <strong className={styles.activityItemTitle}>{invitation.game.gameTitle}</strong>
                        <span className={styles.activityLine}>{formatGameSchedule(invitation)}</span>
                        <span className={styles.activityLine}>
                          {invitation.game.location} · Hosted by {invitation.game.host?.username ?? "host"}
                        </span>
                      </div>
                      <div className={styles.actions}>
                        <button
                          className={styles.button}
                          type="button"
                          disabled={respondingId === invitation.id}
                          onClick={() => void respond(invitation, "accept")}
                        >
                          Accept
                        </button>
                        <button
                          className={styles.ghost}
                          type="button"
                          disabled={respondingId === invitation.id}
                          onClick={() => void respond(invitation, "reject")}
                        >
                          Reject
                        </button>
                      </div>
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
