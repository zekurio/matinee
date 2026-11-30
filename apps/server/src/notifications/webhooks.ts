import { createHmac, randomUUID } from "node:crypto"
import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import { type IncomingMessage, request as httpRequest } from "node:http"
import { request as httpsRequest } from "node:https"
import { BlockList, isIP, isIPv4, type LookupFunction } from "node:net"

import {
  WebhookEvent,
  WebhookFormat,
  type WebhookTarget,
  type WebhookTargetInput,
  type WebhookTargetUpdateInput,
  type WebhookTestResult,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { ORPCError } from "@orpc/server"

import { shownMessage } from "../errors"
import { defineQueue, onJobFailure } from "../jobs/queue"
import { log } from "../log"
import { urlForLog } from "../network/outbound"
import { defineSettingStore } from "../settings-store"

/*
 * Outbound webhooks and notification dispatch. Targets are stored in the
 * `setting` table (`key: "webhooks"`) so adding a notification channel needs
 * no schema migration. Deliveries run asynchronously through the `webhooks`
 * queue with a 10-second timeout, HMAC-SHA256 signing when a secret is set,
 * and SSRF-safe URL + DNS validation blocking link-local and cloud metadata
 * addresses while allowing homelab LAN targets such as Ntfy or Gotify.
 */

const DELIVERY_TIMEOUT_MS = 10_000
const MAX_RESPONSE_PREVIEW_BYTES = 512

const StoredWebhookTarget = t.object({
  id: t.uuid(),
  name: t.string(),
  url: t.string(),
  format: WebhookFormat,
  events: t.array(WebhookEvent),
  secret: t.string().nullable(),
  enabled: t.boolean(),
})
type StoredWebhookTarget = t.infer<typeof StoredWebhookTarget>

const StoredWebhooks = t.object({
  targets: t.array(StoredWebhookTarget).optional(),
})

const store = defineSettingStore<{ targets: StoredWebhookTarget[] }>({
  key: "webhooks",
  label: "webhooks",
  schema: StoredWebhooks,
  defaults: () => ({ targets: [] }),
})

/** Ranges webhooks must never reach: link-local, cloud metadata, unspecified, multicast. */
const blockedAddresses = new BlockList()
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["169.254.0.0", 16],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv4")
}
for (const [network, prefix] of [
  ["::", 128],
  ["::", 96],
  ["fe80::", 10],
  ["ff00::", 8],
  ["fd00:ec2::254", 128],
] as const) {
  blockedAddresses.addSubnet(network, prefix, "ipv6")
}

const BLOCKED_HOSTNAMES = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "metadata.azure.com",
])

/** The eight 16-bit groups of an IPv6 address, or null if it isn't one. */
function ipv6Hextets(address: string): number[] | null {
  if (isIP(address) !== 6) return null
  let text = address.toLowerCase()
  const zone = text.indexOf("%")
  if (zone !== -1) text = text.slice(0, zone)
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)
  if (dotted?.[1]) {
    const [a = 0, b = 0, c = 0, d = 0] = dotted[1].split(".").map(Number)
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const [head = "", tail] = text.split("::")
  const left = head ? head.split(":") : []
  const right = tail ? tail.split(":") : []
  const fill = tail === undefined ? 0 : 8 - left.length - right.length
  const groups = [...left, ...Array<string>(fill).fill("0"), ...right]
  if (groups.length !== 8) return null
  return groups.map((group) => Number.parseInt(group, 16))
}

function ipv4FromHextets(high: number, low: number): string {
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".")
}

/** Whether a resolved IP address may receive webhook deliveries. */
export function isAllowedWebhookAddress(address: string): boolean {
  if (isIPv4(address)) return !blockedAddresses.check(address, "ipv4")
  const groups = ipv6Hextets(address)
  if (!groups) return false
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] =
    groups
  // ::1 (IPv6 loopback) is allowed for local webhook receivers like ntfy/gotify.
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 1
  ) {
    return true
  }
  // ::ffff:a.b.c.d (IPv4-mapped)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    return isAllowedWebhookAddress(ipv4FromHextets(g6, g7))
  }
  // 64:ff9b::/96 (NAT64)
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0) {
    return isAllowedWebhookAddress(ipv4FromHextets(g6, g7))
  }
  // 2002::/16 (6to4)
  if (g0 === 0x2002) {
    return isAllowedWebhookAddress(ipv4FromHextets(g1, g2))
  }
  return !blockedAddresses.check(
    groups.map((group) => group.toString(16)).join(":"),
    "ipv6",
  )
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Validate a webhook target URL: http or https only, no control characters,
 * no embedded credentials, and no link-local/cloud-metadata addresses.
 */
