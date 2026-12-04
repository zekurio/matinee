import {
  DEVICE_PLATFORMS,
  type DevicePlatform,
  type Permission,
  SESSION_CLIENTS,
  SESSION_SCOPES,
  type SessionClient,
  type SessionScope,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues, nullableInValues } from "./columns"
import { profile, user } from "./users"

/** One row per signed-in client. Only the token's SHA-256 is stored. */
export const session = pgTable(
  "session",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    client: text().$type<SessionClient>().notNull().default("web"),
    /**
     * What the client calls itself, as it last sent it through
     * `account.sessions.identify`, like `Chrome Android`. Shown, never parsed.
     */
    clientName: text(),
    /** What an app calls its device. Null for browsers and unnamed ones. */
    deviceName: text(),
    /** What an app runs on. Null for browsers. */
    platform: text().$type<DevicePlatform>(),
    /** How it may act; see `SESSION_SCOPES`. */
    scope: text().$type<SessionScope>().notNull().default("full"),
    /** The profile it stays on. Null lets it switch. */
    pinnedProfileId: uuid().references(() => profile.id, {
      onDelete: "cascade",
    }),
    createdAt: createdAt(),
    lastSeenAt: createdAt(),
  },
  (t) => [
    index("session_user_idx").on(t.userId),
    // Sweeping expired sessions.
    index("session_expires_idx").on(t.expiresAt),
    index("session_pinned_profile_idx")
      .on(t.pinnedProfileId)
      .where(sql`${t.pinnedProfileId} is not null`),
    check("session_client_check", inValues(t.client, SESSION_CLIENTS)),
    check("session_scope_check", inValues(t.scope, SESSION_SCOPES)),
    check(
      "session_platform_check",
      nullableInValues(t.platform, DEVICE_PLATFORMS),
    ),
  ],
)

/**
 * A profile whose PIN was entered on a session, which may act as it until
 * `expiresAt`. Signing in unlocks the profile it signs in as.
 */
export const sessionProfileUnlock = pgTable(
  "session_profile_unlock",
  {
    sessionId: uuid()
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    profileId: uuid()
      .notNull()
      .references(() => profile.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.profileId] }),
    index("session_profile_unlock_profile_idx").on(t.profileId),
    index("session_profile_unlock_expires_idx").on(t.expiresAt),
  ],
)

/**
 * A credential a service uses to call the API as the account, made in its
 * settings. Only the token's SHA-256 is stored. It never expires; it goes
 * when its owner revokes it or the account is deleted.
 */
export const apiToken = pgTable(
  "api_token",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /**
     * What it may do, from `PERMISSIONS`. A token without any reaches
     * next to nothing, as one made before permissions does.
     */
    permissions: text()
      .array()
      .$type<Permission[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * The profile it acts as. Null for the account's primary profile.
     * Removing the profile revokes the token, rather than leave it acting
     * as the primary profile, which may do more.
     */
    profileId: uuid().references(() => profile.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    /** Null until first used. Moved at most once a minute. */
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("api_token_user_idx").on(t.userId),
    index("api_token_profile_idx")
      .on(t.profileId)
      .where(sql`${t.profileId} is not null`),
  ],
)

/** A single-use sign-up link. Only the token's SHA-256 is stored. */
export const invite = pgTable(
  "invite",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull().unique(),
    label: text(),
    createdBy: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("invite_created_by_idx").on(t.createdBy),
    index("invite_expires_idx").on(t.expiresAt),
  ],
)

export const passkey = pgTable(
  "passkey",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    credentialId: text().notNull().unique(),
    /** COSE public key, base64url. */
    publicKey: text().notNull(),
    counter: integer().notNull().default(0),
    transports: text().array(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull().default(false),
    name: text(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("passkey_user_idx").on(t.userId),
    check("passkey_counter_check", sql`${t.counter} >= 0`),
  ],
)

/**
 * A link between a user and a subject at the configured OIDC issuer. Each
 * user has at most one.
 */
export const oidcAccount = pgTable(
  "oidc_account",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    issuer: text().notNull(),
    subject: text().notNull(),
    /** Username claim at link time, so the owner sees which account it is. */
    label: text(),
    /** The `picture` claim at the last sign-in. */
    picture: text(),
    /**
     * The groups claim at the last sync, for admins to pick provider
     * groups from. Null while no groups claim was read.
     */
    groups: text().array(),
    /**
     * What the provider gave to read the account's claims again without
     * its owner, when the scopes ask for `offline_access`. Null without.
     */
    refreshToken: text(),
    /** When the claims were last read: a sign-in or a refresh. */
    syncedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("oidc_account_issuer_subject").on(t.issuer, t.subject),
    uniqueIndex("oidc_account_user_id").on(t.userId),
  ],
)

export type ChallengePayload = Record<string, string | number | boolean | null>

/** Single-use state for passkey ceremonies and OIDC round trips. */
export const authChallenge = pgTable(
  "auth_challenge",
  {
    id: uuid().primaryKey().defaultRandom(),
    purpose: text().notNull(),
    challenge: text().notNull(),
    payload: jsonb().$type<ChallengePayload>().notNull().default({}),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("auth_challenge_expires_idx").on(t.expiresAt)],
)

/**
 * Sign-ins that apps without a browser started, as in RFC 8628. The app
 * polls with its device code until someone signed in enters the user code
 * and approves, which sets `userId`. The poll that sees it deletes the row.
 */
export const deviceAuthorization = pgTable(
  "device_authorization",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** SHA-256 of the secret the app polls with. */
    deviceCodeHash: text().notNull().unique(),
    /** Like `BCDF-GHJK`, as `formatUserCode` writes it. */
    userCode: text().notNull().unique(),
    deviceName: text(),
    platform: text().$type<DevicePlatform>().notNull(),
    /** Who approved it. Null while it waits. */
    userId: uuid().references(() => user.id, { onDelete: "cascade" }),
    /** The profile it was approved as. Null for the primary one. */
    profileId: uuid().references(() => profile.id, { onDelete: "cascade" }),
    /** The session stays on `profileId`. */
    pin: boolean().notNull().default(false),
    scope: text().$type<SessionScope>().notNull().default("full"),
    /** The address that asked for the code, for the person approving it. */
    ip: text(),
    /** When the app last polled, which holds it to the interval. */
    lastPolledAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("device_authorization_expires_idx").on(t.expiresAt),
    index("device_authorization_user_idx")
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    index("device_authorization_profile_idx")
      .on(t.profileId)
      .where(sql`${t.profileId} is not null`),
    check(
      "device_authorization_platform_check",
      inValues(t.platform, DEVICE_PLATFORMS),
    ),
    check(
      "device_authorization_scope_check",
      inValues(t.scope, SESSION_SCOPES),
    ),
  ],
)

/**
 * A single-use link that lets an existing account set a new password or
 * register a new passkey without losing watch history. Only the token's
 * SHA-256 is stored.
 */
export const recoveryLink = pgTable(
  "recovery_link",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text().notNull().unique(),
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    expiresAt: instant().notNull(),
    usedAt: instant(),
    createdAt: createdAt(),
  },
  (t) => [
    index("recovery_link_user_idx").on(t.userId),
    index("recovery_link_expires_idx").on(t.expiresAt),
  ],
)

export type PasskeyRow = typeof passkey.$inferSelect
export type RecoveryLinkRow = typeof recoveryLink.$inferSelect
