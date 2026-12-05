import {
  RequestLimit,
  type AccessGroup,
  type AccessGroupInput,
  AccessOverride,
  type AccessPolicy,
  type AccessSource,
  type Capabilities,
  ManagedAccess,
  MANAGES_NOTHING,
  ParentalPolicy,
  type Permission,
  permissionsOf,
  type ProviderGroup,
  RequestMode,
  sortPermissions,
  type UserAccess,
  type UserRole,
} from "@matinee/contracts"
import {
  accessGroup,
  accessGroupLibrary,
  accessGroupMember,
  type AccessGroupRow,
  inviteGroup,
  library,
  oidcAccount,
  user,
} from "@matinee/db"
import { and, asc, count, desc, eq, inArray, ne, sql } from "drizzle-orm"

import { activeOidc } from "../auth/oidc-settings"
import { atIssuer, type Tx } from "../auth/users"
import { db } from "../db"
import { normalizeParental } from "./parental"
import { loadTmdbCertifications } from "./parental-tmdb"
import {
  type Access,
  EVERYTHING,
  mostGenerous,
  toAccess,
  withOverride,
} from "./policy"

/*
 * Access groups and who is in them. Every request for a library, a title,
 * or a file asks what its account may open, so the groups and memberships
 * are read once and kept, a few rows on any server. Everything that
 * changes them goes through this module and ends with `forgetGroups`.
 */

type Group = { row: AccessGroupRow; policy: AccessPolicy }
type Membership = { groupId: string; source: AccessSource }

type Snapshot = {
  groups: ReadonlyMap<string, Group>
  /** Null only if the row the migration made is gone. */
  everyone: Group | null
  /** By user id. An account in a group twice has both rows here. */
  members: ReadonlyMap<string, readonly Membership[]>
}

let snapshot: Promise<Snapshot> | null = null

function load(): Promise<Snapshot> {
  if (snapshot) return snapshot
  const loading = read()
  snapshot = loading
  loading.catch(() => {
    // The next request reads again.
    if (snapshot === loading) snapshot = null
  })
  return loading
}

/**
 * Read groups and memberships again on the next request. Call it once a
 * change to them has committed.
 */
export function forgetGroups(): void {
  snapshot = null
}

/**
 * A group's capabilities as its row stores them. A value an older or
 * newer version wrote that this one doesn't know counts for nothing.
 */
function capabilitiesOf(
  row: Pick<AccessGroupRow, "downloads" | "requests" | "apiTokens" | "manages">,
): Capabilities {
  return {
    downloads: row.downloads,
    requests: RequestMode.safeParse(row.requests).data ?? "off",
    apiTokens: row.apiTokens,
    manages: {
      ...MANAGES_NOTHING,
      ...ManagedAccess.partial().safeParse(row.manages).data,
    },
  }
}

/** With `tx`, the groups it reads are share-locked; see `readAccess`. */
async function read(tx?: Tx): Promise<Snapshot> {
  const from = tx ?? db
  // One after another: a transaction has one connection. The lock comes
  // with the read, so the groups read are exactly the groups locked, and
  // one made a moment later is neither.
  const rows = tx
    ? await tx.select().from(accessGroup).for("share")
    : await db.select().from(accessGroup)
  const libraries = await from.select().from(accessGroupLibrary)
  const memberships = await from.select().from(accessGroupMember)
  const groups = new Map<string, Group>()
  for (const row of rows) {
    groups.set(row.id, {
      row,
      policy: {
        libraries: {
          all: row.allLibraries,
          ids: row.allLibraries
            ? []
            : libraries
                .filter((entry) => entry.groupId === row.id)
                .map((entry) => entry.libraryId),
        },
        maxBitrate: row.maxBitrate,
        transcode: row.transcode,
        maxStreams: row.maxStreams,
        maxProfiles: row.maxProfiles,
        requestLimit: RequestLimit.parse(row.requestLimit),
        parental: normalizeParental(
          ParentalPolicy.nullable().safeParse(row.parental).data ?? null,
        ),
        ...capabilitiesOf(row),
      },
    })
  }
  const members = new Map<string, Membership[]>()
  for (const { userId, groupId, source } of memberships) {
    const list = members.get(userId) ?? []
    list.push({ groupId, source })
    members.set(userId, list)
  }
  return {
    groups,
    everyone: [...groups.values()].find((group) => group.row.everyone) ?? null,
    members,
  }
}