export function validateWebhookUrl(raw: string): URL {
  const trimmed = raw.trim()
  // Reject ASCII control chars (CR/LF/NUL/etc.) before parsing.
  if (!trimmed || hasControlChar(trimmed)) {
    throw new Error("Enter a valid http or https webhook URL.")
  }
  if (!URL.canParse(trimmed)) {
    throw new Error("Enter a valid http or https webhook URL.")
  }
  const url = new URL(trimmed)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Webhook URLs must use http or https.")
  }
  if (!url.hostname) {
    throw new Error("Webhook URL must include a host name.")
  }
  if (url.username || url.password) {
    throw new Error("Webhook URLs must not include embedded credentials.")
  }
  const host = url.hostname.toLowerCase().replace(/^\[(.*)\]$/, "$1")
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".metadata.google.internal")
  ) {
    throw new Error("That webhook host isn't allowed.")
  }
  if (isIP(host) !== 0 && !isAllowedWebhookAddress(host)) {
    throw new Error("That webhook address isn't allowed.")
  }
  return url
}

/** Compute the `X-Matinee-Signature-256` HMAC-SHA256 header value. */
export function signWebhookPayload(secret: string, body: string): string {
  const digest = createHmac("sha256", secret).update(body, "utf8").digest("hex")
  return `sha256=${digest}`
}

export type WebhookField = {
  name: string
  value: string
}

export type WebhookPayload = {
  title: string
  message: string
  timestamp: string
  fields?: readonly WebhookField[]
  details?: Readonly<Record<string, string | number | boolean | null>>
}

export type FormattedWebhook = {
  contentType: string
  headers: Record<string, string>
  body: string
}

const DISCORD_COLORS = new Map<WebhookEvent, number>([
  ["stream.started", 0x22c55e],
  ["stream.stopped", 0x64748b],
  ["media.added", 0x3b82f6],
  ["request.created", 0x6366f1],
  ["request.approved", 0x10b981],
  ["request.declined", 0xf59e0b],
  ["request.available", 0x14b8a6],
  ["job.failed", 0xef4444],
])

const NTFY_TAGS = new Map<WebhookEvent, string>([
  ["stream.started", "clapper"],
  ["stream.stopped", "stop_button"],
  ["media.added", "film_strip"],
  ["request.created", "inbox_tray"],
  ["request.approved", "white_check_mark"],
  ["request.declined", "x"],
  ["request.available", "tada"],
  ["job.failed", "warning"],
])

/** Strip newlines and non-printable ASCII so header values stay valid HTTP/1.1. */
function sanitizeHeader(value: string): string {
  return value
    .replace(/[^\u0020-\u007e]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/** Format a webhook payload for JSON, Discord embeds, Ntfy, or Gotify. */
export function formatWebhookPayload(
  format: WebhookFormat,
  event: WebhookEvent,
  payload: WebhookPayload,
): FormattedWebhook {
  const fields = payload.fields ?? []
  switch (format) {
    case "json":
      return {
        contentType: "application/json; charset=utf-8",
        headers: {},
        body: JSON.stringify({
          event,
          timestamp: payload.timestamp,
          title: payload.title,
          message: payload.message,
          ...(fields.length > 0 && { fields }),
          ...(payload.details && { data: payload.details }),
        }),
      }

    case "discord":
      return {
        contentType: "application/json; charset=utf-8",
        headers: {},
        body: JSON.stringify({
          username: "Matinee",
          embeds: [
            {
              title: payload.title,
              description: payload.message,
              color: DISCORD_COLORS.get(event) ?? 0x3b82f6,
              timestamp: payload.timestamp,
              ...(fields.length > 0 && {
                fields: fields.slice(0, 25).map((field) => ({
                  name: field.name,
                  value: field.value,
                  inline: true,
                })),
              }),
              footer: { text: `Matinee • ${event}` },
            },
          ],
        }),
      }

    case "ntfy": {
      const lines = [
        payload.message,
        ...fields.map((field) => `${field.name}: ${field.value}`),
      ]
      return {
        contentType: "text/plain; charset=utf-8",
        headers: {
          Title: sanitizeHeader(payload.title) || "Matinee",
          Tags: NTFY_TAGS.get(event) ?? "bell",
          Priority: event === "job.failed" ? "high" : "default",
        },
        body: lines.join("\n"),
      }
    }

    case "gotify": {
      const lines = [
        payload.message,
        ...fields.map((field) => `${field.name}: ${field.value}`),
      ]
      return {
        contentType: "application/json; charset=utf-8",
        headers: {},
        body: JSON.stringify({
          title: payload.title,
          message: lines.join("\n"),
          priority: event === "job.failed" ? 8 : 5,
        }),
      }
    }
  }
}

const webhookLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(
    hostname,
    { all: true, family: options.family ?? 0, hints: options.hints ?? 0 },
    (cause, addresses: LookupAddress[]) => {
      if (cause) {
        callback(cause, "", 0)
        return
      }
      const refused = addresses.find(
        ({ address }) => !isAllowedWebhookAddress(address),
      )
      if (refused || addresses.length === 0) {
        callback(
          new Error(
            `${hostname} resolves to an address webhooks may not reach`,
          ),
          "",
          0,
        )
        return
      }
      if (options.all) {
        callback(null, addresses)
        return
      }
      const [first] = addresses
      if (first) callback(null, first.address, first.family)
    },
  )
}

function readShortBody(response: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = []
    let bytes = 0
    response.on("data", (chunk: Buffer) => {
      if (bytes < MAX_RESPONSE_PREVIEW_BYTES) {
        const remaining = MAX_RESPONSE_PREVIEW_BYTES - bytes
        chunks.push(chunk.subarray(0, remaining))
        bytes += chunk.length
      }
    })
    response.once("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8").trim())
    })
    response.once("error", () => resolve(""))
  })
}

