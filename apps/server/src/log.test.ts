import assert from "node:assert/strict"
import test from "node:test"

import {
  configureLog,
  createLogger,
  type LogFormat,
  type LogLevel,
  readLogFormat,
  readLogLevel,
} from "./log"

type Captured = {
  stream: "stdout" | "stderr"
  line: string
  cause?: unknown
}

function captureLogger(level: LogLevel, format: LogFormat) {
  const entries: Captured[] = []
  const fixedNow = () => new Date("2026-01-02T03:04:05.678Z")
  const logger = createLogger({
    level: () => level,
    format: () => format,
    now: fixedNow,
    sink: {
      stdout: (line, cause) => entries.push({ stream: "stdout", line, cause }),
      stderr: (line, cause) => entries.push({ stream: "stderr", line, cause }),
    },
  })
  return { logger, entries }
}

test("readLogLevel and readLogFormat parse valid values and fall back safely", () => {
  assert.equal(readLogLevel(undefined), "info")
  assert.equal(readLogLevel(""), "info")
  assert.equal(readLogLevel("bogus"), "info")
  assert.equal(readLogLevel("debug"), "debug")
  assert.equal(readLogLevel(" WARN "), "warn")
  assert.equal(readLogLevel("ERROR"), "error")

  assert.equal(readLogFormat(undefined), "text")
  assert.equal(readLogFormat(""), "text")
  assert.equal(readLogFormat("xml"), "text")
  assert.equal(readLogFormat("text"), "text")
  assert.equal(readLogFormat(" JSON "), "json")
})

test("suppresses messages below the configured log level", () => {
  const { logger, entries } = captureLogger("warn", "text")
  logger.debug("hidden debug")
  logger.info("hidden info")
  logger.warn("visible warn")
  logger.error("visible error")

  assert.equal(entries.length, 2)
  assert.equal(entries[0]?.stream, "stderr")
  assert.equal(entries[0]?.line, "2026-01-02T03:04:05.678Z WARN  visible warn")
  assert.equal(entries[1]?.stream, "stderr")
  assert.equal(entries[1]?.line, "2026-01-02T03:04:05.678Z ERROR visible error")
})

test("routes debug and info to stdout and warn and error to stderr", () => {
  const { logger, entries } = captureLogger("debug", "text")
  logger.debug("d")
  logger.info("i")
  logger.warn("w")
  logger.error("e")

  assert.deepEqual(
    entries.map((entry) => entry.stream),
    ["stdout", "stdout", "stderr", "stderr"],
  )
  assert.equal(entries[0]?.line, "2026-01-02T03:04:05.678Z DEBUG d")
  assert.equal(entries[1]?.line, "2026-01-02T03:04:05.678Z INFO  i")
})

test("json format emits single-line structured JSON with optional error details", () => {
  const { logger, entries } = captureLogger("debug", "json")
  const inner = new Error("connection refused")
  const outer = new Error("query failed", { cause: inner })

  logger.info("Server started")
  logger.error("Database failure", outer)
  logger.warn("Plain cause", "disk full")

  assert.equal(entries.length, 3)
  for (const entry of entries) {
    assert.equal(entry.line.includes("\n"), false)
    assert.equal(entry.cause, undefined)
  }

  assert.deepEqual(JSON.parse(entries[0]?.line ?? ""), {
    ts: "2026-01-02T03:04:05.678Z",
    level: "info",
    msg: "Server started",
  })

  const errorEntry = JSON.parse(entries[1]?.line ?? "")
  assert.equal(errorEntry.ts, "2026-01-02T03:04:05.678Z")
  assert.equal(errorEntry.level, "error")
  assert.equal(errorEntry.msg, "Database failure")
  assert.equal(errorEntry.error.name, "Error")
  assert.equal(errorEntry.error.message, "query failed")
  assert.equal(errorEntry.error.cause.name, "Error")
  assert.equal(errorEntry.error.cause.message, "connection refused")

  assert.deepEqual(JSON.parse(entries[2]?.line ?? ""), {
    ts: "2026-01-02T03:04:05.678Z",
    level: "warn",
    msg: "Plain cause",
    error: "disk full",
  })
})

test("default logger reads process.env before configureLog and respects configureLog overrides", () => {
  const prevLevel = process.env.MATINEE_LOG_LEVEL
  const prevFormat = process.env.MATINEE_LOG_FORMAT
  const entries: Captured[] = []
  const logger = createLogger({
    now: () => new Date("2026-01-02T03:04:05.678Z"),
    sink: {
      stdout: (line, cause) => entries.push({ stream: "stdout", line, cause }),
      stderr: (line, cause) => entries.push({ stream: "stderr", line, cause }),
    },
  })

  try {
    configureLog({})
    process.env.MATINEE_LOG_LEVEL = "error"
    process.env.MATINEE_LOG_FORMAT = "json"
    logger.warn("ignored")
    logger.error("emitted")
    assert.equal(entries.length, 1)
    assert.deepEqual(JSON.parse(entries[0]?.line ?? ""), {
      ts: "2026-01-02T03:04:05.678Z",
      level: "error",
      msg: "emitted",
    })

    configureLog({ level: "debug", format: "text" })
    logger.debug("now visible")
    assert.equal(entries.length, 2)
    assert.equal(entries[1]?.line, "2026-01-02T03:04:05.678Z DEBUG now visible")
  } finally {
    configureLog({})
    if (prevLevel === undefined) delete process.env.MATINEE_LOG_LEVEL
    else process.env.MATINEE_LOG_LEVEL = prevLevel
    if (prevFormat === undefined) delete process.env.MATINEE_LOG_FORMAT
    else process.env.MATINEE_LOG_FORMAT = prevFormat
  }
})
