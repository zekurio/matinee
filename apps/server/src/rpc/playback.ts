import type { FeaturedTitle } from "@matinee/contracts"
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
  count,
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
  or,
  type SQL,
  sql,
} from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import {
  inLibrariesArg,
  itemFor,
  libraryArgs,
  titleFor,
  visibleItems,
  visibleTitles,
} from "../access/visible"
import { anyOf, arg, db } from "../db"
import { releaseSession } from "../media/hls"
import {
  episodeOf,
  episodeOrder,
  inSeason,
  isMainFile,
  nextItem,
  publicItems,
  reverseEpisodeOrder,
  shownFilesArg,
} from "../media/items"
import { playbackOptions } from "../media/playback-options"
import { rememberedTracks, savePick } from "../media/track-picks"
import { markUnwatched, markWatched } from "../media/watched"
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

// Past this share of the runtime, a file counts as watched.
const WATCHED_RATIO = 0.92
// How far ahead of the server a phone's clock may be, and how old a play
// may be, for `playback.offline`.
const CLOCK_SKEW_MS = 5 * 60_000
const OFFLINE_MAX_AGE_MS = 365 * 24 * 3_600_000
// Below this, a start doesn't count, so stray clicks stay out of
// "continue watching". Short clips use a share of their length instead.
const RESUME_MIN_SECONDS = 30

function resumeThreshold(duration: number | null): number {
  return duration
    ? Math.min(RESUME_MIN_SECONDS, duration * 0.1)
    : RESUME_MIN_SECONDS
}

/** Where the user got to in the file, for "continue watching". */
async function saveProgress(
  userId: string,
  mediaItemId: string,
  positionSeconds: number,
  completed: boolean,
): Promise<void> {
  await db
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

    // The player knows the real runtime; keep it for progress bars.
    const reported = input.durationSeconds
    if (
      reported &&
      (item.durationSeconds === null ||
        Math.abs(item.durationSeconds - reported) > 1)
    ) {
      await db
        .update(mediaItem)
        .set({ durationSeconds: reported })
        .where(eq(mediaItem.id, item.id))
    }
    const duration = reported ?? item.durationSeconds
    const completed =
      duration !== null && input.positionSeconds / duration >= WATCHED_RATIO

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
    if (completed || input.positionSeconds >= resumeThreshold(duration))
      await saveProgress(
        context.user.id,
        item.id,
        input.positionSeconds,
        completed,
      )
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
      const duration = play.durationSeconds ?? item.durationSeconds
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
          completed:
            duration !== null &&
            duration > 0 &&
            play.positionSeconds / duration >= WATCHED_RATIO,
        },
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
    const files = eq(mediaItem.id, item.id)
    if (input.watched) {
      await markWatched(context.user.id, files, input.watchedAt)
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
      // A title's extras stay as they are; one can be marked on its own.
      const files = and(
        eq(mediaItem.titleId, row.id),
        isMainFile,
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

// Prepared once; Home asks them on every visit.
const inProgress = db
  .select({ item: mediaItem })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      eq(watchProgress.userId, arg("userId")),
      eq(watchProgress.completed, false),
      shownFilesArg,
    ),
  )
  .orderBy(desc(watchProgress.updatedAt))
  .limit(arg("limit"))
  .prepare("continue_watching")

// The most recently finished episode of each show or folder. Movies have
// nothing after them. Hidden specials and extras don't count, so the show
// goes on from the episode before them.
const lastFinished = db
  .selectDistinctOn([mediaItem.titleId], {
    titleId: mediaItem.titleId,
    seasonNumber: mediaItem.seasonNumber,
    episodeNumber: mediaItem.episodeNumber,
    relativePath: mediaItem.relativePath,
    updatedAt: watchProgress.updatedAt,
  })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .innerJoin(title, eq(title.id, mediaItem.titleId))
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      eq(watchProgress.userId, arg("userId")),
      eq(watchProgress.completed, true),
      ne(title.kind, "movie"),
      isMainFile,
      shownFilesArg,
    ),
  )
  .orderBy(
    mediaItem.titleId,
    desc(watchProgress.updatedAt),
    ...reverseEpisodeOrder,
  )
  .prepare("last_finished")

// The episodes after a position in a title, less hidden specials. A few
// extra skip over any the user already watched or started, and other
// versions of the one at the position.
// ACCESS: Files are keyed by a visible title from lastFinished.
const filesAfter = db
  .select()
  .from(mediaItem)
  .where(
    and(
      eq(mediaItem.titleId, arg("titleId")),
      sql`${position} > (${arg("season")}::int, ${arg("episode")}::int, ${arg("path")}::text)`,
      isMainFile,
      shownFilesArg,
    ),
  )
  .orderBy(...episodeOrder)
  .limit(10)
  .prepare("files_after")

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
    const files = count(mediaItem.id)
    // When the user last watched each title they started.
    const watched = db
      .select({
        titleId: mediaItem.titleId,
        at: max(watchProgress.updatedAt).as("watched_at"),
      })
      .from(watchProgress)
      .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
      .where(and(visibleItems(context.user), eq(watchProgress.userId, userId)))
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
 * The shows the viewer is watching, latest first, each with the file
 * after the last one they finished: the next one they haven't started,
 * or null when that one is in progress (it's under "continue watching")
 * or they've watched every file after it.
 */
async function* watchedShows(viewer: Viewer): AsyncGenerator<{
  titleId: string
  lastWatchedAt: Date
  next: MediaItemRow | null
}> {
  const finished = await lastFinished.execute({
    userId: viewer.id,
    specials: viewer.showSpecials,
    ...libraryArgs(viewer),
  })
  finished.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  for (const row of finished) {
    if (!row.titleId) continue
    const candidates = await filesAfter.execute({
      titleId: row.titleId,
      season: row.seasonNumber ?? LAST,
      episode: row.episodeNumber ?? LAST,
      path: row.relativePath,
      specials: viewer.showSpecials,
    })
    const started = candidates.length
      ? await startedOf.execute({
          userId: viewer.id,
          ids: candidates.map((candidate) => candidate.id),
        })
      : []
    const state = new Map(started.map((s) => [s.id, s.completed]))
    // An episode is watched when any version of it is, and started when
    // any is started.
    const episodes = new Map<string, boolean>()
    for (const candidate of candidates) {
      const completed = state.get(candidate.id)
      if (completed === undefined) continue
      const key = episodeOf(candidate)
      episodes.set(key, completed || episodes.get(key) === true)
    }
    const sameEpisode = (file: MediaItemRow) =>
      row.seasonNumber !== null &&
      row.episodeNumber !== null &&
      file.seasonNumber === row.seasonNumber &&
      file.episodeNumber === row.episodeNumber
    const next = candidates.find(
      (candidate) =>
        !sameEpisode(candidate) && episodes.get(episodeOf(candidate)) !== true,
    )
    yield {
      titleId: row.titleId,
      lastWatchedAt: row.updatedAt,
      next: next && !episodes.has(episodeOf(next)) ? next : null,
    }
  }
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
