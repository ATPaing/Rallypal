import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/clubhouse", () => ({
  listGameInvitations: vi.fn(),
  respondToGameInvitation: vi.fn(),
}));

import { AuthApiError } from "../../api/auth";
import { listGameInvitations, respondToGameInvitation, type GameInvitation } from "../../api/clubhouse";
import { InvitationsPage } from "./InvitationsPage";

const listGameInvitationsMock = vi.mocked(listGameInvitations);
const respondToGameInvitationMock = vi.mocked(respondToGameInvitation);

const INVITATION: GameInvitation = {
  id: "inv-1",
  createdAt: "2030-12-01T10:00:00.000Z",
  game: {
    id: "game-1",
    gameTitle: "Saturday social",
    description: "Friendly doubles.",
    location: "Riverside Sports Hall · Court 3",
    startTime: "2030-12-12T18:30:00.000Z",
    endTime: "2030-12-12T20:30:00.000Z",
    fees: "8.00",
    feePence: 800,
    maxParticipants: 12,
    participantCount: 2,
    role: "participant",
    locked: true,
    deleted: true,
    deletedAt: "2030-12-01T10:00:00.000Z",
    deletionReason: null,
    period: "upcoming",
    host: { id: "host-1", username: "courtkim" },
  },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <InvitationsPage />
    </MemoryRouter>,
  );
}

describe("InvitationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listGameInvitationsMock.mockResolvedValueOnce([INVITATION]).mockResolvedValue([]);
    respondToGameInvitationMock.mockRejectedValue(
      new AuthApiError(409, "This game is marked unavailable by the host, unable to proceed.", {
        code: "GAME_UNAVAILABLE",
      }),
    );
  });

  it("tells the player the game is unavailable when accepting an invitation to a deleted game", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("Saturday social")).toBeInTheDocument();
    expect(screen.getByText("Deleted by host")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Accept" }));
    expect(
      await screen.findByText("This game is marked unavailable by the host, unable to proceed."),
    ).toBeInTheDocument();
    expect(respondToGameInvitationMock).toHaveBeenCalledWith("inv-1", "accept");
    expect(screen.queryByText("Saturday social")).not.toBeInTheDocument();
  });

  it("groups invitations by date with AM/PM times and oldest/newest sorting", async () => {
    const user = userEvent.setup();
    const makeInvitation = (id: string, title: string, createdAt: string): GameInvitation => ({
      ...INVITATION,
      id,
      createdAt,
      game: { ...INVITATION.game, gameTitle: title, deleted: false, deletedAt: null, locked: false },
    });
    listGameInvitationsMock.mockReset();
    listGameInvitationsMock.mockResolvedValue([
      makeInvitation("inv-mid", "Earlier invite", "2030-12-02T08:00:00.000Z"),
      makeInvitation("inv-old", "Old invite", "2030-12-01T12:00:00.000Z"),
      makeInvitation("inv-new", "Newest invite", "2030-12-02T12:00:00.000Z"),
    ]);
    renderPage();
    const december2 = await screen.findByText(/2nd December, 2030/);
    const december1 = screen.getByText(/1st December, 2030/);
    expect(december2.compareDocumentPosition(december1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("2 invitations")).toBeInTheDocument();
    expect(screen.getByText("Newest invite")).toBeInTheDocument();
    expect(
      screen.getByText("Newest invite").compareDocumentPosition(screen.getByText("Earlier invite")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByText(/AM|PM/i).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Oldest" }));
    expect(screen.getByText("Oldest first")).toBeInTheDocument();
    expect(
      screen
        .getByText(/1st December, 2030/)
        .compareDocumentPosition(screen.getByText(/2nd December, 2030/)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByText("Earlier invite").compareDocumentPosition(screen.getByText("Newest invite")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("tells the player the game is unavailable when rejecting an invitation to a deleted game", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("Saturday social")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reject" }));
    expect(
      await screen.findByText("This game is marked unavailable by the host, unable to proceed."),
    ).toBeInTheDocument();
    expect(respondToGameInvitationMock).toHaveBeenCalledWith("inv-1", "reject");
  });
});
