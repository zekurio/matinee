import { AvatarSource, AvatarUrl } from "./avatar"
import { Permission, SessionScope } from "./permissions"
import { LibraryPreferences, PlaybackPreferences } from "./preferences"
import { ViewerProfile } from "./profiles"
import { t } from "./schema"

export { AVATAR_SOURCES, AvatarSource, AvatarUrl } from "./avatar"

export const USER_ROLES = ["admin", "user"] as const
export const UserRole = t.enum(USER_ROLES)
export type UserRole = t.infer<typeof UserRole>

/**
 * What a user's profile shows to everyone else on the server. The owner
 * always sees all of it. Both start off.
 */
export const ProfileSharing = t.object({
  /** The titles they marked as favorites. */
  favorites: t.boolean(),
  /** Watch time, what they watched most, and what they watched last. */
  stats: t.boolean(),
})
export type ProfileSharing = t.infer<typeof ProfileSharing>

export const User = t.object({
  id: t.uuid(),
  username: t.string(),
  displayName: t.string().nullable(),
  role: UserRole,
  /**
   * Everything the account holds, from `heldPermissions`: `all` alone for
   * an admin, else `BASE_PERMISSIONS` with what its groups and its
   * override leave. Ask `grantsPermissions`, since `all` covers the rest.
   */
  permissions: t.array(Permission),
  /** The active profile's picture, so a client that ignores profiles still shows it. */
  avatarUrl: AvatarUrl,
  avatarSource: AvatarSource,
  /**
   * The active profile's audio and subtitle choices, synced to its
   * devices; null before the first change, which plays as
   * `DEFAULT_PLAYBACK_PREFERENCES`.
   */
  playback: PlaybackPreferences.nullable(),
  /** How shows list for the active profile, on every device. */
  library: LibraryPreferences,
  sharing: ProfileSharing,
  /** Whether the account has a local password set. */
  hasPassword: t.boolean(),
  /**
   * The viewing profile this request acts as: the one `PROFILE_HEADER`
   * names, the one the session is pinned to, or the primary one. With
   * `unlocked` false, the client asks for its PIN before anything else.
   */
  activeProfile: ViewerProfile,
  /** How the session may act; see `SESSION_SCOPES`. `full` for an API token. */
  sessionScope: SessionScope,
  /** The profile the session is pinned to, which it can't switch away from. */
  pinnedProfileId: t.uuid().nullable(),
})
export type User = t.infer<typeof User>

/** A user as other people on the server see them. */
export const ProfileUser = t.object({
  id: t.uuid(),
  username: t.string(),
  displayName: t.string().nullable(),
  role: UserRole,
  avatarUrl: AvatarUrl,
  /** When the account was created. */
  createdAt: t.date(),
})
export type ProfileUser = t.infer<typeof ProfileUser>

export const Username = t
  .string()
  .trim()
  .min(2, "Use at least 2 characters.")
  .max(32, "Use at most 32 characters.")
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    "Use letters, numbers, dots, dashes, and underscores.",
  )

/** An empty name clears it, so the username shows instead. */
export const DisplayName = t
  .string()
  .trim()
  .max(64, "Use at most 64 characters.")

export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 128

/** A new password, validated for length without trimming whitespace. */
export const Password = t
  .string()
  .min(MIN_PASSWORD_LENGTH, "Use at least 8 characters.")
  .max(MAX_PASSWORD_LENGTH, "Use at most 128 characters.")

/** A password submitted to sign in or prove an existing password. */
export const PasswordAttempt = t
  .string()
  .min(1, "Enter your password.")
  .max(MAX_PASSWORD_LENGTH, "Use at most 128 characters.")

export const MAX_AVATAR_BYTES = 10 * 1024 * 1024
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const

/** The server crops it to a square and re-encodes it, dropping metadata. */
export const AvatarUpload = t
  .file()
  .min(1, "That file is empty.")
  .max(MAX_AVATAR_BYTES, "Pick an image under 10 MB.")
  .mime([...AVATAR_TYPES], "Pick a JPEG, PNG, or WebP image.")
