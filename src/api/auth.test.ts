import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthApiError, apiRequest, signUp } from "./auth";

describe("apiRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns JSON for successful responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true }),
      }),
    );

    await expect(apiRequest("/health")).resolves.toEqual({ ok: true });
  });

  it("throws AuthApiError with fields for invalid responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({
          code: "MISSING_REQUIRED_FIELDS",
          message: "Fill all the required fields",
          fields: ["fees"],
        }),
      }),
    );

    await expect(apiRequest("/game/create", { method: "POST", body: "{}" })).rejects.toMatchObject({
      name: "AuthApiError",
      status: 400,
      code: "MISSING_REQUIRED_FIELDS",
      message: "Fill all the required fields",
      fields: ["fees"],
    } satisfies Partial<AuthApiError>);
  });
});

describe("signUp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends confirmed password with the contract field name", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ verificationId: "verify-1", expiresInSeconds: "900" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      signUp({
        username: "courtklm",
        email: "kim@example.com",
        password: "password1",
        confirmedPassword: "password1",
      }),
    ).resolves.toEqual({ verificationId: "verify-1", expiresInSeconds: 900 });

    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({
      username: "courtklm",
      password: "password1",
      "confirmed password": "password1",
      email: "kim@example.com",
    });
  });
});
