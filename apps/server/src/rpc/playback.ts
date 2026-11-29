import type { FeaturedTitle, TitleKind } from "@matinee/contracts"
import {
  mediaItem,
  type MediaItemRow,
  title,
  type TitleRow,
  watchProgress,
} from "@matinee/db"
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  ne,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { Viewer } from "../access/viewer"
import {
  inLibrariesArg,
  itemFor,
  libraryArgs,
  titleFor,
  visibleItems,
  visibleTitles,
} from "../access/visible"
import type { Tx } from "../auth/users"
import { anyOf, arg, db } from "../db"
import { releaseSession } from "../media/hls"
import {
  episodeOrder,
  inSeason,
  nextItem,
  preferredVersion,
  publicItems,
  shownFilesArg,
} from "../media/items"
import { nextUpSince } from "../media/next-up"
import { playbackOptions } from "../media/playback-options"
import { resumeDecision } from "../media/resume-rules"
import { resumeSettings } from "../media/resume-settings"
import { rememberedTracks, savePick } from "../media/track-picks"
import {
  inVersionOrder,
  itemKeySql,
  sameItem,
  versionsOf,
} from "../media/versions"
import {
  completeFiles,
  markUnwatched,
  markWatched,
  withWatchLock,
} from "../media/watched"
import { events } from "../realtime/events"
import { follow } from "../realtime/follow"
import { streamsBusy } from "../stats/live"
import { holdPresence } from "../stats/presence"
import { sessionStream } from "../stats/queries"
import { recordOfflinePlay, recordReport } from "../stats/sessions"
import { authed, notFound } from "./base"
import { seekPlayback, startPlayback } from "./playback-start"

// Titles rated at least this, out of 10, can be featured on Home.
const FEATURED_MIN_RATING = 7.5

// How far ahead of the server a phone's clock may be, and how old a play
// may be, for `playback.offline`.
const CLOCK_SKEW_MS = 5 * 60_000
const OFFLINE_MAX_AGE_MS = 365 * 24 * 3_600_000

/** The kind of the file's title, which tells what its versions are. */
async function kindOf(item: MediaItemRow): Promise<TitleKind | null> {
  if (!item.titleId) return null
  // ACCESS: The parent title of a visible file.
  const [row] = await db
    .select({ kind: title.kind })
    .from(title)
    .where(eq(title.id, item.titleId))
  return row?.kind ?? null
}

/**
 * The file was played to the end at `at`: its other versions count as
 * watched too, and leave Continue Watching, as Jellyfin's played state
 * carries over. With `self`, the file itself as well. In `tx`, which holds
 * the user's watch lock.
 */
async function completeVersions(
  tx: Tx,
  userId: string,
  item: MediaItemRow,
  at: Date,
  self: boolean,
): Promise<void> {
  const versions = versionsOf(item, await kindOf(item))
  await completeFiles(
    tx,
    userId,
    self ? versions : and(versions, ne(mediaItem.id, item.id)),
    at,
  )
}

/**
 * The runtime that decides when a file counts as watched: the server's,
 * so one player can't decide it for everyone, else the one `reported`.
 * The reported one is kept for a file the server couldn't measure.
 */
async function watchedDuration(
  item: MediaItemRow,
  reported: number | undefined,
): Promise<number | null> {
  if (item.durationSeconds !== null) return item.durationSeconds
  if (!reported) return null
  await db
    .update(mediaItem)
    .set({ durationSeconds: reported })
    .where(and(eq(mediaItem.id, item.id), isNull(mediaItem.durationSeconds)))
  return reported
}

/** Where the user got to in the file, for "continue watching". */
async function saveProgress(
  tx: Tx | typeof db,
  userId: string,
  mediaItemId: string,
  positionSeconds: number,
  completed: boolean,
): Promise<void> {
  await tx
    .insert(watchProgress)
    .values({ userId, mediaItemId, positionSeconds, completed })
    .onConflictDoUpdate({
      target: [watchProgress.userId, watchProgress.mediaItemId],
      set: {
        positionSeconds,
        // Rewatching part of a finished file keeps it watched.
        completed: sql`${watchProgress.completed} or excluded.completed`,
        updatedAt: new Date(),
      },
    })
}

