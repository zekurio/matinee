import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/playlists"

export default {
  "playlists.title": "Playlists",
  "playlists.create": "Neue Playlist",
  "playlists.mine": "Deine Playlists",
  "playlists.publicSection": "Öffentliche Playlists",
  "playlists.empty": "Noch keine Playlists.",
  "playlists.emptyHint":
    "Erstelle eigene Wiedergabelisten aus beliebigen Filmen und Folgen.",
  "playlists.publicBadge": "Öffentlich",
  "playlists.privateBadge": "Privat",
  "playlists.by": "Von {name}",
  "playlists.count": plural({
    one: "{count} Eintrag",
    other: "{count} Einträge",
  }),
  "playlists.loadFailed": "Playlists konnten nicht geladen werden.",
  "playlists.notFound": "Playlist nicht gefunden.",
  "playlists.back": "Alle Playlists",
  "playlists.playAll": "Alle abspielen",
  "playlists.edit": "Bearbeiten",
  "playlists.delete": "Playlist löschen",
  "playlists.deleteTitle": "{name} löschen?",
  "playlists.deleteDescription":
    "Dadurch wird nur die Playlist gelöscht. Deine Mediendateien bleiben unberührt.",
  "playlists.deleted": "{name} gelöscht",
  "playlists.newTitle": "Neue Playlist",
  "playlists.editTitle": "{name} bearbeiten",
  "playlists.name": "Name",
  "playlists.namePlaceholder": "Filmabend am Freitag",
  "playlists.description": "Beschreibung",
  "playlists.descriptionPlaceholder": "Optionale Beschreibung dieser Playlist",
  "playlists.isPublic": "Öffentliche Playlist",
  "playlists.isPublicHint":
    "Andere Konten auf diesem Server können diese Playlist ansehen und abspielen.",
  "playlists.save": "Speichern",
  "playlists.createSubmit": "Playlist anlegen",
  "playlists.created": "{name} angelegt",
  "playlists.saved": "{name} gespeichert",
  "playlists.emptyItems": "Diese Playlist enthält noch keine Einträge.",
  "playlists.emptyItemsHint":
    "Nutze „Zur Playlist hinzufügen“ im Menü eines Films oder einer Folge.",
  "playlists.moveUp": "Nach oben",
  "playlists.moveDown": "Nach unten",
  "playlists.removeItem": "Aus Playlist entfernen",
  "playlists.removed": "Aus {name} entfernt",
  "playlists.addToTitle": "Zur Playlist hinzufügen",
  "playlists.addToDescription":
    "Füge {name} zu einer deiner Playlists hinzu oder lege eine neue an.",
  "playlists.added": "Zu {name} hinzugefügt",
  "playlists.quickCreate": "Name der neuen Playlist",
  "playlists.quickCreateSubmit": "Anlegen & hinzufügen",
  "playlists.noPlayableFile":
    "Für diesen Titel ist keine abspielbare Datei verfügbar.",
} satisfies TranslationOf<typeof source>
