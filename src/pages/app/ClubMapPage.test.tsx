import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ClubMapPage } from "./ClubMapPage";

vi.mock("../../api/clubhouse", () => ({
  listFriendRequests: vi.fn(),
  listGameInvitations: vi.fn(),
  listNotifications: vi.fn(),
  listGames: vi.fn(),
  createGame: vi.fn(),
}));

vi.mock("../../api/chat", () => ({
  fetchUnreadCount: vi.fn(),
}));

import { fetchUnreadCount } from "../../api/chat";
import {
  listFriendRequests,
  listGameInvitations,
  listGames,
  listNotifications,
} from "../../api/clubhouse";

const fetchUnreadCountMock = vi.mocked(fetchUnreadCount);

const listFriendRequestsMock = vi.mocked(listFriendRequests);
const listGameInvitationsMock = vi.mocked(listGameInvitations);
const listNotificationsMock = vi.mocked(listNotifications);
const listGamesMock = vi.mocked(listGames);

function OutletStub() {
  return <Outlet context={{ user: { id: "1", username: "courtkim", email: "kim@example.com" } }} />;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/app"]}>
      <Routes>
        <Route path="/app" element={<OutletStub />}>
          <Route index element={<ClubMapPage />} />
        </Route>
        <Route path="/app/games" element={<p>Games page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ClubMapPage", () => {
  beforeEach(() => {
    listFriendRequestsMock.mockReset();
    listGameInvitationsMock.mockReset();
    listNotificationsMock.mockReset();
    listGamesMock.mockReset();
    listFriendRequestsMock.mockResolvedValue([]);
    listGameInvitationsMock.mockResolvedValue([]);
    listNotificationsMock.mockResolvedValue([]);
    listGamesMock.mockResolvedValue([]);
    fetchUnreadCountMock.mockReset();
    fetchUnreadCountMock.mockResolvedValue({ total: 0 });
  });

  it("shows club places, chat beside booking, and opens create-game from booking desk", async () => {
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(listGamesMock).toHaveBeenCalledWith("upcoming"));
    expect(screen.getAllByRole("link", { name: /Badminton courts/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Chat desk/i })[0]).toHaveAttribute("href", "/app/messages");

    await user.click(screen.getAllByRole("button", { name: /Booking desk/i })[0]);
    expect(screen.getByRole("dialog", { name: /Create a game/i })).toBeInTheDocument();
  });

  it("shows the closest upcoming match in the next game card", async () => {
    listGamesMock.mockResolvedValue([
      {
        id: "game-1",
        gameTitle: "Saturday social",
        description: "Friendly mixed doubles rotation · all club levels welcome",
        location: "Riverside Sports Hall · Court 3",
        startTime: "2030-12-12T18:30:00.000Z",
        endTime: "2030-12-12T20:30:00.000Z",
        fees: "8.00",
        feePence: 800,
        maxParticipants: 12,
        participantCount: 8,
        role: "participant",
        locked: false,
        period: "upcoming",
        host: { id: "host-1", username: "marcus_k" },
        participants: [
          { id: "host-1", username: "marcus_k", index: 1, status: "Confirmed" },
          { id: "friend-1", username: "minalobs", index: 2, status: "Confirmed" },
          { id: "friend-2", username: "rallyalex", index: 3, status: "Confirmed" },
        ],
      },
    ]);
    renderPage();

    expect((await screen.findAllByText("Saturday social")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Next game").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Going").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Friendly mixed doubles rotation · all club levels welcome").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\d{1,2}:\d{2}\s?(AM|PM) – \d{1,2}:\d{2}\s?(AM|PM)/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Riverside Sports Hall · Court 3").length).toBeGreaterThan(0);
    expect(screen.getAllByText("marcus_k").length).toBeGreaterThan(0);
    expect(screen.getAllByText("MK").length).toBeGreaterThan(0);
    expect(screen.getAllByText("8/12 players").length).toBeGreaterThan(0);
    expect(screen.getAllByText("4 spots left").length).toBeGreaterThan(0);
    expect(screen.getAllByText("£8").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Open game Saturday social/i }).length).toBeGreaterThan(0);
  });

  it("shows notification badges from page-load counts", async () => {
    listFriendRequestsMock.mockResolvedValue([
      {
        id: "req-1",
        createdAt: new Date().toISOString(),
        sender: { id: "2", username: "mina", email: "mina@example.com" },
      },
    ]);

    renderPage();

    expect(await screen.findAllByText("1")).not.toHaveLength(0);
    expect(screen.getAllByText(/friend request/i).length).toBeGreaterThan(0);
  });
});