/**
 * Nothing to resume in the file: an unfinished one leaves "continue
 * watching", and a finished one stays finished, from the start.
 */
async function clearProgress(userId: string, mediaItemId: string) {
  const mine = and(
    eq(watchProgress.userId, userId),
    eq(watchProgress.mediaItemId, mediaItemId),
  )
  await db
    .delete(watchProgress)
    .where(and(mine, eq(watchProgress.completed, false)))
  await db
    .update(watchProgress)
    .set({ positionSeconds: 0, updatedAt: new Date() })
    .where(and(mine, eq(watchProgress.completed, true)))
}

// Files without numbers sort after the numbered ones.
const LAST = 2147483647

/** A file's place in its title: season, episode, then path. */
const position = sql`(coalesce(${mediaItem.seasonNumber}, ${LAST}), coalesce(${mediaItem.episodeNumber}, ${LAST}), ${mediaItem.relativePath})`

export const playback = {
  start: startPlayback,
  seek: seekPlayback,
  report: authed.playback.report.handler(async ({ context, input }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")

    const duration = await watchedDuration(item, input.durationSeconds)
    const decision = resumeDecision(input, duration, await resumeSettings())
    const completed = decision === "complete"

    if (input.sessionId && input.closed) releaseSession(input.sessionId)
    // A session refused its place still keeps where the person got to.
    const refused =
      input.sessionId && input.playedSeconds !== undefined
        ? await recordReport(
            {
              id: input.sessionId,
              userId: context.user.id,
              item,
              client: context.user.clientName,
              authSessionId: context.user.credential.id,
            },
            {
              positionSeconds: input.positionSeconds,
              playedSeconds: input.playedSeconds,
              completed,
              paused: input.paused ?? false,
              closed: input.closed ?? false,
            },
            context.user.access.maxStreams,
          )
        : null
    if (completed)
      // Finishing it takes the lock a mark holds, so a mark at the same
      // moment sees it finished rather than adding a play of its own.
      await withWatchLock(context.user.id, async (tx) => {
        await saveProgress(
          tx,
          context.user.id,
          item.id,
          input.positionSeconds,
          true,
        )
        await completeVersions(tx, context.user.id, item, new Date(), false)
      })
    else if (decision === "save")
      await saveProgress(
        db,
        context.user.id,
        item.id,
        input.positionSeconds,
        false,
      )
    else if (decision === "clear") await clearProgress(context.user.id, item.id)
    if (refused) throw streamsBusy(refused)
  }),

  tracks: authed.playback.tracks.handler(async ({ context, input }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")
    return rememberedTracks(context.user, item)
  }),

  stream: authed.playback.stream.handler(({ context, input, signal }) =>
    follow({
      topics: ["playback"],
      load: () => sessionStream(context.user.id, input.sessionId),
      signal,
    }),
  ),

  presence: authed.playback.presence.handler(({ context, input, signal }) =>
    holdPresence(
      context.user.id,
      input.sessionId,
      context.user.access.maxStreams,
      signal,
    ),
  ),

  pickTracks: authed.playback.pickTracks.handler(async ({ context, input }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")
    await savePick(context.user, item, input)
  }),

  offline: authed.playback.offline.handler(async ({ context, input }) => {
    const now = Date.now()
    const plays = input.plays.filter(
      (play) =>
        play.endedAt.getTime() > play.startedAt.getTime() &&
        // A phone's clock may run a little ahead.
        play.endedAt.getTime() <= now + CLOCK_SKEW_MS &&
        now - play.startedAt.getTime() <= OFFLINE_MAX_AGE_MS,
    )
    if (plays.length === 0) return
    const settings = await resumeSettings()
    const items = await db
      .select()
      .from(mediaItem)
      .where(
        and(
          visibleItems(context.user),
          inArray(
            mediaItem.id,
            plays.map((play) => play.itemId),
          ),
        ),
      )
    for (const play of plays) {
      const item = items.find((entry) => entry.id === play.itemId)
      if (!item) continue
      const duration = await watchedDuration(item, play.durationSeconds)
      // Later plays of the file see the duration this one kept.
      item.durationSeconds = duration
      // The play is over, so it's decided as a closing report would be.
      const completed =
        resumeDecision({ ...play, closed: true }, duration, settings) ===
        "complete"
      await recordOfflinePlay(
        {
          id: play.sessionId,
          userId: context.user.id,
          item,
          client: context.user.clientName,
          authSessionId: context.user.credential.id,
        },
        {
          startedAt: play.startedAt,
          endedAt: play.endedAt,
          positionSeconds: play.positionSeconds,
          playedSeconds: play.playedSeconds,
          completed,
        },
      )
      if (completed)
        await withWatchLock(context.user.id, (tx) =>
          completeVersions(tx, context.user.id, item, play.endedAt, true),
        )
    }
    events.publish("playback", undefined)
  }),
  options: authed.playback.options.handler(({ context }) =>
    playbackOptions(context.user),
  ),

  setWatched: authed.playback.setWatched.handler(async ({ context, input }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")
    // ACCESS: The versions share the visible file's title.
    const files = versionsOf(item, await kindOf(item))
    if (input.watched) {
      await markWatched(context.user.id, files, input.watchedAt, item.id)
    } else {
      await markUnwatched(context.user.id, files)
    }
  }),

  setTitleWatched: authed.playback.setTitleWatched.handler(
    async ({ context, input }) => {
      const row = await titleFor(context.user, input.titleId)
      if (!row) {
        throw notFound("This title isn't in any library. Reload the page.")
      }
      // Extras are marked one at a time.
      const files = and(
        eq(mediaItem.titleId, row.id),
        eq(mediaItem.extra, false),
        inSeason(input.season),
      )
      if (input.watched) {
        await markWatched(context.user.id, files, input.watchedAt)
      } else {
        await markUnwatched(context.user.id, files)
      }
    },
  ),
}

