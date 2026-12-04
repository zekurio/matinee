import {
  RequestLimit,
  AccessOverride,
  BitrateLimit,
  ProfileLimit,
  RequestMode,
  StreamLimit,
  type OidcSettings,
  UserRole,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { library } from "@matinee/db"
import * as client from "openid-client"

import { db } from "../db"
import { log } from "../log"
import { PictureUrl } from "./avatars"
import type { OidcIdentity } from "./oidc-accounts"

type Claims = Readonly<Record<string, client.JsonValue | undefined>>
const ClaimString = t.string().trim().min(1)
const ClaimList = t.array(t.unknown())
const ClaimObject = t.record(t.string(), t.unknown())
const RoleName = t.string().transform((value) => value.trim().toLowerCase())

/*
 * The policy claim sets an account's override. It holds the viewing
 * capabilities; running the server stays with groups and admins.
 */
const PolicyClaim = t
  .object({
    libraries: t
      .union([t.literal("all"), t.array(t.string()).max(500)])
      .optional(),
    maxBitrate: BitrateLimit.optional(),
    transcode: t.boolean().optional(),
    downloads: t.boolean().optional(),
    requests: RequestMode.optional(),
    requestLimit: RequestLimit.optional(),
    maxStreams: StreamLimit.optional(),
    maxProfiles: ProfileLimit.optional(),
  })
  .strict()

/** An exact claim name wins over a dotted path through nested claims. */
export function claimValue(claims: Claims, key: string) {
  if (!key) return undefined
  if (Object.hasOwn(claims, key)) return claims[key]
  let value: unknown = claims
  for (const part of key.split(".")) {
    const object = ClaimObject.safeParse(value)
    if (!object.success || !Object.hasOwn(object.data, part)) return undefined
    value = object.data[part]
  }
  return value
}

export function claimString(claims: Claims, key: string): string | undefined {
  if (!key) return undefined
  return ClaimString.safeParse(claimValue(claims, key)).data
}

/** Admin wins when the provider names more than one role. */
export function claimRole(claims: Claims, key: string): UserRole | undefined {
  if (!key) return undefined
  const value = claimValue(claims, key)
  const roles = (ClaimList.safeParse(value).data ?? [value])
    .map((entry) => UserRole.safeParse(RoleName.safeParse(entry).data).data)
    .filter((role) => role !== undefined)
  return roles.includes("admin") ? "admin" : roles[0]
}

/** Case-insensitive, trimmed check for whether any claimed group matches a configured list. */
export function matchesAnyGroup(
  claimed: readonly string[],
  wanted: readonly string[],
): boolean {
  if (claimed.length === 0 || wanted.length === 0) return false
  const allowed = new Set(wanted.map((name) => name.trim().toLowerCase()))
  return claimed.some((name) => allowed.has(name.trim().toLowerCase()))
}

/**
 * Resolve the account's role from both `roleClaim` and `adminGroups`.
 * - An explicit `admin` role claim or membership in `adminGroups` yields `admin`.
 * - When `adminGroups` is configured and `groups` was verified (`groups !== undefined`),
 *   absence from `adminGroups` (without an explicit `admin` role claim) resolves to `user`.
 * - When `groups` is `undefined` (missing groups claim or failed UserInfo), fall back to
 *   `roleClaim` alone so transient failures do not demote admins.
 */
export function resolveOidcRole(
  claims: Claims,
  settings: Pick<OidcSettings, "roleClaim" | "adminGroups">,
  groups: readonly string[] | undefined,
): UserRole | undefined {
  const explicit = claimRole(claims, settings.roleClaim)
  if (settings.adminGroups.length === 0 || groups === undefined) {
    return explicit
  }
  if (explicit === "admin" || matchesAnyGroup(groups, settings.adminGroups)) {
    return "admin"
  }
  return "user"
}

/**
 * Result of checking an identity against `allowedGroups`.
 * - `"allowed"`: allowlist is empty, account is admin (via role or `adminGroups`),
 *   or its groups intersect `allowedGroups`.
 * - `"denied"`: groups were verified and none matched `allowedGroups` or `adminGroups`.
 * - `"unknown"`: groups couldn't be verified (missing groups claim or failed UserInfo).
 */
export type AllowedGroupsResult = "allowed" | "denied" | "unknown"

export const NOT_IN_ALLOWED_GROUPS =
  "Your account isn't in a group allowed to sign in to Matinee. Ask an admin for access."
export const GROUPS_UNVERIFIED =
  "Couldn't verify your group membership with the sign-in provider. Try again, or ask an admin to check the groups claim."

export function checkAllowedGroups(
  identity: Pick<OidcIdentity, "groups" | "role">,
  settings: Pick<OidcSettings, "allowedGroups" | "adminGroups">,
): AllowedGroupsResult {
  if (settings.allowedGroups.length === 0) return "allowed"
  if (identity.role === "admin") return "allowed"
  if (identity.groups === undefined) return "unknown"
  if (matchesAnyGroup(identity.groups, settings.adminGroups)) return "allowed"
  return matchesAnyGroup(identity.groups, settings.allowedGroups)
    ? "allowed"
    : "denied"
}

/** Missing claims after a failed userinfo read must not revoke access. */
export function claimGroups(
  claims: Claims,
  key: string,
  userInfoFailed: boolean,
): string[] | undefined {
  if (!key) return undefined
  const value = claimValue(claims, key)
  if (value === undefined && userInfoFailed) return undefined
  return [
    ...new Set(
      (ClaimList.safeParse(value).data ?? [value]).flatMap(
        (entry) => ClaimString.safeParse(entry).data ?? [],
      ),
    ),
  ]
}

/** Resolve the provider's library names once the rest of the policy validates. */
export async function claimAccess(
  claims: Claims,
  key: string,
  userInfoFailed: boolean,
): Promise<AccessOverride | null | undefined> {
  if (!key) return undefined
  let value = claimValue(claims, key)
  if (value === undefined) return userInfoFailed ? undefined : null
  const text = t.string().safeParse(value)
  if (text.success) {
    try {
      value = JSON.parse(text.data)
    } catch (cause) {
      log.warn(`Ignoring the OIDC ${key} claim: it isn't valid JSON`, cause)
      return undefined
    }
  }
  const parsed = PolicyClaim.safeParse(value)
  if (!parsed.success) {
    log.warn(
      `Ignoring the OIDC ${key} claim: the access policy is invalid`,
      parsed.error,
    )
    return undefined
  }
  const { libraries, ...limits } = parsed.data
  if (libraries === undefined) return AccessOverride.parse(limits)
  if (libraries === "all")
    return AccessOverride.parse({
      ...limits,
      libraries: { all: true, ids: [] },
    })
  const rows = await db
    .select({ id: library.id, name: library.name })
    .from(library)
  const ids = new Set<string>()
  for (const name of libraries) {
    const found =
      rows.find((row) => row.id.toLowerCase() === name.trim().toLowerCase()) ??
      rows.find((row) => row.name.toLowerCase() === name.trim().toLowerCase())
    if (found) ids.add(found.id)
    else log.warn(`The OIDC ${key} claim names an unknown library: ${name}`)
  }
  return AccessOverride.parse({
    ...limits,
    libraries: { all: false, ids: [...ids] },
  })
}

/** Build the same identity for an interactive sign-in and a token refresh. */
export async function readOidcIdentity(
  config: client.Configuration,
  settings: OidcSettings,
  tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers,
  idClaims: Claims & { iss: string; sub: string },
  requireUsername = true,
): Promise<{ identity: OidcIdentity; claims: Claims }> {
  const usernameClaim = settings.usernameClaim || "preferred_username"
  const hasUsername = claimString(idClaims, usernameClaim) !== undefined
  const nameClaim = settings.nameClaim || "name"
  let userInfo: client.UserInfoResponse | null = null
  let userInfoFailed = false
  if (
    !hasUsername ||
    !claimString(idClaims, nameClaim) ||
    !claimString(idClaims, "picture") ||
    claimRole(idClaims, settings.roleClaim) === undefined ||
    (settings.groupsClaim &&
      claimValue(idClaims, settings.groupsClaim) === undefined) ||
    (settings.policyClaim &&
      claimValue(idClaims, settings.policyClaim) === undefined)
  ) {
    // A refresh may carry no ID token. Without userinfo, missing claims say nothing.
    userInfoFailed = true
    if (tokens.access_token) {
      try {
        userInfo = await client.fetchUserInfo(
          config,
          tokens.access_token,
          idClaims.sub,
        )
        userInfoFailed = false
      } catch (cause) {
        if (requireUsername && !hasUsername) throw cause
        log.warn("Couldn't read the OIDC userinfo", cause)
      }
    }
  }
  const claims = { ...userInfo, ...idClaims }
  const picture = PictureUrl.safeParse(claims.picture).data
  const groups = claimGroups(claims, settings.groupsClaim, userInfoFailed)
  return {
    claims,
    identity: {
      issuer: idClaims.iss,
      subject: idClaims.sub,
      label:
        claimString(claims, usernameClaim) ??
        claimString(claims, "preferred_username") ??
        null,
      name:
        claimString(claims, nameClaim) ?? claimString(claims, "name") ?? null,
      picture: picture ?? (userInfoFailed ? undefined : null),
      role: resolveOidcRole(claims, settings, groups),
      groups,
      access: await claimAccess(claims, settings.policyClaim, userInfoFailed),
      refreshToken: tokens.refresh_token,
    },
  }
}
