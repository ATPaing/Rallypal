import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AuthApiError, fetchSession } from "../../api/auth";
import {
  deleteGame,
  getGame,
  inviteToGame,
  listFriends,
  updateGame,
  type Friend,
  type GameSummary,
} from "../../api/clubhouse";
import { GameActivityModal } from "./GameActivityModal";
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

function formatBannerParts(game: GameSummary) {
  const start = new Date(game.startTime);
  const end = new Date(game.endTime);
  const dayName = start.toLocaleDateString(undefined, { weekday: "long" });
  const month = start.toLocaleDateString(undefined, { month: "long" });
  const year = start.getFullYear();
  return {
    date: `${ordinalDay(start.getDate())} ${month}, ${year} (${dayName})`,
    time: `${start.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })} – ${end.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })}`,
  };
}

function toDateInput(iso: string) {
  const date = new Date(iso);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toTimeInput(iso: string) {
  return new Date(iso).toTimeString().slice(0, 5);
}

const EMPTY_EDIT_FORM = {
  gameTitle: "",
  description: "",
  location: "",
  date: "",
  startTime: "",
  endTime: "",
  maxParticipants: "16",
};

type EditFormKey = keyof typeof EMPTY_EDIT_FORM;

function editFieldsFromApi(fields: string[] | undefined): EditFormKey[] {
  if (!fields?.length) return [];
  const highlighted = new Set<EditFormKey>();
  for (const field of fields) {
    if (
      field === "gameTitle" ||
      field === "description" ||
      field === "location" ||
      field === "maxParticipants"
    ) {
      highlighted.add(field);
    } else if (field === "startTime") {
      highlighted.add("date");
      highlighted.add("startTime");
    } else if (field === "endTime") {
      highlighted.add("date");
      highlighted.add("endTime");
    }
  }
  return [...highlighted];
}

export function GameDetailPage() {
  const { gameId = "" } = useParams();
  const [game, setGame] = useState<GameSummary | null>(null);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [userId, setUserId] = useState("");
  const [inviteeId, setInviteeId] = useState("");
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [editForm, setEditForm] = useState(EMPTY_EDIT_FORM);
  const [editInvalidFields, setEditInvalidFields] = useState<EditFormKey[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [editPending, setEditPending] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const optionsRef = useRef<HTMLDivElement | null>(null);

  async function reload() {
    const data = await getGame(gameId);
    setGame(data);
    setInvitedIds(data.pendingInviteeIds ?? []);
  }

  useEffect(() => {
    let active = true;
    Promise.all([getGame(gameId), listFriends(), fetchSession()])
      .then(([gameData, friendData, session]) => {
        if (!active) return;
        setGame(gameData);
        setInvitedIds(gameData.pendingInviteeIds ?? []);
        setFriends(friendData);
        setUserId(session.id);
      })
      .catch((err) => {
        if (active) setError(err instanceof AuthApiError ? err.message : "Could not load game.");
      });
    return () => {
      active = false;
    };
  }, [gameId]);

  useEffect(() => {
    if (!optionsOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (optionsRef.current && !optionsRef.current.contains(event.target as Node)) {
        setOptionsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOptionsOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [optionsOpen]);

  if (!game && !error) return null;
  if (!game) return <p className={styles.error}>{error}</p>;

  const isHost = game.host?.id === userId || game.role === "host";
  const isDeleted = Boolean(game.deleted);
  const interactionLocked = game.locked || isDeleted;
  const banner = formatBannerParts(game);
  const selectedAlreadyInvited = Boolean(inviteeId && invitedIds.includes(inviteeId));
  const selectedFriend = friends.find((friend) => friend.id === inviteeId);
  const today = new Date().toISOString().slice(0, 10);
  const minStartTime = editForm.date === today ? new Date().toTimeString().slice(0, 5) : undefined;
  const lockReason =
    game.locked && !isDeleted
      ? new Date(game.endTime).getTime() <= Date.now()
        ? "This game has ended, so details can’t be changed."
        : "Game updates close two hours before the start time, so details can’t be changed."
      : null;

  function openEditModal() {
    setEditForm({
      gameTitle: game!.gameTitle,
      description: game!.description ?? "",
      location: game!.location,
      date: toDateInput(game!.startTime),
      startTime: toTimeInput(game!.startTime),
      endTime: toTimeInput(game!.endTime),
      maxParticipants: String(game!.maxParticipants),
    });
    setEditInvalidFields([]);
    setReason("");
    setError(null);
    setEditOpen(true);
  }

  function updateEditField<K extends EditFormKey>(key: K, value: (typeof EMPTY_EDIT_FORM)[K]) {
    setEditForm((current) => ({ ...current, [key]: value }));
    setEditInvalidFields((current) => current.filter((field) => field !== key));
  }

  function editFieldClass(...keys: EditFormKey[]) {
    return keys.some((key) => editInvalidFields.includes(key)) ? styles.fieldInvalid : undefined;
  }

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
            <Link className={styles.crumbLink} to="/app/games">
              Games
            </Link>
            <span className={styles.crumbSep} aria-hidden="true">
              /
            </span>
            <span className={styles.crumbCurrent}>{game.gameTitle}</span>
          </nav>
          <h1 className={styles.title}>{game.gameTitle}</h1>
          <p className={styles.lede}>
            {isHost ? "You’re hosting · Organised by you" : `You’re playing · Hosted by ${game.host?.username ?? "host"}`}
          </p>
        </div>
        {isDeleted ? (
          <div className={styles.deletedNotice} role="alert">
            <strong>This game has been deleted by the host</strong>
            <p>
              {game.deletionReason
                ? `Reason: ${game.deletionReason}`
                : "This game is no longer available, so nobody can join, edit it, or send new invitations."}
            </p>
          </div>
        ) : null}
        <div className={styles.headerActions}>
          {isHost ? (
            <div className={styles.optionsWrap} ref={optionsRef}>
              <button
                className={styles.optionsButton}
                type="button"
                aria-haspopup="menu"
                aria-expanded={optionsOpen}
                onClick={() => setOptionsOpen((current) => !current)}
              >
                Game options …
              </button>
              {optionsOpen ? (
                <div className={styles.optionsMenu} role="menu">
                  <div className={styles.optionsMenuHead}>
                    <span>Game options</span>
                    <button
                      className={styles.optionsClose}
                      type="button"
                      aria-label="Close game options"
                      onClick={() => setOptionsOpen(false)}
                    >
                      ×
                    </button>
                  </div>
                  {isDeleted ? (
                    <div className={`${styles.optionsEditLocked} ${styles.optionsEditDeleted}`} role="note">
                      <div className={styles.optionsEditLockedHead}>
                        <span>Edit game</span>
                        <span>Deleted</span>
                      </div>
                      <p>This game has been deleted by the host, so details can’t be changed.</p>
                    </div>
                  ) : game.locked ? (
                    <div className={styles.optionsEditLocked} role="note">
                      <div className={styles.optionsEditLockedHead}>
                        <span>Edit game</span>
                        <span>Locked</span>
                      </div>
                      <p>{lockReason}</p>
                    </div>
                  ) : (
                    <button
                      className={styles.optionsItem}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOptionsOpen(false);
                        openEditModal();
                      }}
                    >
                      Edit game
                    </button>
                  )}
                  <button
                    className={styles.optionsItem}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOptionsOpen(false);
                      setActivityOpen(true);
                    }}
                  >
                    View game activity
                  </button>
                  {isDeleted ? null : (
                    <>
                      <div className={styles.optionsDivider} />
                      <button
                        className={`${styles.optionsItem} ${styles.optionsItemDanger}`}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOptionsOpen(false);
                          setDeleteReason("");
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }}
                      >
                        Delete game
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          ) : (
            <button className={styles.optionsButton} type="button" onClick={() => setActivityOpen(true)}>
              View activity
            </button>
          )}
        </div>
      </div>

      {error && !editOpen ? <p className={styles.error}>{error}</p> : null}
      {message ? <p className={styles.panel}>{message}</p> : null}

      <div className={isDeleted ? `${styles.detailsStack} ${styles.deletedDetails}` : styles.detailsStack}>
        <div className={styles.banner}>
        <div className={styles.bannerCopy}>
          <span className={styles.bannerLabel}>{game.location}</span>
          <strong className={styles.bannerDate}>{banner.date}</strong>
        </div>
        <div className={styles.bannerTimeWrap}>
          <strong className={styles.bannerTime}>{banner.time}</strong>
          <span className={styles.bannerTz}>London · GMT</span>
        </div>
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <span>Per player</span>
          <strong>{game.fees === "free" ? "Free" : `£${game.fees}`}</strong>
        </div>
        <div className={styles.stat}>
          <span>Players</span>
          <strong>
            {game.participantCount}/{game.maxParticipants}
          </strong>
        </div>
        <div className={styles.stat}>
          <span>Status</span>
          <strong>
            {isDeleted ? "Deleted" : game.locked ? "Locked" : game.period.charAt(0).toUpperCase() + game.period.slice(1)}
          </strong>
        </div>
      </div>

      <section className={styles.panel}>
        <p className={styles.eyebrow}>About this game</p>
        <p className={game.description ? undefined : styles.lede}>{game.description || "<No description from host>"}</p>
      </section>

      {isHost ? (
        <section className={`${styles.panel} ${styles.form} ${styles.invitePanel}`}>
          <h2 className={styles.inviteTitle}>Bring a friend to court</h2>
          {isDeleted ? (
            <p className={styles.inviteStatus}>This game has been deleted by the host. Invites are unavailable.</p>
          ) : lockReason ? (
            <p className={styles.inviteStatus}>{lockReason} Invites are unavailable.</p>
          ) : inviting ? (
            <p className={styles.inviteStatus}>Sending invitation…</p>
          ) : selectedAlreadyInvited ? (
            <p className={styles.inviteStatus}>
              Invitation sent{selectedFriend ? ` to ${selectedFriend.username}` : ""}.
            </p>
          ) : inviteStatus ? (
            <p className={styles.inviteStatus}>{inviteStatus}</p>
          ) : null}
          {!interactionLocked && friends.length === 0 ? <p className={styles.empty}>No friends to invite yet.</p> : null}
          <label>
            Friend
            <select
              value={inviteeId}
              onChange={(e) => {
                setInviteeId(e.target.value);
                setInviteStatus(null);
              }}
              disabled={interactionLocked || friends.length === 0 || inviting}
            >
              <option value="">Select friend</option>
              {friends
                .filter((friend) => !(game.participants ?? []).some((player) => player.id === friend.id))
                .map((friend) => (
                  <option key={friend.id} value={friend.id}>
                    {friend.username}
                    {invitedIds.includes(friend.id) ? " (invited)" : ""}
                  </option>
                ))}
            </select>
          </label>
          {!selectedAlreadyInvited ? (
            <button
              className={styles.button}
              type="button"
              disabled={interactionLocked || !inviteeId || inviting}
              onClick={async () => {
                setError(null);
                setInviteStatus(null);
                setInviting(true);
                try {
                  await inviteToGame(game.id, inviteeId);
                  const invited = friends.find((friend) => friend.id === inviteeId);
                  setInvitedIds((current) => (current.includes(inviteeId) ? current : [...current, inviteeId]));
                  setInviteStatus(
                    invited ? `Invitation sent to ${invited.username}.` : "Invitation sent.",
                  );
                } catch (err) {
                  setError(err instanceof AuthApiError ? err.message : "Couldn't invite player.");
                } finally {
                  setInviting(false);
                }
              }}
            >
              {inviting ? "Sending invitation…" : "Send invitation"}
            </button>
          ) : null}
        </section>
      ) : null}

      <section>
        <h2 className={styles.playersHeading}>
          Players · {game.participantCount} of {game.maxParticipants} places
        </h2>
        <div className={styles.playersGrid}>
          {(game.participants ?? []).map((player) => (
            <div key={player.id} className={styles.playerCard}>
              <strong>
                {player.username}
                {game.host && player.id === game.host.id ? " (host)" : ""}
              </strong>
              <span>{player.status}</span>
            </div>
          ))}
        </div>
      </section>

        <p className={styles.detailFooterNote}>
          {isDeleted
            ? "This game has been deleted by the host."
            : (lockReason ?? "Edits and new invitations close two hours before the start.")}
        </p>
      </div>

      {editOpen && isHost ? (
        <div className={styles.modalBackdrop} role="presentation" onClick={() => setEditOpen(false)}>
          <div
            className={styles.modal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-game-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>Host controls</p>
                <h2 id="edit-game-title" className={styles.modalTitle}>
                  Edit game
                </h2>
                <p className={styles.lede}>{lockReason ?? "Keep your players in the loop."}</p>
              </div>
              <button className={styles.modalClose} type="button" onClick={() => setEditOpen(false)} aria-label="Close edit">
                ×
              </button>
            </div>
            {lockReason ? <p className={styles.error}>{lockReason}</p> : null}
            <form
              className={styles.form}
              onSubmit={async (event) => {
                event.preventDefault();
                setEditPending(true);
                setError(null);
                setEditInvalidFields([]);
                try {
                  const start = new Date(`${editForm.date}T${editForm.startTime}`);
                  const end = new Date(`${editForm.date}T${editForm.endTime}`);
                  if (Number.isNaN(start.getTime()) || start.getTime() < Date.now()) {
                    setError("Start time must be in the future.");
                    setEditInvalidFields(["date", "startTime"]);
                    setEditPending(false);
                    return;
                  }
                  if (Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
                    setError("End time must be after the start time.");
                    setEditInvalidFields(["date", "endTime"]);
                    setEditPending(false);
                    return;
                  }
                  await updateGame(game.id, {
                    gameTitle: editForm.gameTitle.trim(),
                    description: editForm.description.trim(),
                    location: editForm.location.trim(),
                    startTime: start.toISOString(),
                    endTime: end.toISOString(),
                    maxParticipants: Number(editForm.maxParticipants),
                    reason: reason || undefined,
                  });
                  setMessage("Game updated");
                  setEditOpen(false);
                  await reload();
                } catch (err) {
                  if (err instanceof AuthApiError) {
                    setError(err.message);
                    setEditInvalidFields(editFieldsFromApi(err.fields));
                  } else {
                    setError("Couldn't update game.");
                  }
                } finally {
                  setEditPending(false);
                }
              }}
            >
              <label>
                Game title *
                <input
                  className={editFieldClass("gameTitle")}
                  aria-invalid={editInvalidFields.includes("gameTitle") || undefined}
                  value={editForm.gameTitle}
                  onChange={(e) => updateEditField("gameTitle", e.target.value)}
                  disabled={game.locked}
                  required
                />
              </label>
              <label>
                Description (optional)
                <textarea
                  className={editFieldClass("description")}
                  aria-invalid={editInvalidFields.includes("description") || undefined}
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => updateEditField("description", e.target.value)}
                  disabled={game.locked}
                />
              </label>
              <label>
                Location *
                <input
                  className={editFieldClass("location")}
                  aria-invalid={editInvalidFields.includes("location") || undefined}
                  value={editForm.location}
                  onChange={(e) => updateEditField("location", e.target.value)}
                  disabled={game.locked}
                  required
                />
              </label>
              <div className={styles.rowThree}>
                <label>
                  Date *
                  <input
                    className={editFieldClass("date")}
                    aria-invalid={editInvalidFields.includes("date") || undefined}
                    type="date"
                    min={today}
                    value={editForm.date}
                    onChange={(e) => updateEditField("date", e.target.value)}
                    disabled={game.locked}
                    required
                  />
                </label>
                <label>
                  Start time *
                  <input
                    className={editFieldClass("startTime")}
                    aria-invalid={editInvalidFields.includes("startTime") || undefined}
                    type="time"
                    min={minStartTime}
                    value={editForm.startTime}
                    onChange={(e) => updateEditField("startTime", e.target.value)}
                    disabled={game.locked}
                    required
                  />
                </label>
                <label>
                  End time *
                  <input
                    className={editFieldClass("endTime")}
                    aria-invalid={editInvalidFields.includes("endTime") || undefined}
                    type="time"
                    value={editForm.endTime}
                    onChange={(e) => updateEditField("endTime", e.target.value)}
                    disabled={game.locked}
                    required
                  />
                </label>
              </div>
              <div className={styles.row}>
                <label>
                  Max participants *
                  <input
                    className={editFieldClass("maxParticipants")}
                    aria-invalid={editInvalidFields.includes("maxParticipants") || undefined}
                    type="number"
                    min={Math.max(1, game.participantCount)}
                    max={30}
                    value={editForm.maxParticipants}
                    onChange={(e) => updateEditField("maxParticipants", e.target.value)}
                    disabled={game.locked}
                    required
                  />
                  <span className={styles.fieldHint}>Maximum 30 participants</span>
                </label>
                <label>
                  Fees (£) *
                  <input
                    className={styles.feesDisabled}
                    value={game.fees === "free" ? "0" : game.fees}
                    disabled
                    aria-label="Fees (cannot be changed)"
                  />
                  <span className={styles.fieldHint}>Fees can’t be changed later.</span>
                </label>
              </div>
              <label>
                Reason for update (optional)
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Let players know what changed."
                />
              </label>
              {error ? <p className={styles.error}>{error}</p> : null}
              <div className={`${styles.actions} ${styles.modalActionsEnd}`}>
                <button className={styles.ghost} type="button" onClick={() => setEditOpen(false)}>
                  Cancel
                </button>
                <button className={styles.button} type="submit" disabled={game.locked || editPending}>
                  {editPending ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {deleteOpen && isHost ? (
        <div className={styles.modalBackdrop} role="presentation" onClick={() => setDeleteOpen(false)}>
          <div
            className={`${styles.modal} ${styles.deleteModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-game-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>Host controls</p>
                <h2 id="delete-game-title" className={styles.modalTitle}>
                  Delete this game?
                </h2>
              </div>
              <button
                className={styles.modalClose}
                type="button"
                onClick={() => setDeleteOpen(false)}
                aria-label="Close delete"
              >
                ×
              </button>
            </div>
            <p className={styles.lede}>
              {game.gameTitle} will be stopped. All players will be notified and can still view the game, but nobody
              can join, edit it, or send new invitations. This can’t be undone.
            </p>
            <form
              className={styles.form}
              onSubmit={async (event) => {
                event.preventDefault();
                setDeletePending(true);
                setDeleteError(null);
                try {
                  await deleteGame(game.id, { reason: deleteReason || undefined });
                } catch (err) {
                  setDeleteError(err instanceof AuthApiError ? err.message : "Couldn't delete game.");
                  setDeletePending(false);
                  return;
                }
                setDeleteOpen(false);
                setMessage("Game deleted. Players can still view this page.");
                try {
                  await reload();
                } catch (err) {
                  setError(err instanceof AuthApiError ? err.message : "Game deleted, but the page could not refresh.");
                } finally {
                  setDeletePending(false);
                }
              }}
            >
              <label>
                Reason for deletion (optional)
                <input
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Let players know why."
                />
              </label>
              {deleteError ? <p className={styles.error}>{deleteError}</p> : null}
              <div className={`${styles.actions} ${styles.modalActionsEnd}`}>
                <button className={styles.ghost} type="button" onClick={() => setDeleteOpen(false)}>
                  Cancel
                </button>
                <button className={styles.dangerSolid} type="submit" disabled={deletePending}>
                  {deletePending ? "Deleting…" : "Delete game"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <GameActivityModal game={game} open={activityOpen} onClose={() => setActivityOpen(false)} />
    </div>
  );
}
