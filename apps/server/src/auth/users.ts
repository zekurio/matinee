import { Username, type UserRole } from "@matinee/contracts"
import { oidcAccount, passkey, user, type UserRow } from "@matinee/db"
import {
  and,
  count,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm"

import { db, type Tx } from "../db"
import { activeOidc, issuerKey } from "./oidc-settings"
import { passkeysEnabled } from "./passkey-settings"
import { passwordsEnabled } from "./password-settings"
import { insertPrimaryProfile } from "./profiles"

export type { Tx }

export async function findUserByUsername(
  username: string,
  tx: Tx | typeof db = db,
): Promise<UserRow | null> {
  const [row] = await tx
    .select()
    .from(user)
    .where(sql`lower(${user.username}) = lower(${username})`)
    .limit(1)
  return row ?? null
}

export async function usernameTaken(
  username: string,
  tx: Tx | typeof db = db,
): Promise<boolean> {
  const rows = await tx
    .select({ id: user.id })
    .from(user)
    .where(sql`lower(${user.username}) = lower(${username})`)
    .limit(1)
  return rows.length > 0
}

/** A provider's claim with what a username can't hold dropped. */
function cleanUsername(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "")
    .replace(/^[._-]+/, "")
    .slice(0, 28)
}

/** Turn a provider's claim into a free username, adding a number if needed. */
export async function availableUsername(raw: string, tx: Tx): Promise<string> {
  const cleaned = cleanUsername(raw) || "user"
  const base = Username.safeParse(cleaned).success ? cleaned : `user${cleaned}`
  for (let n = 0; n < 100; n++) {
    const candidate = n === 0 ? base : `${base}${n + 1}`
    if (!(await usernameTaken(candidate, tx))) return candidate
  }
  throw new Error("Could not find a free username.")
}

/**
 * The account whose username matches a provider's username claim, as given
 * or as `availableUsername` would clean it. OIDC sign-in asks that account's
 * owner to sign in and link, instead of making a numbered duplicate.
 */
export async function findUserByUsernameHint(
  hint: string | null,
): Promise<string | null> {
  const exact = hint?.trim().toLowerCase()
  if (!hint || !exact) return null
  const candidates = new Set([exact])
  const cleaned = cleanUsername(hint)
  if (Username.safeParse(cleaned).success) {
    candidates.add(cleaned.toLowerCase())
  }
  const rows = await db
    .select({ id: user.id, username: user.username })
    .from(user)
    .where(inArray(sql`lower(${user.username})`, [...candidates]))
    .limit(candidates.size)
  // `a.b` and `ab` can both be taken. The exact name wins, so every attempt
  // points at the same account.
  const row =
    rows.find((candidate) => candidate.username.toLowerCase() === exact) ??
    rows[0]
  return row?.id ?? null
}

/** Create the account with its primary profile. */
export async function insertUser(
  tx: Tx,
  values: {
    id?: string
    username: string
    role: UserRole
    displayName?: string | null
    passwordHash?: string | null
    expiresAt?: Date | null
  },
): Promise<UserRow> {
  const { displayName, ...accountValues } = values
  const [row] = await tx.insert(user).values(accountValues).returning()
  if (!row) throw new Error("Could not create the account.")
  await insertPrimaryProfile(tx, row, displayName)
  return row
}

/**
 * Serialize changes to who has an account and who is an admin: setup, sign-up,
 * and the admin's user management. Two setup attempts can't both create an
 * admin, and two admins can't demote each other at once. Returns whether the
 * table was empty when the lock was taken.
 */
export async function lockUsers(tx: Tx): Promise<{ empty: boolean }> {
  await tx.execute(sql`lock table ${user} in share row exclusive mode`)
  const rows = await tx.select({ id: user.id }).from(user).limit(1)
  return { empty: rows.length === 0 }
}

/**
 * Whether a linked account is at the issuer. Accounts store the ID token's
 * `iss`, and `discover` makes sure the provider names the issuer URL as its
 * issuer, so they compare as `sameIssuer` does.
 */
export function atIssuer(issuerUrl: string) {
  return sql`rtrim(${oidcAccount.issuer}, '/') = ${issuerKey(issuerUrl)}`
}

/**
 * The ways the user signs in now: a password while passwords are on,
 * passkeys while passkeys are on, and the linked account while single
 * sign-on uses its issuer.
 */
export async function signInMethods(
  userId: string,
  tx: Tx | typeof db = db,
): Promise<{ passwords: number; passkeys: number; linked: number }> {
  const [passwords, passkeys, provider] = await Promise.all([
    passwordsEnabled(),
    passkeysEnabled(),
    activeOidc(),
  ])
  const [pwRow] = passwords
    ? await tx
        .select({ passwordHash: user.passwordHash })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1)
    : []
  const [keys] = passkeys
    ? await tx
        .select({ n: count() })
        .from(passkey)
        .where(eq(passkey.userId, userId))
    : []
  const [accounts] = provider
    ? await tx
        .select({ n: count() })
        .from(oidcAccount)
        .where(
          and(
            eq(oidcAccount.userId, userId),
            atIssuer(provider.settings.issuerUrl),
          ),
        )
    : []
  return {
    passwords: pwRow?.passwordHash ? 1 : 0,
    passkeys: keys?.n ?? 0,
    linked: accounts?.n ?? 0,
  }
}

/**
 * Whether an active admin other than `userId` can sign in: one who is neither
 * disabled nor expired, and has a password while passwords are on, a passkey
 * while passkeys are on, or an account linked at the provider single sign-on
 * uses now. Call it under `lockUsers` before demoting, disabling, or deleting
 * an admin, so Matinee always keeps one.
 */
export async function otherAdminCanSignIn(
  tx: Tx,
  userId: string,
): Promise<boolean> {
  const now = new Date()
  const others = and(
    eq(user.role, "admin"),
    ne(user.id, userId),
    isNull(user.disabledAt),
    or(isNull(user.expiresAt), gt(user.expiresAt, now)),
  )
  if (await passwordsEnabled()) {
    const [withPassword] = await tx
      .select({ id: user.id })
      .from(user)
      .where(and(others, isNotNull(user.passwordHash)))
      .limit(1)
    if (withPassword) return true
  }
  if (await passkeysEnabled()) {
    const [withPasskey] = await tx
      .select({ id: user.id })
      .from(user)
      .innerJoin(passkey, eq(passkey.userId, user.id))
      .where(others)
      .limit(1)
    if (withPasskey) return true
  }
  const provider = await activeOidc()
  if (!provider) return false
  const [withAccount] = await tx
    .select({ id: user.id })
    .from(user)
    .innerJoin(oidcAccount, eq(oidcAccount.userId, user.id))
    .where(and(others, atIssuer(provider.settings.issuerUrl)))
    .limit(1)
  return withAccount !== undefined
}
