import { afterEach, describe, expect, it, vi } from "vitest";
import { API_BASE_URL } from "./auth";
import { createGame, listGames } from "./clubhouse";

describe("clubhouse api", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts createGame with the provided body", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ message: "Game created", gameId: "game-1" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const body = {
      gameTitle: "Friday Doubles",
      description: "Casual club night",
      location: "Court 2",
      startTime: "2030-06-01T17:00:00.000Z",
      endTime: "2030-06-01T19:00:00.000Z",
      fees: "0",
      maxParticipants: 16,
    };

    await expect(createGame(body)).resolves.toEqual({ message: "Game created", gameId: "game-1" });
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/game/create`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(body),
        credentials: "include",
      }),
    );
  });

  it("lists games with an optional period query", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ id: "game-1" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(listGames("upcoming")).resolves.toEqual([{ id: "game-1" }]);
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE_URL}/games/all?period=upcoming`,
      expect.objectContaining({ credentials: "include" }),
    );
  });
});
