import type {
  OidcClaimsPayload,
  OidcInspectInput,
  OidcInspectResult,
  OidcSettings,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { ORPCError } from "@orpc/server"
import type * as client from "openid-client"

import { listGroups, matchProviderGroups } from "../access/groups"
import {
  checkAllowedGroups,
  claimAccess,
  claimGroups,
  claimString,
  GROUPS_UNVERIFIED,
  NOT_IN_ALLOWED_GROUPS,
  resolveOidcRole,
} from "./oidc-claims"
import { oidcState, previewOidc } from "./oidc-settings"

/*
 * In-memory cache of the most recent sanitized OIDC sign-in claims per user
 * (30-minute TTL, stripped of tokens and secrets) plus a dry-run evaluator
 * that lets admins verify claim mappings against saved or draft settings.
 */

const RECENT_CLAIMS_TTL_MS = 30 * 60_000
const RECENT_CLAIMS_MAX = 200
const MAX_STRING_LENGTH = 2048

const SENSITIVE_KEYS = new Set([
  "access_token",
  "refresh_token",
  "id_token",
  "token",
  "secret",
  "client_secret",
  "password",
  "at_hash",
  "c_hash",
  "s_hash",
  "code",
  "code_verifier",
  "nonce",
  "session_state",
  "sid",
])

type StoredClaims = {
  claims: Record<string, client.JsonValue>
  capturedAt: Date
  expiresAt: number
}

const recentClaims = new Map<string, StoredClaims>()

const ClaimLeaf = t.union([t.string(), t.number(), t.boolean()]).nullable()
const ClaimDepth1 = t.union([
  ClaimLeaf,
  t.array(ClaimLeaf),
  t.record(t.string(), ClaimLeaf),
])
const ClaimDepth2 = t.union([
  ClaimLeaf,
  t.array(ClaimDepth1),
  t.record(t.string(), ClaimDepth1),
])
const ClaimDepth3 = t.union([
  ClaimLeaf,
  t.array(ClaimDepth2),
  t.record(t.string(), ClaimDepth2),
])
const ClaimDepth4 = t.union([
  ClaimLeaf,
  t.array(ClaimDepth3),
  t.record(t.string(), ClaimDepth3),
])
const SafeClaims = t.record(t.string(), ClaimDepth4)
const ClaimText = t.string()
const ClaimItems = t.array(ClaimDepth4.optional())
const ClaimEntries = t.record(t.string(), ClaimDepth4.optional())

function isSensitiveKey(key: string): boolean {
  const lower = key.trim().toLowerCase()
  return (
    SENSITIVE_KEYS.has(lower) ||
    lower.endsWith("_token") ||
    lower.includes("secret") ||
    lower.includes("password")
  )
}

function sanitizeJsonValue(
  value: client.JsonValue | undefined,
  depth = 0,
): client.JsonValue | undefined {
  if (value === undefined || depth > 5) return undefined
  const text = ClaimText.safeParse(value)
  if (text.success) {
    return text.data.length > MAX_STRING_LENGTH
      ? `${text.data.slice(0, MAX_STRING_LENGTH)}…`
      : text.data
  }
  const leaf = ClaimLeaf.safeParse(value)
  if (leaf.success) return leaf.data
  if (Array.isArray(value)) {
    const out: client.JsonValue[] = []
    for (const item of value.slice(0, 200)) {
      const clean = sanitizeJsonValue(item, depth + 1)
      if (clean !== undefined) out.push(clean)
    }
    return out
  }
  const entries = ClaimEntries.safeParse(value)
  if (entries.success) {
    const out: Record<string, client.JsonValue> = {}
    for (const [key, entry] of Object.entries(entries.data)) {
      if (isSensitiveKey(key)) continue
      const clean = sanitizeJsonValue(entry, depth + 1)
      if (clean !== undefined) out[key] = clean
    }
    return out
  }
  const items = ClaimItems.safeParse(value)
  if (items.success) {
    const out: client.JsonValue[] = []
    for (const item of items.data.slice(0, 200)) {
      const clean = sanitizeJsonValue(item, depth + 1)
      if (clean !== undefined) out.push(clean)
    }
    return out
  }
  return undefined
}

/** Remove tokens, hashes, secrets, and undefined entries from an OIDC claims payload. */
export function sanitizeOidcClaims(
  claims: Readonly<Record<string, client.JsonValue | undefined>>,
) {
  const clean: Record<string, client.JsonValue> = {}
  for (const [key, value] of Object.entries(claims)) {
    if (isSensitiveKey(key)) continue
    const sanitized = sanitizeJsonValue(value)
    if (sanitized !== undefined) clean[key] = sanitized
  }
  return clean
}

function pruneRecent(now: number): void {
  for (const [userId, entry] of recentClaims) {
    if (entry.expiresAt <= now) recentClaims.delete(userId)
  }
  while (recentClaims.size > RECENT_CLAIMS_MAX) {
    const oldest = recentClaims.keys().next().value
    if (!oldest) break
    recentClaims.delete(oldest)
  }
}

/** Remember a user's sanitized OIDC claims for 30 minutes for admin inspection. */
export function recordRecentOidcClaims(
  userId: string,
  claims: Readonly<Record<string, client.JsonValue | undefined>>,
): void {
  const now = Date.now()
  pruneRecent(now)
  recentClaims.delete(userId)
  recentClaims.set(userId, {
    claims: sanitizeOidcClaims(claims),
    capturedAt: new Date(now),
    expiresAt: now + RECENT_CLAIMS_TTL_MS,
  })
}

export function getRecentOidcClaims(userId: string): {
  claims: Record<string, client.JsonValue>
  capturedAt: Date
} | null {
  const entry = recentClaims.get(userId)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    recentClaims.delete(userId)
    return null
  }
  return { claims: entry.claims, capturedAt: entry.capturedAt }
}

