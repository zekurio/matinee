import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/watchlist"

export default {
  "watchlist.title": "Merkliste",
  "watchlist.all": "Alle",
  "watchlist.status.planned": "Geplant",
  "watchlist.status.watching": "Schaue ich",
  "watchlist.status.rewatching": "Schaue erneut",
  "watchlist.status.completed": "Abgeschlossen",
  "watchlist.status.dropped": "Abgebrochen",
  "watchlist.status.none": "Auf Merkliste",
  "watchlist.status.clear": "Von Merkliste entfernen",
  "watchlist.rate": "Bewerten",
  "watchlist.yourRating": "{score}/10",
  "watchlist.rateTitle": "Deine Bewertung",
  "watchlist.clearRating": "Bewertung entfernen",
  "watchlist.scoreLabel": "{score} von 10",
  "watchlist.updated": "Merkliste aktualisiert",
  "watchlist.empty": "Deine Merkliste ist leer.",
  "watchlist.emptyFiltered": "Keine Titel mit diesem Status.",
  "watchlist.emptyHint":
    "Wähle auf einer Titelseite einen Status oder eine Bewertung, um Titel hier zu sammeln.",
  "watchlist.loadFailed": "Merkliste konnte nicht geladen werden.",
  "watchlist.count": plural({
    one: "{count} Titel",
    other: "{count} Titel",
  }),
} satisfies TranslationOf<typeof source>
