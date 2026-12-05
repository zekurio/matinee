import {
  PlaybackPreferences,
  SubtitleSelectionMode,
  type ViewerProfile,
} from "@matinee/contracts"
import { type SchemaBoundaryInput, t } from "@matinee/contracts/schema"
import {
  profile,
  type ProfileRow,
  sessionProfileUnlock,
  type UserRow,
} from "@matinee/db"
import { and, asc, desc, eq, gt } from "drizzle-orm"

import { db } from "../db"
import { avatarUrl } from "./avatar-url"
import {
  afterPinAttempt,
  isProfileId,
  limitsOf,
  PIN_LOCK_MAX_MS,
  PIN_LOCK_MS,
  PIN_MAX_FAILURES,
  pinWait,
  PROFILE_UNLOCK_TTL_MS,
} from "./profile-rules"
import type { Tx } from "./users"

export {
  afterPinAttempt,
  isProfileId,
  limitsOf,
  PIN_LOCK_MAX_MS,
  PIN_LOCK_MS,
  PIN_MAX_FAILURES,
  pinWait,
  PROFILE_UNLOCK_TTL_MS,
}

/*
 * Viewing profiles: who on an account is watching. The primary profile is
 * made with the account and follows its name and picture; the others are
 * the account owner's to add, up to `maxProfiles`. A profile with a PIN
 * opens on a session only once the PIN was entered there, or the session
 * signed in as it, and stays open for `PROFILE_UNLOCK_TTL_MS`.
 */

type Db = Tx | typeof db

const LEGACY_SUBTITLE_MODES = new Map<string, SubtitleSelectionMode>([
  ["foreign", "smart"],
  ["forced", "onlyForced"],
  ["off", "none"],
])

const StoredPlaybackPreferences = PlaybackPreferences.extend({
  subtitleMode: t.string(),
  subtitleSelectionMode: SubtitleSelectionMode.optional(),
})

export function parseStoredPlayback(raw: SchemaBoundaryInput) {
  const direct = PlaybackPreferences.safeParse(raw)
  if (direct.success) return direct.data
  const legacy = StoredPlaybackPreferences.safeParse(raw)
  if (!legacy.success) return null
  const mode =
    legacy.data.subtitleSelectionMode ??
    LEGACY_SUBTITLE_MODES.get(legacy.data.subtitleMode) ??
    SubtitleSelectionMode.safeParse(legacy.data.subtitleMode).data ??
    "default"
  return {
    audioLanguage: legacy.data.audioLanguage,
    subtitleMode: mode,
    subtitleLanguage: legacy.data.subtitleLanguage,
    rememberSubtitles: legacy.data.rememberSubtitles,
    rememberAudio: legacy.data.rememberAudio,
    skipBackSeconds: legacy.data.skipBackSeconds,
    skipForwardSeconds: legacy.data.skipForwardSeconds,
  }
}

export function toViewerProfile(
  row: ProfileRow,
  unlocked: boolean,
): ViewerProfile {
  return {
    id: row.id,
    name: row.name,
    isPrimary: row.isPrimary,
    avatarUrl: avatarUrl(row),
    avatarSource: row.avatarSource,
    hasPin: row.pinHash !== null,
    unlocked,
    playback: parseStoredPlayback(row.playbackPreferences),
    library: { showSpecials: row.showSpecials },
    limits: row.isPrimary ? null : limitsOf(row),
    createdAt: row.createdAt,
  }
}

/** The account's display name from its primary profile, or null when it matches the username. */
export function displayNameOf(
  profileName: string,
  username: string,
): string | null {
  return profileName === username ? null : profileName
}

/** The name a primary profile shows: the given display name, or the account's username. */
function accountName(username: string, displayName?: string | null): string {
  return displayName?.trim() || username
}

/** Make the account's primary profile, with the account. */
export async function insertPrimaryProfile(
  tx: Tx,
  account: UserRow,
  displayName?: string | null,
): Promise<ProfileRow> {
  const [row] = await tx
    .insert(profile)
    .values({
      userId: account.id,
      isPrimary: true,
      name: accountName(account.username, displayName),
      avatarId: null,
      avatarSource: "provider",
      avatarUrl: null,
    })
    .returning()
  if (!row) throw new Error("Could not create the primary profile.")
  return row
}

/** The account's primary profile. Every account has one. */
export async function primaryProfileOf(
  userId: string,
  tx: Db = db,
): Promise<ProfileRow> {
  const [row] = await tx
    .select()
    .from(profile)
    .where(and(eq(profile.userId, userId), eq(profile.isPrimary, true)))
    .limit(1)
  if (!row) throw new Error(`Account ${userId} has no primary profile.`)
  return row
}

/** One of the account's profiles, or null when it has no such profile. */
export async function findProfile(
  userId: string,
  id: string,
  tx: Db = db,
): Promise<ProfileRow | null> {
  if (!isProfileId(id)) return null
  const [row] = await tx
    .select()
    .from(profile)
    .where(and(eq(profile.id, id), eq(profile.userId, userId)))
    .limit(1)
  return row ?? null
}

/** The account's profiles: the primary one first, then by name. */
export function listProfileRows(
  userId: string,
  tx: Db = db,
): Promise<ProfileRow[]> {
  return tx
    .select()
    .from(profile)
    .where(eq(profile.userId, userId))
    .orderBy(desc(profile.isPrimary), asc(profile.name), asc(profile.createdAt))
}

/** Let the session act as the profile for `PROFILE_UNLOCK_TTL_MS`. */
export async function unlockProfile(
  sessionId: string,
  profileId: string,
  tx: Db = db,
): Promise<void> {
  const expiresAt = new Date(Date.now() + PROFILE_UNLOCK_TTL_MS)
  await tx
    .insert(sessionProfileUnlock)
    .values({ sessionId, profileId, expiresAt })
    .onConflictDoUpdate({
      target: [sessionProfileUnlock.sessionId, sessionProfileUnlock.profileId],
      set: { expiresAt },
    })
}

/** Whether the profile's PIN was entered on the session lately. */
export async function isProfileUnlocked(
  sessionId: string,
  profileId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: sessionProfileUnlock.profileId })
    .from(sessionProfileUnlock)
    .where(
      and(
        eq(sessionProfileUnlock.sessionId, sessionId),
        eq(sessionProfileUnlock.profileId, profileId),
        gt(sessionProfileUnlock.expiresAt, new Date()),
      ),
    )
    .limit(1)
  return row !== undefined
}

/** The profiles open on the session now, by id. */
export async function unlockedProfileIds(
  sessionId: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ id: sessionProfileUnlock.profileId })
    .from(sessionProfileUnlock)
    .where(
      and(
        eq(sessionProfileUnlock.sessionId, sessionId),
        gt(sessionProfileUnlock.expiresAt, new Date()),
      ),
    )
  return new Set(rows.map((row) => row.id))
}

/** Lock the profile on the session again, or every profile with none given. */
export async function lockProfiles(
  sessionId: string,
  profileId?: string,
): Promise<void> {
  await db
    .delete(sessionProfileUnlock)
    .where(
      and(
        eq(sessionProfileUnlock.sessionId, sessionId),
        profileId ? eq(sessionProfileUnlock.profileId, profileId) : undefined,
      ),
    )
}

/** Forget every session's unlock of the profile, as when its PIN changes. */
export async function forgetUnlocks(
  profileId: string,
  tx: Db = db,
): Promise<void> {
  await tx
    .delete(sessionProfileUnlock)
    .where(eq(sessionProfileUnlock.profileId, profileId))
}