// Another file of the same item, and the user's progress in it.
const version = alias(mediaItem, "version")
const versionProgress = alias(watchProgress, "version_progress")

// The item is watched in another version, or another version of it is
// in progress since. Either leaves this file out of Continue Watching.
const otherVersionAhead = sql`exists (
  select 1 from ${mediaItem} as ${version}
  inner join ${watchProgress} as ${versionProgress}
    on ${versionProgress.mediaItemId} = ${version.id}
    and ${versionProgress.userId} = ${watchProgress.userId}
  where ${sameItem(version)} and ${version.id} <> ${mediaItem.id}
    and (${versionProgress.completed}
      or (${versionProgress.updatedAt}, ${version.id}) > (${watchProgress.updatedAt}, ${mediaItem.id}))
)`

// Prepared once; Home asks them on every visit. Extras aren't something
// to continue.
const inProgress = db
  .select({ item: mediaItem })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      eq(watchProgress.userId, arg("userId")),
      eq(watchProgress.completed, false),
      eq(mediaItem.extra, false),
      shownFilesArg,
      not(otherVersionAhead),
    ),
  )
  .orderBy(desc(watchProgress.updatedAt))
  .limit(arg("limit"))
  .prepare("continue_watching")

// When the user last played each title, any file of it but its extras:
// started, finished, or marked.
// ACCESS: Joined to the visible files of furthestFinished by their title.
const played = db
  .select({
    titleId: mediaItem.titleId,
    // Never null: every group has a row.
    at: sql<Date>`max(${watchProgress.updatedAt})`
      .mapWith(watchProgress.updatedAt)
      .as("played_at"),
  })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .where(
    and(eq(watchProgress.userId, arg("userId")), eq(mediaItem.extra, false)),
  )
  .groupBy(mediaItem.titleId)
  .as("played")

const special = sql`${mediaItem.seasonNumber} is not distinct from 0`

// For each show or folder the user played since `since`, the finished
// file furthest in, by season and then episode, as Jellyfin's Next Up
// goes on from: numbered files before ones without numbers, and specials
// only when nothing else is finished, ranked the same way then. Movies
// have nothing after them. Hidden specials and extras don't count.
const furthestFinished = db
  .selectDistinctOn([mediaItem.titleId], {
    titleId: mediaItem.titleId,
    kind: title.kind,
    seasonNumber: mediaItem.seasonNumber,
    episodeNumber: mediaItem.episodeNumber,
    relativePath: mediaItem.relativePath,
    playedAt: played.at,
  })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .innerJoin(title, eq(title.id, mediaItem.titleId))
  .innerJoin(played, eq(played.titleId, mediaItem.titleId))
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      eq(watchProgress.userId, arg("userId")),
      eq(watchProgress.completed, true),
      eq(mediaItem.extra, false),
      ne(title.kind, "movie"),
      shownFilesArg,
      sql`${played.at} >= ${arg("since")}::timestamptz`,
    ),
  )
  .orderBy(
    mediaItem.titleId,
    sql`${special} asc`,
    sql`${mediaItem.seasonNumber} desc nulls last`,
    sql`${mediaItem.episodeNumber} desc nulls last`,
    desc(mediaItem.relativePath),
  )
  .prepare("furthest_finished")

