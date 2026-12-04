import {
  BitrateLimit,
  LibraryAccess,
  ParentalPolicy,
  RequestMode,
  StreamLimit,
} from "./access"
import { AvatarSource, AvatarUrl } from "./avatar"
import { LibraryPreferences, PlaybackPreferences } from "./preferences"
import { t } from "./schema"

/*
 * Viewing profiles. An account has one primary profile, which is the
 * account itself as far as watching goes, and may add more, up to its
 * policy's `maxProfiles`: one per person in a household. Each keeps its
 * own progress, favorites, recommendations, requests it follows, and
 * preferences. A profile other than the primary one never does more
 * than the account: its limits only narrow the account's access, it is
 * never an admin, and it never manages the account.
 */

/** A viewing profile's name. `ProfileName` in stats.ts is a username in a URL. */
export const ViewerProfileName = t
  .string()
  .trim()
  .min(1, "Give the profile a name.")
  .max(64, "Use at most 64 characters.")

/** A profile's PIN: 4 to 8 digits. */
export const ProfilePin = t.string().regex(/^\d{4,8}$/, "Enter 4 to 8 digits.")

/**
 * What a profile narrows of its account's access. A field left out
 * follows the account; a field set can only make it stricter.
 */
export const ProfileLimits = t.object({
  /** Only these of the account's libraries open. */
  libraries: LibraryAccess.optional(),
  /** Parental controls on top of the account's, the stricter of each rule winning. */
  parental: ParentalPolicy.nullable().optional(),
  maxBitrate: BitrateLimit.optional(),
  transcode: t.boolean().optional(),
  maxStreams: StreamLimit.optional(),
  downloads: t.boolean().optional(),
  requests: RequestMode.optional(),
  /** False keeps the profile out of watch parties. */
  parties: t.boolean().optional(),
})
export type ProfileLimits = t.infer<typeof ProfileLimits>

/** A viewing profile, as the account it belongs to sees it. */
export const ViewerProfile = t.object({
  id: t.uuid(),
  name: t.string(),
  /** The account's own profile: it can't be removed or limited. */
  isPrimary: t.boolean(),
  avatarUrl: AvatarUrl,
  avatarSource: AvatarSource,
  /** Switching to it takes its PIN. */
  hasPin: t.boolean(),
  /**
   * Whether this session may act as it now: it has no PIN, or the PIN was
   * entered on this session a while ago.
   */
  unlocked: t.boolean(),
  /** Null before the first change, which plays as `DEFAULT_PLAYBACK_PREFERENCES`. */
  playback: PlaybackPreferences.nullable(),
  library: LibraryPreferences,
  /** Null for the primary profile and one that follows its account. */
  limits: ProfileLimits.nullable(),
  createdAt: t.date(),
})
export type ViewerProfile = t.infer<typeof ViewerProfile>

export const ProfileList = t.object({
  /** The primary profile first, then by name. A pinned session sees its own alone. */
  profiles: t.array(ViewerProfile),
  /** The profile this request acts as. */
  activeProfileId: t.uuid(),
  /** The profile the session is pinned to; it can't switch to another. */
  pinnedProfileId: t.uuid().nullable(),
  /** How many profiles the account may add besides its primary one. */
  maxProfiles: t.number().int(),
  /** Whether this session may add, change, and remove profiles. */
  canManage: t.boolean(),
})
export type ProfileList = t.infer<typeof ProfileList>

export const ProfileCreateInput = t.object({
  name: ViewerProfileName,
  pin: ProfilePin.optional(),
  limits: ProfileLimits.nullable().optional(),
})
export type ProfileCreateInput = t.infer<typeof ProfileCreateInput>

/** Fields left out stay as they are. The primary profile takes no limits. */
export const ProfileUpdateInput = t.object({
  id: t.uuid(),
  name: ViewerProfileName.optional(),
  limits: ProfileLimits.nullable().optional(),
})
export type ProfileUpdateInput = t.infer<typeof ProfileUpdateInput>

export const ProfilePinInput = t.object({ id: t.uuid(), pin: ProfilePin })
export type ProfilePinInput = t.infer<typeof ProfilePinInput>

export const ProfileUnlockInput = t.object({ id: t.uuid(), pin: ProfilePin })
export type ProfileUnlockInput = t.infer<typeof ProfileUnlockInput>

/** Left out, every profile this session unlocked locks again. */
export const ProfileLockInput = t.object({ id: t.uuid().optional() })
export type ProfileLockInput = t.infer<typeof ProfileLockInput>

/** What an admin passes to manage another account's profiles. */
export const AdminProfileCreateInput = ProfileCreateInput.extend({
  userId: t.uuid(),
})
export type AdminProfileCreateInput = t.infer<typeof AdminProfileCreateInput>

export const AdminProfileUpdateInput = ProfileUpdateInput.extend({
  userId: t.uuid(),
})
export type AdminProfileUpdateInput = t.infer<typeof AdminProfileUpdateInput>

export const AdminProfileInput = t.object({ userId: t.uuid(), id: t.uuid() })
export type AdminProfileInput = t.infer<typeof AdminProfileInput>
