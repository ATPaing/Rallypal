import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AuthApiError, resetPassword, validateResetToken } from "../api/auth";
import {
  AuthCard,
  AuthForm,
  AuthLayout,
  Banner,
  SubmitButton,
  SwitchLink,
  TextField,
} from "../components";

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [linkInvalid, setLinkInvalid] = useState(!token);
  const [pending, setPending] = useState(false);

  // Read-only check so a used or expired link shows "Request a new link"
  // straight away. This never consumes the token — only a successful
  // password save does that.
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    validateResetToken(token).catch((caught: unknown) => {
      if (cancelled) return;
      if (caught instanceof AuthApiError && caught.code === "PASSWORD_RESET_TOKEN_INVALID") {
        setLinkInvalid(true);
        setBanner(caught.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function onSubmit() {
    const nextErrors: { password?: string; confirmPassword?: string } = {};
    if (password.length < 8) nextErrors.password = "Use 8 or more characters.";
    else if (password.length > 72) nextErrors.password = "Use 72 characters or fewer.";
    if (password !== confirmPassword) nextErrors.confirmPassword = "Passwords don’t match.";
    setErrors(nextErrors);
    setBanner(null);
    if (Object.keys(nextErrors).length > 0) return;

    setPending(true);
    try {
      const result = await resetPassword({ token, password, confirmPassword });
      navigate("/sign-in", { replace: true, state: { notice: { message: result.message } } });
    } catch (caught) {
      if (caught instanceof AuthApiError && caught.code === "PASSWORD_RESET_TOKEN_INVALID") {
        setLinkInvalid(true);
        setBanner(caught.message);
      } else if (caught instanceof AuthApiError && caught.fields?.includes("confirmPassword")) {
        setErrors({ confirmPassword: caught.message });
      } else if (caught instanceof AuthApiError) {
        setBanner(caught.message);
      } else {
        setBanner("Something went wrong. Please try again");
      }
    } finally {
      setPending(false);
    }
  }

  if (linkInvalid) {
    return (
      <AuthLayout>
        <AuthCard
          title="This link can’t be used."
          lede="Reset links expire after 15 minutes and can only be used once."
        >
          <Banner tone="error">{banner ?? "This reset link is invalid or has expired."}</Banner>
          <SwitchLink to="/forgot-password" label="Request a new link" />
        </AuthCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthCard title="Set a new password." lede="Choose a new password for your Rally Pal account.">
        <AuthForm onSubmit={onSubmit}>
          {banner ? <Banner tone="error">{banner}</Banner> : null}
          <TextField
            label="New password"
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
            name="confirmPassword"
            type="password"
            value={confirmPassword}
            autoComplete="new-password"
            error={errors.confirmPassword}
            hint="Use 8 or more characters."
            disabled={pending}
            onChange={setConfirmPassword}
          />
          <SubmitButton pending={pending} pendingLabel="Updating password…">
            Reset password
          </SubmitButton>
          <SwitchLink prompt="Remembered it?" to="/sign-in" label="Back to sign in" />
        </AuthForm>
      </AuthCard>
    </AuthLayout>
  );
}
