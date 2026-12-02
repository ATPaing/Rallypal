import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthApiError, signIn } from "../api/auth";
import { clearPendingVerification } from "../auth/session";
import {
  AuthCard,
  AuthForm,
  AuthLayout,
  Banner,
  SubmitButton,
  SwitchLink,
  TextField,
} from "../components";
import styles from "./SignInPage.module.css";

type Notice = {
  message: string;
};

export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: Notice } | null)?.notice;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ username?: string; password?: string }>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit() {
    const nextErrors: { username?: string; password?: string } = {};
    if (!username.trim()) nextErrors.username = "Enter a username.";
    if (!password) nextErrors.password = "Enter your password.";
    setErrors(nextErrors);
    setBanner(null);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      await signIn({ username: username.trim(), password });
      clearPendingVerification();
      navigate("/app", { replace: true });
    } catch (error) {
      if (error instanceof AuthApiError) setBanner(error.message);
      else setBanner("Something went wrong. Please try again");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <AuthCard
        title="Welcome back."
        lede="Sign in and pick up your next game."
      >
        <AuthForm onSubmit={onSubmit}>
          {notice ? <Banner tone="success">{notice.message}</Banner> : null}
          {banner ? <Banner tone="error">{banner}</Banner> : null}
          <TextField
            label="Username"
            name="username"
            value={username}
            autoComplete="username"
            error={errors.username}
            disabled={pending}
            onChange={setUsername}
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            value={password}
            autoComplete="current-password"
            error={errors.password}
            disabled={pending}
            onChange={setPassword}
          />
          <Link className={styles.forgot} to="/forgot-password">
            Forgot password?
          </Link>
          <SubmitButton pending={pending} pendingLabel="Signing in…">
            Sign in
          </SubmitButton>
          <SwitchLink prompt="New here?" to="/" label="Join the court" />
        </AuthForm>
      </AuthCard>
    </AuthLayout>
  );
}
