export function normalizeDatabaseUrl(raw: string | undefined) {
  const value = (raw ?? "").trim();
  return value.startsWith("DATABASE_URL=") ? value.slice("DATABASE_URL=".length) : value;
}

export function databaseUrlFromEnv() {
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("DATABASE_URL is not a valid connection string");
  }
  if (parsed.protocol !== "mysql:") {
    throw new Error("DATABASE_URL must use the mysql protocol");
  }
  if (!parsed.pathname.replace(/^\//, "")) {
    throw new Error("DATABASE_URL is missing a database name");
  }
  return url;
}

export function databaseNameFromEnv() {
  return decodeURIComponent(new URL(databaseUrlFromEnv()).pathname.replace(/^\//, ""));
}