// The first file after a position in a title of an item the user hasn't
// watched in any version, however many watched ones come between. Hidden
// specials and extras don't come next.
// ACCESS: Files are keyed by a visible title from furthestFinished.
const firstUnwatchedAfter = db
  .select()
  .from(mediaItem)
  .where(
    and(
      eq(mediaItem.titleId, arg("titleId")),
      eq(mediaItem.extra, false),
      sql`${position} > (${arg("season")}::int, ${arg("episode")}::int, ${arg("path")}::text)`,
      shownFilesArg,
      sql`not exists (
        select 1 from ${mediaItem} as ${version}
        inner join ${watchProgress} as ${versionProgress}
          on ${versionProgress.mediaItemId} = ${version.id}
          and ${versionProgress.userId} = ${arg("userId")}
          and ${versionProgress.completed}
        where ${sameItem(version)}
      )`,
    ),
  )
  .orderBy(...episodeOrder)
  .limit(1)
  .prepare("first_unwatched_after")

const startedOf = db
  .select({
    id: watchProgress.mediaItemId,
    completed: watchProgress.completed,
  })
  .from(watchProgress)
  .where(
    and(
      eq(watchProgress.userId, arg("userId")),
      anyOf(watchProgress.mediaItemId, arg("ids"), "uuid"),
    ),
  )
  .prepare("started_of")

export const home = {
  continueWatching: authed.home.continueWatching.handler(
    async ({ context, input }) => {
      const rows = await inProgress.execute({
        ...libraryArgs(context.user),
        userId: context.user.id,
        specials: context.user.showSpecials,
        limit: input.limit,
      })
      return publicItems(
        rows.map((row) => row.item),
        context.user.id,
      )
    },
  ),

  nextUp: authed.home.nextUp.handler(async ({ context, input }) => {
    const next = []
    const lastWatched = new Map<string, Date>()
    for await (const show of watchedShows(context.user)) {
      if (next.length >= input.limit) break
      if (!show.next) continue
      next.push(show.next)
      lastWatched.set(show.next.id, show.lastWatchedAt)
    }
    const items = await publicItems(next, context.user.id)
    return items.map((item) => ({
      item,
      // Every candidate above has its show's timestamp.
      lastWatchedAt: lastWatched.get(item.id)!,
    }))
  }),

  featured: authed.home.featured.handler(async ({ context, input }) => {
    const userId = context.user.id
    // Episodes count once however many versions they have; extras not.
    const files =
      sql<number>`count(distinct ${itemKeySql()}) filter (where not ${mediaItem.extra})`.mapWith(
        Number,
      )
    // When the user last watched each title they started, extras aside.
    const watched = db
      .select({
        titleId: mediaItem.titleId,
        at: max(watchProgress.updatedAt).as("watched_at"),
      })
      .from(watchProgress)
      .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
      .where(
        and(
          visibleItems(context.user),
          eq(watchProgress.userId, userId),
          eq(mediaItem.extra, false),
        ),
      )
      .groupBy(mediaItem.titleId)
      .as("watched")
    // Titles the user hasn't started, and shows that got a file since they
    // last watched. What they're watching has its own rows on Home.
    const unseen = or(
      isNull(watched.at),
      and(ne(title.kind, "movie"), lt(watched.at, title.addedAt)),
    )
    // Twice the slides, to replace shows whose new file isn't the next one.
    const candidates = (where: SQL | undefined, order: SQL[]) =>
      db
        .select({ row: title, files, watchedAt: watched.at })
        .from(title)
        .innerJoin(mediaItem, eq(mediaItem.titleId, title.id))
        .leftJoin(watched, eq(watched.titleId, title.id))
        .where(and(visibleTitles(context.user), unseen, where))
        .groupBy(title.id, watched.at)
        .orderBy(...order)
        .limit(input.limit * 2)
    const [newest, rated] = await Promise.all([
      candidates(undefined, [desc(title.addedAt), asc(title.sortName)]),
      // Random, so each visit features different ones. Only titles with
      // art: a frame from the file looks poor at banner size.
      candidates(
        and(
          gte(title.rating, FEATURED_MIN_RATING),
          isNotNull(title.backdropId),
        ),
        [sql`random()`],
      ),
    ])
    // Alternate new and well-rated, each title once.
    const picks: { row: TitleRow; files: number; watchedAt: Date | null }[] = []
    const seen = new Set<string>()
    for (let i = 0; i < Math.max(newest.length, rated.length); i++) {
      for (const pick of [newest[i], rated[i]]) {
        if (!pick || seen.has(pick.row.id)) continue
        seen.add(pick.row.id)
        picks.push(pick)
      }
    }

    const entry = async ({
      row,
      files,
      watchedAt,
    }: (typeof picks)[number]): Promise<FeaturedTitle[]> => {
      const item = await nextItem(row, context.user)
      if (!item?.title) return []
      // A show the user watched comes back only for its next episode, once
      // that arrives after they last watched.
      if (
        watchedAt &&
        (item.progress !== null || !(await addedSince(item.id, watchedAt)))
      ) {
        return []
      }
      // The file's title is the row's, summarized already.
      return [{ title: item.title, item, count: files }]
    }
    const featured: FeaturedTitle[] = []
    let rest = picks
    while (featured.length < input.limit && rest.length > 0) {
      const batch = rest.slice(0, input.limit - featured.length)
      rest = rest.slice(batch.length)
      const entries = await Promise.all(batch.map(entry))
      featured.push(...entries.flat())
    }
    return featured
  }),
}

