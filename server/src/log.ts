import { HttpError } from "./errors.js";

const loggedErrors = new WeakSet<object>();

const CAUSE_FIELDS = new Set([
  "name",
  "code",
  "message",
  "kind",
  "originalCode",
  "originalMessage",
  "errno",
  "sqlState",
  "sqlMessage",
  "state",
  "severity",
  "table",
  "column",
  "index",
  "errorCode",
  "db",
  "host",
  "port",
  "causeMessage",
]);

export type UnexpectedErrorInput = {
  operation: string;
  error: unknown;
  method?: string;
  route?: string;
  status?: number;
  requestId?: string;
};

export function logUnexpectedError(input: UnexpectedErrorInput) {
  if (isExpectedError(input.error) || alreadyLogged(input.error)) return;

  markLogged(input.error);
  const underlying = underlyingError(input.error);
  const status = input.status ?? (input.error instanceof HttpError ? input.error.status : undefined);
  const entry: Record<string, unknown> = {
    event: "unexpected_error",
    level: "error",
    operation: sanitizeText(input.operation),
    method: input.method,
    route: input.route ? sanitizeText(input.route) : undefined,
    status,
    requestId: input.requestId,
    code: input.error instanceof HttpError ? input.error.code : "INTERNAL_SERVER_ERROR",
    errorName: errorName(underlying),
    errorCode: readCode(underlying),
    message: sanitizeText(errorMessage(underlying)),
    cause: explicitCause(underlying),
    stack: underlying instanceof Error && underlying.stack ? sanitizeText(underlying.stack) : undefined,
  };
  for (const key of Object.keys(entry)) {
    if (entry[key] === undefined) delete entry[key];
  }
  // One JSON line on stderr, which PM2 already stores as the process error log.
  console.error("%s", JSON.stringify(entry));
}

export async function runBackgroundJob<T>(operation: string, job: () => Promise<T>): Promise<T> {
  try {
    return await job();
  } catch (error) {
    logUnexpectedError({ operation, error });
    throw error;
  }
}

function isExpectedError(error: unknown) {
  const status = readStatus(error);
  return status !== undefined && status < 500;
}

function readStatus(error: unknown) {
  if (error instanceof HttpError) return error.status;
  if (!error || typeof error !== "object" || !("status" in error)) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

function underlyingError(error: unknown) {
  let current = error instanceof HttpError && error.cause ? error.cause : error;
  const seen = new Set<object>();
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const cause = (current as { cause?: unknown }).cause;
    const generic = !readCode(current) && (!(current instanceof Error) || current.name === "Error");
    if (generic && cause) {
      current = cause;
      continue;
    }
    break;
  }
  return current;
}

function errorName(error: unknown) {
  if (error instanceof Error && error.name) return error.name;
  if (error && typeof error === "object" && typeof (error as { name?: unknown }).name === "string") {
    return (error as { name: string }).name;
  }
  return "Error";
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  return "Unexpected error";
}

function readCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" || typeof code === "number") return String(code);
  return undefined;
}

function explicitCause(error: unknown) {
  const fields: Record<string, string> = {};
  const seen = new Set<object>();
  const take = (key: string, value: unknown) => {
    if (fields[key] || !CAUSE_FIELDS.has(key)) return;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return;
    const text = sanitizeText(String(value));
    if (text) fields[key] = text;
  };
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    const record = value as Record<string, unknown>;
    if (value instanceof Error) {
      take("name", value.name);
      take("message", value.message);
      take("code", (value as { code?: unknown }).code);
    }
    for (const [key, field] of Object.entries(record)) {
      if (key === "cause" && typeof field === "string") {
        take("causeMessage", field);
        continue;
      }
      take(key, field);
    }
    const meta = record.meta;
    if (meta && typeof meta === "object" && "driverAdapterError" in meta) {
      visit((meta as { driverAdapterError?: unknown }).driverAdapterError);
    }
    if (typeof record.cause === "object") visit(record.cause);
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) visit(item);
    }
  };

  if (error && typeof error === "object") {
    const record = error as { cause?: unknown; meta?: unknown; errors?: unknown };
    if (record.meta && typeof record.meta === "object" && "driverAdapterError" in record.meta) {
      visit((record.meta as { driverAdapterError?: unknown }).driverAdapterError);
    }
    if (typeof record.cause === "object") visit(record.cause);
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) visit(item);
    }
  }
  return Object.keys(fields).length > 0 ? fields : undefined;
}

function alreadyLogged(error: unknown) {
  const seen = new Set<object>();
  const walk = (value: unknown): boolean => {
    if (!value || typeof value !== "object" || seen.has(value)) return false;
    if (loggedErrors.has(value)) return true;
    seen.add(value);
    const record = value as { cause?: unknown; meta?: unknown; errors?: unknown };
    if (typeof record.cause === "object" && walk(record.cause)) return true;
    if (record.meta && typeof record.meta === "object" && "driverAdapterError" in record.meta) {
      if (walk((record.meta as { driverAdapterError?: unknown }).driverAdapterError)) return true;
    }
    if (Array.isArray(record.errors)) {
      return record.errors.some((item) => walk(item));
    }
    return false;
  };
  return walk(error);
}

function markLogged(error: unknown) {
  const seen = new Set<object>();
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object" || seen.has(value)) return;
    seen.add(value);
    loggedErrors.add(value);
    const record = value as { cause?: unknown; meta?: unknown; errors?: unknown };
    if (typeof record.cause === "object") walk(record.cause);
    if (record.meta && typeof record.meta === "object" && "driverAdapterError" in record.meta) {
      walk((record.meta as { driverAdapterError?: unknown }).driverAdapterError);
    }
    if (Array.isArray(record.errors)) {
      for (const item of record.errors) walk(item);
    }
  };
  walk(error);
}

function sanitizeText(value: string) {
  return value
    .replace(/\b(?:mysql|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?|redis|rediss):\/\/\S+/gi, "[redacted connection string]")
    .replace(
      /\b(?:SELECT\b[^;\n]*?\bFROM\b[^;\n]*|INSERT\s+INTO\b[^;\n]*|UPDATE\b[^;\n]*?\bSET\b[^;\n]*|DELETE\s+FROM\b[^;\n]*)/gi,
      "[redacted sql]",
    )
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bCookie\s*:\s*[^\n]+/gi, "Cookie: [redacted]")
    .replace(/\bplaymate\.sid=[^;\s]+/gi, "playmate.sid=[redacted]")
    .replace(/([?&](?:password|passwd|pwd|token|secret|api[_-]?key|cookie)=)[^&\s#]+/gi, "$1[redacted]")
    .replace(
      /(["']?(?:password|passwd|pwd|token|secret|api[_-]?key|authorization|cookie|database_url|connectionstring)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
      "$1[redacted]",
    )
    .slice(0, 12_000);
}
