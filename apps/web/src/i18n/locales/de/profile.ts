import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/profile"

export default {
  "profile.loadFailed": "Dieses Profil konnte nicht geladen werden",
  "profile.backHome": "Zurück zur Startseite",
  "profile.private": "{name} hält das Profil privat",
  "profile.recent": "Zuletzt geschaut",
  "profile.recent.loadFailed":
    "Was du geschaut hast, konnte nicht geladen werden",
  "profile.recent.otherLoadFailed":
    "Was die Person geschaut hat, konnte nicht geladen werden",
  "profile.recent.empty": "Noch nichts geschaut",

  "profile.admin": "Admin",
  "profile.joined": "Dabei seit {date}",
  "profile.edit": "Profil bearbeiten",
  "profile.shareTitle": "{name} auf Matinee",
  "profile.shareFailed": "Dieses Profil konnte nicht geteilt werden",
  "profile.share": "Teilen",
  "profile.copyLink": "Link kopieren",
  "profile.copied": "Link kopiert",
  "profile.tryAgain": "Erneut versuchen",

  "profile.favorites": "Favoriten",
  "profile.noFavorites": "Noch keine Favoriten",
  "profile.noFavoritesHint":
    "Tippe bei einem Titel auf das Herz, um ihn hier zu speichern.",

  "profile.favorites.shows": "Serien",
  "profile.favorites.seasons": "Staffeln",
  "profile.favorites.episodes": "Folgen",
  "profile.favorites.movies": "Filme",
  "profile.favorites.loadFailed":
    "Diese Favoriten konnten nicht geladen werden",
  "profile.favorites.hidden": "{name} teilt die Favoriten nicht",
  "profile.favorites.otherEmpty": "{name} hat noch keine Favoriten",

  "profile.statistics": "Statistiken",
  "profile.stoppedSharing": "{name} teilt die Statistiken nicht mehr",
  "profile.selfEmpty": "Noch nichts geschaut",
  "profile.selfEmptyHint":
    "Deine Sehzeit und deine meistgeschauten Titel erscheinen hier.",
  "profile.findSomething": "Etwas zum Schauen finden",
  "profile.otherEmpty": "{name} hat noch nichts geschaut",
  "profile.otherEmptyHint":
    "Die Statistiken erscheinen hier nach der ersten Wiedergabe.",
  "profile.nothingWatched": "Nichts geschaut {period}",
  "profile.showAllTime": "Gesamten Zeitraum zeigen",
  "profile.adminView": "Admin-Ansicht",
  "profile.adminViewHint":
    "Für dich sichtbar, da dein Konto Serverstatistiken lesen darf.",
  "profile.playbackBreakdown": "Wiedergabe und Transkodierung",

  "profile.history.title": "Wiedergabeverlauf",
  "profile.history.viewAll": "Gesamter Verlauf",
  "profile.history.viewLabel": "Verlaufsansicht",
  "profile.history.loadFailed":
    "Der Wiedergabeverlauf konnte nicht geladen werden",
  "profile.history.empty": "Noch kein Wiedergabeverlauf",
  "profile.history.count": plural({
    one: "{formatted} Wiedergabe",
    other: "{formatted} Wiedergaben",
  }),
  "profile.history.includeMarked": "Manuell markierte einschließen",
  "profile.history.unknownDate": "Datum unbekannt",
  "profile.history.unknownDateOption": "Unbekanntes Datum",
  "profile.history.deletedItem": "Entfernter Eintrag",
  "profile.history.completed": "Beendet",
  "profile.history.marked": "Markiert",
  "profile.history.editDate": "Datum bearbeiten",
  "profile.history.editDateTitle": "Wiedergabedatum bearbeiten",
  "profile.history.saveDate": "Datum speichern",
  "profile.history.updated": "Wiedergabedatum aktualisiert",
  "profile.history.updateFailed":
    "Das Wiedergabedatum konnte nicht aktualisiert werden",
  "profile.history.delete": "Aus Verlauf löschen",
  "profile.history.deleteTitle": "Verlaufseintrag löschen?",
  "profile.history.deleteDescription":
    "Entfernt diese Wiedergabe aus deinem Verlauf und deinen Statistiken.",
  "profile.history.deleteNamedDescription":
    "Entfernt diese Wiedergabe von {name} aus deinem Verlauf und deinen Statistiken.",
  "profile.history.deleteConfirm": "Löschen",
  "profile.history.deleted": "Aus dem Wiedergabeverlauf entfernt",
  "profile.history.deleteFailed":
    "Der Verlaufseintrag konnte nicht gelöscht werden",
  "profile.history.previous": "Zurück",
  "profile.history.next": "Weiter",
  "profile.history.pageOf": "Seite {page} von {total}",
} satisfies TranslationOf<typeof source>