/**
 * The shows the viewer is watching, last played first, each with the item
 * after the furthest one they finished: the first after it they haven't
 * watched, in the version they played last, or null when they started
 * that one (it's under "continue watching") or have watched every item
 * after it. An item counts as watched when any version of it is. Shows
 * not played in the account's `nextUpDays` are left out.
 */
async function* watchedShows(viewer: Viewer): AsyncGenerator<{
  titleId: string
  lastWatchedAt: Date
  next: typeof mediaItem.$inferSelect | null
}> {
  const finished = await furthestFinished.execute({
    userId: viewer.id,
    specials: viewer.showSpecials,
    since: nextUpSince(viewer.nextUpDays, new Date()),
    ...libraryArgs(viewer),
  })
  finished.sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime())
  for (const row of finished) {
    if (!row.titleId) continue
    const [first] = await firstUnwatchedAfter.execute({
      titleId: row.titleId,
      userId: viewer.id,
      season: row.seasonNumber ?? LAST,
      episode: row.episodeNumber ?? LAST,
      path: row.relativePath,
      specials: viewer.showSpecials,
    })
    yield {
      titleId: row.titleId,
      lastWatchedAt: row.playedAt,
      next: first ? await unstartedVersion(viewer.id, first, row.kind) : null,
    }
  }
}

/**
 * The version of `file`'s item to offer next, or null when the user
 * started any of them.
 */
async function unstartedVersion(
  userId: string,
  file: MediaItemRow,
  kind: TitleKind,
): Promise<MediaItemRow | null> {
  // ACCESS: The versions share the title of the visible file passed in.
  const versions = inVersionOrder(
    await db
      .select()
      .from(mediaItem)
      .where(versionsOf(file, kind))
      .orderBy(...episodeOrder),
    kind,
  )
  const started = await startedOf.execute({
    userId,
    ids: versions.map((entry) => entry.id),
  })
  if (started.length > 0) return null
  return (await preferredVersion(versions, userId)) ?? null
}

/** The file arrived after `since`. */
async function addedSince(itemId: string, since: Date): Promise<boolean> {
  // ACCESS: itemId is the next file of a visible featured title.
  const [row] = await db
    .select({ id: mediaItem.id })
    .from(mediaItem)
    .where(and(eq(mediaItem.id, itemId), gt(mediaItem.createdAt, since)))
  return row !== undefined
}
