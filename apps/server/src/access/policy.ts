import {
  ACCESS_LEVELS,
  type AccessOverride,
  BASE_PERMISSIONS,
  DEVICE_PERMISSIONS,
  type AccessPolicy,
  grantsPermissions,
  heldPermissions,
  holdsPermission,
  type ManagedAccess,
  type ManagedArea,
  MANAGES_EVERYTHING,
  MANAGES_NOTHING,
  MAX_PROFILES_LIMIT,
  MIN_BITRATE_LIMIT,
  type ParentalPolicy,
  type Permission,
  permissionsOf,
  type ProfileLimits,
  REQUEST_MODES,
  type RequestMode,
  type SessionScope,
  sortPermissions,
} from "@matinee/contracts"

import {
  looserParental,
  normalizeParental,
  type ResolvedParental,
  resolveParental,
  stricterParental,
  type TmdbCertificationTable,
} from "./parental"

/*
 * How policies combine. An account gets the most generous of what its
 * groups allow, then what's set on the account itself. Nothing here reads
 * the database.
 */

/** What an admin has. Its permissions are `all`, see `toAccess`. */
export const EVERYTHING: AccessPolicy = {
  libraries: { all: true, ids: [] },
  maxBitrate: null,
  transcode: true,
  maxStreams: null,
  downloads: true,
  requests: "add",
  requestLimit: null,
  apiTokens: true,
  parental: null,
  maxProfiles: MAX_PROFILES_LIMIT,
  manages: MANAGES_EVERYTHING,
}

/**
 * What no group at all leaves: no library, so the limits never come up.
 * They hold the tightest values a policy can.
 */
const NOTHING: AccessPolicy = {
  libraries: { all: false, ids: [] },
  maxBitrate: MIN_BITRATE_LIMIT,
  transcode: false,
  maxStreams: 1,
  downloads: false,
  requests: "off",
  requestLimit: null,
  apiTokens: false,
  parental: null,
  maxProfiles: 0,
  manages: MANAGES_NOTHING,
}

/** The larger of two limits, where null is no limit. */
function looser(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : Math.max(a, b)
}

/** The later of two values in `order`, which lists them least first. */
function higher<Value extends string>(
  order: readonly string[],
  a: Value,
  b: Value,
): Value {
  return order.indexOf(a) >= order.indexOf(b) ? a : b
}

type Limits = Pick<AccessPolicy, "maxBitrate" | "transcode" | "maxStreams">

function looserLimits(a: Limits, b: Limits): Limits {
  return {
    maxBitrate: looser(a.maxBitrate, b.maxBitrate),
    transcode: a.transcode || b.transcode,
    maxStreams: looser(a.maxStreams, b.maxStreams),
  }
}

function opensSomething(policy: AccessPolicy): boolean {
  return policy.libraries.all || policy.libraries.ids.length > 0
}

/** The highest level of each area any of `policies` gives. */
function mostManaged(policies: readonly AccessPolicy[]): ManagedAccess {
  const highest = <Area extends ManagedArea>(area: Area) =>
    policies.reduce<ManagedAccess[Area]>(
      (best, policy) => higher(ACCESS_LEVELS, best, policy.manages[area]),
      "none",
    )
  return {
    requests: highest("requests"),
    connections: highest("connections"),
    libraries: highest("libraries"),
    metadata: highest("metadata"),
    users: highest("users"),
    server: highest("server"),
  }
}

/** Every area at `none` or `manage`, as `level` says. */
function eachArea(
  level: (area: ManagedArea) => "none" | "manage",
): ManagedAccess {
  return {
    requests: level("requests"),
    connections: level("connections"),
    libraries: level("libraries"),
    metadata: level("metadata"),
    users: level("users"),
    server: level("server"),
  }
}

