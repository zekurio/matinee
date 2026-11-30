import type { TranslationOf } from "../../catalog"
import type source from "../en/playbackRules"

export default {
  "playbackRules.loadFailed":
    "Die Wiedergaberegeln konnten nicht geladen werden. {error}",
  "playbackRules.checkFields": "Prüfe die Felder.",
  "playbackRules.thresholds.title": "Schwellenwerte",
  "playbackRules.watchedPercent": "Als gesehen markieren ab (%)",
  "playbackRules.watchedPercent.note":
    "Anteil eines Videos, ab dem es als beendet zählt und aus Weiterschauen verschwindet (50-99).",
  "playbackRules.resumeMinSeconds": "Mindestposition zum Fortsetzen (Sekunden)",
  "playbackRules.resumeMinSeconds.note":
    "Wiedergaben vor diesem Punkt starten von vorn und erscheinen nicht in Weiterschauen (5-600).",
  "playbackRules.playMinSeconds": "Mindestdauer für eine Wiedergabe (Sekunden)",
  "playbackRules.playMinSeconds.note":
    "Kürzere Sitzungen zählen nicht für Wiedergaben, Statistiken und Verlauf, außer sie wurden beendet (10-600).",
  "playbackRules.staleness.title": "Ablaufgrenzen",
  "playbackRules.continueWatchingCutoffDays": "Weiterschauen-Grenze (Tage)",
  "playbackRules.continueWatchingCutoffDays.note":
    "Pausierte Einträge nach so vielen Tagen aus Weiterschauen ausblenden. Leer lassen für kein Limit.",
  "playbackRules.nextUpCutoffDays": "Als-Nächstes-Grenze (Tage)",
  "playbackRules.nextUpCutoffDays.note":
    "Serien aus Als Nächstes ausblenden, deren letzte beendete Folge älter ist. Leer lassen für kein Limit.",
  "playbackRules.unlimited": "Kein Limit",
} satisfies TranslationOf<typeof source>
