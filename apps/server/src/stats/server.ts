import {
  DEFAULT_PLAYBACK_RULES,
  type MethodStat,
  type NamedCount,
  PLAYBACK_METHODS,
  type StatsInput,
  type TranscodingStats,
  type UserPlaybackStats,
  type UserStat,
} from "@matinee/contracts"
import { playbackSession, user, type UserRow } from "@matinee/db"
import { and, count, desc, eq, isNotNull, type SQL, sql } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import { profileUser } from "../auth/session"
import { db } from "../db"
import { playbackRules } from "../media/playback-rules"
import { encoderCounts } from "./names"
import { knownZone, scopeOf } from "./range"
import { shareOf } from "./scale"
import { isPlayFor, playCountFor, watchedSum } from "./sql"

const TOP_USERS = 10
const TOP_NAMES = 8

export async function methodsOf(
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<MethodStat[]> {
  const rows = await db
    .select({
      method: playbackSession.method,
      plays: playCountFor(playMinSeconds),
      watchSeconds: watchedSum(),
    })
    .from(playbackSession)
    // Files marked watched by hand didn't play here.
    .where(and(where, eq(playbackSession.marked, false)))
    .groupBy(playbackSession.method)
  const total = rows.reduce((sum, row) => sum + row.watchSeconds, 0)
  return PLAYBACK_METHODS.map((method) => {
    const row = rows.find((entry) => entry.method === method)
    return {
      method,
      plays: row?.plays ?? 0,
      watchSeconds: row?.watchSeconds ?? 0,
      share: shareOf(row?.watchSeconds ?? 0, total),
    }
  })
}

/** Plays per value of a text column, most first, leaving out nulls. */
export async function namedCounts(
  column: AnyPgColumn,
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<NamedCount[]> {
  const plays = count()
  const rows = await db
    .select({ name: sql<string | null>`${column}`, plays })
    .from(playbackSession)
    .where(and(where, isPlayFor(playMinSeconds), isNotNull(column)))
    .groupBy(column)
    .orderBy(desc(plays))
    .limit(TOP_NAMES)
  return rows.flatMap((row) =>
    row.name ? [{ name: row.name, plays: row.plays }] : [],
  )
}

/** Plays per stream quality tier (`original` for direct/unset), most first. */
export async function qualitiesOf(
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<NamedCount[]> {
  const tier = sql<string>`coalesce(${playbackSession.quality}, 'original')`
  const plays = count()
  return db
    .select({ name: tier, plays })
    .from(playbackSession)
    .where(
      and(where, eq(playbackSession.marked, false), isPlayFor(playMinSeconds)),
    )
    .groupBy(tier)
    .orderBy(desc(plays))
    .limit(TOP_NAMES)
}

export async function transcodingOf(
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<TranscodingStats> {
  const transcode = eq(playbackSession.method, "transcode")
  const [[row], encoders, videoCodecs, audioCodecs] = await Promise.all([
    db
      .select({
        videoTranscodes: playCountFor(playMinSeconds, transcode),
        hardwareEncodes: playCountFor(
          playMinSeconds,
          sql`${transcode} and ${playbackSession.hardwareEncoding}`,
        ),
        audioConversions: playCountFor(
          playMinSeconds,
          sql`${playbackSession.audioConverted}`,
        ),
        toneMapped: playCountFor(
          playMinSeconds,
          isNotNull(playbackSession.toneMapper),
        ),
        encodeSeconds:
          sql<number>`coalesce(sum(${playbackSession.encodeSeconds}), 0)`.mapWith(
            Number,
          ),
      })
      .from(playbackSession)
      .where(where),
    namedCounts(
      playbackSession.videoEncoder,
      and(where, transcode),
      playMinSeconds,
    ),
    namedCounts(
      playbackSession.videoCodec,
      and(where, transcode),
      playMinSeconds,
    ),
    namedCounts(
      playbackSession.audioCodec,
      and(where, eq(playbackSession.audioConverted, true)),
      playMinSeconds,
    ),
  ])
  return {
    videoTranscodes: row?.videoTranscodes ?? 0,
    hardwareEncodes: row?.hardwareEncodes ?? 0,
    audioConversions: row?.audioConversions ?? 0,
    toneMapped: row?.toneMapped ?? 0,
    encodeSeconds: row?.encodeSeconds ?? 0,
    encoders: encoderCounts(encoders),
    videoCodecs,
    audioCodecs,
  }
}

export async function usersOf(
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<UserStat[]> {
  const seconds = watchedSum()
  const rows = await db
    .select({
      row: user,
      watchSeconds: seconds,
      plays: playCountFor(playMinSeconds),
    })
    .from(playbackSession)
    .innerJoin(user, eq(user.id, playbackSession.userId))
    .where(where)
    .groupBy(user.id)
    .orderBy(desc(seconds))
    .limit(TOP_USERS)
  return rows
    .filter((entry) => entry.watchSeconds > 0)
    .map((entry) => ({
      user: profileUser(entry.row),
      watchSeconds: entry.watchSeconds,
      plays: entry.plays,
    }))
}

/** How the server played one user's sessions, for admin drill-down. */
export async function userPlaybackStats(
  input: StatsInput,
  target: UserRow,
): Promise<UserPlaybackStats> {
  const [zone, rules] = await Promise.all([
    knownZone(input.timeZone),
    playbackRules(),
  ])
  const where = scopeOf(input, zone, target.id)
  const [methods, transcoding, clients, qualities] = await Promise.all([
    methodsOf(where, rules.playMinSeconds),
    transcodingOf(where, rules.playMinSeconds),
    namedCounts(playbackSession.client, where, rules.playMinSeconds),
    qualitiesOf(where, rules.playMinSeconds),
  ])
  return {
    user: profileUser(target),
    range: input.range,
    methods,
    transcoding,
    clients,
    qualities,
  }
}