/**
 * The most generous of `policies`: every library any of them opens, the
 * highest of their limits, and the highest level of every capability any
 * of them gives.
 *
 * A group that opens no library has no say in the streaming limits while
 * another one opens something. Otherwise the built-in group, once its
 * libraries are taken away to make access opt-in, would still lift every
 * limit the other groups set, since it starts with none. The other
 * capabilities add up across every group, whether it opens a library or
 * not, so a group can grant asking for titles, or a part of running the
 * server, and nothing else.
 */
export function mostGenerous(
  policies: readonly AccessPolicy[],
  tmdb?: TmdbCertificationTable | null,
): AccessPolicy {
  if (policies.length === 0) return NOTHING
  const all = policies.some((policy) => policy.libraries.all)
  const opening = policies.filter(opensSomething)
  const scoped = opening.length > 0 ? opening : policies
  const limits = scoped
    .map((policy): Limits => ({
      maxBitrate: policy.maxBitrate,
      transcode: policy.transcode,
      maxStreams: policy.maxStreams,
    }))
    .reduce(looserLimits)
  // Parental controls scope to library-opening groups like streaming limits so
  // an opt-in built-in Everyone group without libraries doesn't lift a kid
  // group's content restrictions.
  const parental = scoped
    .map((policy): ParentalPolicy | null => normalizeParental(policy.parental))
    .reduce((a, b) => looserParental(a, b, tmdb))
  return {
    libraries: {
      all,
      ids: all
        ? []
        : [...new Set(policies.flatMap((policy) => policy.libraries.ids))],
    },
    ...limits,
    downloads: policies.some((policy) => policy.downloads),
    requests: policies.reduce<RequestMode>(
      (best, policy) => higher(REQUEST_MODES, best, policy.requests),
      "off",
    ),
    requestLimit: requestQuota(policies),
    apiTokens: policies.some((policy) => policy.apiTokens),
    parental,
    maxProfiles: Math.max(...policies.map((policy) => policy.maxProfiles)),
    manages: mostManaged(policies),
  }
}

/**
 * The loosest quota of the policies that let the account ask at all.
 * Compares title rates; equal rates prefer the shorter rolling window.
 */
function requestQuota(
  policies: readonly AccessPolicy[],
): AccessPolicy["requestLimit"] {
  const granting = policies.filter((p) => p.requests !== "off")
  if (granting.some((p) => p.requestLimit === null)) return null
  return granting.reduce<AccessPolicy["requestLimit"]>((best, p) => {
    const next = p.requestLimit
    if (!next) return best
    if (
      !best ||
      next.titles / next.days > best.titles / best.days ||
      (next.titles / next.days === best.titles / best.days &&
        next.days < best.days)
    )
      return next
    return best
  }, null)
}

/** `policy` with the fields `override` sets. */
export function withOverride(
  policy: AccessPolicy,
  override: AccessOverride,
): AccessPolicy {
  return {
    libraries: override.libraries ?? policy.libraries,
    maxBitrate:
      override.maxBitrate === undefined
        ? policy.maxBitrate
        : override.maxBitrate,
    transcode: override.transcode ?? policy.transcode,
    maxStreams:
      override.maxStreams === undefined
        ? policy.maxStreams
        : override.maxStreams,
    downloads: override.downloads ?? policy.downloads,
    requests: override.requests ?? policy.requests,
    requestLimit:
      override.requestLimit === undefined
        ? policy.requestLimit
        : override.requestLimit,
    apiTokens: override.apiTokens ?? policy.apiTokens,
    parental:
      override.parental === undefined
        ? normalizeParental(policy.parental)
        : normalizeParental(override.parental),
    maxProfiles: override.maxProfiles ?? policy.maxProfiles,
    manages: { ...policy.manages, ...override.manages },
  }
}

/**
 * The permissions an override decides, whatever the groups say: those
 * its set capabilities grant, and those they hold back. Whoever changes
 * an override needs every permission that moves between the two, see
 * `requireOwn`.
 */