/** An account, as far as its access goes. */
type Account = {
  id: string
  role: UserRole
  accessOverride: AccessOverride | null
}

/** The override as stored, or none when it doesn't parse. */
export function overrideOf(account: {
  accessOverride: AccessOverride | null
}): AccessOverride {
  return AccessOverride.safeParse(account.accessOverride).data ?? {}
}

/** What the account's groups give it, before its override. */
function groupPolicy(
  account: Account,
  state: Snapshot,
  tmdb?: Awaited<ReturnType<typeof loadTmdbCertifications>>,
): AccessPolicy {
  if (account.role === "admin") return EVERYTHING
  const own = (state.members.get(account.id) ?? []).flatMap(
    (membership) => state.groups.get(membership.groupId) ?? [],
  )
  const groups = state.everyone ? [state.everyone, ...own] : own
  return mostGenerous(
    groups.map((group) => group.policy),
    tmdb,
  )
}

function policyOf(
  account: Account,
  state: Snapshot,
  tmdb?: Awaited<ReturnType<typeof loadTmdbCertifications>>,
): AccessPolicy {
  if (account.role === "admin") return EVERYTHING
  return withOverride(groupPolicy(account, state, tmdb), overrideOf(account))
}

function needsTmdbCerts(account: Account, state: Snapshot): boolean {
  if (account.role === "admin") return false
  if (overrideOf(account).parental?.maxContentRating) return true
  if (state.everyone?.policy.parental?.maxContentRating) return true
  for (const membership of state.members.get(account.id) ?? []) {
    if (state.groups.get(membership.groupId)?.policy.parental?.maxContentRating)
      return true
  }
  return false
}

/**
 * What the built-in group opens, every account's least before overrides.
 * Nothing when its row is gone. For what the server shows people who
 * aren't signed in, such as the login backdrop.
 */
export async function everyoneAccess(): Promise<Access> {
  const { everyone } = await load()
  const policy = everyone?.policy ?? mostGenerous([])
  const tmdb = policy.parental?.maxContentRating
    ? await loadTmdbCertifications()
    : undefined
  return toAccess(policy, false, tmdb)
}

/** What the account may open and how the server streams to it. */
export async function accessOf(account: Account): Promise<Access> {
  const state = await load()
  const tmdb = needsTmdbCerts(account, state)
    ? await loadTmdbCertifications()
    : undefined
  const policy = policyOf(account, state, tmdb)
  return toAccess(policy, account.role === "admin", tmdb)
}

/**
 * Groups and memberships as a transaction sees them, for a decision made
 * while it holds a lock. The kept copy may be a moment behind, and
 * reading it again there would take a second connection from the pool,
 * which the lock's own waiters may all be holding.
 *
 * It share-locks every group row as it reads it, so an edit or deletion of a group,
 * which locks its row for update, waits until the transaction ends and
 * can't change what a group grants under a decision made from it. Account
 * changes take the users lock before this one, and group edits never take
 * the users lock, so the two can't wait on each other.
 */
export type AccessState = Snapshot

export function readAccess(tx: Tx): Promise<AccessState> {
  return read(tx)
}

/** `accessOf`, from what `readAccess` read. */
export function accessIn(state: AccessState, account: Account): Access {
  return toAccess(policyOf(account, state), account.role === "admin")
}

/** `groupPermissions`, from what `readAccess` read. */
export function groupPermissionsIn(
  state: AccessState,
  ids: readonly string[],
): Permission[] {
  return sortPermissions(
    ids.flatMap((id) => {
      const group = state.groups.get(id)
      return group ? permissionsOf(group.policy) : []
    }),
  )
}

/** The groups an admin, or the account's invite, put it in. */
export function manualGroupIdsIn(state: AccessState, userId: string): string[] {
  return (state.members.get(userId) ?? [])
    .filter((membership) => membership.source === "manual")
    .map((membership) => membership.groupId)
}

/** The groups the OIDC provider put the account in. */
export function providerGroupIdsIn(
  state: AccessState,
  userId: string,
): string[] {
  return (state.members.get(userId) ?? [])
    .filter((membership) => membership.source === "provider")
    .map((membership) => membership.groupId)
}

