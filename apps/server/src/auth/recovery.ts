import { type CreatedRecoveryLink, recoverPagePath } from "@matinee/contracts"
import { profile, recoveryLink, user, type UserRow } from "@matinee/db"
import { and, eq, gt, lt, lte, sql } from "drizzle-orm"

import { db } from "../db"
import { env } from "../env"
import { displayNameOf } from "./profiles"
import { randomToken, sha256 } from "./tokens"
import type { Tx } from "./users"

export const RECOVERY_TTL_MS = 24 * 60 * 60 * 1000

export const RECOVERY_GONE =
  "This recovery link doesn't work. It may have expired, or been used already."

/**
 * Create a single-use 24-hour recovery link for `userId`. Only its SHA-256
 * is stored; the returned URL contains the raw token shown once.
 */
export async function createRecoveryLink(
  input: { userId: string; createdBy: string | null },
  tx: Tx | typeof db = db,
): Promise<CreatedRecoveryLink> {
  const token = randomToken()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + RECOVERY_TTL_MS)
  await tx.delete(recoveryLink).where(lte(recoveryLink.expiresAt, now))
  await tx.insert(recoveryLink).values({
    userId: input.userId,
    tokenHash: sha256(token),
    createdBy: input.createdBy,
    expiresAt,
  })
  return {
    url: `${env.PUBLIC_URL}${recoverPagePath(token)}`,
    expiresAt,
  }
}

/** Look up an unused, unexpired recovery link without consuming it. */
export async function findRecoveryLink(token: string): Promise<{
  id: string
  expiresAt: Date
  user: UserRow
  displayName: string | null
} | null> {
  const [row] = await db
    .select({
      id: recoveryLink.id,
      expiresAt: recoveryLink.expiresAt,
      user,
      primaryName: profile.name,
    })
    .from(recoveryLink)
    .innerJoin(user, eq(user.id, recoveryLink.userId))
    .innerJoin(
      profile,
      and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
    )
    .where(
      and(
        eq(recoveryLink.tokenHash, sha256(token)),
        gt(recoveryLink.expiresAt, new Date()),
      ),
    )
    .limit(1)
  if (!row) return null
  return {
    id: row.id,
    expiresAt: row.expiresAt,
    user: row.user,
    displayName: displayNameOf(row.primaryName, row.user.username),
  }
}

/**
 * Atomically consume an unexpired recovery link by deleting it. Returns null
 * if the token was already consumed, expired, or never existed.
 */
export async function consumeRecoveryLink(
  tx: Tx,
  token: string,
): Promise<{ id: string; userId: string } | null> {
  const [row] = await tx
    .delete(recoveryLink)
    .where(
      and(
        eq(recoveryLink.tokenHash, sha256(token)),
        gt(recoveryLink.expiresAt, sql`now()`),
      ),
    )
    .returning({ id: recoveryLink.id, userId: recoveryLink.userId })
  return row ?? null
}

/** Remove expired recovery links from the database. */
export async function deleteExpiredRecoveryLinks(): Promise<void> {
  await db.delete(recoveryLink).where(lt(recoveryLink.expiresAt, new Date()))
}