async function postWebhook(
  target: Pick<StoredWebhookTarget, "url" | "format" | "secret">,
  event: WebhookEvent,
  payload: WebhookPayload,
  deliveryId: string,
  parentSignal?: AbortSignal,
): Promise<{ status: number; body: string }> {
  const url = validateWebhookUrl(target.url)
  const formatted = formatWebhookPayload(target.format, event, payload)
  const bodyBytes = Buffer.from(formatted.body, "utf8")
  const headers = {
    "Content-Type": formatted.contentType,
    "Content-Length": String(bodyBytes.byteLength),
    "User-Agent": "Matinee-Webhook/1.0",
    "X-Matinee-Event": event,
    "X-Matinee-Delivery": deliveryId,
    ...formatted.headers,
    ...(target.secret && {
      "X-Matinee-Signature-256": signWebhookPayload(
        target.secret,
        formatted.body,
      ),
    }),
  } satisfies Record<string, string>

  const timeout = AbortSignal.timeout(DELIVERY_TIMEOUT_MS)
  const signal = parentSignal
    ? AbortSignal.any([parentSignal, timeout])
    : timeout
  const requestFn = url.protocol === "https:" ? httpsRequest : httpRequest

  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = requestFn(url, {
      method: "POST",
      headers,
      signal,
      lookup: webhookLookup,
      agent: false,
    })
    req.once("response", resolve)
    req.once("error", reject)
    req.end(bodyBytes)
  })
  const status = response.statusCode ?? 0
  const body = await readShortBody(response)
  return { status, body }
}

type DeliveryJob = {
  deliveryId: string
  targetId: string
  targetName: string
  url: string
  format: WebhookFormat
  secret: string | null
  event: WebhookEvent
  payload: WebhookPayload
}

const deliveries = defineQueue<DeliveryJob, void>({
  id: "webhooks",
  name: "Webhooks",
  description: "Deliver outbound notifications to configured webhook targets.",
  concurrency: 4,
  key: (job) => job.deliveryId,
  label: (job) => `${job.targetName} (${job.event})`,
  failure: (job) =>
    `Webhook "${job.targetName}" failed for ${job.event} (${urlForLog(job.url)})`,
  run: async (job, { signal }) => {
    const { status, body } = await postWebhook(
      job,
      job.event,
      job.payload,
      job.deliveryId,
      signal,
    )
    if (status < 200 || status >= 300) {
      const snippet = body ? `: ${body.slice(0, 140)}` : ""
      throw new Error(`HTTP ${status}${snippet}`)
    }
  },
})

function toPublicTarget(target: StoredWebhookTarget): WebhookTarget {
  return {
    id: target.id,
    name: target.name,
    url: target.url,
    format: target.format,
    events: target.events,
    hasSecret: target.secret !== null && target.secret.length > 0,
    enabled: target.enabled,
  }
}

function dedupeEvents(events: readonly WebhookEvent[]): WebhookEvent[] {
  return [...new Set(events)]
}

function assertValidUrl(raw: string): string {
  try {
    return validateWebhookUrl(raw).toString()
  } catch (cause: unknown) {
    throw new ORPCError("BAD_REQUEST", { message: shownMessage(cause) })
  }
}

