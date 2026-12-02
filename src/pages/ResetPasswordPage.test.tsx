import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/auth")>();
  return { ...actual, resetPassword: vi.fn(), validateResetToken: vi.fn() };
});

import { AuthApiError, resetPassword, validateResetToken } from "../api/auth";
import { ResetPasswordPage } from "./ResetPasswordPage";

const resetPasswordMock = vi.mocked(resetPassword);
const validateResetTokenMock = vi.mocked(validateResetToken);

function SignInNotice() {
  const location = useLocation();
  const notice = (location.state as { notice?: { message: string } } | null)?.notice;
  return <p>{notice?.message ?? "Sign in"}</p>;
}

function renderReset(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/sign-in" element={<SignInNotice />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ResetPasswordPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPasswordMock.mockResolvedValue({ message: "Password updated. Sign in with your new password." });
    validateResetTokenMock.mockResolvedValue({ valid: true });
  });

  it("only displays the form when the link is opened, without consuming the token", () => {
    renderReset("/reset-password?token=abc123");

    expect(screen.getByLabelText("New password")).toBeInTheDocument();
    expect(validateResetTokenMock).toHaveBeenCalledWith("abc123");
    expect(resetPasswordMock).not.toHaveBeenCalled();
  });

  it("shows request-a-new-link straight away for a used or expired link", async () => {
    validateResetTokenMock.mockRejectedValue(
      new AuthApiError(400, "This reset link is invalid or has expired. Request a new link.", {
        code: "PASSWORD_RESET_TOKEN_INVALID",
      }),
    );
    renderReset("/reset-password?token=used-token");

    expect(await screen.findByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(resetPasswordMock).not.toHaveBeenCalled();
  });

  it("shows request-a-new-link when there is no token", () => {
    renderReset("/reset-password");

    expect(screen.getByText("This reset link is invalid or has expired.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password");
    expect(resetPasswordMock).not.toHaveBeenCalled();
  });

  it("resets the password and returns to sign-in with the success message", async () => {
    const user = userEvent.setup();
    renderReset("/reset-password?token=abc123");

    await user.type(screen.getByLabelText("New password"), "newpassword1");
    await user.type(screen.getByLabelText(/Confirm password/), "newpassword1");
    await user.click(screen.getByRole("button", { name: /Reset password/i }));

    expect(resetPasswordMock).toHaveBeenCalledWith({
      token: "abc123",
      password: "newpassword1",
      confirmPassword: "newpassword1",
    });
    expect(await screen.findByText("Password updated. Sign in with your new password.")).toBeInTheDocument();
  });

  it("blocks mismatched passwords without calling the API", async () => {
    const user = userEvent.setup();
    renderReset("/reset-password?token=abc123");

    await user.type(screen.getByLabelText("New password"), "newpassword1");
    await user.type(screen.getByLabelText(/Confirm password/), "different1");
    await user.click(screen.getByRole("button", { name: /Reset password/i }));

    expect(await screen.findByText("Passwords don’t match.")).toBeInTheDocument();
    expect(resetPasswordMock).not.toHaveBeenCalled();
  });

  it("offers a new link when the token is expired or already used", async () => {
    resetPasswordMock.mockRejectedValue(
      new AuthApiError(400, "This reset link is invalid or has expired. Request a new link.", {
        code: "PASSWORD_RESET_TOKEN_INVALID",
      }),
    );
    const user = userEvent.setup();
    renderReset("/reset-password?token=expired-token");

    await user.type(screen.getByLabelText("New password"), "newpassword1");
    await user.type(screen.getByLabelText(/Confirm password/), "newpassword1");
    await user.click(screen.getByRole("button", { name: /Reset password/i }));

    expect(await screen.findByRole("link", { name: "Request a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });
});
