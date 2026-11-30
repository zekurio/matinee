import type { TranslationOf } from "../../catalog"
import type source from "../en/webhooks"

export default {
  "webhooks.title": "Ausgehende Webhooks",
  "webhooks.add": "Webhook hinzufügen",
  "webhooks.empty": "Keine Webhooks eingerichtet",
  "webhooks.emptyHint":
    "Sende Benachrichtigungen an Discord, Ntfy, Gotify oder jeden HTTP-Endpunkt bei Wiedergabe-, Mediathek-, Anfrage- oder Auftragsereignissen.",
  "webhooks.loadFailed": "Webhooks konnten nicht geladen werden. {error}",
  "webhooks.retry": "Erneut versuchen",
  "webhooks.test": "Testen",
  "webhooks.testing": "Teste…",
  "webhooks.testSent": "Gesendet",
  "webhooks.testFailedShort": "Fehlgeschlagen",
  "webhooks.edit": "Bearbeiten",
  "webhooks.delete": "Löschen",
  "webhooks.disabled": "Deaktiviert",
  "webhooks.signed": "Signiert",
  "webhooks.enabledLabel": "{name} aktivieren",
  "webhooks.toggleFailed": "Webhook konnte nicht aktualisiert werden",
  "webhooks.testFailed": "Testzustellung fehlgeschlagen",
  "webhooks.created": "Webhook hinzugefügt",
  "webhooks.updated": "Webhook gespeichert",
  "webhooks.deleted": "Webhook entfernt",
  "webhooks.deleteFailed": "Webhook konnte nicht entfernt werden",
  "webhooks.saveFailed": "Webhook konnte nicht gespeichert werden",

  "webhooks.format.json": "JSON",
  "webhooks.format.discord": "Discord",
  "webhooks.format.ntfy": "Ntfy",
  "webhooks.format.gotify": "Gotify",

  "webhooks.event.stream.started": "Stream gestartet",
  "webhooks.event.stream.stopped": "Stream beendet",
  "webhooks.event.media.added": "Medien hinzugefügt",
  "webhooks.event.request.created": "Anfrage erstellt",
  "webhooks.event.request.approved": "Anfrage genehmigt",
  "webhooks.event.request.declined": "Anfrage abgelehnt",
  "webhooks.event.request.available": "Anfrage verfügbar",
  "webhooks.event.job.failed": "Auftrag fehlgeschlagen",

  "webhooks.dialog.createTitle": "Webhook hinzufügen",
  "webhooks.dialog.editTitle": "Webhook bearbeiten",
  "webhooks.dialog.description":
    "Matinee sendet passende Ereignisse asynchron mit einem Zeitlimit von 10 Sekunden.",
  "webhooks.field.name": "Name",
  "webhooks.field.namePlaceholder": "Discord #medien",
  "webhooks.field.url": "Endpunkt-URL",
  "webhooks.field.urlPlaceholder": "https://discord.com/api/webhooks/…",
  "webhooks.field.format": "Payload-Format",
  "webhooks.field.events": "Ereignisse",
  "webhooks.field.secret": "Signatur-Secret",
  "webhooks.field.secretHint":
    "Optional. Signiert jeden Request-Body per HMAC-SHA256 im Header X-Matinee-Signature-256.",
  "webhooks.field.secretPlaceholder": "Optionales Secret",
  "webhooks.field.secretSaved":
    "Secret gespeichert — leer lassen zum Beibehalten",
  "webhooks.field.secretClear": "Gespeichertes Secret entfernen",
  "webhooks.field.secretKeep": "Gespeichertes Secret behalten",
  "webhooks.field.enabled": "Aktiv",
  "webhooks.dialog.save": "Speichern",
  "webhooks.dialog.create": "Webhook hinzufügen",
  "webhooks.dialog.saving": "Speichert…",

  "webhooks.deleteDialog.title": "Webhook entfernen?",
  "webhooks.deleteDialog.description":
    "„{name}“ erhält ab sofort keine Benachrichtigungen mehr.",
  "webhooks.deleteDialog.confirm": "Entfernen",
} satisfies TranslationOf<typeof source>
