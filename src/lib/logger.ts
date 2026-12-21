export type LogLevel = "error" | "warn" | "info" | "debug";

export interface LogEntry {
  level: LogLevel;
  time: string;
  msg: string;
  runId?: string;
  [key: string]: unknown;
}

export interface LogContext {
  runId?: string;
  [key: string]: unknown;
}

const LOG_PRIORITY: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const REDACTED_VALUE = "[REDACTED]";
const SENSITIVE_KEY_PATTERN =
  /^(api[-_]?key|authorization|password|cookie|set[-_]?cookie)$/i;

function resolveActiveLevel(): LogLevel {
  const raw = process.env.LOG_LEVEL?.toLowerCase();
  if (raw === "error" || raw === "warn" || raw === "info" || raw === "debug") {
    return raw;
  }
  return "info";
}

function shouldLog(level: LogLevel): boolean {
  const active = resolveActiveLevel();
  return LOG_PRIORITY[level] <= LOG_PRIORITY[active];
}

export function redactSensitive(
  value: unknown,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }

  if (seen.has(value)) {
    return "[CIRCULAR]";
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, seen));
  }

  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      result[key] = REDACTED_VALUE;
    } else {
      result[key] = redactSensitive(item, seen);
    }
  }

  return result;
}

export function formatLogLine(
  level: LogLevel,
  msg: string,
  context?: LogContext
): string {
  const sanitized = context
    ? (redactSensitive(context) as Record<string, unknown>)
    : undefined;

  const entry: LogEntry = {
    level,
    time: new Date().toISOString(),
    msg,
    ...(sanitized ?? {}),
  };

  return JSON.stringify(entry);
}

function writeLog(level: LogLevel, msg: string, context?: LogContext): void {
  if (!shouldLog(level)) {
    return;
  }
  process.stdout.write(`${formatLogLine(level, msg, context)}\n`);
}

export const logger = {
  error(msg: string, context?: LogContext): void {
    writeLog("error", msg, context);
  },
  warn(msg: string, context?: LogContext): void {
    writeLog("warn", msg, context);
  },
  info(msg: string, context?: LogContext): void {
    writeLog("info", msg, context);
  },
  debug(msg: string, context?: LogContext): void {
    writeLog("debug", msg, context);
  },
};
