import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { test } from "node:test"

import { t } from "@matinee/contracts/schema"

// webhooks.ts imports settings-store -> db -> env.ts, which checks DATABASE_URL.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"

const {
  formatWebhookPayload,
  isAllowedWebhookAddress,
  signWebhookPayload,
  validateWebhookUrl,
} = await import("./webhooks")

const JsonWebhookBody = t.object({
  event: t.string(),
  timestamp: t.string(),
  title: t.string(),
  message: t.string(),
  fields: t.array(t.object({ name: t.string(), value: t.string() })).optional(),
  data: t
    .record(
      t.string(),
      t.union([t.string(), t.number(), t.boolean()]).nullable(),
    )
    .optional(),
})

const DiscordWebhookBody = t.object({
  username: t.string(),
  embeds: t.array(
    t.object({
      title: t.string(),
      description: t.string(),
      color: t.number(),
      timestamp: t.string(),
      fields: t
        .array(
          t.object({
            name: t.string(),
            value: t.string(),
            inline: t.boolean(),
          }),
        )
        .optional(),
      footer: t.object({ text: t.string() }),
    }),
  ),
})

const GotifyWebhookBody = t.object({
  title: t.string(),
  message: t.string(),
  priority: t.number(),
})

const samplePayload = {
  title: "Playback started",
  message: "ada started watching Dune",
  timestamp: "2026-11-30T12:00:00.000Z",
  fields: [
    { name: "User", value: "ada" },
    { name: "Method", value: "Direct play" },
  ],
  details: {
    user: "ada",
    method: "direct",
  },
}

test("signWebhookPayload produces a deterministic sha256 HMAC signature", () => {
  const secret = "top-secret-signing-key"
  const body = JSON.stringify({ event: "stream.started", ok: true })
  const expected = `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`

  assert.equal(signWebhookPayload(secret, body), expected)
  assert.notEqual(signWebhookPayload("different-secret", body), expected)
})

test("formatWebhookPayload formats JSON, Discord, Ntfy, and Gotify payloads", () => {
  const json = formatWebhookPayload("json", "stream.started", samplePayload)
  assert.equal(json.contentType, "application/json; charset=utf-8")
  const parsedJson = JsonWebhookBody.parse(JSON.parse(json.body))
  assert.equal(parsedJson.event, "stream.started")
  assert.equal(parsedJson.title, "Playback started")
  assert.equal(parsedJson.message, "ada started watching Dune")
  assert.deepEqual(parsedJson.fields, samplePayload.fields)
  assert.deepEqual(parsedJson.data, samplePayload.details)

  const discord = formatWebhookPayload(
    "discord",
    "stream.started",
    samplePayload,
  )
  assert.equal(discord.contentType, "application/json; charset=utf-8")
  const parsedDiscord = DiscordWebhookBody.parse(JSON.parse(discord.body))
  assert.equal(parsedDiscord.username, "Matinee")
  assert.equal(parsedDiscord.embeds.length, 1)
  const [embed] = parsedDiscord.embeds
  assert.ok(embed)
  assert.equal(embed.title, "Playback started")
  assert.equal(embed.description, "ada started watching Dune")
  assert.equal(embed.color, 0x22c55e)
  assert.equal(embed.footer.text, "Matinee • stream.started")
  assert.equal(embed.fields?.[0]?.inline, true)

  const ntfy = formatWebhookPayload("ntfy", "job.failed", {
    ...samplePayload,
    title: "Job failed:\r\nscan\u0007",
  })
  assert.equal(ntfy.contentType, "text/plain; charset=utf-8")
  assert.equal(ntfy.headers.Title, "Job failed: scan")
  assert.equal(ntfy.headers.Tags, "warning")
  assert.equal(ntfy.headers.Priority, "high")
  assert.ok(ntfy.body.includes("ada started watching Dune"))
  assert.ok(ntfy.body.includes("User: ada"))

  const gotifyNormal = formatWebhookPayload(
    "gotify",
    "media.added",
    samplePayload,
  )
  const parsedGotifyNormal = GotifyWebhookBody.parse(
    JSON.parse(gotifyNormal.body),
  )
  assert.equal(parsedGotifyNormal.title, "Playback started")
  assert.equal(parsedGotifyNormal.priority, 5)
  assert.ok(parsedGotifyNormal.message.includes("Method: Direct play"))

  const gotifyFailed = formatWebhookPayload(
    "gotify",
    "job.failed",
    samplePayload,
  )
  const parsedGotifyFailed = GotifyWebhookBody.parse(
    JSON.parse(gotifyFailed.body),
  )
  assert.equal(parsedGotifyFailed.priority, 8)
})

test("validateWebhookUrl allows public and self-hosted LAN URLs and rejects unsafe schemes or metadata hosts", () => {
  assert.equal(
    validateWebhookUrl("https://discord.com/api/webhooks/123/abc").hostname,
    "discord.com",
  )
  assert.equal(
    validateWebhookUrl("http://127.0.0.1:8080/matinee").hostname,
    "127.0.0.1",
  )
  assert.equal(
    validateWebhookUrl("http://192.168.1.50:8080/ntfy").hostname,
    "192.168.1.50",
  )

  for (const bad of [
    "",
    "not a url",
    "ftp://example.com/hook",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://user:pass@example.com/hook",
    "https://example.com/hook\r\nX-Injected: 1",
    "http://169.254.169.254/latest/meta-data/",
    "http://0.0.0.0:8080/hook",
    "http://[fe80::1]/hook",
    "http://[fd00:ec2::254]/latest/meta-data/",
    "http://[::ffff:169.254.169.254]/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://sub.metadata.google.internal/computeMetadata/v1/",
  ]) {
    assert.throws(
      () => validateWebhookUrl(bad),
      `Expected URL to be rejected: ${bad}`,
    )
  }
})

test("isAllowedWebhookAddress blocks link-local, metadata, multicast, and IPv4-mapped metadata addresses", () => {
  for (const allowed of [
    "93.184.216.34",
    "127.0.0.1",
    "10.0.0.5",
    "192.168.1.10",
    "::1",
    "2606:2800:220:1:248:1893:25c8:1946",
  ]) {
    assert.equal(
      isAllowedWebhookAddress(allowed),
      true,
      `Expected address to be allowed: ${allowed}`,
    )
  }

  for (const blocked of [
    "0.0.0.0",
    "0.1.2.3",
    "169.254.169.254",
    "169.254.0.1",
    "224.0.0.1",
    "240.0.0.1",
    "::",
    "fe80::1",
    "fe80::1%eth0",
    "ff02::1",
    "fd00:ec2::254",
    "::ffff:169.254.169.254",
    "::ffff:0.0.0.0",
    "64:ff9b::169.254.169.254",
    "2002:a9fe:a9fe::1",
    "not-an-ip",
  ]) {
    assert.equal(
      isAllowedWebhookAddress(blocked),
      false,
      `Expected address to be blocked: ${blocked}`,
    )
  }
})