/** Each account's access as the admin's user list shows it, by user id. */
export async function describeAccess(
  accounts: readonly (Account & { accessOverrideSource: AccessSource })[],
): Promise<Map<string, UserAccess>> {
  const state = await load()
  const tmdb = accounts.some((account) => needsTmdbCerts(account, state))
    ? await loadTmdbCertifications()
    : undefined
  const described = new Map<string, UserAccess>()
  for (const account of accounts) {
    const groups = (state.members.get(account.id) ?? [])
      .flatMap((membership) => {
        const group = state.groups.get(membership.groupId)
        return group
          ? [
              {
                id: group.row.id,
                name: group.row.name,
                source: membership.source,
              },
            ]
          : []
      })
      .sort((a, b) => a.name.localeCompare(b.name))
    described.set(account.id, {
      groups,
      override: overrideOf(account),
      overrideSource: account.accessOverrideSource,
      fromGroups: groupPolicy(account, state, tmdb),
      effective: policyOf(account, state, tmdb),
    })
  }
  return described
}

async function toGroups(
  groups: readonly Group[],
  state: Snapshot,
): Promise<AccessGroup[]> {
  const [everyone] = await db.select({ n: count() }).from(user)
  const members = new Map<string, Set<string>>()
  for (const [userId, memberships] of state.members) {
    for (const { groupId } of memberships) {
      const set = members.get(groupId) ?? new Set()
      set.add(userId)
      members.set(groupId, set)
    }
  }
  return groups.map(({ row, policy }) => ({
    id: row.id,
    name: row.name,
    everyone: row.everyone,
    providerGroups: row.providerGroups,
    policy,
    members: row.everyone
      ? (everyone?.n ?? 0)
      : (members.get(row.id)?.size ?? 0),
    createdAt: row.createdAt,
  }))
}

/** The built-in group first, then by name. */
export async function listGroups(): Promise<AccessGroup[]> {
  const state = await load()
  const groups = [...state.groups.values()].sort(
    (a, b) =>
      Number(b.row.everyone) - Number(a.row.everyone) ||
      a.row.name.localeCompare(b.row.name),
  )
  return toGroups(groups, state)
}

/** The group as the admin's list shows it, or null when it is gone. */
export async function groupById(id: string): Promise<AccessGroup | null> {
  const state = await load()
  const group = state.groups.get(id)
  if (!group) return null
  const [described] = await toGroups([group], state)
  return described ?? null
}

/**
 * Every permission the groups grant between them, for whoever would put
 * an account in them or take it out. Ids of groups that are gone count
 * for nothing.
 */
export async function groupPermissions(
  ids: readonly string[],
): Promise<Permission[]> {
  return groupPermissionsIn(await load(), ids)
}

/** Why a group can't be saved or removed, for the admin to act on. */
export class GroupError extends Error {}

const NAME_TAKEN = "Another group has that name."

async function nameTaken(tx: Tx, name: string, except?: string) {
  const [row] = await tx
    .select({ id: accessGroup.id })
    .from(accessGroup)
    .where(
      and(
        sql`lower(${accessGroup.name}) = lower(${name})`,
        except ? ne(accessGroup.id, except) : undefined,
      ),
    )
    .limit(1)
  return row !== undefined
}

/** The policy's columns, and its libraries in their table. */
async function writePolicy(tx: Tx, groupId: string, policy: AccessPolicy) {
  await tx
    .delete(accessGroupLibrary)
    .where(eq(accessGroupLibrary.groupId, groupId))
  if (policy.libraries.all || policy.libraries.ids.length === 0) return
  // A library deleted since the form loaded drops out.
  const existing = await tx
    .select({ id: library.id })
    .from(library)
    .where(inArray(library.id, policy.libraries.ids))
  if (existing.length === 0) return
  await tx
    .insert(accessGroupLibrary)
    .values(existing.map((row) => ({ groupId, libraryId: row.id })))
}

/**
 * Fill a group from the provider groups it follows, with the linked accounts
 * at the active OIDC issuer whose last claims had them in any of those groups,
 * so a new or updated mapping holds its members before they next sign in.
 * Without any, or while single sign-on is off, nobody the provider put there stays.
 */
