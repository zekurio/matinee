import {
  PlaybackPreferences,
  ProfileLimits,
  SubtitleSelectionMode,
} from "@matinee/contracts"
import { type SchemaBoundaryInput, t } from "@matinee/contracts/schema"
import type { ProfileRow } from "@matinee/db"

import { log } from "../log"

/*
 * Pure viewing-profile rules: PIN lockout timing, id validation, and
 * stored limit and playback-preference parsing. Kept free of `db.ts` and
 * `env.ts` so unit tests run without a database.
 */

/** How long a profile stays open on a session after its PIN or a sign-in. */
export const PROFILE_UNLOCK_TTL_MS = 12 * 60 * 60 * 1000
/** Wrong PINs in a row before a profile locks. */
export const PIN_MAX_FAILURES = 5
/**
 * How long a profile stays locked after `PIN_MAX_FAILURES` wrong PINs in
 * a row. Each wrong PIN after that doubles it, up to `PIN_LOCK_MAX_MS`.
 */
export const PIN_LOCK_MS = 15 * 60 * 1000
/** The longest a profile stays locked after wrong PINs. */
export const PIN_LOCK_MAX_MS = 24 * 60 * 60 * 1000

const Uuid = t.uuid()

/** Whether `value` is a profile id at all, before it reaches a query. */
export function isProfileId(value: string): boolean {
  return Uuid.safeParse(value).success
}

/** Seconds until a PIN may be tried again; 0 when it may be now. */
export function pinWait(
  row: Pick<ProfileRow, "pinLockedUntil">,
  now: Date,
): number {
  const until = row.pinLockedUntil?.getTime() ?? 0
  return until > now.getTime() ? Math.ceil((until - now.getTime()) / 1000) : 0
}

/**
 * The failure count and lock after trying a PIN. A right one clears both.
 * A wrong one counts, and from the `PIN_MAX_FAILURES`th in a row on locks
 * the profile, for `PIN_LOCK_MS` and twice as long with each one after,
 * so guessing slows down the longer it goes on.
 */
export function afterPinAttempt(
  row: Pick<ProfileRow, "pinFailures">,
  ok: boolean,
  now: Date,
): Pick<ProfileRow, "pinFailures" | "pinLockedUntil"> {
  if (ok) return { pinFailures: 0, pinLockedUntil: null }
  const failures = row.pinFailures + 1
  if (failures < PIN_MAX_FAILURES) {
    return { pinFailures: failures, pinLockedUntil: null }
  }
  const lockMs = Math.min(
    PIN_LOCK_MS * 2 ** (failures - PIN_MAX_FAILURES),
    PIN_LOCK_MAX_MS,
  )
  return {
    pinFailures: failures,
    pinLockedUntil: new Date(now.getTime() + lockMs),
  }
}

/**
 * What a profile whose stored limits don't parse may do: nothing, until
 * its owner saves its limits again, rather than all its account may.
 */
const DENY_ALL_LIMITS = {
  libraries: { all: false, ids: [] },
  downloads: false,
  requests: "off",
  parties: false,
  transcode: false,
} satisfies ProfileLimits

/**
 * The profile's limits as stored, null when it follows its account. Limits
 * that don't parse deny everything, so a broken row never opens more.
 */
export function limitsOf(row: {
  id: string
  /** The column's JSON, whatever its type says: an older or hand-edited row may not match it. */
  limits: unknown
}): ProfileLimits | null {
  if (row.limits === null) return null
  const parsed = ProfileLimits.safeParse(row.limits)
  if (parsed.success) return parsed.data
  log.warn(`Profile ${row.id} has limits that don't parse; it may do nothing`)
  return DENY_ALL_LIMITS
}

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
