import type { ProfileCreateInput, ProfileUpdateInput } from "@matinee/contracts"
import { profile, type ProfileRow, user } from "@matinee/db"
import { and, count, eq } from "drizzle-orm"

import { db } from "../db"
import { ShownError } from "../errors"
import { deleteAvatarFile } from "./avatars"
import { hashPassword } from "./passwords"
import {
  findProfile,
  forgetUnlocks,
  syncPrimaryProfile,
  unlockProfile,
} from "./profiles"

/*
 * Adding, changing, and removing an account's viewing profiles, for its
 * owner in `account.profiles` and for an admin in `admin.users.profiles`.
 * The callers check who may; this keeps the rules every caller shares.
 */

/** Why a profile change can't be made, for the person to act on. */
export class ProfileError extends ShownError {}

export const PROFILE_GONE = "That profile doesn't exist on this account."
const TOO_MANY = "This account already has as many profiles as it may."
const PRIMARY_LIMITS =
  "The main profile follows the account's access, so it takes no limits."
const PRIMARY_REMOVE = "The main profile can't be removed."

/**
 * Add a profile to the account, which may have `maxProfiles` besides its
 * primary one. The account row is locked while counting, so two at once
 * can't both take the last place.
 */
export async function createProfile(
  userId: string,
  input: ProfileCreateInput,
  maxProfiles: number,
): Promise<ProfileRow> {
  const pinHash = input.pin ? await hashPassword(input.pin) : null
  return db.transaction(async (tx) => {
    await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, userId))
      .for("update")
    const [added] = await tx
      .select({ n: count() })
      .from(profile)
      .where(and(eq(profile.userId, userId), eq(profile.isPrimary, false)))
    if ((added?.n ?? 0) >= maxProfiles) throw new ProfileError(TOO_MANY)
    const [row] = await tx
      .insert(profile)
      .values({
        userId,
        name: input.name,
        pinHash,
        limits: input.limits ?? null,
      })
      .returning()
    if (!row) throw new Error("Could not create the profile.")
    return row
  })
}

/**
 * Rename a profile or change its limits. Renaming the primary profile
 * renames the account, whose display name it shows.
 */
export async function updateProfile(
  userId: string,
  input: ProfileUpdateInput,
): Promise<ProfileRow> {
  const row = await findProfile(userId, input.id)
  if (!row) throw new ProfileError(PROFILE_GONE)
  if (row.isPrimary) {
    if (input.limits) throw new ProfileError(PRIMARY_LIMITS)
    if (input.name === undefined) return row
    const name = input.name
    return db.transaction(async (tx) => {
      await tx
        .update(user)
        .set({ displayName: name, updatedAt: new Date() })
        .where(eq(user.id, userId))
      await syncPrimaryProfile(userId, tx)
      const fresh = await findProfile(userId, row.id, tx)
      if (!fresh) throw new ProfileError(PROFILE_GONE)
      return fresh
    })
  }
  const [updated] = await db
    .update(profile)
    .set({
      // Drizzle leaves out keys that are undefined.
      name: input.name,
      limits: input.limits,
      updatedAt: new Date(),
    })
    .where(eq(profile.id, row.id))
    .returning()
  if (!updated) throw new ProfileError(PROFILE_GONE)
  return updated
}

/** Delete a profile with its watch state and history. Not the primary one. */
export async function removeProfile(userId: string, id: string): Promise<void> {
  const row = await findProfile(userId, id)
  if (!row) throw new ProfileError(PROFILE_GONE)
  if (row.isPrimary) throw new ProfileError(PRIMARY_REMOVE)
  const [removed] = await db
    .delete(profile)
    .where(and(eq(profile.id, row.id), eq(profile.isPrimary, false)))
    .returning({ avatarId: profile.avatarId })
  if (!removed) throw new ProfileError(PROFILE_GONE)
  await deleteAvatarFile(removed.avatarId)
}

/**
 * Set or change a profile's PIN. Every session that had it open asks for
 * the new one, except `keepSessionId`, the one that set it.
 */
export async function setProfilePin(
  userId: string,
  id: string,
  pin: string,
  keepSessionId?: string,
): Promise<ProfileRow> {
  const pinHash = await hashPassword(pin)
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(profile)
      .set({
        pinHash,
        pinFailures: 0,
        pinLockedUntil: null,
        updatedAt: new Date(),
      })
      .where(and(eq(profile.id, id), eq(profile.userId, userId)))
      .returning()
    if (!row) throw new ProfileError(PROFILE_GONE)
    await forgetUnlocks(row.id, tx)
    if (keepSessionId) await unlockProfile(keepSessionId, row.id, tx)
    return row
  })
}

/** Take a profile's PIN away, as for one its owner forgot. */
export async function clearProfilePin(
  userId: string,
  id: string,
): Promise<ProfileRow> {
  const [row] = await db
    .update(profile)
    .set({
      pinHash: null,
      pinFailures: 0,
      pinLockedUntil: null,
      updatedAt: new Date(),
    })
    .where(and(eq(profile.id, id), eq(profile.userId, userId)))
    .returning()
  if (!row) throw new ProfileError(PROFILE_GONE)
  return row
}