export async function listWebhooks(): Promise<WebhookTarget[]> {
  const { targets } = await store.read()
  return targets.map(toPublicTarget)
}

export async function createWebhook(
  input: WebhookTargetInput,
): Promise<WebhookTarget> {
  const url = assertValidUrl(input.url)
  const { targets } = await store.read()
  const created: StoredWebhookTarget = {
    id: randomUUID(),
    name: input.name.trim(),
    url,
    format: input.format,
    events: dedupeEvents(input.events),
    secret: input.secret ?? null,
    enabled: input.enabled,
  }
  await store.save({ targets: [...targets, created] })
  return toPublicTarget(created)
}

export async function updateWebhook(
  input: WebhookTargetUpdateInput,
): Promise<WebhookTarget> {
  const url = assertValidUrl(input.url)
  const { targets } = await store.read()
  const existing = targets.find((target) => target.id === input.id)
  if (!existing) {
    throw new ORPCError("NOT_FOUND", { message: "Webhook target not found." })
  }
  const updated: StoredWebhookTarget = {
    id: existing.id,
    name: input.name.trim(),
    url,
    format: input.format,
    events: dedupeEvents(input.events),
    // Omitting `secret` preserves the saved secret; passing null clears it.
    secret: input.secret === undefined ? existing.secret : input.secret,
    enabled: input.enabled,
  }
  await store.save({
    targets: targets.map((target) =>
      target.id === existing.id ? updated : target,
    ),
  })
  return toPublicTarget(updated)
}

export async function removeWebhook(id: string): Promise<void> {
  const { targets } = await store.read()
  const next = targets.filter((target) => target.id !== id)
  if (next.length === targets.length) {
    throw new ORPCError("NOT_FOUND", { message: "Webhook target not found." })
  }
  await store.save({ targets: next })
}

export async function testWebhook(id: string): Promise<WebhookTestResult> {
  const { targets } = await store.read()
  const target = targets.find((entry) => entry.id === id)
  if (!target) {
    throw new ORPCError("NOT_FOUND", { message: "Webhook target not found." })
  }
  const event: WebhookEvent = target.events[0] ?? "stream.started"
  const payload: WebhookPayload = {
    title: "Matinee test notification",
    message: `Test delivery for "${target.name}" (${target.format}).`,
    timestamp: new Date().toISOString(),
    fields: [
      { name: "Target", value: target.name },
      { name: "Format", value: target.format },
    ],
    details: { test: true, targetId: target.id, targetName: target.name },
  }
  try {
    const { status, body } = await postWebhook(
      target,
      event,
      payload,
      randomUUID(),
    )
    const ok = status >= 200 && status < 300
    return {
      ok,
      status,
      message: ok
        ? `Delivered (HTTP ${status}).`
        : `Server responded with HTTP ${status}${body ? `: ${body.slice(0, 120)}` : ""}.`,
    }
  } catch (cause: unknown) {
    return {
      ok: false,
      status: null,
      message: shownMessage(cause),
    }
  }
}

/**
 * Dispatch an outbound webhook event to every enabled matching target.
 * Takes a lazy payload builder so unsubscribed events do zero extra work.
 */
export function emitWebhookEvent(
  event: WebhookEvent,
  buildPayload: () => WebhookPayload | Promise<WebhookPayload>,
): void {
  void (async () => {
    const { targets } = await store.read()
    const matching = targets.filter(
      (target) => target.enabled && target.events.includes(event),
    )
    if (matching.length === 0) return
    const payload = await buildPayload()
    for (const target of matching) {
      deliveries.push({
        deliveryId: randomUUID(),
        targetId: target.id,
        targetName: target.name,
        url: target.url,
        format: target.format,
        secret: target.secret,
        event,
        payload,
      })
    }
  })().catch((cause: unknown) => {
    log.warn(`Couldn't enqueue ${event} webhook deliveries`, cause)
  })
}

// Forward job failures from every other queue to subscribed webhooks.
onJobFailure((failure) => {
  if (failure.queueId === "webhooks") return
  emitWebhookEvent("job.failed", () => ({
    title: `Job failed: ${failure.queueName}`,
    message: `${failure.label} — ${failure.message}`,
    timestamp: new Date().toISOString(),
    fields: [
      { name: "Queue", value: failure.queueName },
      { name: "Job", value: failure.label },
      { name: "Error", value: failure.message },
    ],
    details: {
      queueId: failure.queueId,
      queueName: failure.queueName,
      label: failure.label,
      error: failure.message,
    },
  }))
})
