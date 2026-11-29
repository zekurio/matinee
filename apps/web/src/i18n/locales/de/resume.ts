import type { TranslationOf } from "../../catalog"
import type source from "../en/resume"

export default {
  "resume.loadFailed":
    "Die Einstellungen zum Fortsetzen konnten nicht geladen werden. {error}",
  "resume.checkFields": "Überprüfe die Felder.",
  "resume.title": "Fortsetzen",
  "resume.description":
    "Wo das Stoppen ein Video lässt, für alle auf dem Server.",
  "resume.minPercent": "Mindestanteil zum Fortsetzen",
  "resume.minPercent.hint":
    "Vor diesem Anteil der Laufzeit gestoppt, beginnt ein Video beim nächsten Mal von vorn.",
  "resume.maxPercent": "Höchstanteil zum Fortsetzen",
  "resume.maxPercent.hint":
    "Nach diesem Anteil gestoppt, gilt ein Video als gesehen.",
  "resume.minDuration": "Kürzestes Video zum Fortsetzen, in Sekunden",
  "resume.minDuration.hint":
    "Ein kürzeres Video hat keinen Fortsetzungspunkt. Nach dem Mindestanteil gestoppt, gilt es als gesehen.",
} satisfies TranslationOf<typeof source>
