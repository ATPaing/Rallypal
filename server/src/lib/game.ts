const LOCK_MS = 2 * 60 * 60 * 1000;

export function isGameLocked(startTime: Date, endTime: Date, now = new Date()) {
  return now.getTime() >= startTime.getTime() - LOCK_MS || now.getTime() >= endTime.getTime();
}

export function parseFees(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.round(value * 100);
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === "free" || trimmed === "0") return 0;
  if (trimmed.includes("-")) return null;
  const cleaned = trimmed.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100);
}

export function formatFees(feePence: number) {
  if (feePence === 0) return "free";
  return (feePence / 100).toFixed(2);
}

export function gamePeriod(startTime: Date, endTime: Date, now = new Date()) {
  if (now.getTime() < startTime.getTime()) return "upcoming" as const;
  if (now.getTime() <= endTime.getTime()) return "current" as const;
  return "past" as const;
}

export function orderedFriendshipIds(a: string, b: string) {
  return a < b ? { firstUserId: a, secondUserId: b } : { firstUserId: b, secondUserId: a };
}
