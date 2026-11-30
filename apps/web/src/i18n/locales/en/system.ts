import { defineMessages, plural } from "../../catalog"

export default defineMessages("system", {
  "system.storage.title": "Storage",
  "system.storage.refresh": "Refresh",
  "system.storage.loadFailed": "Couldn't read storage usage. {error}",
  "system.storage.unavailable": "Unavailable",
  "system.storage.usage": "{used} of {total} used ({free} free)",
  "system.storage.kind.data": "Data",
  "system.storage.kind.artwork": "Artwork",
  "system.storage.kind.transcode": "Transcodes",
  "system.storage.kind.library": "Library",

  "system.logs.title": "Server logs",
  "system.logs.buffered": plural({
    one: "{count} buffered entry",
    other: "{count} buffered entries",
  }),
  "system.logs.refresh": "Refresh",
  "system.logs.autoRefresh": "Live",
  "system.logs.searchPlaceholder": "Filter logs…",
  "system.logs.level.all": "All levels",
  "system.logs.level.debug": "Debug+",
  "system.logs.level.info": "Info+",
  "system.logs.level.warn": "Warn+",
  "system.logs.level.error": "Error",
  "system.logs.empty": "No log entries match the current filter.",
  "system.logs.loadFailed": "Couldn't load server logs. {error}",
})
