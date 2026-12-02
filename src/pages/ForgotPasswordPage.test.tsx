import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/auth")>();
  return { ...actual, forgotPassword: vi.fn() };
});

import { forgotPassword } from "../api/auth";
import { ForgotPasswordPage } from "./ForgotPasswordPage";

const forgotPasswordMock = vi.mocked(forgotPassword);
const GENERIC_MESSAGE =
  "If there’s a Rally Pal account with that email, we’ll send you a password reset link.";

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgotPasswordMock.mockResolvedValue({ message: GENERIC_MESSAGE });
  });

  it("shows the same generic message after sending a reset link", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText("Email"), "kim@example.com");
    await user.click(screen.getByRole("button", { name: /Send reset link/i }));

    expect(forgotPasswordMock).toHaveBeenCalledWith("kim@example.com");
    expect(await screen.findByText(GENERIC_MESSAGE)).toBeInTheDocument();
  });

  it("rejects an invalid email without calling the API", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: /Send reset link/i }));

    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(forgotPasswordMock).not.toHaveBeenCalled();
  });
});
