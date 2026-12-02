import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/clubhouse", () => ({
  listNotifications: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}));

import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from "../../api/clubhouse";
import { NotificationsPage } from "./NotificationsPage";

const listNotificationsMock = vi.mocked(listNotifications);
const markNotificationReadMock = vi.mocked(markNotificationRead);
const markAllNotificationsReadMock = vi.mocked(markAllNotificationsRead);

const ITEMS: NotificationItem[] = [
  {
    id: "n-2",
    type: "GAME_UPDATED",
    createdAt: "2026-12-02T08:00:00.000Z",
    readAt: "2026-12-02T09:00:00.000Z",
    game: { id: "game-1", gameTitle: "ASGAA", location: "Riverside Sports Hall · Court 3" },
    gameInvitationId: null,
    friendRequest: null,
  },
  {
    id: "n-3",
    type: "FRIEND_REQUEST_RECEIVED",
    createdAt: "2026-12-01T12:00:00.000Z",
    readAt: null,
    game: null,
    gameInvitationId: null,
    friendRequest: {
      id: "fr-1",
      sender: { id: "friend-1", username: "rallyalex" },
      recipient: { id: "me-1", username: "atp_test" },
    },
  },
  {
    id: "n-1",
    type: "GAME_DELETED",
    createdAt: "2026-12-02T12:00:00.000Z",
    readAt: null,
    game: { id: "game-1", gameTitle: "ASGAA", location: "Riverside Sports Hall · Court 3" },
    gameInvitationId: null,
    friendRequest: null,
  },
];

function renderPage() {
  return render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>,
  );
}

describe("NotificationsPage (mailbox)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listNotificationsMock.mockResolvedValue(ITEMS);
    markNotificationReadMock.mockResolvedValue({ message: "Notification marked as read." });
    markAllNotificationsReadMock.mockResolvedValue({ message: "All notifications marked as read." });
  });

  it("groups notifications by date, newest day and time first", async () => {
    renderPage();
    const december2 = await screen.findByText(/2nd December, 2026/);
    const december1 = screen.getByText(/1st December, 2026/);
    expect(december2.compareDocumentPosition(december1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("2 notifications")).toBeInTheDocument();
    expect(screen.getAllByText("1 notification")).toHaveLength(1);
    expect(screen.queryByText(/3 notifications/)).not.toBeInTheDocument();

    const deleted = screen.getByText("Game deleted");
    const updated = screen.getByText("Game updated");
    expect(deleted.compareDocumentPosition(updated) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Friend request from rallyalex")).toBeInTheDocument();
    expect(screen.getAllByText("Unread")).toHaveLength(2);
  });

  it("describes game invitations as invited by the host to the game, with location under", async () => {
    listNotificationsMock.mockReset();
    listNotificationsMock.mockResolvedValue([
      {
        id: "n-inv",
        type: "GAME_INVITED",
        createdAt: "2026-12-02T10:00:00.000Z",
        readAt: null,
        game: {
          id: "game-1",
          gameTitle: "Saturday social",
          location: "Riverside Sports Hall · Court 3",
          startTime: "2030-12-12T18:30:00.000Z",
          endTime: "2030-12-12T20:30:00.000Z",
          host: { username: "courtkim" },
        },
        gameInvitationId: "inv-1",
        friendRequest: null,
      },
    ]);
    renderPage();
    expect(await screen.findByText("Invited by courtkim to Saturday social")).toBeInTheDocument();
    expect(screen.getByText("Location: Riverside Sports Hall · Court 3")).toBeInTheDocument();
    expect(screen.getByText("Date: 12th December, 2030")).toBeInTheDocument();
    expect(screen.getByText(/Time: \d{1,2}:\d{2}\s?(AM|PM) – \d{1,2}:\d{2}\s?(AM|PM)/i)).toBeInTheDocument();
    expect(screen.queryByText("Game invitation")).not.toBeInTheDocument();
  });

  it("clicking a notification marks it read inside its date group", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/2nd December, 2026/);
    await user.click(screen.getByRole("button", { name: /Game deleted/i }));
    await waitFor(() => expect(markNotificationReadMock).toHaveBeenCalledWith("n-1"));
    await waitFor(() => expect(screen.getAllByText("Unread")).toHaveLength(1));
  });

  it("sort filter switches between oldest and newest", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText(/2nd December, 2026/);
    expect(screen.getByText("Newest first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Newest" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Oldest" }));
    expect(screen.getByText("Oldest first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Oldest" })).toHaveAttribute("aria-pressed", "true");
    const december2 = screen.getByText(/2nd December, 2026/);
    const december1 = screen.getByText(/1st December, 2026/);
    expect(december1.compareDocumentPosition(december2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const deleted = screen.getByText("Game deleted");
    const updated = screen.getByText("Game updated");
    expect(updated.compareDocumentPosition(deleted) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Newest" }));
    expect(screen.getByText("Newest first")).toBeInTheDocument();
    expect(
      screen
        .getByText(/2nd December, 2026/)
        .compareDocumentPosition(screen.getByText(/1st December, 2026/)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
