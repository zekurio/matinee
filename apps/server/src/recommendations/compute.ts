import {
  user,
  profile,
  recommendation,
  recommendationRun,
  recommendationDismissal,
  profileTitleSignal,
  playbackSession,
} from "@matinee/db"
import { and, eq, exists, gt, isNull, lt, ne, or } from "drizzle-orm"

import { viewerOf } from "../access/viewer"
import { db } from "../db"
import { defineQueue } from "../jobs/queue"
import { hasTmdbApiKey, isTmdbConfigured } from "../metadata/settings"
import { events } from "../realtime/events"
import { availability } from "../requests/availability"
import { isoDay } from "../requests/fulfilment/release"
import { candidatesFor } from "./candidates"
import { featuresFor, keyOf } from "./features"
import {
  ALGORITHM,
  diversify,
  rankCandidates,
  type Candidate,
  type Ranked,
} from "./score"
import { rebuildSignals } from "./signals"

/*
 * The scoring job, one viewer at a time: rebuild their signals from watch
 * time and favorites, gather candidates, fetch what's missing of their
 * features, rank them, and store a list of each sort a viewer sees
 * apart: the best hundred on the server, and the best hundred films and
 * the best hundred shows to ask for. Reads only take the stored rows, so
 * Home and Discover never wait on TMDB for recommendations.
 */

/** How long each stored list is: the titles on the server, and each kind's to ask for. */
const KEPT = 100
/**
 * How many of a kind's best titles to ask for have their state read
 * before the list is picked, so the ones here or declined leave it and
 * still leave enough to pick from.
 */
const ASKED = 400
const KINDS = ["movie", "show"] satisfies Candidate["kind"][]

export const recommendations = defineQueue({
  id: "recommendations",
  name: "Recommendations",
  description: "Work out each person's recommendations from what they watched.",
  concurrency: 1,
  retryAfterMs: 60000,
  key: (profileId: string) => profileId,
  label: (profileId: string) => profileId,
  joinsRunning: () => false,
  run: async (profileId: string) => {
    if (!(await hasTmdbApiKey())) return
    const [found] = await db
      .select({ profile, account: user })
      .from(profile)
      .innerJoin(user, eq(user.id, profile.userId))
      .where(eq(profile.id, profileId))
    if (!found) return
    const viewer = await viewerOf(
      {
        ...found.account,
        // Nobody signed in: the task runs for the profile on its own.
        credential: {
          kind: "session",
          id: "",
          scope: "full",
          pinnedProfileId: null,
        },
        clientName: null,
      },
      found.profile,
    )
    const { signals, signalsAt } = await rebuildSignals(viewer)
    const candidates = signals.some((s) => s.score > 0)
      ? await candidatesFor(viewer, signals)
      : []
    const features = await featuresFor([...signals, ...candidates], true)
    const dismissed = await db
      .select()
      .from(recommendationDismissal)
      .where(eq(recommendationDismissal.profileId, profileId))
    const otherRows = await db
      .select()
      .from(profileTitleSignal)
      .where(
        and(
          ne(profileTitleSignal.profileId, profileId),
          gt(profileTitleSignal.score, 0),
        ),
      )
    const others = new Map<string, number>()
    for (const row of otherRows)
      others.set(keyOf(row), (others.get(keyOf(row)) ?? 0) + row.score)
    const ranked = rankCandidates(
      candidates,
      signals,
      features,
      new Set([...signals, ...dismissed].map(keyOf)),
      others,
    )
    const lists: Ranked[][] = [
      diversify(
        ranked.filter((r) => r.titleId),
        KEPT,
      ),
    ]
    for (const kind of KINDS) {
      const asked = ranked
        .filter((r) => !r.titleId && r.kind === kind)
        .slice(0, ASKED)
      const states = await availability(
        viewer,
        asked.map((r) => ({
          ref: { provider: "tmdb", kind: r.kind, providerId: r.tmdbId },
          externalIds: { tmdb: r.tmdbId },
          releaseDate: r.releaseDate,
        })),
      )
      lists.push(
        diversify(
          asked.filter((_, i) => {
            const state = states[i]?.availability.state
            return state && state !== "here" && state !== "unavailable"
          }),
          KEPT,
        ),
      )
    }
    // A stored score is a title's place in its list, the best highest, so
    // lists read together fall in turn. The score that ranked it rides
    // along below the point, to tell what a place was worth.
    const values = lists.flatMap((list) =>
      list.map(({ seeds: _seeds, diversity: _diversity, ...row }, index) => ({
        ...row,
        releaseDate: isoDay(row.releaseDate),
        score: KEPT - index + row.score / 1000,
        profileId,
        algorithm: ALGORITHM,
      })),
    )
    const run = {
      profileId,
      signalsAt,
      algorithm: ALGORITHM,
      computedAt: new Date(),
    }
    await db.transaction(async (tx) => {
      await tx
        .delete(recommendation)
        .where(eq(recommendation.profileId, profileId))
      if (values.length) await tx.insert(recommendation).values(values)
      await tx
        .insert(recommendationRun)
        .values(run)
        .onConflictDoUpdate({ target: recommendationRun.profileId, set: run })
    })
  },
})
// Playback and watched marks publish this rather than import the queue,
// which would make an import cycle through sessions and statistics.
events.subscribe("recommendations", ({ profileId }) =>
  queueRecommendations(profileId),
)

/** Works the profile's recommendations out again, soon but behind other work. */
export function queueRecommendations(profileId: string) {
  if (isTmdbConfigured()) recommendations.push(profileId, { priority: "low" })
}
/**
 * Queues every profile with a day-old list, or that played something
 * since its list was worked out. A profile that never played anything
 * gets a list once, with nothing to go on, and again when it plays.
 */
export async function queueStaleRecommendations() {
  if (!(await hasTmdbApiKey())) return
  const hasPlays = db
    .select({ id: playbackSession.id })
    .from(playbackSession)
    .where(eq(playbackSession.profileId, profile.id))
  const hasNewerPlays = db
    .select({ id: playbackSession.id })
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.profileId, profile.id),
        or(
          isNull(recommendationRun.signalsAt),
          gt(playbackSession.updatedAt, recommendationRun.signalsAt),
        ),
      ),
    )
  const rows = await db
    .select({ id: profile.id })
    .from(profile)
    .leftJoin(recommendationRun, eq(recommendationRun.profileId, profile.id))
    .where(
      or(
        isNull(recommendationRun.profileId),
        and(
          lt(recommendationRun.computedAt, new Date(Date.now() - 86400000)),
          exists(hasPlays),
        ),
        exists(hasNewerPlays),
      ),
    )
  for (const row of rows) queueRecommendations(row.id)
}
