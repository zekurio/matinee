/* oxlint-disable no-console -- the logger is the one place that writes to the console */
import { inspect } from "node:util"

import { t } from "@matinee/contracts/schema"

/*
 * Process-wide logger. Kept free of `env.ts` so startup code and tests can
 * log before full environment parsing runs; `env.ts` calls `configureLog`
 * once it has resolved `.env` and `*_FILE` values.
 */

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const
export const LogLevel = t.enum(LOG_LEVELS)
export type LogLevel = t.infer<typeof LogLevel>

export const LOG_FORMATS = ["text", "json"] as const
export const LogFormat = t.enum(LOG_FORMATS)
export type LogFormat = t.infer<typeof LogFormat>

const StringValue = t.string()

const MAX_CAUSE_DEPTH = 4

type SerializedError = {
  name: string
  message: string
  stack?: string
  cause?: SerializedError | string
}

type JsonLogEntry = {
  ts: string
  level: LogLevel
  msg: string
  error?: SerializedError | string
}

export type BufferedLogEntry = {
  id: number
  ts: string
  level: LogLevel
  message: string
  error: string | null
}

export type LogQueryOptions = {
  level?: LogLevel
  query?: string
  limit?: number
}

export type LogRingBuffer = {
  push: (entry: Omit<BufferedLogEntry, "id">) => void
  query: (options?: LogQueryOptions) => {
    entries: BufferedLogEntry[]
    totalBuffered: number
  }
  clear: () => void
}

export const LOG_BUFFER_CAPACITY = 500

/** In-memory bounded ring buffer keeping the newest `capacity` log entries. */
export function createLogBuffer(capacity = LOG_BUFFER_CAPACITY): LogRingBuffer {
  const max = Math.max(1, Math.floor(capacity))
  const items: BufferedLogEntry[] = []
  let nextId = 1

  return {
    push(entry) {
      items.push({ id: nextId++, ...entry })
      if (items.length > max) {
        items.splice(0, items.length - max)
      }
    },
    query(options = {}) {
      const minRank = options.level ? LOG_LEVELS.indexOf(options.level) : 0
      const needle = options.query?.trim().toLowerCase() ?? ""
      const limit = Math.max(1, Math.min(max, options.limit ?? 200))
      const matched: BufferedLogEntry[] = []
      for (let i = items.length - 1; i >= 0 && matched.length < limit; i--) {
        const entry = items[i]
        if (!entry) continue
        if (LOG_LEVELS.indexOf(entry.level) < minRank) continue
        if (needle) {
          const hay = entry.error
            ? `${entry.message}\n${entry.error}`.toLowerCase()
            : entry.message.toLowerCase()
          if (!hay.includes(needle)) continue
        }
        matched.push(entry)
      }
      return { entries: matched, totalBuffered: items.length }
    },
    clear() {
      items.length = 0
    },
  }
}

export type LogSink = {
  stdout: (line: string, cause?: unknown) => void
  stderr: (line: string, cause?: unknown) => void
}

export type LoggerOptions = {
  level?: () => LogLevel
  format?: () => LogFormat
  now?: () => Date
  sink?: LogSink
  buffer?: LogRingBuffer
}

export type Logger = {
  debug: (message: string, cause?: unknown) => void
  info: (message: string, cause?: unknown) => void
  warn: (message: string, cause?: unknown) => void
  error: (message: string, cause?: unknown) => void
}

/** Parse a log level string, falling back to `"info"` when unset or invalid. */
export function readLogLevel(value: string | undefined): LogLevel {
  const parsed = LogLevel.safeParse(value?.trim().toLowerCase())
  return parsed.success ? parsed.data : "info"
}

/** Parse a log format string, falling back to `"text"` when unset or invalid. */
export function readLogFormat(value: string | undefined): LogFormat {
  const parsed = LogFormat.safeParse(value?.trim().toLowerCase())
  return parsed.success ? parsed.data : "text"
}

function serializeCause(cause: unknown, depth = 0): SerializedError | string {
  if (cause instanceof Error) {
    const serialized: SerializedError = {
      name: cause.name,
      message: cause.message,
    }
    if (cause.stack !== undefined) serialized.stack = cause.stack
    if (cause.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
      serialized.cause = serializeCause(cause.cause, depth + 1)
    }
    return serialized
  }
  const text = StringValue.safeParse(cause)
  if (text.success) return text.data
  return inspect(cause, { depth: 4, breakLength: Infinity })
}

let configuredLevel: LogLevel | null = null
let configuredFormat: LogFormat | null = null

/** Override the logger's level and format after env parsing (including `*_FILE`). */
export function configureLog(options: {
  level?: LogLevel
  format?: LogFormat
}): void {
  configuredLevel = options.level ?? null
  configuredFormat = options.format ?? null
}

const defaultSink: LogSink = {
  stdout: (line, cause) => {
    if (cause === undefined) console.log(line)
    else console.log(line, cause)
  },
  stderr: (line, cause) => {
    if (cause === undefined) console.error(line)
    else console.error(line, cause)
  },
}

function formatCauseText(cause: unknown): string {
  if (cause instanceof Error) {
    return cause.stack ?? `${cause.name}: ${cause.message}`
  }
  const text = StringValue.safeParse(cause)
  if (text.success) return text.data
  return inspect(cause, { depth: 4, breakLength: Infinity })
}

/** Build a logger with explicit level/format readers and output sink. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const getLevel =
    options.level ??
    (() => configuredLevel ?? readLogLevel(process.env.MATINEE_LOG_LEVEL))
  const getFormat =
    options.format ??
    (() => configuredFormat ?? readLogFormat(process.env.MATINEE_LOG_FORMAT))
  const now = options.now ?? (() => new Date())
  const sink = options.sink ?? defaultSink
  const { buffer } = options

  function write(level: LogLevel, message: string, cause?: unknown): void {
    if (LOG_LEVELS.indexOf(level) < LOG_LEVELS.indexOf(getLevel())) return
    const ts = now().toISOString()
    buffer?.push({
      ts,
      level,
      message,
      error: cause === undefined ? null : formatCauseText(cause),
    })
    const out =
      level === "error" || level === "warn" ? sink.stderr : sink.stdout
    if (getFormat() === "json") {
      const entry: JsonLogEntry = { ts, level, msg: message }
      if (cause !== undefined) entry.error = serializeCause(cause)
      out(JSON.stringify(entry))
      return
    }
    const line = `${ts} ${level.toUpperCase().padEnd(5)} ${message}`
    out(line, cause)
  }

  return {
    debug: (message, cause) => write("debug", message, cause),
    info: (message, cause) => write("info", message, cause),
    warn: (message, cause) => write("warn", message, cause),
    error: (message, cause) => write("error", message, cause),
  }
}

const processLogBuffer = createLogBuffer(LOG_BUFFER_CAPACITY)

/** Read recent structured log entries from the in-memory ring buffer. */
export function recentLogs(options?: LogQueryOptions) {
  return processLogBuffer.query(options)
}

/** Each call takes a message and, optionally, the error behind it. */
export const log = createLogger({ buffer: processLogBuffer })
