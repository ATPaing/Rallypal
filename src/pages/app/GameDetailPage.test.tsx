import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/auth")>();
  return {
    ...actual,
    fetchSession: vi.fn(),
  };
});

vi.mock("../../api/clubhouse", () => ({
  getGame: vi.fn(),
  listFriends: vi.fn(),
  inviteToGame: vi.fn(),
  updateGame: vi.fn(),
  deleteGame: vi.fn(),
  listGameLogs: vi.fn(),
}));

import { fetchSession } from "../../api/auth";
import {
  deleteGame,
  getGame,
  inviteToGame,
  listFriends,
  listGameLogs,
  updateGame,
  type GameSummary,
} from "../../api/clubhouse";
import { GameDetailPage } from "./GameDetailPage";

const getGameMock = vi.mocked(getGame);
const listFriendsMock = vi.mocked(listFriends);
const inviteToGameMock = vi.mocked(inviteToGame);
const updateGameMock = vi.mocked(updateGame);
const deleteGameMock = vi.mocked(deleteGame);
const listGameLogsMock = vi.mocked(listGameLogs);
const fetchSessionMock = vi.mocked(fetchSession);

const GAME: GameSummary = {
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
  role: "host",
  locked: false,
  period: "upcoming",
  host: { id: "host-1", username: "courtkim" },
  participants: [
    { id: "host-1", username: "courtkim", index: 1, status: "Confirmed" },
    { id: "friend-1", username: "minalobs", index: 2, status: "Confirmed" },
  ],
  pendingInviteeIds: [],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/app/games/game-1"]}>
      <Routes>
        <Route path="/app/games/:gameId" element={<GameDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("GameDetailPage (Figma redesign)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getGameMock.mockResolvedValue(GAME);
    listFriendsMock.mockResolvedValue([
      { id: "friend-1", username: "minalobs", email: "mina@example.com" },
      { id: "friend-2", username: "rallyalex", email: "alex@example.com" },
    ]);
    fetchSessionMock.mockResolvedValue({ id: "host-1", username: "courtkim", email: "court@example.com" });
    inviteToGameMock.mockResolvedValue({ message: "Invitation successful", invitationId: "inv-1" });
    updateGameMock.mockResolvedValue({ message: "Game updated" });
    deleteGameMock.mockResolvedValue({ message: "game deleted" });
    listGameLogsMock.mockResolvedValue([
      {
        id: "log-2",
        type: "PLAYER_JOINED",
        reason: null,
        changes: null,
        createdAt: "2030-12-01T09:05:00.000Z",
        actor: { id: "friend-1", username: "minalobs" },
      },
      {
        id: "log-1",
        type: "GAME_CREATED",
        reason: null,
        changes: null,
        createdAt: "2030-11-28T10:15:00.000Z",
        actor: { id: "host-1", username: "courtkim" },
      },
    ]);
  });

  it("shows (host) next to the host in the player list", async () => {
    renderPage();
    expect(await screen.findByText("courtkim (host)")).toBeInTheDocument();
    expect(screen.getByText("minalobs")).toBeInTheDocument();
    expect(screen.queryByText(/01 courtkim/)).not.toBeInTheDocument();
  });

  it("opens game options with edit, activity and delete", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    expect(screen.getByRole("menuitem", { name: "Edit game" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "View game activity" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete game" })).toBeInTheDocument();
  });

  it("game options closes when clicking outside the dropdown", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("courtkim (host)");
    const toggle = screen.getByRole("button", { name: /Game options/i });
    await user.click(toggle);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    // Clicking inside the dropdown keeps it open.
    await user.click(within(screen.getByRole("menu")).getByText("Game options"));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    // Clicking anywhere outside closes it.
    await user.click(screen.getByRole("heading", { name: "Saturday social" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the activity modal oldest first", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    await user.click(screen.getByRole("menuitem", { name: "View game activity" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: /Game activity/i })).toBeInTheDocument();
    expect(within(dialog).getByText(/2 events/i)).toBeInTheDocument();
    const created = within(dialog).getByText("Game created");
    const joined = within(dialog).getByText("Player joined");
    expect(within(dialog).getByText("Oldest first")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Oldest" })).toHaveAttribute("aria-pressed", "true");
    expect(created.compareDocumentPosition(joined) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(within(dialog).getByRole("button", { name: "Newest" }));
    expect(within(dialog).getByText("Newest first")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");
    expect(
      within(dialog).getByText("Player joined").compareDocumentPosition(within(dialog).getByText("Game created")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("edit modal allows all fields except fees, delete is separate", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    await user.click(screen.getByRole("menuitem", { name: "Edit game" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText(/Game title/i)).toHaveValue("Saturday social");
    expect(within(dialog).getByLabelText(/Description/i)).toHaveValue("Friendly doubles.");
    expect(within(dialog).getByLabelText(/Location/i)).toHaveValue("Riverside Sports Hall · Court 3");
    expect(within(dialog).getByLabelText(/Fees/i)).toBeDisabled();
    expect(within(dialog).queryByRole("button", { name: "Delete game" })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    await user.click(screen.getByRole("menuitem", { name: "Delete game" }));
    const deleteDialog = screen.getByRole("dialog");
    expect(within(deleteDialog).getByText(/will be stopped/i)).toBeInTheDocument();
    expect(within(deleteDialog).getByLabelText(/Reason for deletion/i)).toBeInTheDocument();
  });

  it("game options shows the locked edit block within two hours of start", async () => {
    const user = userEvent.setup();
    getGameMock.mockResolvedValue({ ...GAME, locked: true });
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Locked")).toBeInTheDocument();
    expect(
      within(menu).getByText(/Game updates close two hours before the start time, so details can’t be changed\./i),
    ).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Edit game" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "View game activity" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Delete game" })).toBeInTheDocument();
  });

  it("game options shows the ended edit block after the game ends", async () => {
    const user = userEvent.setup();
    getGameMock.mockResolvedValue({
      ...GAME,
      locked: true,
      period: "past",
      startTime: "2020-12-12T18:30:00.000Z",
      endTime: "2020-12-12T20:30:00.000Z",
    });
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Locked")).toBeInTheDocument();
    expect(within(menu).getByText(/This game has ended, so details can’t be changed\./i)).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Edit game" })).not.toBeInTheDocument();
  });

  it("deleted game stays visitable with a banner, deleted status and disabled invites", async () => {
    const user = userEvent.setup();
    getGameMock.mockResolvedValue({
      ...GAME,
      locked: true,
      deleted: true,
      deletedAt: "2030-12-01T10:00:00.000Z",
      deletionReason: "Court unavailable",
    });
    renderPage();
    await screen.findByText("courtkim (host)");
    expect(screen.getByRole("alert")).toHaveTextContent("This game has been deleted by the host");
    expect(screen.getByRole("alert")).toHaveTextContent("Reason: Court unavailable");
    expect(screen.getByText("Deleted")).toBeInTheDocument();
    expect(screen.getByLabelText("Friend")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send invitation" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /Game options/i }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Deleted")).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Edit game" })).not.toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Delete game" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "View game activity" })).toBeInTheDocument();
  });

  it("deleting a game stops it and keeps the host on the page", async () => {
    const user = userEvent.setup();
    getGameMock.mockResolvedValueOnce(GAME).mockResolvedValue({
      ...GAME,
      locked: true,
      deleted: true,
      deletedAt: "2030-12-01T10:00:00.000Z",
      deletionReason: null,
    });
    renderPage();
    await screen.findByText("courtkim (host)");
    await user.click(screen.getByRole("button", { name: /Game options/i }));
    await user.click(screen.getByRole("menuitem", { name: "Delete game" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/will be stopped/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete game" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This game has been deleted by the host");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Saturday social" })).toBeInTheDocument();
    expect(deleteGameMock).toHaveBeenCalledWith("game-1", { reason: undefined });
  });

  it("invite shows sending then sent, and hides send for that player", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("courtkim (host)");
    expect(screen.getByRole("option", { name: "rallyalex" })).toBeInTheDocument();
    expect(screen.queryByText(/alex@example\.com/)).not.toBeInTheDocument();
    const select = screen.getByLabelText("Friend");
    await user.selectOptions(select, "friend-2");
    await user.click(screen.getByRole("button", { name: "Send invitation" }));
    await waitFor(() => expect(inviteToGameMock).toHaveBeenCalledWith("game-1", "friend-2"));
    expect(await screen.findByText("Invitation sent to rallyalex.")).toBeInTheDocument();
    // Re-selecting the same (now invited) player hides the send button.
    await user.selectOptions(select, "friend-2");
    expect(screen.queryByRole("button", { name: "Send invitation" })).not.toBeInTheDocument();
    expect(screen.getByText("Invitation sent to rallyalex.")).toBeInTheDocument();
  });
});
