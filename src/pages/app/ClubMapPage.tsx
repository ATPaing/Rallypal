import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import { fetchUnreadCount } from "../../api/chat";
import {
  listFriendRequests,
  listGameInvitations,
  listGames,
  listNotifications,
  type GameSummary,
} from "../../api/clubhouse";
import type { AppOutletContext } from "../../components/AppShell/AppShell";
import { CreateGameModal } from "./CreateGameModal";
import styles from "./ClubMapPage.module.css";

type PlaceId = "courts" | "clubhouse" | "noticeboard" | "mailbox" | "booking" | "chat";

type Place = {
  id: PlaceId;
  title: string;
  subtitle: string;
  image: string;
  alt: string;
  to?: string;
  countKey?: "friends" | "invites" | "notes" | "chat";
  waitingLabel: (count: number) => string;
};

const PLACES: Place[] = [
  {
    id: "courts",
    title: "Badminton courts",
    subtitle: "Games · Find your next rally",
    image: "/images/club-map/courts.svg",
    alt: "Two badminton courts",
    to: "/app/games",
    waitingLabel: () => "Games · Find your next rally",
  },
  {
    id: "clubhouse",
    title: "Clubhouse",
    subtitle: "Friends · Find your court crew",
    image: "/images/club-map/club-house.svg",
    alt: "Clubhouse building",
    to: "/app/friends",
    countKey: "friends",
    waitingLabel: (count) =>
      count > 0 ? `${count} friend request${count === 1 ? "" : "s"} waiting` : "Friends · Find your court crew",
  },
  {
    id: "noticeboard",
    title: "Noticeboard",
    subtitle: "Invitations · Who’s calling you in",
    image: "/images/club-map/notice_board.svg",
    alt: "Club noticeboard",
    to: "/app/invitations",
    countKey: "invites",
    waitingLabel: (count) =>
      count > 0 ? `${count} invitation${count === 1 ? "" : "s"} waiting` : "Invitations · Who’s calling you in",
  },
  {
    id: "mailbox",
    title: "Club mailbox",
    subtitle: "Notifications · Club updates",
    image: "/images/club-map/mail_box.svg",
    alt: "Club mailbox",
    to: "/app/notifications",
    countKey: "notes",
    waitingLabel: (count) =>
      count > 0 ? `${count} new notification${count === 1 ? "" : "s"}` : "Notifications · Club updates",
  },
  {
    id: "booking",
    title: "Booking desk",
    subtitle: "Host · Create a game",
    image: "/images/club-map/booking_desk.svg",
    alt: "Booking desk kiosk",
    waitingLabel: () => "Host · Create a game",
  },
  {
    id: "chat",
    title: "Chat desk",
    subtitle: "Messages · Talk to your crew",
    image: "/images/club-map/chat_desk.svg",
    alt: "Chat desk with message bubbles",
    to: "/app/messages",
    countKey: "chat",
    waitingLabel: (count) =>
      count > 0 ? `${count} unread message${count === 1 ? "" : "s"}` : "Messages · Talk to your crew",
  },
];

function initials(username: string) {
  const parts = username.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  if (parts.length > 1) return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (parts[0]?.[0] ?? "?").toUpperCase();
}

function formatTimeRange(game: GameSummary) {
  const format = (iso: string) =>
    new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: true });
  return `${format(game.startTime)} – ${format(game.endTime)}`;
}

function formatFeeChip(game: GameSummary) {
  if (game.fees === "free") return "Free";
  return `£${game.feePence % 100 === 0 ? game.feePence / 100 : game.fees}`;
}

