import assert from "node:assert/strict"
import { test } from "node:test"

import { createLogBuffer, createLogger } from "../log"

// metrics.ts imports db.ts -> env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"

const { formatPrometheusMetrics } = await import("./metrics")

test("formatPrometheusMetrics renders Prometheus 0.0.4 HELP, TYPE, labels, and values", () => {
  const text = formatPrometheusMetrics({
    activeStreams: 3,
    queues: [
      { id: "scan", running: 1, waiting: 4, failed: 2 },
      { id: 'webhooks"test\n1', running: 0, waiting: 1, failed: 0 },
    ],
    residentMemoryBytes: 123_456_789,
    uptimeSeconds: 4200,
  })

  assert.ok(text.endsWith("\n"))
  assert.ok(
    text.includes(
      "# TYPE matinee_active_streams gauge\nmatinee_active_streams 3\n",
    ),
  )
  assert.ok(
    text.includes(
      '# TYPE matinee_job_queue_running gauge\nmatinee_job_queue_running{queue="scan"} 1\n',
    ),
  )
  assert.ok(text.includes('matinee_job_queue_waiting{queue="scan"} 4\n'))
  assert.ok(
    text.includes(
      '# TYPE matinee_job_queue_failed counter\nmatinee_job_queue_failed{queue="scan"} 2\n',
    ),
  )
  // Label escaping prevents newlines or quotes from breaking exposition syntax.
  assert.ok(
    text.includes('matinee_job_queue_waiting{queue="webhooks\\"test\\n1"} 1\n'),
  )
  assert.ok(text.includes("matinee_process_resident_memory_bytes 123456789\n"))
  assert.ok(text.includes("matinee_process_uptime_seconds 4200\n"))
})

test("createLogBuffer keeps newest entries up to capacity and filters by level and query", () => {
  const buffer = createLogBuffer(3)
  let tick = 0
  const logger = createLogger({
    level: () => "debug",
    format: () => "text",
    now: () => new Date(1_700_000_000_000 + tick++ * 1000),
    sink: { stdout: () => {}, stderr: () => {} },
    buffer,
  })

  logger.debug("first debug line")
  logger.info("library scan finished")
  logger.warn("webhook retry scheduled")
  logger.error("transcode exited", new Error("ffmpeg exit 1"))

  // Capacity 3 evicts the oldest ("first debug line").
  const all = buffer.query()
  assert.equal(all.totalBuffered, 3)
  assert.deepEqual(
    all.entries.map((entry) => entry.message),
    ["transcode exited", "webhook retry scheduled", "library scan finished"],
  )

  // Level threshold filters out entries below the requested level.
  const warningsAndUp = buffer.query({ level: "warn" })
  assert.deepEqual(
    warningsAndUp.entries.map((entry) => entry.level),
    ["error", "warn"],
  )

  // Case-insensitive query matches both message and error text.
  const byError = buffer.query({ query: "FFMPEG EXIT" })
  assert.equal(byError.entries.length, 1)
  assert.equal(byError.entries[0]?.message, "transcode exited")
  assert.ok(byError.entries[0]?.error?.includes("ffmpeg exit 1"))

  // Limit caps returned entries while keeping totalBuffered accurate.
  const limited = buffer.query({ limit: 1 })
  assert.equal(limited.entries.length, 1)
  assert.equal(limited.totalBuffered, 3)
})
