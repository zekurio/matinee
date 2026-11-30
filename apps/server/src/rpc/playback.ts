import type { FeaturedTitle, PlaybackRules } from "@matinee/contracts"
import {
  mediaItem,
  playbackSession,
  title,
  type TitleRow,
  watchlistEntry,
  watchProgress,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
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
import { ShownError } from "../errors"
import { releaseSession } from "../media/hls"
import {
  episodeOrder,
  inSeason,
  isMainFile,
  nextItem,
  publicItems,
  reverseEpisodeOrder,
  shownFiles,
  shownFilesArg,
} from "../media/items"
import { playbackOptions } from "../media/playback-options"
import {
  cutoffDate,
  isMidRewatch,
  isWatchedPosition,
  playbackRules,
  resumeThreshold,
  watchedRatioOf,
} from "../media/playback-rules"
import { getItemSegments, setItemSegments } from "../media/segments"
import { rememberedTracks, savePick } from "../media/track-picks"
import { logRewatch, markUnwatched, markWatched } from "../media/watched"
import { connectionOf } from "../network/connection"
import { networkRules } from "../network/settings"
import { events } from "../realtime/events"
import { follow } from "../realtime/follow"
import {
  isSessionTerminated,
  recordSessionTelemetry,
  streamsBusy,
  terminatedReason,
} from "../stats/live"
import { holdPresence } from "../stats/presence"
import { sessionStream } from "../stats/queries"
import { recordOfflinePlay, recordReport } from "../stats/sessions"
import { fileDuration } from "../stats/sql"
import { authed, badRequest, notFound } from "./base"
import {
  findNextUp,
  NEXT_UP_PAGE_SIZE,
  pathDepth,
  UNNUMBERED_POSITION,
} from "./next-up"
import { seekPlayback, startPlayback } from "./playback-start"
import { isDismissedFromHome } from "./watchlist"

// Titles rated at least this, out of 10, can be featured on Home.
const FEATURED_MIN_RATING = 7.5

// How far ahead of the server a phone's clock may be, and how old a play
// may be, for `playback.offline`.
const CLOCK_SKEW_MS = 5 * 60_000
const OFFLINE_MAX_AGE_MS = 365 * 24 * 3_600_000

/**
 * Where the user got to in the file, for Continue Watching and resume.
 * Completing a file (or finishing a rewatch) resets `positionSeconds` to 0
 * while keeping `completed = true` so it leaves Continue Watching cleanly.
 */
async function saveProgress(
  userId: string,
  mediaItemId: string,
  titleId: string | null,
  positionSeconds: number,
  completed: boolean,
): Promise<void> {
  const storedPosition = completed ? 0 : positionSeconds
  await db
    .insert(watchProgress)
    .values({ userId, mediaItemId, positionSeconds: storedPosition, completed })
    .onConflictDoUpdate({
      target: [watchProgress.userId, watchProgress.mediaItemId],
      set: {
        positionSeconds: storedPosition,
        // Rewatching part of a finished file keeps it watched.
        completed: sql`${watchProgress.completed} or excluded.completed`,
        updatedAt: new Date(),
      },
    })
  // Playing an episode or movie again automatically clears any Home dismissal.
  if (titleId) {
    await db
      .update(watchlistEntry)
      .set({ dismissedFromHomeAt: null })
      .where(
        and(
          eq(watchlistEntry.userId, userId),
          eq(watchlistEntry.titleId, titleId),
          isNotNull(watchlistEntry.dismissedFromHomeAt),
        ),
      )
  }
}

function resumeThresholdSql(resumeMinSeconds: number): SQL {
  return sql`case when ${fileDuration} is not null and ${fileDuration} > 0 then least(${resumeMinSeconds}::double precision, ${fileDuration} * 0.1) else ${resumeMinSeconds}::double precision end`
}

/** A completed file paused strictly between `resumeThreshold` and `watchedRatio`. */
function midRewatchSql(rules: PlaybackRules): SQL {
  const threshold = resumeThresholdSql(rules.resumeMinSeconds)
  const ratio = watchedRatioOf(rules)
  return sql`(${watchProgress.completed} = true and ${watchProgress.positionSeconds} >= ${threshold} and ${fileDuration} is not null and ${fileDuration} > 0 and ${watchProgress.positionSeconds} < ${fileDuration} * ${ratio})`
}

// How many folders deep a file sits in its library, matching `episodeOrder`.
const pathDepthSql = sql`length(${mediaItem.relativePath}) - length(replace(${mediaItem.relativePath}, '/', ''))`

/** A file's place in its title: season, episode, depth, path, then id. */
const position = sql`(coalesce(${mediaItem.seasonNumber}, ${UNNUMBERED_POSITION}), coalesce(${mediaItem.episodeNumber}, ${UNNUMBERED_POSITION}), ${pathDepthSql}, ${mediaItem.relativePath}, ${mediaItem.id})`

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
    const rules = await playbackRules()
    const duration =
      reported ??
      item.durationSeconds ??
      item.probe?.format.durationSeconds ??
      null
    const completed = isWatchedPosition(input.positionSeconds, duration, rules)

    if (input.sessionId) {
      recordSessionTelemetry(
        input.sessionId,
        connectionOf(context.hono, await networkRules()),
      )
      if (isSessionTerminated(input.sessionId) && !input.closed) {
        if (
          completed ||
          input.positionSeconds >= resumeThreshold(duration, rules)
        ) {
          await saveProgress(
            context.user.id,
            item.id,
            item.titleId,
            input.positionSeconds,
            completed,
          )
        }
        throw new ORPCError("FORBIDDEN", {
          message:
            terminatedReason(input.sessionId) ??
            "Playback was stopped by an administrator.",
        })
      }
    }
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
    if (completed || input.positionSeconds >= resumeThreshold(duration, rules))
      await saveProgress(
        context.user.id,
        item.id,
        item.titleId,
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
    const rules = await playbackRules()
    for (const play of plays) {
      const item = items.find((entry) => entry.id === play.itemId)
      if (!item) continue
      const duration =
        play.durationSeconds ??
        item.durationSeconds ??
        item.probe?.format.durationSeconds ??
        null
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
          completed: isWatchedPosition(play.positionSeconds, duration, rules),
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

  getSegments: authed.playback.getSegments.handler(
    async ({ context, input }) => {
      const item = await itemFor(context.user, input.mediaItemId)
      if (!item) throw notFound("This title isn't in any library.")
      return getItemSegments(item)
    },
  ),

  setSegments: authed.playback.setSegments.handler(
    async ({ context, input }) => {
      const item = await itemFor(context.user, input.mediaItemId)
      if (!item) throw notFound("This title isn't in any library.")
      try {
        return await setItemSegments(item, input)
      } catch (cause) {
        if (cause instanceof ShownError) throw badRequest(cause.message)
        throw cause
      }
    },
  ),
}

export const watched = {
  logRewatch: authed.watched.logRewatch.handler(async ({ context, input }) => {
    const item = await itemFor(context.user, input.mediaItemId)
    if (!item) throw notFound("This title isn't in any library.")
    const entry = await logRewatch(context.user.id, item.id, input.at)
    if (!entry) throw notFound("This title isn't in any library.")
    return entry
  }),
}

// Main files after a cursor in episode order, with the viewer's watch state.
// Paged by `findNextUp` with no upper cap so any number of watched or
// alternate-version files in between are skipped cleanly.
const filesAfter = db
  .select({
    id: mediaItem.id,
    seasonNumber: mediaItem.seasonNumber,
    episodeNumber: mediaItem.episodeNumber,
    relativePath: mediaItem.relativePath,
    completed: watchProgress.completed,
    positionSeconds: watchProgress.positionSeconds,
    progressUpdatedAt: watchProgress.updatedAt,
    durationSeconds: sql<number | null>`${fileDuration}`,
  })
  .from(mediaItem)
  .leftJoin(
    watchProgress,
    and(
      eq(watchProgress.mediaItemId, mediaItem.id),
      eq(watchProgress.userId, arg("userId")),
    ),
  )
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      eq(mediaItem.titleId, arg("titleId")),
      sql`${position} > (${arg("season")}::int, ${arg("episode")}::int, ${arg("depth")}::int, ${arg("path")}::text, ${arg("id")}::uuid)`,
      isMainFile,
      shownFilesArg,
    ),
  )
  .orderBy(...episodeOrder, asc(mediaItem.id))
  .limit(arg("limit"))
  .prepare("files_after")

