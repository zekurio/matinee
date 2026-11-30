import { t } from "./schema"

/** Events Matinee can dispatch to outbound webhook targets. */
export const WEBHOOK_EVENTS = [
  "stream.started",
  "stream.stopped",
  "media.added",
  "request.created",
  "request.approved",
  "request.declined",
  "request.available",
  "job.failed",
] as const
export const WebhookEvent = t.enum(WEBHOOK_EVENTS)
export type WebhookEvent = t.infer<typeof WebhookEvent>

/** Payload formats supported for outbound webhook deliveries. */
export const WEBHOOK_FORMATS = ["json", "discord", "ntfy", "gotify"] as const
export const WebhookFormat = t.enum(WEBHOOK_FORMATS)
export type WebhookFormat = t.infer<typeof WebhookFormat>

/** An http or https URL without control characters. */
const isHttpUrl = (value: string) =>
  /^https?:\/\//i.test(value) &&
  !/[\t\n\r]/.test(value) &&
  URL.canParse(value) &&
  new URL(value).hostname.length > 0

export const WebhookUrl = t
  .string()
  .trim()
  .min(1, "Enter a webhook URL.")
  .max(2048, "Use at most 2048 characters.")
  .refine(isHttpUrl, "Enter an http or https URL.")

/** Configured webhook target returned to admins (never includes the secret). */
export const WebhookTarget = t.object({
  id: t.uuid(),
  name: t.string(),
  url: t.string(),
  format: WebhookFormat,
  events: t.array(WebhookEvent),
  hasSecret: t.boolean(),
  enabled: t.boolean(),
})
export type WebhookTarget = t.infer<typeof WebhookTarget>

/** Create a webhook target. */
export const WebhookTargetInput = t.object({
  name: t
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(80, "Use at most 80 characters."),
  url: WebhookUrl,
  format: WebhookFormat.$default("json"),
  events: t
    .array(WebhookEvent)
    .min(1, "Select at least one event.")
    .max(WEBHOOK_EVENTS.length),
  /** Optional signing secret for `X-Matinee-Signature-256`. Null clears it. */
  secret: t
    .string()
    .trim()
    .min(1)
    .max(512, "Use at most 512 characters.")
    .nullable()
    .optional(),
  enabled: t.boolean().$default(true),
})
export type WebhookTargetInput = t.infer<typeof WebhookTargetInput>

/** Update an existing webhook target. Omitting `secret` keeps the saved one. */
export const WebhookTargetUpdateInput = WebhookTargetInput.extend({
  id: t.uuid(),
})
export type WebhookTargetUpdateInput = t.infer<typeof WebhookTargetUpdateInput>

/** Result of sending a test delivery to a webhook target. */
export const WebhookTestResult = t.object({
  ok: t.boolean(),
  status: t.number().int().nullable(),
  message: t.string(),
})
export type WebhookTestResult = t.infer<typeof WebhookTestResult>
