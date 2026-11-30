import { defineMessages } from "../../catalog"

export default defineMessages("webhooks", {
  "webhooks.title": "Outbound webhooks",
  "webhooks.add": "Add webhook",
  "webhooks.empty": "No webhooks configured",
  "webhooks.emptyHint":
    "Send notifications to Discord, Ntfy, Gotify, or any HTTP endpoint when playback, library, request, or job events occur.",
  "webhooks.loadFailed": "Couldn't load webhooks. {error}",
  "webhooks.retry": "Try again",
  "webhooks.test": "Test",
  "webhooks.testing": "Testing…",
  "webhooks.testSent": "Sent",
  "webhooks.testFailedShort": "Failed",
  "webhooks.edit": "Edit",
  "webhooks.delete": "Delete",
  "webhooks.disabled": "Disabled",
  "webhooks.signed": "Signed",
  "webhooks.enabledLabel": "Enable {name}",
  "webhooks.toggleFailed": "Couldn't update webhook",
  "webhooks.testFailed": "Test delivery failed",
  "webhooks.created": "Webhook added",
  "webhooks.updated": "Webhook saved",
  "webhooks.deleted": "Webhook removed",
  "webhooks.deleteFailed": "Couldn't remove webhook",
  "webhooks.saveFailed": "Couldn't save webhook",

  // Formats.
  "webhooks.format.json": "JSON",
  "webhooks.format.discord": "Discord",
  "webhooks.format.ntfy": "Ntfy",
  "webhooks.format.gotify": "Gotify",

  // Events.
  "webhooks.event.stream.started": "Stream started",
  "webhooks.event.stream.stopped": "Stream stopped",
  "webhooks.event.media.added": "Media added",
  "webhooks.event.request.created": "Request created",
  "webhooks.event.request.approved": "Request approved",
  "webhooks.event.request.declined": "Request declined",
  "webhooks.event.request.available": "Request available",
  "webhooks.event.job.failed": "Job failed",

  // Create / edit dialog.
  "webhooks.dialog.createTitle": "Add webhook",
  "webhooks.dialog.editTitle": "Edit webhook",
  "webhooks.dialog.description":
    "Matinee posts matching events asynchronously with a 10-second timeout.",
  "webhooks.field.name": "Name",
  "webhooks.field.namePlaceholder": "Discord #media",
  "webhooks.field.url": "Endpoint URL",
  "webhooks.field.urlPlaceholder": "https://discord.com/api/webhooks/…",
  "webhooks.field.format": "Payload format",
  "webhooks.field.events": "Events",
  "webhooks.field.secret": "Signing secret",
  "webhooks.field.secretHint":
    "Optional. Signs each request body with HMAC-SHA256 in the X-Matinee-Signature-256 header.",
  "webhooks.field.secretPlaceholder": "Optional secret",
  "webhooks.field.secretSaved": "Secret saved — leave empty to keep it",
  "webhooks.field.secretClear": "Remove saved secret",
  "webhooks.field.secretKeep": "Keep saved secret",
  "webhooks.field.enabled": "Enabled",
  "webhooks.dialog.save": "Save",
  "webhooks.dialog.create": "Add webhook",
  "webhooks.dialog.saving": "Saving…",

  // Delete confirmation dialog.
  "webhooks.deleteDialog.title": "Remove webhook?",
  "webhooks.deleteDialog.description":
    "“{name}” will stop receiving notifications immediately.",
  "webhooks.deleteDialog.confirm": "Remove",
})
