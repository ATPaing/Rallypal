import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AuthApiError, verifyAccount } from "../api/auth";
import {
  clearPendingVerification,
  readPendingVerification,
  remainingSeconds,
  type PendingVerification,
} from "../auth/session";
import {
  AuthCard,
  AuthForm,
  AuthLayout,
  Banner,
  SubmitButton,
  TextAction,
  CenteredLine,
  TextField,
} from "../components";

function formatClock(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function VerifyPage() {
  const navigate = useNavigate();
  const [pendingVerification, setPendingVerification] = useState<PendingVerification | null>(null);
  const [ready, setReady] = useState(false);
  const [otp, setOtp] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [emailTaken, setEmailTaken] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const stored = readPendingVerification();
    setPendingVerification(stored);
    setReady(true);
    if (!stored) return;
    const update = () => {
      const left = remainingSeconds(stored);
      setSecondsLeft(left);
      if (left === 0) setExpired(true);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  function requestNewCode() {
    clearPendingVerification();
    navigate("/");
  }

  async function onSubmit() {
    if (!pendingVerification) return;
    if (!otp.trim()) {
      setFieldError("Enter the code from your email.");
      return;
    }
    setFieldError(null);
    setBanner(null);
    setEmailTaken(false);
    setSubmitting(true);
    try {
      const result = await verifyAccount({
        verificationId: pendingVerification.verificationId,
        otp: otp.trim(),
      });
      clearPendingVerification();
      navigate("/sign-in", { replace: true, state: { notice: { message: result.message } } });
    } catch (error) {
      if (error instanceof AuthApiError && error.code === "VERIFICATION_CODE_EXPIRED") {
        setExpired(true);
        setBanner(error.message);
      } else if (error instanceof AuthApiError && error.code === "INVALID_VERIFICATION_CODE") {
        setFieldError(error.message);
      } else if (error instanceof AuthApiError && error.code === "EMAIL_ALREADY_REGISTERED") {
        setEmailTaken(true);
        setBanner(error.message);
      } else if (error instanceof AuthApiError && error.status === 429) {
        setBanner(error.message);
      } else if (error instanceof AuthApiError) {
        setBanner(error.message);
      } else {
        setBanner("Something went wrong. Please try again");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!ready) return null;

  if (!pendingVerification) {
    return (
      <AuthLayout>
        <AuthCard
          title="Start from sign up."
          lede="A verification code is issued when an account is created."
        >
          <SubmitButton type="button" onClick={() => navigate("/")}>
            Join the court
          </SubmitButton>
        </AuthCard>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthCard
        title="Enter the code."
        lede={`We sent a code to ${pendingVerification.email}.`}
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
            label="Verification code"
            name="otp"
            value={otp}
            inputMode="numeric"
            autoComplete="one-time-code"
            error={fieldError ?? undefined}
            hint={expired ? "This code has expired." : `Code expires in ${formatClock(secondsLeft)}.`}
            disabled={submitting || expired}
            onChange={setOtp}
          />
          <SubmitButton pending={submitting} pendingLabel="Checking code…">
            Create account
          </SubmitButton>
          {expired ? (
            <TextAction onClick={requestNewCode}>Back to sign up</TextAction>
          ) : (
            <CenteredLine>
              Wrong email? <TextAction onClick={requestNewCode}>Start again</TextAction>
            </CenteredLine>
          )}
        </AuthForm>
      </AuthCard>
    </AuthLayout>
  );
}
