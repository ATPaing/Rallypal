import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/clubhouse", () => ({
  listGames: vi.fn(),
  createGame: vi.fn(),
}));

import { listGames, type GameSummary } from "../../api/clubhouse";
import { GamesPage } from "./GamesPage";

const listGamesMock = vi.mocked(listGames);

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
  participantCount: 8,
  role: "host",
  locked: false,
  period: "upcoming",
  host: { id: "host-1", username: "courtkim" },
};

describe("GamesPage (Figma redesign)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders segmented tabs and a hosting card", async () => {
    listGamesMock.mockResolvedValue([GAME]);
    render(
      <MemoryRouter>
        <GamesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Saturday social")).toBeInTheDocument();
    expect(screen.getByText("You're hosting")).toBeInTheDocument();
    expect(screen.getByText("8/12 players")).toBeInTheDocument();
    expect(screen.getByText("£8.00 per player")).toBeInTheDocument();
    expect(screen.getByText("View game →")).toBeInTheDocument();
    expect(screen.getByText("1 game")).toBeInTheDocument();
    expect(screen.getByText(/12th December, 2030 \(Thursday\)/)).toBeInTheDocument();
    expect(screen.getByText(/\d{1,2}:\d{2}\s?(AM|PM)\s?–\s?\d{1,2}:\d{2}\s?(AM|PM)/i)).toBeInTheDocument();
  });

  it("sort filter switches games between oldest and newest by game date", async () => {
    const user = userEvent.setup();
    const later = { ...GAME, id: "game-2", gameTitle: "Later match" };
    const earlier = {
      ...GAME,
      id: "game-3",
      gameTitle: "Earlier match",
      startTime: "2030-12-10T18:30:00.000Z",
      endTime: "2030-12-10T20:30:00.000Z",
    };
    listGamesMock.mockResolvedValue([later, earlier]);
    render(
      <MemoryRouter>
        <GamesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Earlier match")).toBeInTheDocument();
    expect(screen.getByText("Oldest first")).toBeInTheDocument();
    expect(
      screen.getByText("Earlier match").compareDocumentPosition(screen.getByText("Later match")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Newest" }));
    expect(screen.getByText("Newest first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByText("Later match").compareDocumentPosition(screen.getByText("Earlier match")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Oldest" }));
    expect(
      screen.getByText("Earlier match").compareDocumentPosition(screen.getByText("Later match")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows deleted games only in Deleted, not in Upcoming", async () => {
    const user = userEvent.setup();
    const deletedGame = { ...GAME, locked: true, deleted: true, deletedAt: "2030-12-01T10:00:00.000Z" };
    listGamesMock.mockImplementation(async (period) => (period === "deleted" ? [deletedGame] : []));
    render(
      <MemoryRouter>
        <GamesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("No games in this period yet.")).toBeInTheDocument();
    expect(screen.queryByText("Saturday social")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /all/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /deleted/i }));
    expect(await screen.findByText("Saturday social")).toBeInTheDocument();
    expect(screen.getByText("Deleted")).toBeInTheDocument();
    expect(screen.queryByText("You're hosting")).not.toBeInTheDocument();
    expect(screen.getByText("View game →")).toBeInTheDocument();
    expect(listGamesMock).toHaveBeenCalledWith("deleted");
  });

  it("shows the empty state for a period with no games", async () => {
    const user = userEvent.setup();
    listGamesMock.mockResolvedValue([]);
    render(
      <MemoryRouter>
        <GamesPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("No games in this period yet.")).toBeInTheDocument();
    expect(screen.getByText("Your next good game is waiting to happen.")).toBeInTheDocument();
    expect(screen.getByText("0 games")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /current/i }));
    expect(listGamesMock).toHaveBeenCalledWith("current");
  });
});
