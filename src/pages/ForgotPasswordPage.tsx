import { useState } from "react";
import { AuthApiError, forgotPassword } from "../api/auth";
import {
  AuthCard,
  AuthForm,
  AuthLayout,
  Banner,
  SubmitButton,
  SwitchLink,
  TextAction,
  TextField,
} from "../components";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [banner, setBanner] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit() {
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setError("Enter a valid email address.");
      return;
    }
    setError(undefined);
    setBanner(null);
    setPending(true);
    try {
      const result = await forgotPassword(trimmed);
      setSentMessage(result.message);
    } catch (caught) {
      if (caught instanceof AuthApiError) setBanner(caught.message);
      else setBanner("Something went wrong. Please try again");
    } finally {
      setPending(false);
    }
  }

  function useDifferentEmail() {
    setSentMessage(null);
    setBanner(null);
  }

  return (
    <AuthLayout>
      <AuthCard
        title="Forgot your password."
        lede="Enter the email you registered with and we’ll send you a password reset link."
      >
        {sentMessage ? (
          <>
            <Banner tone="success">{sentMessage}</Banner>
            <TextAction onClick={useDifferentEmail}>Use a different email</TextAction>
            <SwitchLink prompt="Remembered it?" to="/sign-in" label="Back to sign in" />
          </>
        ) : (
          <AuthForm onSubmit={onSubmit}>
            {banner ? <Banner tone="error">{banner}</Banner> : null}
            <TextField
              label="Email"
              name="email"
              type="email"
              inputMode="email"
              value={email}
              autoComplete="email"
              error={error}
              disabled={pending}
              onChange={setEmail}
            />
            <SubmitButton pending={pending} pendingLabel="Sending link…">
              Send reset link
            </SubmitButton>
            <SwitchLink prompt="Remembered it?" to="/sign-in" label="Back to sign in" />
          </AuthForm>
        )}
      </AuthCard>
    </AuthLayout>
  );
}
