import { t } from "@matinee/contracts/schema"
import { playbackSession } from "@matinee/db"
import { and, eq } from "drizzle-orm"

import { db } from "../db"

/*
 * Which viewing profile a playback session plays for. A stream request is
 * a plain URL a media element loads, so it can't name a profile; it names
 * its playback session, and acts as the profile that started it. The row
 * says once a report or a stream created it; until then `playback.start`
 * leaves a claim here.
 */

const CLAIM_TTL_MS = 30 * 60_000
const CLAIMS_MAX = 2000

type Claim = { userId: string; profileId: string; at: number }

const claims = new Map<string, Claim>()

const Uuid = t.uuid()

/** Note that `sessionId` plays for `profileId` of `userId`. */
export function claimSessionProfile(
  sessionId: string,
  userId: string,
  profileId: string,
): void {
  const now = Date.now()
  claims.delete(sessionId)
  claims.set(sessionId, { userId, profileId, at: now })
  // Oldest first, in insertion order.
  for (const [id, claim] of claims) {
    if (claims.size <= CLAIMS_MAX && now - claim.at < CLAIM_TTL_MS) break
    claims.delete(id)
  }
}

/**
 * The profile the account's playback session `sessionId` plays for, or
 * undefined when the account has no such session yet.
 */
export async function sessionProfileOf(
  userId: string,
  sessionId: string,
): Promise<string | undefined> {
  if (!Uuid.safeParse(sessionId).success) return undefined
  const claim = claims.get(sessionId)
  if (
    claim &&
    claim.userId === userId &&
    Date.now() - claim.at < CLAIM_TTL_MS
  ) {
    return claim.profileId
  }
  // ACCESS: Only the account's own session row, for its profile id.
  const [row] = await db
    .select({ profileId: playbackSession.profileId })
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.id, sessionId),
        eq(playbackSession.userId, userId),
      ),
    )
  return row?.profileId
}
