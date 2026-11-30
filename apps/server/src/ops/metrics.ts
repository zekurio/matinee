import { playbackSession } from "@matinee/db"
import { count } from "drizzle-orm"

import { db } from "../db"
import { allQueues } from "../jobs/queue"
import { liveSessions } from "../stats/live"

/*
 * Zero-dependency Prometheus text exposition format (`0.0.4`) for `/metrics`.
 * Kept pure in `formatPrometheusMetrics` so formatting is directly unit tested.
 */

export type QueueMetric = {
  id: string
  running: number
  waiting: number
  failed: number
}

export type PrometheusSnapshot = {
  activeStreams: number
  queues: readonly QueueMetric[]
  residentMemoryBytes: number
  uptimeSeconds: number
}

function escapeLabel(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll('"', '\\"')
}

/** Render a metrics snapshot in Prometheus text exposition format (0.0.4). */
export function formatPrometheusMetrics(snapshot: PrometheusSnapshot): string {
  const lines: string[] = [
    "# HELP matinee_active_streams Number of active playback sessions currently streaming.",
    "# TYPE matinee_active_streams gauge",
    `matinee_active_streams ${snapshot.activeStreams}`,
    "# HELP matinee_job_queue_running Number of currently running jobs per queue.",
    "# TYPE matinee_job_queue_running gauge",
  ]
  for (const queue of snapshot.queues) {
    lines.push(
      `matinee_job_queue_running{queue="${escapeLabel(queue.id)}"} ${queue.running}`,
    )
  }
  lines.push(
    "# HELP matinee_job_queue_waiting Number of waiting jobs per queue.",
    "# TYPE matinee_job_queue_waiting gauge",
  )
  for (const queue of snapshot.queues) {
    lines.push(
      `matinee_job_queue_waiting{queue="${escapeLabel(queue.id)}"} ${queue.waiting}`,
    )
  }
  lines.push(
    "# HELP matinee_job_queue_failed Total failed jobs per queue since server start.",
    "# TYPE matinee_job_queue_failed counter",
  )
  for (const queue of snapshot.queues) {
    lines.push(
      `matinee_job_queue_failed{queue="${escapeLabel(queue.id)}"} ${queue.failed}`,
    )
  }
  lines.push(
    "# HELP matinee_process_resident_memory_bytes Resident memory size in bytes.",
    "# TYPE matinee_process_resident_memory_bytes gauge",
    `matinee_process_resident_memory_bytes ${snapshot.residentMemoryBytes}`,
    "# HELP matinee_process_uptime_seconds Process uptime in seconds.",
    "# TYPE matinee_process_uptime_seconds gauge",
    `matinee_process_uptime_seconds ${snapshot.uptimeSeconds}`,
    "",
  )
  return lines.join("\n")
}

/** Collect live server metrics and render them for Prometheus scraping. */
export async function collectPrometheusMetrics(): Promise<string> {
  const [live] = await db
    .select({ total: count() })
    .from(playbackSession)
    .where(liveSessions())
  const queues: QueueMetric[] = allQueues().map((queue) => {
    const status = queue.status()
    return {
      id: status.id,
      running: status.active,
      waiting: status.waiting,
      failed: status.failed,
    }
  })
  return formatPrometheusMetrics({
    activeStreams: live?.total ?? 0,
    queues,
    residentMemoryBytes: process.memoryUsage().rss,
    uptimeSeconds: Math.floor(process.uptime()),
  })
}