async function followProviderGroups(
  tx: Tx,
  groupId: string,
  providerGroups: readonly string[],
) {
  await tx
    .delete(accessGroupMember)
    .where(
      and(
        eq(accessGroupMember.groupId, groupId),
        eq(accessGroupMember.source, "provider"),
      ),
    )
  const wanted = [
    ...new Set(
      providerGroups.map((name) => name.trim().toLowerCase()).filter(Boolean),
    ),
  ]
  if (wanted.length === 0) return
  const provider = await activeOidc()
  if (!provider) return
  const accounts = await tx
    .select({ userId: oidcAccount.userId })
    .from(oidcAccount)
    .where(
      and(
        atIssuer(provider.settings.issuerUrl),
        sql`exists (select 1 from unnest(${oidcAccount.groups}) as held(name) where lower(trim(held.name)) in (${sql.join(
          wanted.map((name) => sql`${name}`),
          sql`, `,
        )}))`,
      ),
    )
  if (accounts.length === 0) return
  await tx.insert(accessGroupMember).values(
    accounts.map(({ userId }) => ({
      groupId,
      userId,
      source: "provider" as const,
    })),
  )
}

function policyColumns(policy: AccessPolicy) {
  return {
    allLibraries: policy.libraries.all,
    maxBitrate: policy.maxBitrate,
    transcode: policy.transcode,
    maxStreams: policy.maxStreams,
    downloads: policy.downloads,
    requests: policy.requests,
    requestLimit: policy.requestLimit,
    apiTokens: policy.apiTokens,
    maxProfiles: policy.maxProfiles,
    parental: normalizeParental(policy.parental),
    manages: policy.manages,
  }
}

export async function createGroup(
  input: AccessGroupInput,
): Promise<AccessGroup> {
  const id = await db.transaction(async (tx) => {
    if (await nameTaken(tx, input.name)) throw new GroupError(NAME_TAKEN)
    const [row] = await tx
      .insert(accessGroup)
      .values({
        name: input.name,
        providerGroups: input.providerGroups,
        ...policyColumns(input.policy),
      })
      .returning({ id: accessGroup.id })
    if (!row) throw new Error("Could not create the group.")
    await writePolicy(tx, row.id, input.policy)
    await followProviderGroups(tx, row.id, input.providerGroups)
    return row.id
  })
  forgetGroups()
  const created = await groupById(id)
  if (!created) throw new Error("Could not load the group.")
  return created
}

/**
 * A group as its locked row holds it, for `allow` to refuse the change
 * about to be made: what it grants, and whose members the provider picks.
 */
export type GroupBefore = {
  everyone: boolean
  permissions: Permission[]
  providerGroups: string[]
}

function beforeOf(
  current: Pick<
    AccessGroupRow,
    | "everyone"
    | "providerGroups"
    | "downloads"
    | "requests"
    | "apiTokens"
    | "manages"
  >,
): GroupBefore {
  return {
    everyone: current.everyone,
    providerGroups: current.providerGroups,
    permissions: permissionsOf(capabilitiesOf(current)),
  }
}

/**
 * Save a group. The built-in one keeps its name and follows no provider
 * groups. `allow` sees the group as it is with its row locked and throws
 * to refuse, so it never judges a copy someone has changed since. Null
 * when the group is gone.
 */
export async function updateGroup(
  id: string,
  input: AccessGroupInput,
  allow?: (before: GroupBefore) => void,
): Promise<AccessGroup | null> {
  const found = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        everyone: accessGroup.everyone,
        providerGroups: accessGroup.providerGroups,
        downloads: accessGroup.downloads,
        requests: accessGroup.requests,
        apiTokens: accessGroup.apiTokens,
        manages: accessGroup.manages,
      })
      .from(accessGroup)
      .where(eq(accessGroup.id, id))
      .for("update")
    if (!current) return false
    allow?.(beforeOf(current))
    if (!current.everyone && (await nameTaken(tx, input.name, id))) {
      throw new GroupError(NAME_TAKEN)
    }
    // The built-in group keeps its name and follows no provider groups.
    const named = current.everyone
      ? null
      : { name: input.name, providerGroups: input.providerGroups }
    await tx
      .update(accessGroup)
      .set({ ...named, ...policyColumns(input.policy) })
      .where(eq(accessGroup.id, id))
    await writePolicy(tx, id, input.policy)
    if (!current.everyone) {
      await followProviderGroups(tx, id, input.providerGroups)
    }
    return true
  })
  forgetGroups()
  return found ? groupById(id) : null
}