export function overridePermissions(override: AccessOverride) {
  // What the capabilities the override sets grant, the others granting nothing.
  const allow = permissionsOf({
    downloads: override.downloads ?? false,
    requests: override.requests ?? "off",
    apiTokens: override.apiTokens ?? false,
    manages: { ...MANAGES_NOTHING, ...override.manages },
  })
  // Each capability the override sets, at its most.
  const reach = permissionsOf({
    downloads: override.downloads !== undefined,
    requests: override.requests === undefined ? "off" : "add",
    apiTokens: override.apiTokens !== undefined,
    manages: eachArea((area) =>
      override.manages?.[area] === undefined ? "none" : "manage",
    ),
  })
  return {
    allow,
    deny: reach.filter((permission) => !allow.includes(permission)),
  }
}

/**
 * A policy as request code asks it. `libraries` is null for every
 * library, so a check for one is a set lookup or nothing at all.
 */
export type Access = {
  libraries: ReadonlySet<string> | null
  maxBitrate: number | null
  transcode: boolean
  requestLimit: AccessPolicy["requestLimit"]
  maxStreams: number | null
  /** Resolved parental controls; always null for admins (`all`). */
  parental: ResolvedParental | null
  /**
   * What the account was granted beyond what every account may; `all`
   * for an admin. Ask `can` in viewer.ts, which also holds an API token
   * to its own permissions.
   */
  permissions: readonly Permission[]
  /**
   * Permissions held back although every account has them, as a viewing
   * profile kept out of watch parties is.
   */
  withheld: readonly Permission[]
  /** Viewing profiles the account may add besides its primary one. */
  maxProfiles: number
}

/** `policy` for request code. An admin's permissions are `all` and parental controls never restrict them. */
export function toAccess(
  policy: AccessPolicy,
  admin = false,
  tmdb?: TmdbCertificationTable | null,
): Access {
  return {
    permissions: admin ? ["all"] : permissionsOf(policy),
    requestLimit: policy.requestLimit,
    libraries: policy.libraries.all ? null : new Set(policy.libraries.ids),
    maxBitrate: policy.maxBitrate,
    transcode: policy.transcode,
    maxStreams: policy.maxStreams,
    parental: admin ? null : resolveParental(policy.parental, tmdb),
    withheld: [],
    maxProfiles: admin ? MAX_PROFILES_LIMIT : policy.maxProfiles,
  }
}

/** The smaller of two limits, where null is no limit. */
function tighter(a: number | null, b: number | null): number | null {
  if (a === null) return b
  if (b === null) return a
  return Math.min(a, b)
}

/** The earlier of two values in `order`, which lists them least first. */
function lower<Value extends string>(
  order: readonly string[],
  a: Value,
  b: Value,
): Value {
  return order.indexOf(a) <= order.indexOf(b) ? a : b
}

/** What a profile kept out of watch parties loses. */
const PARTY_PERMISSIONS: readonly Permission[] = [
  "party.create",
  "party.read",
  "party.update",
]

/**
 * What every account holds that only its primary profile uses: looking
 * after the account, its sign-ins, sessions, and API tokens. A profile
 * other than the primary one watches, as a device session does.
 */
export const ACCOUNT_ONLY_PERMISSIONS: readonly Permission[] =
  BASE_PERMISSIONS.filter(
    (permission) => !DEVICE_PERMISSIONS.includes(permission),
  )

/** The libraries both open, where null opens every library. */
function sharedLibraries(
  account: ReadonlySet<string> | null,
  limit: ProfileLimits["libraries"],
): ReadonlySet<string> | null {
  if (!limit || limit.all) return account
  if (account === null) return new Set(limit.ids)
  return new Set(limit.ids.filter((id) => account.has(id)))
}

/**
 * What a viewing profile may do: its account's access, narrowed by the
 * profile's limits. The primary profile is the account and keeps it all.
 * Any other profile only ever narrows it: never an admin, so parental
 * controls hold for the profile of an admin too, never managing the
 * server, the account, or API tokens, nor adding profiles, and each limit
 * the stricter of the account's and its own.
 */