function NextGameCard({ game }: { game: GameSummary | null }) {
  if (!game) {
    return (
      <Link className={`${styles.nextGame} ${styles.nextGameEmpty}`} to="/app/games">
        <span className={styles.nextGameLabel}>Next game</span>
        <strong className={styles.nextGameEmptyTitle}>No match on the board yet</strong>
        <span className={styles.nextGameEmptyMeta}>Browse games or host one →</span>
      </Link>
    );
  }

  const start = new Date(game.startTime);
  const spotsLeft = Math.max(game.maxParticipants - game.participantCount, 0);
  const progress = game.maxParticipants > 0 ? Math.min(100, (game.participantCount / game.maxParticipants) * 100) : 0;
  const otherPlayers = (game.participants ?? []).filter((player) => player.id !== game.host?.id);
  const visiblePlayers = otherPlayers.slice(0, 5);
  const overflow = Math.max(otherPlayers.length - visiblePlayers.length, 0);
  const hostUsername = game.host?.username ?? "host";

  return (
    <Link className={styles.nextGame} to={`/app/games/${game.id}`} aria-label={`Open game ${game.gameTitle}`}>
      <div className={styles.nextGameMain}>
        <div className={styles.nextGameTop}>
          <span className={styles.nextGameLabel}>Next game</span>
          <span className={styles.nextGameStatus}>
            <span className={styles.nextGameDot} aria-hidden="true" />
            {game.role === "host" ? "Hosting" : "Going"}
          </span>
        </div>
        <strong className={styles.nextGameTitle}>{game.gameTitle}</strong>
        <p className={styles.nextGameDescription}>{game.description || "<No description from host>"}</p>
        <div className={styles.nextGameDetails}>
          <span>◷ {formatTimeRange(game)}</span>
          <span className={styles.nextGameLocation}>
            <span className={styles.locationPin} aria-hidden="true" />
            {game.location}
          </span>
        </div>
        <div className={styles.nextGamePeople}>
          <span className={styles.hostBadge}>{initials(hostUsername)}</span>
          <span className={styles.hostLabel}>
            Host: <strong>{hostUsername}</strong>
          </span>
          {visiblePlayers.length > 0 ? (
            <span className={styles.avatarStack}>
              {visiblePlayers.map((player) => (
                <span key={player.id} className={styles.avatarChip}>
                  {initials(player.username)}
                </span>
              ))}
              {overflow > 0 ? <span className={styles.avatarOverflow}>+{overflow}</span> : null}
            </span>
          ) : null}
        </div>
      </div>
      <div className={styles.nextGameSide}>
        <div className={styles.nextGameDateRow}>
          <div className={styles.nextGameDate}>
            <span>{start.toLocaleDateString(undefined, { weekday: "short" })}</span>
            <strong>{start.getDate()}</strong>
            <span>{start.toLocaleDateString(undefined, { month: "short" })}</span>
          </div>
          <span className={styles.feeChip}>{formatFeeChip(game)}</span>
        </div>
        <div className={styles.nextGamePlayers}>
          <div className={styles.nextGamePlayersRow}>
            <strong>
              {game.participantCount}/{game.maxParticipants} players
            </strong>
            <span>
              {spotsLeft} {spotsLeft === 1 ? "spot" : "spots"} left
            </span>
          </div>
          <div className={styles.progress}>
            <span style={{ width: `${progress}%` }} />
          </div>
        </div>
        <span className={styles.openGame}>
          Open game <span aria-hidden="true">→</span>
        </span>
      </div>
    </Link>
  );
}

export function ClubMapPage() {
  const navigate = useNavigate();
  useOutletContext<AppOutletContext>();
  const [createOpen, setCreateOpen] = useState(false);
  const [counts, setCounts] = useState({ friends: 0, invites: 0, notes: 0, chat: 0 });
  const [upcoming, setUpcoming] = useState<GameSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      listFriendRequests(),
      listGameInvitations(),
      listNotifications(),
      listGames("upcoming"),
      fetchUnreadCount().catch(() => ({ total: 0 })),
    ])
      .then(([requests, invites, notes, games, unread]) => {
        if (!active) return;
        setCounts({
          friends: requests.length,
          invites: invites.length,
          notes: notes.filter((item) => item.readAt == null).length,
          chat: unread.total,
        });
        setUpcoming(games.find((game) => !game.deleted) ?? null);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load club updates.");
      });
    return () => {
      active = false;
    };
  }, []);

  function countFor(place: Place) {
    return place.countKey ? counts[place.countKey] : 0;
  }

  function placeCopy(place: Place) {
    const count = countFor(place);
    return count > 0 ? place.waitingLabel(count) : place.subtitle;
  }

  function Tile({
    place,
    className,
  }: {
    place: Place;
    className: string;
  }) {
    const count = countFor(place);
    const body = (
      <>
        <span className={styles.tileArt}>
          <img src={place.image} alt={place.alt} />
          {count > 0 ? <span className={styles.badge}>{count}</span> : null}
        </span>
        <span className={styles.tileCopy}>
          <span className={styles.tileTitle}>{place.title}</span>
          <span className={styles.tileMeta}>
            <span>{placeCopy(place)}</span>
            <span aria-hidden="true">→</span>
          </span>
        </span>
      </>
    );

    if (place.id === "booking") {
      return (
        <button type="button" className={`${styles.tile} ${className}`} onClick={() => setCreateOpen(true)}>
          {body}
        </button>
      );
    }

    return (
      <Link className={`${styles.tile} ${className}`} to={place.to!}>
        {body}
      </Link>
    );
  }

  const courts = PLACES.find((p) => p.id === "courts")!;
  const clubhouse = PLACES.find((p) => p.id === "clubhouse")!;
  const noticeboard = PLACES.find((p) => p.id === "noticeboard")!;
  const mailbox = PLACES.find((p) => p.id === "mailbox")!;
  const booking = PLACES.find((p) => p.id === "booking")!;
  const chat = PLACES.find((p) => p.id === "chat")!;

  return (
    <div className={styles.page} data-club-map>
      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.board}>
        <NextGameCard game={upcoming} />

        <div className={styles.pair}>
          <Tile place={noticeboard} className={styles.notice} />
          <Tile place={mailbox} className={styles.mail} />
        </div>

        <Tile place={courts} className={styles.courts} />
        <div className={styles.stack}>
          <Tile place={clubhouse} className={styles.clubhouse} />
          <div className={styles.pair}>
            <Tile place={booking} className={styles.booking} />
            <Tile place={chat} className={styles.chat} />
          </div>
        </div>
      </div>

      <div className={styles.mobileList}>
        <NextGameCard game={upcoming} />
        {PLACES.map((place) => (
          <Tile key={place.id} place={place} className={styles.mobileCard} />
        ))}
      </div>

      <CreateGameModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(gameId) => {
          setCreateOpen(false);
          navigate(`/app/games/${gameId}`);
        }}
      />
    </div>
  );
}
