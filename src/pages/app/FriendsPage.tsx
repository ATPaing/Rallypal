import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AuthApiError } from "../../api/auth";
import {
  listFriendRequests,
  listFriends,
  respondToFriendRequest,
  searchUsers,
  sendFriendRequest,
  type Friend,
  type FriendRequest,
} from "../../api/clubhouse";
import styles from "./app.module.css";

export function FriendsPage() {
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [results, setResults] = useState<Friend[]>([]);
  const [sentRequestUserIds, setSentRequestUserIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [incomingId, setIncomingId] = useState<string | null>(null);
  const [requestsOpen, setRequestsOpen] = useState(false);

  async function reload() {
    const [friendData, requestData] = await Promise.all([listFriends(), listFriendRequests()]);
    setFriends(friendData);
    setRequests(requestData);
  }

  useEffect(() => {
    let active = true;
    reload().catch((err) => {
      if (active) setError(err instanceof AuthApiError ? err.message : "Could not load friends.");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!requestsOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setRequestsOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [requestsOpen]);

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    const username = query.trim();
    setError(null);
    setSearched(true);
    if (!username) {
      setResults([]);
      setError("Enter a username to search.");
      return;
    }
    setSearching(true);
    try {
      setResults(await searchUsers(username));
    } catch (err) {
      setResults([]);
      setError(err instanceof AuthApiError ? err.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  }

  async function respond(requestId: string, response: "accept" | "reject") {
    await respondToFriendRequest(requestId, response);
    await reload();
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
            <span className={styles.crumbCurrent}>Friends</span>
          </nav>
          <h1 className={styles.title}>Your kind of court crew.</h1>
          <p className={styles.lede}>Keep your people close. Make the next game easy.</p>
        </div>
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
      {incomingId ? (
        <div className={styles.panel}>
          <p>This player already sent you a friend request.</p>
          <div className={styles.actions}>
            <button
              className={styles.button}
              type="button"
              onClick={async () => {
                await respond(incomingId, "accept");
                setIncomingId(null);
              }}
            >
              Accept
            </button>
            <button
              className={styles.ghost}
              type="button"
              onClick={async () => {
                await respond(incomingId, "reject");
                setIncomingId(null);
              }}
            >
              Reject
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.friendsStack}>
        <section className={`${styles.panel} ${styles.friendSectionCard} ${styles.friendsSearchCard}`}>
          <label className={styles.friendsSearchLabel} htmlFor="friend-search">
            Search by username
          </label>
          <form className={`${styles.searchBar} ${styles.friendsSearchBar}`} onSubmit={onSearch}>
            <div className={styles.searchInputWrap}>
              <span className={styles.searchIcon} aria-hidden="true">
                ⌕
              </span>
              <input
                id="friend-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by username"
              />
            </div>
            <button className={styles.button} type="submit" disabled={searching}>
              {searching ? "Searching…" : "Search"}
            </button>
          </form>
          <p className={styles.friendsSearchHint}>Find a friend using their unique @username.</p>

          {searched && results.length === 0 && !error ? (
            <p className={styles.empty}>No players matched “{query.trim()}”.</p>
          ) : null}
          {results.length > 0 ? (
            <div className={styles.friendsRows}>
              {results.map((user) => {
                const alreadyFriend = friends.some((friend) => friend.id === user.id);
                const requestSent = sentRequestUserIds.includes(user.id);
                return (
                  <div key={user.id} className={styles.friendRow}>
                    <div className={`${styles.avatar} ${styles.friendAvatar}`}>
                      {user.username.slice(0, 1).toUpperCase()}
                    </div>
                    <strong className={styles.friendRowName}>{user.username}</strong>
                    <button
                      className={alreadyFriend || requestSent ? styles.button : styles.ghost}
                      type="button"
                      disabled={alreadyFriend || requestSent}
                      onClick={async () => {
                        setError(null);
                        try {
                          await sendFriendRequest(user.id);
                          setSentRequestUserIds((current) =>
                            current.includes(user.id) ? current : [...current, user.id],
                          );
                          await reload();
                        } catch (err) {
                          if (
                            err instanceof AuthApiError &&
                            err.code === "INCOMING_FRIEND_REQUEST_EXISTS" &&
                            err.requestId
                          ) {
                            setIncomingId(err.requestId);
                          } else {
                            setError(err instanceof AuthApiError ? err.message : "Could not send request.");
                          }
                        }
                      }}
                    >
                      {alreadyFriend ? "Already friends" : requestSent ? "Request sent" : "Add"}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>

        <section className={`${styles.panel} ${styles.friendSectionCard} ${styles.friendsCard}`}>
          <div className={styles.friendsTabs}>
            <span className={`${styles.friendsTab} ${styles.friendsTabActive}`}>Your friends · {friends.length}</span>
            <button
              className={styles.friendsTab}
              type="button"
              aria-haspopup="dialog"
              onClick={() => setRequestsOpen(true)}
            >
              Friend requests
              {requests.length > 0 ? <span className={styles.requestBadge}>{requests.length}</span> : null}
            </button>
          </div>
          <div className={styles.friendsRows}>
            {friends.length === 0 ? <p className={styles.empty}>No friends yet.</p> : null}
            {friends.map((friend) => (
              <div key={friend.id} className={styles.friendRow}>
                <div className={`${styles.avatar} ${styles.friendAvatar}`}>
                  {friend.username.slice(0, 1).toUpperCase()}
                </div>
                <strong className={styles.friendRowName}>{friend.username}</strong>
                <Link className={styles.ghost} to={`/app/messages/with/${friend.id}`}>
                  Message
                </Link>
              </div>
            ))}
          </div>
        </section>
      </div>

      {requestsOpen ? (
        <div className={styles.modalBackdrop} role="presentation" onClick={() => setRequestsOpen(false)}>
          <div
            className={`${styles.modal} ${styles.friendRequestsModal}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="friend-requests-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.friendRequestsInner}>
              <div className={styles.modalHeader}>
                <div>
                  <h2 id="friend-requests-title" className={styles.friendRequestsTitle}>
                    Friend requests
                  </h2>
                  <p className={styles.friendRequestsCount}>
                    {requests.length} incoming
                  </p>
                </div>
                <button
                  className={styles.friendRequestsClose}
                  type="button"
                  aria-label="Close friend requests"
                  onClick={() => setRequestsOpen(false)}
                >
                  ×
                </button>
              </div>
              {requests.length === 0 ? <p className={styles.empty}>No incoming requests.</p> : null}
              {requests.map((request) => (
                <div key={request.id} className={styles.friendRequestRow}>
                  <strong className={styles.friendRequestName}>{request.sender.username}</strong>
                  <div className={styles.actions}>
                    <button
                      className={`${styles.button} ${styles.requestAction}`}
                      type="button"
                      onClick={() => void respond(request.id, "accept")}
                    >
                      Accept
                    </button>
                    <button
                      className={`${styles.ghost} ${styles.requestAction}`}
                      type="button"
                      onClick={() => void respond(request.id, "reject")}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
