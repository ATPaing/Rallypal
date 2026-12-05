import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../api/clubhouse", () => ({
  listFriends: vi.fn(),
  listFriendRequests: vi.fn(),
  searchUsers: vi.fn(),
  sendFriendRequest: vi.fn(),
  respondToFriendRequest: vi.fn(),
}));

import { listFriendRequests, listFriends, searchUsers } from "../../api/clubhouse";
import { FriendsPage } from "./FriendsPage";

const listFriendsMock = vi.mocked(listFriends);
const listFriendRequestsMock = vi.mocked(listFriendRequests);
const searchUsersMock = vi.mocked(searchUsers);

describe("FriendsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listFriendsMock.mockResolvedValue([{ id: "friend-1", username: "minalobs", email: "mina@example.com" }]);
    listFriendRequestsMock.mockResolvedValue([
      {
        id: "request-1",
        createdAt: "2030-12-01T10:00:00.000Z",
        sender: { id: "friend-2", username: "rallyalex", email: "alex@example.com" },
      },
    ]);
    searchUsersMock.mockResolvedValue([{ id: "user-3", username: "newplayer", email: "new@example.com" }]);
  });

  it("shows only usernames for friends, requests and search results", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <FriendsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("minalobs")).toBeInTheDocument();
    expect(screen.getByText("Your friends · 1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Message" })).toHaveAttribute("href", "/app/messages/with/friend-1");
    expect(screen.queryByText("Email")).not.toBeInTheDocument();
    expect(screen.queryByText(/@example\.com/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Friend requests/i }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Friend requests")).toBeInTheDocument();
    expect(within(dialog).getByText("1 incoming")).toBeInTheDocument();
    expect(within(dialog).getByText("rallyalex")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Accept" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Decline" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Close friend requests" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Search by username"), "new");
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByText("newplayer")).toBeInTheDocument();
    expect(screen.queryByText(/@example\.com/)).not.toBeInTheDocument();
  });
});
