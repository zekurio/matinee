import {
  type DevicePlatform,
  type Permission,
  SESSION_CLIENTS,
  SESSION_SCOPES,
  type SessionClient,
  type SessionScope,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues } from "./columns"
import { profile, user } from "./users"

export const CHALLENGE_PURPOSES = [
  "passkey-sign-in",
  "passkey-sign-up",
  "passkey-register",
  "passkey-recovery",
  "oidc",
  "oidc-pending-link",
  "app-authorize",
] as const
export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number]

/** One row per signed-in client. Only the token's SHA-256 is stored. */
export const session = pgTable(
  "session",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: instant().notNull(),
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
    pinnedProfileId: uuid(),
    createdAt: createdAt(),
    lastSeenAt: createdAt(),
  },
  (t) => [
    unique("session_token_hash_unique").on(t.tokenHash),
    foreignKey({
      name: "session_pinned_profile_user_fk",
      columns: [t.pinnedProfileId, t.userId],
      foreignColumns: [profile.id, profile.userId],
    }).onDelete("cascade"),
    index("session_user_idx").on(t.userId),
    // Sweeping expired sessions.
    index("session_expires_idx").on(t.expiresAt),
    index("session_pinned_profile_idx")
      .on(t.pinnedProfileId)
      .where(sql`${t.pinnedProfileId} is not null`),
    check("session_client_check", inValues(t.client, SESSION_CLIENTS)),
    check("session_scope_check", inValues(t.scope, SESSION_SCOPES)),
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
    expiresAt: instant().notNull(),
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
    tokenHash: text().notNull(),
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
    createdAt: createdAt(),
    /** Null until first used. Moved at most once a minute. */
    lastUsedAt: instant(),
  },
  (t) => [
    unique("api_token_token_hash_unique").on(t.tokenHash),
    index("api_token_user_idx").on(t.userId),
  ],
)

/** A single-use sign-up link. Only the token's SHA-256 is stored. */
export const invite = pgTable(
  "invite",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull(),
    label: text(),
    createdBy: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("invite_token_hash_unique").on(t.tokenHash),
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
    credentialId: text().notNull(),
    /** COSE public key, base64url. */
    publicKey: text().notNull(),
    /** WebAuthn signCount (uint32); bigint avoids 32-bit signed overflow. */
    counter: bigint({ mode: "number" }).notNull().default(0),
    transports: text().array(),
    deviceType: text().notNull(),
    backedUp: boolean().notNull().default(false),
    name: text(),
    createdAt: createdAt(),
    lastUsedAt: instant(),
  },
  (t) => [
    unique("passkey_credential_id_unique").on(t.credentialId),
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
    syncedAt: instant(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("oidc_account_issuer_subject_uidx").on(t.issuer, t.subject),
    uniqueIndex("oidc_account_user_uidx").on(t.userId),
  ],
)

export type ChallengePayload = Record<string, string | number | boolean | null>

/** Single-use state for passkey ceremonies and OIDC round trips. */
export const authChallenge = pgTable(
  "auth_challenge",
  {
    id: uuid().primaryKey().defaultRandom(),
    purpose: text().$type<ChallengePurpose>().notNull(),
    challenge: text().notNull(),
    payload: jsonb().$type<ChallengePayload>().notNull().default({}),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("auth_challenge_expires_idx").on(t.expiresAt),
    check(
      "auth_challenge_purpose_check",
      inValues(t.purpose, CHALLENGE_PURPOSES),
    ),
  ],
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
    deviceCodeHash: text().notNull(),
    /** Like `BCDF-GHJK`, as `formatUserCode` writes it. */
    userCode: text().notNull(),
    deviceName: text(),
    platform: text().$type<DevicePlatform>().notNull(),
    /** Who approved it. Null while it waits. */
    userId: uuid().references(() => user.id, { onDelete: "cascade" }),
    /** The profile it was approved as. Null for the primary one. */
    profileId: uuid(),
    /** The session stays on `profileId`. */
    pin: boolean().notNull().default(false),
    scope: text().$type<SessionScope>().notNull().default("full"),
    /** The address that asked for the code, for the person approving it. */
    ip: text(),
    /** When the app last polled, which holds it to the interval. */
    lastPolledAt: instant(),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("device_authorization_device_code_hash_unique").on(t.deviceCodeHash),
    unique("device_authorization_user_code_unique").on(t.userCode),
    foreignKey({
      name: "device_authorization_profile_user_fk",
      columns: [t.profileId, t.userId],
      foreignColumns: [profile.id, profile.userId],
    }).onDelete("cascade"),
    index("device_authorization_expires_idx").on(t.expiresAt),
    index("device_authorization_user_idx")
      .on(t.userId)
      .where(sql`${t.userId} is not null`),
    index("device_authorization_profile_idx")
      .on(t.profileId)
      .where(sql`${t.profileId} is not null`),
    check(
      "device_authorization_scope_check",
      inValues(t.scope, SESSION_SCOPES),
    ),
    check(
      "device_authorization_profile_pair_check",
      sql`(${t.profileId} is null or ${t.userId} is not null) and (not ${t.pin} or ${t.profileId} is not null)`,
    ),
  ],
)

/**
 * A single-use link that lets an existing account set a new password or
 * register a new passkey without losing watch history. Only the token's
 * SHA-256 is stored, and consuming it deletes the row.
 */
export const recoveryLink = pgTable(
  "recovery_link",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text().notNull(),
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    expiresAt: instant().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("recovery_link_token_hash_unique").on(t.tokenHash),
    index("recovery_link_user_idx").on(t.userId),
    index("recovery_link_expires_idx").on(t.expiresAt),
  ],
)

export type PasskeyRow = typeof passkey.$inferSelect
export type RecoveryLinkRow = typeof recoveryLink.$inferSelect
