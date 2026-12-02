const STORAGE_KEY = "playmate.pendingVerification";

export type PendingVerification = {
  verificationId: string;
  expiresInSeconds: number;
  startedAt: number;
  email: string;
};

export function savePendingVerification(pending: PendingVerification) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(pending));
}

export function readPendingVerification(): PendingVerification | null {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingVerification;
    if (
      typeof parsed.verificationId !== "string" ||
      typeof parsed.expiresInSeconds !== "number" ||
      typeof parsed.startedAt !== "number" ||
      typeof parsed.email !== "string"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingVerification() {
  sessionStorage.removeItem(STORAGE_KEY);
}

export function remainingSeconds(pending: PendingVerification, now = Date.now()) {
  const elapsed = Math.floor((now - pending.startedAt) / 1000);
  return Math.max(0, pending.expiresInSeconds - elapsed);
}