const nextUpItems = db
  .select()
  .from(mediaItem)
  .where(
    and(
      inLibrariesArg(mediaItem.libraryId),
      anyOf(mediaItem.id, arg("ids"), "uuid"),
    ),
  )
  .prepare("next_up_items")

export const home = {
  continueWatching: authed.home.continueWatching.handler(
    async ({ context, input }) => {
      const rules = await playbackRules()
      const threshold = resumeThresholdSql(rules.resumeMinSeconds)
      const cutoff = cutoffDate(rules.continueWatchingCutoffDays)
      const rows = await db
        .select({ item: mediaItem })
        .from(watchProgress)
        .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
        .leftJoin(
          watchlistEntry,
          and(
            eq(watchlistEntry.userId, context.user.id),
            eq(watchlistEntry.titleId, mediaItem.titleId),
          ),
        )
        .where(
          and(
            visibleItems(context.user),
            eq(watchProgress.userId, context.user.id),
            shownFiles(context.user),
            cutoff ? gte(watchProgress.updatedAt, cutoff) : undefined,
            sql`${watchProgress.positionSeconds} >= ${threshold}`,
            or(eq(watchProgress.completed, false), midRewatchSql(rules)),
            or(
              isNull(watchlistEntry.dismissedFromHomeAt),
              gt(watchProgress.updatedAt, watchlistEntry.dismissedFromHomeAt),
            ),
          ),
        )
        .orderBy(desc(watchProgress.updatedAt))
        .limit(input.limit)
      return publicItems(
        rows.map((row) => row.item),
        context.user.id,
      )
    },
  ),

  nextUp: authed.home.nextUp.handler(async ({ context, input }) => {
    const nextIds: string[] = []
    const lastWatched = new Map<string, Date>()
    for await (const show of watchedShows(context.user)) {
      if (nextIds.length >= input.limit) break
      if (!show.nextId) continue
      nextIds.push(show.nextId)
      lastWatched.set(show.nextId, show.lastWatchedAt)
    }
    if (nextIds.length === 0) return []
    const rows = await nextUpItems.execute({
      ...libraryArgs(context.user),
      ids: nextIds,
    })
    const byId = new Map(rows.map((row) => [row.id, row]))
    const ordered = nextIds.flatMap((id) => {
      const row = byId.get(id)
      return row ? [row] : []
    })
    const items = await publicItems(ordered, context.user.id)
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
 * The shows the viewer is watching, latest first, each with the file id
 * after the last one they finished: the next one they haven't started (or the
 * next episode due on an active rewatch), or null when that one is in
 * progress (Continue Watching owns it) or they've finished every file after it.
 */
async function* watchedShows(viewer: Viewer): AsyncGenerator<{
  titleId: string
  lastWatchedAt: Date
  nextId: string | null
}> {
  const rules = await playbackRules()
  const libs = libraryArgs(viewer)
  const cutoff = cutoffDate(rules.nextUpCutoffDays)

  // Exclude files actively mid-rewatch so pausing S01E02 mid-rewatch doesn't
  // treat S01E02 as newly finished and jump Next Up ahead to S01E03.
  const finishedRaw = await db
    .selectDistinctOn([mediaItem.titleId], {
      id: mediaItem.id,
      titleId: mediaItem.titleId,
      seasonNumber: mediaItem.seasonNumber,
      episodeNumber: mediaItem.episodeNumber,
      relativePath: mediaItem.relativePath,
      updatedAt: watchProgress.updatedAt,
      dismissedFromHomeAt: watchlistEntry.dismissedFromHomeAt,
    })
    .from(watchProgress)
    .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
    .innerJoin(title, eq(title.id, mediaItem.titleId))
    .leftJoin(
      watchlistEntry,
      and(
        eq(watchlistEntry.userId, viewer.id),
        eq(watchlistEntry.titleId, title.id),
      ),
    )
    .where(
      and(
        visibleItems(viewer),
        visibleTitles(viewer),
        eq(watchProgress.userId, viewer.id),
        eq(watchProgress.completed, true),
        sql`not ${midRewatchSql(rules)}`,
        cutoff ? gte(watchProgress.updatedAt, cutoff) : undefined,
        ne(title.kind, "movie"),
        isMainFile,
        shownFiles(viewer),
      ),
    )
    .orderBy(
      mediaItem.titleId,
      desc(watchProgress.updatedAt),
      ...reverseEpisodeOrder,
      desc(mediaItem.id),
    )

  const finished = finishedRaw.filter(
    (row) => !isDismissedFromHome(row.dismissedFromHomeAt, row.updatedAt),
  )
  finished.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
  const titleIds = finished.flatMap((row) => (row.titleId ? [row.titleId] : []))

  // Completed session counts and latest completion timestamps per episode file,
  // used to detect rewatches and compare episode completion order.
  const sessionStats =
    titleIds.length > 0
      ? await db
          .select({
            mediaItemId: playbackSession.mediaItemId,
            plays: count(),
            lastEndedAt:
              sql<Date>`max(coalesce(${playbackSession.endedAt}, ${playbackSession.updatedAt}))`.mapWith(
                (value) =>
                  value instanceof Date ? value : new Date(String(value)),
              ),
          })
          .from(playbackSession)
          .where(
            and(
              eq(playbackSession.userId, viewer.id),
              inArray(playbackSession.titleId, titleIds),
              eq(playbackSession.completed, true),
              isNotNull(playbackSession.mediaItemId),
            ),
          )
          .groupBy(playbackSession.mediaItemId)
      : []

  const sessionsByItem = new Map(
    sessionStats.flatMap((row) =>
      row.mediaItemId
        ? [
            [
              row.mediaItemId,
              { plays: row.plays, lastEndedAt: row.lastEndedAt },
            ] as const,
          ]
        : [],
    ),
  )

  for (const row of finished) {
    if (!row.titleId) continue
    const titleId = row.titleId
    const lastSession = sessionsByItem.get(row.id)
    const lastCompletedAt = lastSession?.lastEndedAt ?? row.updatedAt
    const isRewatch = (lastSession?.plays ?? 0) >= 2
    const next = await findNextUp(
      row,
      async (cursor, limit) => {
        const page = await filesAfter.execute({
          ...libs,
          userId: viewer.id,
          titleId,
          season: cursor.seasonNumber ?? UNNUMBERED_POSITION,
          episode: cursor.episodeNumber ?? UNNUMBERED_POSITION,
          depth: pathDepth(cursor.relativePath),
          path: cursor.relativePath,
          id: cursor.id,
          specials: viewer.showSpecials,
          limit,
        })
        return page.map((file) => {
          const duration =
            file.durationSeconds === null ? null : Number(file.durationSeconds)
          const rewatching =
            file.completed === true &&
            file.positionSeconds !== null &&
            isMidRewatch(
              { positionSeconds: file.positionSeconds, completed: true },
              duration,
              rules,
            )
          const completedAt =
            file.completed === true
              ? (sessionsByItem.get(file.id)?.lastEndedAt ??
                file.progressUpdatedAt)
              : null
          return {
            id: file.id,
            seasonNumber: file.seasonNumber,
            episodeNumber: file.episodeNumber,
            relativePath: file.relativePath,
            completed: file.completed,
            rewatching,
            completedAt,
          }
        })
      },
      {
        pageSize: NEXT_UP_PAGE_SIZE,
        showSpecials: viewer.showSpecials,
        rewatchAfter: isRewatch ? lastCompletedAt : undefined,
        rewatchFallback: lastCompletedAt,
      },
    )
    yield {
      titleId,
      lastWatchedAt: row.updatedAt,
      nextId: next?.id ?? null,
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
