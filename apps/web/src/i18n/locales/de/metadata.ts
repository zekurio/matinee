import type { TranslationOf } from "../../catalog"
import type source from "../en/metadata"

export default {
  "metadata.status.continuing": "Fortlaufend",
  "metadata.status.ended": "Beendet",
  "metadata.status.unreleased": "Noch nicht veröffentlicht",

  "metadata.settings.loadFailed":
    "Die Metadateneinstellungen konnten nicht geladen werden. {error}",
  "metadata.settings.source.saved": "Gespeichert",
  "metadata.settings.source.env": "Aus Umgebung",
  "metadata.settings.source.none": "Nicht eingerichtet",
  "metadata.settings.test": "Testen",
  "metadata.settings.testing": "Teste…",
  "metadata.settings.connected": "Verbunden",
  "metadata.settings.testFailed": "Fehlgeschlagen",
  "metadata.settings.key.saved": "Gespeichert – zum Ersetzen eingeben",
  "metadata.settings.key.fromEnv":
    "Über {env} gesetzt – zum Überschreiben eingeben",
  "metadata.settings.key.keep": "Gespeicherten Wert behalten",
  "metadata.settings.key.useEnv": "Umgebungswert verwenden",
  "metadata.settings.key.remove": "Gespeicherten Wert entfernen",
  "metadata.settings.key.envApplies":
    "Beim Speichern wird der gespeicherte Wert gelöscht und stattdessen {env} verwendet.",
  "metadata.settings.key.removed":
    "Beim Speichern wird der gespeicherte Wert entfernt.",
  "metadata.settings.tmdb.note":
    "Liefert Film- und Serienmetadaten, Entdecken, Empfehlungen und Altersfreigaben. Akzeptiert einen v3-API-Schlüssel oder ein v4-Lesezugriffstoken.",
  "metadata.settings.tmdb.apiKey": "API-Schlüssel oder Lesezugriffstoken",
  "metadata.settings.tmdb.placeholder":
    "TMDB-API-Schlüssel oder Token einfügen",
  "metadata.settings.tvdb.note":
    "Liefert Serienmetadaten in der Staffelreihenfolge von Sonarr sowie Filme, Logos und Folgen-Standbilder.",
  "metadata.settings.tvdb.apiKey": "API-Schlüssel",
  "metadata.settings.tvdb.placeholder": "TheTVDB-v4-API-Schlüssel einfügen",
  "metadata.settings.tvdb.pin": "Abonnenten-PIN (optional)",
  "metadata.settings.tvdb.pinPlaceholder":
    "Nur nötig, wenn dein Schlüssel eine Abonnenten-PIN verlangt",
} satisfies TranslationOf<typeof source>
