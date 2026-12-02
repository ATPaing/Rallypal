import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { AuthApiError, fetchSession, type SessionUser } from "../api/auth";
import { AppShell } from "../components/AppShell/AppShell";

export function RequireAuth() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    fetchSession()
      .then((session) => {
        if (active) setUser(session);
      })
      .catch((error) => {
        if (active) setFailed(error instanceof AuthApiError);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) return null;
  if (failed || !user) return <Navigate to="/sign-in" replace />;
  return <AppShell user={user} />;
}
