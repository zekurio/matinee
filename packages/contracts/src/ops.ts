import { t } from "./schema"

/** Severity levels recorded in the server's in-memory log buffer. */
export const LOG_ENTRY_LEVELS = ["debug", "info", "warn", "error"] as const
export const LogEntryLevel = t.enum(LOG_ENTRY_LEVELS)
export type LogEntryLevel = t.infer<typeof LogEntryLevel>

/** Role of a filesystem location shown in the storage overview. */
export const STORAGE_LOCATION_KINDS = [
  "data",
  "artwork",
  "transcode",
  "library",
] as const
export const StorageLocationKind = t.enum(STORAGE_LOCATION_KINDS)
export type StorageLocationKind = t.infer<typeof StorageLocationKind>

/** Filesystem usage for one server directory or library folder. */
export const StorageLocation = t.object({
  id: t.string(),
  kind: StorageLocationKind,
  label: t.string(),
  path: t.string(),
  totalBytes: t.number().int().int64().nullable(),
  freeBytes: t.number().int().int64().nullable(),
  usedBytes: t.number().int().int64().nullable(),
  available: t.boolean(),
})
export type StorageLocation = t.infer<typeof StorageLocation>

export const StorageOverview = t.object({
  locations: t.array(StorageLocation),
})
export type StorageOverview = t.infer<typeof StorageOverview>

/** One structured entry from the server's in-memory log ring buffer. */
export const LogEntry = t.object({
  id: t.number().int(),
  ts: t.string(),
  level: LogEntryLevel,
  message: t.string(),
  error: t.string().nullable(),
})
export type LogEntry = t.infer<typeof LogEntry>

export const LogsQueryInput = t.object({
  /** Minimum severity level to include. Omit for all buffered levels. */
  level: LogEntryLevel.optional(),
  /** Case-insensitive substring filter against message and error text. */
  query: t.string().trim().max(200).optional(),
  limit: t.number().int().min(1).max(500).$default(200),
})
export type LogsQueryInput = t.infer<typeof LogsQueryInput>

export const LogsResponse = t.object({
  entries: t.array(LogEntry),
  totalBuffered: t.number().int().min(0),
})
export type LogsResponse = t.infer<typeof LogsResponse>
