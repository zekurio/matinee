import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/system"

export default {
  "system.storage.title": "Speicher",
  "system.storage.refresh": "Aktualisieren",
  "system.storage.loadFailed":
    "Speicherbelegung konnte nicht gelesen werden. {error}",
  "system.storage.unavailable": "Nicht erreichbar",
  "system.storage.usage": "{used} von {total} belegt ({free} frei)",
  "system.storage.kind.data": "Daten",
  "system.storage.kind.artwork": "Artwork",
  "system.storage.kind.transcode": "Transcodes",
  "system.storage.kind.library": "Mediathek",

  "system.logs.title": "Server-Logs",
  "system.logs.buffered": plural({
    one: "{count} gepufferter Eintrag",
    other: "{count} gepufferte Einträge",
  }),
  "system.logs.refresh": "Aktualisieren",
  "system.logs.autoRefresh": "Live",
  "system.logs.searchPlaceholder": "Logs filtern…",
  "system.logs.level.all": "Alle Stufen",
  "system.logs.level.debug": "Debug+",
  "system.logs.level.info": "Info+",
  "system.logs.level.warn": "Warn+",
  "system.logs.level.error": "Error",
  "system.logs.empty": "Keine Logeinträge passen zum aktuellen Filter.",
  "system.logs.loadFailed": "Server-Logs konnten nicht geladen werden. {error}",
} satisfies TranslationOf<typeof source>