/** False when the group is gone already. `allow` is as for `updateGroup`. */
export async function removeGroup(
  id: string,
  allow?: (before: GroupBefore) => void,
): Promise<boolean> {
  const found = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        everyone: accessGroup.everyone,
        providerGroups: accessGroup.providerGroups,
        downloads: accessGroup.downloads,
        requests: accessGroup.requests,
        apiTokens: accessGroup.apiTokens,
        manages: accessGroup.manages,
      })
      .from(accessGroup)
      .where(eq(accessGroup.id, id))
      .for("update")
    if (!current) return false
    if (current.everyone) {
      throw new GroupError(
        "Every account is in this group, so it can't be deleted. Take its libraries away instead.",
      )
    }
    allow?.(beforeOf(current))
    await tx.delete(accessGroup).where(eq(accessGroup.id, id))
    return true
  })
  forgetGroups()
  return found
}

/**
 * Put the account in exactly `groupIds` as far as `source` goes. Rows from
 * the other source stay. Ids of groups that are gone, and the built-in
 * group's, are skipped. The caller calls `forgetGroups` once its
 * transaction has committed.
 */
export async function setMemberships(
  tx: Tx,
  userId: string,
  source: AccessSource,
  groupIds: readonly string[],
): Promise<void> {
  await tx
    .delete(accessGroupMember)
    .where(
      and(
        eq(accessGroupMember.userId, userId),
        eq(accessGroupMember.source, source),
      ),
    )
  if (groupIds.length === 0) return
  const existing = await tx
    .select({ id: accessGroup.id })
    .from(accessGroup)
    .where(
      and(
        inArray(accessGroup.id, [...new Set(groupIds)]),
        eq(accessGroup.everyone, false),
      ),
    )
  if (existing.length === 0) return
  await tx
    .insert(accessGroupMember)
    .values(existing.map((row) => ({ groupId: row.id, userId, source })))
}

/**
 * Pure matching helper for which Matinee groups follow any of the provider's
 * claimed group `names`, ignoring case and surrounding whitespace.
 */
export function matchProviderGroups(
  groups: readonly {
    id: string
    everyone: boolean
    providerGroups: readonly string[]
  }[],
  names: readonly string[],
): string[] {
  const wanted = new Set(
    names.map((name) => name.trim().toLowerCase()).filter(Boolean),
  )
  if (wanted.size === 0) return []
  return groups
    .filter(
      (group) =>
        !group.everyone &&
        group.providerGroups.some((name) =>
          wanted.has(name.trim().toLowerCase()),
        ),
    )
    .map((group) => group.id)
}

/**
 * The groups that follow any of the provider's group `names`, for
 * `setMemberships` with the `provider` source. Names compare without
 * regard to case. From what `readAccess` read, so a remap of a group
 * waits for whoever writes the memberships.
 */
export function groupsFollowingIn(
  state: AccessState,
  names: readonly string[],
): string[] {
  return matchProviderGroups(
    [...state.groups.values()].map((group) => group.row),
    names,
  )
}

/** The groups an invite's account starts in. Read it before the invite is used up. */
export async function inviteGroupIds(
  tx: Tx | typeof db,
  inviteId: string,
): Promise<string[]> {
  const rows = await tx
    .select({ groupId: inviteGroup.groupId })
    .from(inviteGroup)
    .where(eq(inviteGroup.inviteId, inviteId))
  return rows.map((row) => row.groupId)
}

/**
 * The group names the active OIDC provider sent for linked accounts, most
 * accounts first. Scoped to the active issuer so stale links from a previous
 * provider don't pollute suggestions.
 */
export async function providerGroups(): Promise<ProviderGroup[]> {
  const provider = await activeOidc()
  if (!provider) return []
  const held = db
    .select({ name: sql<string>`unnest(${oidcAccount.groups})`.as("name") })
    .from(oidcAccount)
    .where(atIssuer(provider.settings.issuerUrl))
    .as("held")
  const accounts = count()
  return db
    .select({ name: held.name, accounts })
    .from(held)
    .groupBy(held.name)
    .orderBy(desc(accounts), asc(held.name))
}
