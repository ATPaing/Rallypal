import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import { listGames, type GameSummary } from "../../api/clubhouse";
import { CreateGameModal } from "./CreateGameModal";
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

function formatGameParts(game: GameSummary) {
  const start = new Date(game.startTime);
  const end = new Date(game.endTime);
  const dayName = start.toLocaleDateString(undefined, { weekday: "long" });
  const month = start.toLocaleDateString(undefined, { month: "long" });
  const year = start.getFullYear();
  return {
    date: `${ordinalDay(start.getDate())} ${month}, ${year} (${dayName})`,
    time: `${start.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })} – ${end.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    })}`,
  };
}

const PERIOD_LABELS = {
  upcoming: "Upcoming matches",
  current: "Current matches",
  past: "Past matches",
  deleted: "Deleted matches",
} as const;

function roleLabel(game: GameSummary) {
  if (game.deleted) return "Deleted";
  if (game.period === "current") return "In progress";
  if (game.period === "past") return game.role === "host" ? "You hosted" : "You played";
  return game.role === "host" ? "You're hosting" : "You're playing";
}

type SortOrder = "oldest" | "newest";

export function GamesPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState<"upcoming" | "current" | "past" | "deleted">("upcoming");
  const [games, setGames] = useState<GameSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("oldest");

  const visibleGames =
    period === "deleted" ? games.filter((game) => game.deleted) : games.filter((game) => !game.deleted);
  const sortedGames = [...visibleGames].sort((a, b) => {
    const diff = new Date(a.startTime).getTime() - new Date(b.startTime).getTime();
    return sortOrder === "oldest" ? diff : -diff;
  });

  async function reload() {
    setGames(await listGames(period));
  }

  useEffect(() => {
    let active = true;
    listGames(period)
      .then((data) => {
        if (active) setGames(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load games.");
      });
    return () => {
      active = false;
    };
  }, [period]);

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
            <span className={styles.crumbCurrent}>Games</span>
          </nav>
          <h1 className={styles.title}>Your games</h1>
          <p className={styles.lede}>Upcoming, current, past and deleted matches.</p>
        </div>
        <div className={styles.headerActions}>
          <button className={`${styles.button} ${styles.desktopOnly}`} type="button" onClick={() => setCreateOpen(true)}>
            Create game +
          </button>
        </div>
      </div>

      <div className={styles.tabsSegmented} role="tablist" aria-label="Game period">
        {(["upcoming", "current", "past", "deleted"] as const).map((value) => (
          <button
            key={value}
            className={period === value ? styles.tabSegmentActive : styles.tabSegment}
            type="button"
            role="tab"
            aria-selected={period === value}
            onClick={() => setPeriod(value)}
          >
            {value}
          </button>
        ))}
      </div>

      <div className={styles.activityMeta}>
        <span>{sortOrder === "oldest" ? "Oldest first" : "Newest first"}</span>
        <div className={styles.mailboxFilter} role="group" aria-label="Sort games">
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

      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.gamesSectionHead}>
        <span>{PERIOD_LABELS[period]}</span>
        <span>
          {sortedGames.length} {sortedGames.length === 1 ? "game" : "games"}
        </span>
      </div>

      {sortedGames.length === 0 && !error ? (
        <div className={styles.gamesEmpty}>
          <img className={styles.gamesEmptyArt} src="/images/club-map/courts.svg" alt="" aria-hidden="true" />
          <strong className={styles.gamesEmptyTitle}>No games in this period yet.</strong>
          <p className={styles.gamesEmptyText}>Your next good game is waiting to happen.</p>
        </div>
      ) : (
        <div className={styles.gamesGrid}>
          {sortedGames.map((game) => {
            const when = formatGameParts(game);
            return (
              <Link
                key={game.id}
                className={`${styles.gameCard} ${game.role === "host" ? styles.gameCardHost : ""} ${game.deleted ? styles.gameCardDeleted : ""}`}
                to={`/app/games/${game.id}`}
              >
                <div className={styles.gameCardTop}>
                  <span className={styles.gameCardRole}>{roleLabel(game)}</span>
                  <span className={styles.gameCardPlayers}>
                    {game.participantCount}/{game.maxParticipants} players
                  </span>
                </div>
                <strong className={styles.gameCardTitle}>{game.gameTitle}</strong>
                <div className={styles.gameCardWhen}>
                  <span className={styles.gameCardDate}>{when.date}</span>
                  <span className={styles.gameCardTime}>{when.time}</span>
                </div>
                <span className={styles.gameCardLocation}>{game.location}</span>
                <div className={styles.gameCardBottom}>
                  <span className={styles.gameCardFee}>
                    {game.fees === "free" ? "Free" : `£${game.fees} per player`}
                  </span>
                  <span className={styles.gameCardView}>View game →</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <p className={styles.gamesFooter}>More games. Good company.</p>

      <CreateGameModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={async (gameId) => {
          setCreateOpen(false);
          try {
            await reload();
          } catch {
            // keep navigation even if refresh fails
          }
          navigate(`/app/games/${gameId}`);
        }}
      />
      <button className={`${styles.button} ${styles.floatingAction} ${styles.mobileOnly}`} type="button" onClick={() => setCreateOpen(true)}>
        Create game +
      </button>
    </div>
  );
}
