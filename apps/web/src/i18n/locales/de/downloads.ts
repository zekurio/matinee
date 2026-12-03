import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/downloads"

export default {
  "downloads.menuItem": "Herunterladen",
  "downloads.off.title": "Downloads sind aus",
  "downloads.off.description":
    "Dein Konto kann nicht herunterladen. Frag, wer diesen Server betreibt, falls du es brauchst.",
  "downloads.off.done": "Schließen",
  "downloads.title": "{name} herunterladen",
  "downloads.description": "Wähle eine Qualität zum Herunterladen.",
  "downloads.quality": "Qualität",
  "downloads.original": "Original",
  "downloads.original.description": "{format} · {size}",
  "downloads.preset": "{resolution} · {bitrate}",
  "downloads.loadingOptions": "Kleinere Größen werden berechnet…",

  "downloads.subtitles": "Untertiteldateien",
  "downloads.subtitles.description":
    "Dateien neben dem Video, nicht darin. Speichere die gewünschten.",
  "downloads.subtitles.save": "{track} speichern",

  "downloads.estimate": "Etwa {size}",
  "downloads.estimateToneMapped": "Etwa {size} · HDR in SDR umgewandelt",
  "downloads.submit": "Herunterladen",
  "downloads.submitWithSize": "Herunterladen · {size}",
  "downloads.started": "Download gestartet",
  "downloads.started.description":
    "Die Datei wird während des Downloads umgewandelt. Das kann etwas dauern.",

  "downloads.all.description":
    "Speichert jede Originaldatei mit allen Spuren. Für eine kleinere Version lade eine Folge einzeln herunter.",
  "downloads.all.files": plural({
    one: "{count} Datei",
    other: "{count} Dateien",
  }),
  "downloads.all.browser":
    "Dein Browser fragt vielleicht, ob diese Seite mehrere Dateien herunterladen darf.",
  "downloads.all.loadFailed":
    "Die Dateien konnten nicht geladen werden. {error}",
  "downloads.all.empty": "Es gibt keine Dateien zum Herunterladen.",
  "downloads.all.started": plural({
    one: "{count} Datei wird heruntergeladen",
    other: "{count} Dateien werden heruntergeladen",
  }),
  "downloads.all.started.description":
    "Lass diese Seite offen, bis dein Browser alle gestartet hat.",
} satisfies TranslationOf<typeof source>
