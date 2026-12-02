import { apiRequest } from "./auth";

export type GameSummary = {
  id: string;
  gameTitle: string;
  description: string;
  location: string;
  startTime: string;
  endTime: string;
  fees: string;
  feePence: number;
  maxParticipants: number;
  participantCount: number;
  role: "host" | "participant";
  locked: boolean;
  deleted?: boolean;
  deletedAt?: string | null;
  deletionReason?: string | null;
  period: "upcoming" | "current" | "past";
  host?: { id: string; username: string };
  participants?: { id: string; username: string; index: number; status: string }[];
  pendingInvitationId?: string | null;
  pendingInviteeIds?: string[];
};

export type Friend = { id: string; username: string; email: string };
export type FriendRequest = { id: string; createdAt: string; sender: Friend };
export type GameInvitation = { id: string; createdAt: string; game: GameSummary };
export type NotificationItem = {
  id: string;
  type: string;
  createdAt: string;
  readAt: string | null;
  game: {
    id: string;
    gameTitle: string;
    location?: string;
    startTime?: string;
    endTime?: string;
    host?: { username: string };
  } | null;
  gameInvitationId: string | null;
  friendRequest: { id: string; sender: { id: string; username: string }; recipient: { id: string; username: string } } | null;
};
export type GameLog = {
  id: string;
  type: string;
  reason: string | null;
  changes: unknown;
  createdAt: string;
  actor: { id: string; username: string };
};

function data<T>(payload: unknown): T {
  if (!payload || typeof payload !== "object") throw new Error("Unexpected response");
  return (payload as { data: T }).data;
}

export async function listGames(period?: "upcoming" | "current" | "past" | "deleted") {
  const query = period ? `?period=${period}` : "";
  return data<GameSummary[]>(await apiRequest(`/games/all${query}`));
}

export async function getGame(gameId: string) {
  return data<GameSummary>(await apiRequest(`/game/${gameId}`));
}

export async function createGame(body: Record<string, unknown>) {
  return apiRequest("/game/create", { method: "POST", body: JSON.stringify(body) }) as Promise<{
    message: string;
    gameId: string;
  }>;
}

export async function updateGame(gameId: string, body: Record<string, unknown>) {
  return apiRequest(`/game/${gameId}`, { method: "PATCH", body: JSON.stringify(body) });
}

export async function deleteGame(gameId: string, body: Record<string, unknown> = {}) {
  return apiRequest(`/game/${gameId}`, { method: "DELETE", body: JSON.stringify(body) });
}

export async function inviteToGame(gameId: string, inviteeId: string) {
  return apiRequest(`/game/${gameId}/invitation`, {
    method: "POST",
    body: JSON.stringify({ inviteeId }),
  }) as Promise<{ message: string; invitationId: string }>;
}

export async function respondToGameInvitation(invitationId: string, response: "accept" | "reject") {
  return apiRequest(`/game-invitation/${invitationId}/response`, {
    method: "POST",
    body: JSON.stringify({ response }),
  });
}

export async function listGameInvitations() {
  return data<GameInvitation[]>(await apiRequest("/game-invitations/pending"));
}

export async function listGameLogs(gameId: string) {
  return data<GameLog[]>(await apiRequest(`/log/${gameId}`));
}

export async function listFriends() {
  return data<Friend[]>(await apiRequest("/friends/all"));
}

export async function listFriendRequests() {
  return data<FriendRequest[]>(await apiRequest("/friend-request/all"));
}

export async function searchUsers(username: string) {
  return data<Friend[]>(await apiRequest(`/users/search?username=${encodeURIComponent(username)}`));
}

export async function sendFriendRequest(userId: string) {
  return apiRequest(`/friend/${userId}/request`, { method: "POST", body: "{}" });
}

export async function respondToFriendRequest(requestId: string, response: "accept" | "reject") {
  return apiRequest(`/friend-request/${requestId}/response`, {
    method: "POST",
    body: JSON.stringify({ response }),
  });
}

export async function listNotifications() {
  return data<NotificationItem[]>(await apiRequest("/notifications"));
}

export async function markNotificationRead(notificationId: string) {
  return apiRequest(`/notification/${notificationId}/read`, { method: "POST", body: "{}" });
}

export async function markAllNotificationsRead() {
  return apiRequest("/notifications/read-all", { method: "POST", body: "{}" });
}
