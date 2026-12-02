import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AuthApiError, signUp } from "../api/auth";
import { savePendingVerification } from "../auth/session";
import {
  AuthCard,
  AuthForm,
  AuthLayout,
  Banner,
  SubmitButton,
  SwitchLink,
  TextField,
} from "../components";

type FieldName = "username" | "email" | "password" | "confirmed";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignUpPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [emailTaken, setEmailTaken] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit() {
    const nextErrors: Partial<Record<FieldName, string>> = {};
    if (!username.trim()) nextErrors.username = "Enter a username.";
    else if (username.trim().length > 50) nextErrors.username = "Use 50 characters or fewer.";
    if (!EMAIL_PATTERN.test(email.trim())) nextErrors.email = "Enter a valid email address.";
    if (password.length < 8) nextErrors.password = "Use 8 or more characters.";
    if (password !== confirmed) nextErrors.confirmed = "Passwords don't match.";

    setErrors(nextErrors);
    setBanner(null);
    setEmailTaken(false);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      const result = await signUp({
        username: username.trim(),
        email: email.trim(),
        password,
        confirmedPassword: confirmed,
      });
      savePendingVerification({
        verificationId: result.verificationId,
        expiresInSeconds: result.expiresInSeconds,
        startedAt: Date.now(),
        email: email.trim(),
      });
      navigate("/verify");
    } catch (error) {
      if (error instanceof AuthApiError && error.code === "EMAIL_ALREADY_REGISTERED") {
        setEmailTaken(true);
        setBanner(error.message);
      } else if (error instanceof AuthApiError && error.code === "USERNAME_ALREADY_REGISTERED") {
        setErrors((current) => ({ ...current, username: error.message }));
        setBanner(error.message);
      } else if (error instanceof AuthApiError) {
        setBanner(error.message);
      } else {
        setBanner("Something went wrong. Please try again");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <AuthCard
        title="Join the next game."
        lede="Your next badminton crew starts here."
      >
        <AuthForm onSubmit={onSubmit}>
          {banner ? (
            <Banner tone="error">
              {banner}
              {emailTaken ? (
                <>
                  {" "}
                  <Link to="/sign-in">Sign in</Link>
                </>
              ) : null}
            </Banner>
          ) : null}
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
            label="Email"
            name="email"
            type="email"
            inputMode="email"
            value={email}
            autoComplete="email"
            error={errors.email}
            disabled={pending}
            onChange={setEmail}
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            value={password}
            autoComplete="new-password"
            error={errors.password}
            disabled={pending}
            onChange={setPassword}
          />
          <TextField
            label="Confirm password"
            name="confirmed"
            type="password"
            value={confirmed}
            autoComplete="new-password"
            error={errors.confirmed}
            hint="Use 8 or more characters."
            disabled={pending}
            onChange={setConfirmed}
          />
          <SubmitButton pending={pending} pendingLabel="Sending code…">
            Verify account
          </SubmitButton>
          <SwitchLink prompt="Already have an account?" to="/sign-in" label="Sign in" />
        </AuthForm>
      </AuthCard>
    </AuthLayout>
  );
}
