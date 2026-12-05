import { useEffect, useState } from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { signOut, type SessionUser } from "../../api/auth";
import { fetchUnreadCount } from "../../api/chat";
import { ChatSocketProvider, useChatSocket } from "../../chat/ChatSocketProvider";
import styles from "./AppShell.module.css";

export type AppOutletContext = { user: SessionUser };

export function AppShell({ user }: { user: SessionUser }) {
  return (
    <ChatSocketProvider>
      <AppShellInner user={user} />
    </ChatSocketProvider>
  );
}

function AppShellInner({ user }: { user: SessionUser }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const { setUnreadTotal, lastMessageEvent, socket } = useChatSocket();

  useEffect(() => {
    let active = true;
    fetchUnreadCount()
      .then((result) => {
        if (active) setUnreadTotal(result.total);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [setUnreadTotal, lastMessageEvent]);

  async function onSignOut() {
    if (pending) return;
    setPending(true);
    try {
      socket?.disconnect();
      await signOut();
    } catch {
      // Still leave the local session view even if the network call fails.
    } finally {
      navigate("/sign-in", { replace: true });
      setPending(false);
    }
  }

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link className={styles.brand} to="/app">
          Rally Pal
        </Link>
        <div className={styles.actions}>
          <span className={styles.username}>{user.username}</span>
          <button className={styles.logOut} type="button" onClick={onSignOut} disabled={pending}>
            {pending ? "Signing out…" : "Log out"}
          </button>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet context={{ user } satisfies AppOutletContext} />
      </main>
    </div>
  );
}