function parseProvidedClaims(
  raw: OidcClaimsPayload,
): Record<string, client.JsonValue> {
  const parsed = SafeClaims.safeParse(raw)
  if (!parsed.success) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Claims must be a JSON object with valid JSON values.",
    })
  }
  return sanitizeOidcClaims(parsed.data)
}

async function resolveSettings(
  overrides: OidcInspectInput["settings"],
): Promise<OidcSettings> {
  const current = (await oidcState()).settings
  if (!overrides) return current
  const merged = await previewOidc({ ...current, ...overrides })
  return merged.settings
}

/**
 * Evaluate raw or recently captured OIDC claims against saved or draft OIDC
 * settings without modifying any account or saving settings.
 */
export async function inspectOidcClaims(
  userId: string,
  input: OidcInspectInput,
): Promise<OidcInspectResult> {
  let claims: Record<string, client.JsonValue> | null = null
  let source: OidcInspectResult["source"] = "none"
  let capturedAt: Date | null = null

  if (input.claims !== undefined) {
    claims = parseProvidedClaims(input.claims)
    source = "provided"
  } else {
    const recent = getRecentOidcClaims(userId)
    if (recent) {
      claims = recent.claims
      source = "recent"
      capturedAt = recent.capturedAt
    }
  }

  if (!claims) {
    return { source: "none", capturedAt: null, claims: null, resolved: null }
  }

  const settings = await resolveSettings(input.settings)
  const usernameClaim = settings.usernameClaim || "preferred_username"
  const nameClaim = settings.nameClaim || "name"
  const username =
    claimString(claims, usernameClaim) ??
    claimString(claims, "preferred_username") ??
    null
  const displayName =
    claimString(claims, nameClaim) ?? claimString(claims, "name") ?? null
  const groups = claimGroups(claims, settings.groupsClaim, false) ?? null
  const role = resolveOidcRole(claims, settings, groups ?? undefined) ?? null
  const allowedCheck = checkAllowedGroups(
    { groups: groups ?? undefined, role: role ?? undefined },
    settings,
  )
  const allowed = allowedCheck === "allowed"
  const refusedReason =
    allowedCheck === "denied"
      ? NOT_IN_ALLOWED_GROUPS
      : allowedCheck === "unknown"
        ? GROUPS_UNVERIFIED
        : null

  const allGroups = groups && groups.length > 0 ? await listGroups() : []
  const matchedIds =
    groups && groups.length > 0
      ? new Set(matchProviderGroups(allGroups, groups))
      : new Set<string>()
  const matchedAccessGroups = allGroups
    .filter((group) => matchedIds.has(group.id))
    .map((group) => ({ id: group.id, name: group.name }))

  const policyOverride =
    (await claimAccess(claims, settings.policyClaim, false)) ?? null

  return {
    source,
    capturedAt,
    claims,
    resolved: {
      username,
      displayName,
      role,
      groups,
      allowed,
      refusedReason,
      matchedAccessGroups,
      policyOverride,
    },
  }
}
