import {
  ACCESS_SOURCES,
  type AccessOverride,
  type AccessSource,
  AVATAR_SOURCES,
  type AvatarSource,
  type PlaybackPreferences,
  USER_ROLES,
  type UserRole,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues } from "./columns"

export const user = pgTable(
  "user",
  {
    id: uuid().primaryKey().defaultRandom(),
    username: text().notNull(),
    displayName: text(),
    /** PHC-encoded Argon2id hash for local password sign-in. Null if unset. */
    passwordHash: text(),
    role: text().$type<UserRole>().notNull().default("user"),
    /** When an admin disabled the account. Null while active. */
    disabledAt: instant(),
    /** Optional automatic expiration timestamp. Null never expires. */
    expiresAt: instant(),
    /** The synced audio and subtitle choices; readers parse it. Null before the first change. */
    playbackPreferences: jsonb().$type<PlaybackPreferences>(),
    /**
     * What's set on the account over its access groups; readers parse it.
     * Null follows the groups.
     */
    accessOverride: jsonb().$type<AccessOverride>(),
    /** `provider` when the OIDC policy claim set `accessOverride`. */
    accessOverrideSource: text()
      .$type<AccessSource>()
      .notNull()
      .default("manual"),
    /** Names the upload in `$MATINEE_DATA_DIR/avatars`, for `upload` only. */
    avatarId: text(),
    avatarSource: text().$type<AvatarSource>().notNull().default("provider"),
    /**
     * The provider's picture the user follows, for `provider` only. Clients
     * load it from the provider; the server never fetches it.
     */
    avatarUrl: text(),
    /** Season 0 lists among a show's seasons and comes up next. */
    showSpecials: boolean().notNull().default(true),
    /** Others see the user's favorites on their profile. */
    shareFavorites: boolean().notNull().default(false),
    /** Others see the user's watch statistics on their profile. */
    shareStats: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("user_username_lower").on(sql`lower(${t.username})`),
    check("user_role_check", inValues(t.role, USER_ROLES)),
    check(
      "user_access_override_source_check",
      inValues(t.accessOverrideSource, ACCESS_SOURCES),
    ),
    check("user_avatar_source_check", inValues(t.avatarSource, AVATAR_SOURCES)),
  ],
)

export type UserRow = typeof user.$inferSelect