export function clampAccess(
  account: Access,
  limits: ProfileLimits | null,
  isPrimary: boolean,
  tmdb?: TmdbCertificationTable | null,
): Access {
  if (isPrimary) return account
  const own = limits ?? {}
  const holds = (permission: Permission) =>
    holdsPermission(account.permissions, permission)
  const accountRequests: RequestMode = holds("request.autoApprove")
    ? "add"
    : holds("request.create")
      ? "ask"
      : "off"
  const requests = own.requests
    ? lower(REQUEST_MODES, accountRequests, own.requests)
    : accountRequests
  const parental = stricterParental(
    account.parental?.policy ?? null,
    own.parental ?? null,
    tmdb,
  )
  return {
    permissions: permissionsOf({
      downloads: holds("media.download") && own.downloads !== false,
      requests,
      apiTokens: false,
      manages: MANAGES_NOTHING,
    }),
    withheld: [
      ...new Set([
        ...account.withheld,
        ...ACCOUNT_ONLY_PERMISSIONS,
        ...(own.parties === false ? PARTY_PERMISSIONS : []),
      ]),
    ],
    requestLimit: account.requestLimit,
    libraries: sharedLibraries(account.libraries, own.libraries),
    maxBitrate:
      own.maxBitrate === undefined
        ? account.maxBitrate
        : tighter(account.maxBitrate, own.maxBitrate),
    transcode: account.transcode && own.transcode !== false,
    maxStreams:
      own.maxStreams === undefined
        ? account.maxStreams
        : tighter(account.maxStreams, own.maxStreams),
    parental: resolveParental(
      parental.policy,
      tmdb,
      parental.matchesNothing || (account.parental?.matchesNothing ?? false),
    ),
    maxProfiles: 0,
  }
}

/**
 * What a request's credential lets it do of what its account may: a
 * full session everything, a device session `DEVICE_PERMISSIONS`, which
 * it carries as `permissions`, and an API token what it was given.
 */
export type CredentialScope =
  | { kind: "session"; permissions?: readonly Permission[] }
  | { kind: "apiToken"; permissions: readonly Permission[] }

/**
 * Whether `access`, authenticating via `credential`, may exercise
 * `permission`. A credential can only narrow what the access holds,
 * never expand it.
 */
export function allowsPermission(
  access: Pick<Access, "permissions" | "withheld">,
  credential: CredentialScope,
  permission: Permission,
): boolean {
  if (!holdsPermission(access.permissions, permission)) return false
  if (access.withheld.includes(permission)) return false
  return (
    credential.permissions === undefined ||
    grantsPermissions(credential.permissions, [permission])
  )
}

/**
 * Whether the request acts for the whole account: a full session as its
 * primary profile, or an API token with `all`. Only such a request adds a
 * way to sign in, approves a device, or manages profiles.
 */
export function actsForWholeAccount(viewer: {
  credential:
    | { kind: "session"; scope: SessionScope }
    | { kind: "apiToken"; permissions: readonly Permission[] }
  profile: { isPrimary: boolean }
}): boolean {
  const { credential } = viewer
  if (credential.kind === "apiToken") {
    return credential.permissions.includes("all")
  }
  return credential.scope === "full" && viewer.profile.isPrimary
}

/**
 * Everything the request may do, as `User.permissions` names it: what
 * its profile holds, less what it holds back, and for a device session
 * only what such a session may.
 */
export function heldBy(
  access: Pick<Access, "permissions" | "withheld">,
  credential: CredentialScope,
): Permission[] {
  const held = heldPermissions(access.permissions).filter(
    (permission) => !access.withheld.includes(permission),
  )
  if (credential.kind !== "session" || !credential.permissions) return held
  const scoped = credential.permissions
  if (held.includes("all")) return sortPermissions(scoped)
  return held.filter((permission) => grantsPermissions(scoped, [permission]))
}
