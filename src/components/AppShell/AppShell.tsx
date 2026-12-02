import { useState } from "react";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { signOut, type SessionUser } from "../../api/auth";
import styles from "./AppShell.module.css";

export type AppOutletContext = { user: SessionUser };

export function AppShell({ user }: { user: SessionUser }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);

  async function onSignOut() {
    if (pending) return;
    setPending(true);
    try {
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
        <div className={styles.brandGroup}>
          <Link className={styles.brand} to="/app">
            Rally Pal
          </Link>
          <Link className={styles.clubLink} to="/app">
            Your Club
          </Link>
        </div>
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
