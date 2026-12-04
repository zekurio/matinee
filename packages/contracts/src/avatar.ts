import { t } from "./schema"

/**
 * Where a user's picture comes from: `provider` follows the `picture` claim
 * of their linked OIDC account at each sign-in, `upload` is one they chose,
 * and `none` keeps the initial even when the provider sends a picture.
 */
export const AVATAR_SOURCES = ["provider", "upload", "none"] as const
export const AvatarSource = t.enum(AVATAR_SOURCES)
export type AvatarSource = t.infer<typeof AvatarSource>

/**
 * Where to load a user's picture; null shows the initial instead. A path,
 * as `avatarPath()` gives, is an upload this server keeps, and takes the
 * session like the other routes in paths.ts. A full URL is the sign-in
 * provider's own picture: load it as it is, without the session.
 */
export const AvatarUrl = t.string().nullable()
