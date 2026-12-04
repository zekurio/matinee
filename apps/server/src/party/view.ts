import type {
  Party,
  PartyEntry,
  PartyHealth,
  PartyInvite,
  PartyMemberHealth,
} from "@matinee/contracts"
import { mediaItem, profile, user } from "@matinee/db"
import { and, eq, inArray } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { visibleItems } from "../access/visible"
import { profileMember } from "../auth/session"
import { db } from "../db"
import { publicItems } from "../media/items"
import { type PartyEntryState, type PartyState, statusOf } from "./state"

/**
 * A party as the viewer sees it: its files as theirs, with their own
 * progress, and without the ones in libraries they may not open.
 */
export async function partyView(
  viewer: Viewer,
  party: PartyState,
): Promise<Party> {
  const itemIds = [
    ...new Set([
      ...(party.itemId ? [party.itemId] : []),
      ...party.queue.map((entry) => entry.itemId),
      ...party.proposals.map((entry) => entry.itemId),
    ]),
  ]
  const [rows, people] = await Promise.all([
    itemIds.length > 0
      ? db
          .select()
          .from(mediaItem)
          .where(and(visibleItems(viewer), inArray(mediaItem.id, itemIds)))
      : [],
    party.members.length > 0
      ? db
          .select({ profile, user })
          .from(profile)
          .innerJoin(user, eq(user.id, profile.userId))
          .where(inArray(profile.id, party.members))
      : [],
  ])
  const items = new Map(
    (await publicItems(rows, viewer)).map((item) => [item.id, item]),
  )
  const users = new Map(
    people.map((row) => [row.profile.id, profileMember(row.profile, row.user)]),
  )
  const owner = party.ownerId === viewer.profile.id

  const entries = (list: PartyEntryState[]): PartyEntry[] =>
    list.flatMap((entry) => {
      const item = items.get(entry.itemId)
      if (!item) return []
      return [
        {
          id: entry.id,
          item,
          by: users.get(entry.by) ?? null,
          removable: owner || entry.by === viewer.profile.id,
        },
      ]
    })

  const item = party.itemId ? (items.get(party.itemId) ?? null) : null
  const { playback } = party
  return {
    id: party.id,
    name: party.name,
    owner,
    members: [
      party.ownerId,
      ...party.members.filter((id) => id !== party.ownerId),
    ].flatMap((id) => {
      const member = users.get(id)
      return member ? [{ user: member, owner: id === party.ownerId }] : []
    }),
    item,
    restricted: party.itemId !== null && item === null,
    playback:
      item && playback
        ? {
            playing: playback.playing,
            positionSeconds: playback.positionSeconds,
            at: new Date(playback.at),
            by: users.has(playback.by) ? playback.by : null,
          }
        : null,
    queue: entries(party.queue),
    // A proposal is the proposer's to take back, not every member's.
    proposals: entries(party.proposals),
    waitingFor: [...party.waitingFor].filter((id) => users.has(id)),
    now: new Date(),
  }
}

/**
 * How each member keeps up, owner first as in `partyView`. Only the
 * party's own state, so a stream of it can load often.
 */
export function partyHealth(party: PartyState): PartyHealth {
  const now = Date.now()
  const ids = [
    party.ownerId,
    ...party.members.filter((id) => id !== party.ownerId),
  ]
  return {
    members: ids.map((userId): PartyMemberHealth => {
      const status = statusOf(party, userId, now)
      const remote = party.remote.has(userId)
      const waitedFor = party.waitingFor.has(userId)
      if (!status) {
        return {
          userId,
          state: "away",
          driftSeconds: null,
          bufferedSeconds: null,
          method: null,
          quality: null,
          remote,
          waitedFor,
        }
      }
      return {
        userId,
        state: status.state,
        driftSeconds: status.driftSeconds,
        bufferedSeconds: status.bufferedSeconds,
        method: status.method,
        quality: status.quality,
        remote,
        waitedFor,
      }
    }),
  }
}

/**
 * What an invite shows of a party. Null when its owner's profile is
 * gone, which a sweep settles soon after.
 */
export async function partyInvite(
  viewer: Viewer,
  party: PartyState,
): Promise<PartyInvite | null> {
  const [owner] = await db
    .select({ profile, user })
    .from(profile)
    .innerJoin(user, eq(user.id, profile.userId))
    .where(eq(profile.id, party.ownerId))
  if (!owner) return null
  return {
    id: party.id,
    name: party.name,
    owner: profileMember(owner.profile, owner.user),
    members: party.members.length,
    joined: party.members.includes(viewer.profile.id),
  }
}
