import {
  TASK_IDS,
  TASK_RESULTS,
  type TaskId,
  type TaskResult,
} from "@matinee/contracts"
import { check, pgTable, text, timestamp } from "drizzle-orm/pg-core"

import { inValues } from "./columns"

/**
 * The last run of each scheduled task, so its interval counts across
 * restarts and admins see how it went.
 */
export const scheduledTask = pgTable(
  "scheduled_task",
  {
    id: text().$type<TaskId>().primaryKey(),
    startedAt: timestamp({ withTimezone: true }).notNull(),
    endedAt: timestamp({ withTimezone: true }).notNull(),
    result: text().$type<TaskResult>().notNull(),
    error: text(),
  },
  (t) => [
    check("scheduled_task_id_check", inValues(t.id, TASK_IDS)),
    check("scheduled_task_result_check", inValues(t.result, TASK_RESULTS)),
  ],
)

export type ScheduledTaskRow = typeof scheduledTask.$inferSelect
