import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthApiError } from "../../api/auth";
import { CreateGameModal } from "./CreateGameModal";

vi.mock("../../api/clubhouse", () => ({
  createGame: vi.fn(),
}));

import { createGame } from "../../api/clubhouse";

const createGameMock = vi.mocked(createGame);

function renderModal(props?: Partial<Parameters<typeof CreateGameModal>[0]>) {
  const view = render(
    <CreateGameModal open onClose={props?.onClose ?? vi.fn()} onCreated={props?.onCreated ?? vi.fn()} {...props} />,
  );
  return { ...view, dialog: screen.getByRole("dialog") };
}

async function fillRequiredFields(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText("Game title"), "Friday Doubles");
  await user.type(within(dialog).getByLabelText("Location"), "Court 2");
  await user.type(within(dialog).getByLabelText("Date"), "2030-06-01");
  await user.type(within(dialog).getByLabelText("Start time"), "18:00");
  await user.type(within(dialog).getByLabelText("End time"), "20:00");
}

describe("CreateGameModal", () => {
  beforeEach(() => {
    createGameMock.mockReset();
  });

  it("renders nothing when closed", () => {
    const { container } = render(
      <CreateGameModal open={false} onClose={vi.fn()} onCreated={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("shows participant and fee hints", () => {
    const { dialog } = renderModal();
    expect(within(dialog).getByText("Maximum 30 participants")).toBeInTheDocument();
    expect(within(dialog).getByText("Use 0 for free. Fees can’t be changed later.")).toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText("0 or 8.00")).toHaveValue("0");
    expect(within(dialog).getByLabelText("Max participants")).toHaveValue(16);
    expect(within(dialog).getByLabelText("Description")).not.toBeRequired();
  });

  it("submits a create payload and calls onCreated", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    createGameMock.mockResolvedValue({ message: "ok", gameId: "game-1" });

    const { dialog } = renderModal({ onCreated });
    await fillRequiredFields(user, dialog);
    await user.type(within(dialog).getByLabelText("Description"), "Casual club night");
    await user.clear(within(dialog).getByLabelText("Max participants"));
    await user.type(within(dialog).getByLabelText("Max participants"), "12");
    await user.clear(within(dialog).getByPlaceholderText("0 or 8.00"));
    await user.type(within(dialog).getByPlaceholderText("0 or 8.00"), "8.00");
    await user.click(within(dialog).getByRole("button", { name: "Create game" }));

    await waitFor(() => expect(createGameMock).toHaveBeenCalledTimes(1));
    expect(createGameMock).toHaveBeenCalledWith({
      gameTitle: "Friday Doubles",
      description: "Casual club night",
      location: "Court 2",
      startTime: new Date("2030-06-01T18:00").toISOString(),
      endTime: new Date("2030-06-01T20:00").toISOString(),
      fees: "8.00",
      maxParticipants: 12,
    });
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("game-1"));
  });

  it("blocks past start times before submit", async () => {
    const user = userEvent.setup();
    const { dialog } = renderModal();
    const dateInput = within(dialog).getByLabelText("Date") as HTMLInputElement;
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);

    await user.type(within(dialog).getByLabelText("Game title"), "Friday Doubles");
    await user.type(within(dialog).getByLabelText("Location"), "Court 2");
    expect(dateInput.min).toBe(today);
    await user.type(dateInput, yesterday);
    await user.type(within(dialog).getByLabelText("Start time"), "18:00");
    await user.type(within(dialog).getByLabelText("End time"), "20:00");
    await user.click(within(dialog).getByRole("button", { name: "Create game" }));

    expect(dateInput.validity.rangeUnderflow).toBe(true);
    expect(createGameMock).not.toHaveBeenCalled();
  });

  it("submits with an empty description", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    createGameMock.mockResolvedValue({ message: "ok", gameId: "game-2" });

    const { dialog } = renderModal({ onCreated });
    await fillRequiredFields(user, dialog);
    await user.click(within(dialog).getByRole("button", { name: "Create game" }));

    await waitFor(() => expect(createGameMock).toHaveBeenCalledTimes(1));
    expect(createGameMock).toHaveBeenCalledWith(
      expect.objectContaining({
        description: "",
      }),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("game-2"));
  });

  it("surfaces API validation errors from createGame", async () => {
    const user = userEvent.setup();
    createGameMock.mockRejectedValue(
      new AuthApiError(400, "Fill all the required fields", {
        code: "MISSING_REQUIRED_FIELDS",
        fields: ["fees"],
      }),
    );

    const { dialog } = renderModal();
    await fillRequiredFields(user, dialog);
    await user.clear(within(dialog).getByPlaceholderText("0 or 8.00"));
    await user.type(within(dialog).getByPlaceholderText("0 or 8.00"), "-5");
    await user.click(within(dialog).getByRole("button", { name: "Create game" }));

    expect(await within(dialog).findByText("Fill all the required fields")).toBeInTheDocument();
    expect(within(dialog).getByPlaceholderText("0 or 8.00")).toHaveAttribute("aria-invalid", "true");
  });

  it("closes when Cancel is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { dialog } = renderModal({ onClose });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
