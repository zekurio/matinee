import type {
  LibraryGrowthBucket,
  LibraryShare,
  LibraryStats,
  LibraryTotals,
  QualityStat,
  StatsInput,
  StatsUnit,
} from "@matinee/contracts"
import { library, mediaItem, title, watchProgress } from "@matinee/db"
import { and, asc, count, desc, eq, type SQL, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import {
  type Seer,
  visibleItems,
  visibleLibraries,
  visibleTitles,
} from "../access/visible"
import { db } from "../db"
import { isMainFile, notSpecial } from "../media/items"
import {
  audioCodecRows,
  dynamicRangeRows,
  resolutionRows,
  videoCodecRows,
} from "./names"
import {
  type DateWindow,
  knownZone,
  planBuckets,
  timeWindow,
  todayIn,
} from "./range"
import { growthScale } from "./scale"
import { fileDuration } from "./sql"

// When a file arrived: when it appeared on its disk, or when a scan found
// it if that came first. Not its mtime, which a release or a copy keeps
// from years back. Rows a scan hasn't dated yet count from being found.
const arrived = sql`least(${mediaItem.fileCreatedAt}, ${mediaItem.createdAt})`

function sizeSum() {
  return sql<number>`coalesce(sum(${mediaItem.sizeBytes}), 0)`.mapWith(Number)
}

function durationSum() {
  return sql<number>`coalesce(sum(${fileDuration}), 0)`.mapWith(Number)
}

const video = sql`(${mediaItem.probe} -> 'video')`
// False for files ffprobe hasn't read, couldn't read, or found no video in.
const hasVideo = sql`coalesce(jsonb_typeof(${video}) = 'object', false)`
const width = sql`(${video} ->> 'width')::int`
const height = sql`(${video} ->> 'height')::int`

// Named for what the frame fits, as the player names it: a 1920x800 scope
// picture is 1080p.
const resolution = sql<string>`case
  when not ${hasVideo} then 'unknown'
  when ${width} >= 3456 or ${height} >= 1944 then '4K'
  when ${width} >= 2304 or ${height} >= 1296 then '1440p'
  when ${width} >= 1728 or ${height} >= 972 then '1080p'
  when ${width} >= 1152 or ${height} >= 648 then '720p'
  when ${width} >= 768 or ${height} >= 432 then '480p'
  else 'SD' end`

const videoCodec = sql<string>`case when ${hasVideo} then coalesce(${video} ->> 'codec', 'unknown') else 'unknown' end`

const dynamicRange = sql<string>`case when ${hasVideo} then coalesce(${video} ->> 'hdr', 'sdr') else 'unknown' end`

// The track a player starts with: the one marked default, else the first.
const audioCodec = sql<string>`coalesce((
  select track.value ->> 'codec'
  from jsonb_array_elements(case when jsonb_typeof(${mediaItem.probe} -> 'audio') = 'array' then ${mediaItem.probe} -> 'audio' else '[]'::jsonb end)
    with ordinality as track(value, position)
  order by (track.value ->> 'default')::boolean desc nulls last, track.position
  limit 1
), 'unknown')`

async function libraryTotals(viewer: Seer): Promise<LibraryTotals> {
  const [kinds, [files]] = await Promise.all([
    db
      .select({ kind: title.kind, n: count() })
      .from(title)
      .where(visibleTitles(viewer))
      .groupBy(title.kind),
    db
      .select({
        files: count(),
        episodes:
          sql<number>`count(*) filter (where ${title.kind} = 'show')`.mapWith(
            Number,
          ),
        sizeBytes: sizeSum(),
        durationSeconds: durationSum(),
      })
      .from(mediaItem)
      .leftJoin(title, eq(title.id, mediaItem.titleId))
      .where(visibleItems(viewer)),
  ])
  return {
    movies: kinds.find((row) => row.kind === "movie")?.n ?? 0,
    shows: kinds.find((row) => row.kind === "show")?.n ?? 0,
    episodes: files?.episodes ?? 0,
    files: files?.files ?? 0,
    sizeBytes: files?.sizeBytes ?? 0,
    durationSeconds: files?.durationSeconds ?? 0,
  }
}

/**
 * Count visible titles the viewer has finished watching, matching `viewerStates`
 * in `media/items.ts`: every feature or episode (skipping extras and hidden
 * specials when main files exist) has at least one completed version.
 */
async function watchedTitlesCount(viewer: Viewer): Promise<number> {
  const finished = sql`coalesce(${watchProgress.completed}, false)`
  const hidesSpecials = !viewer.showSpecials
  const watchedAs = sql`case
    when not ${isMainFile} then ${mediaItem.id}::text
    when ${title.kind} = 'movie' then ''
    when ${mediaItem.episodeNumber} is not null
      then ${mediaItem.seasonNumber} || 'x' || ${mediaItem.episodeNumber}
    else ${mediaItem.id}::text
  end`

  const parts = db
    .select({
      titleId: sql<string>`${mediaItem.titleId}`.as("title_id"),
      main: sql<boolean>`${isMainFile}`.as("main"),
      notSpecial: sql<boolean>`${notSpecial}`.as("not_special"),
      done: sql<boolean>`bool_or(${finished})`.as("done"),
    })
    .from(mediaItem)
    .innerJoin(title, eq(title.id, mediaItem.titleId))
    .leftJoin(
      watchProgress,
      and(
        eq(watchProgress.mediaItemId, mediaItem.id),
        eq(watchProgress.profileId, viewer.profile.id),
      ),
    )
    .where(and(visibleItems(viewer), visibleTitles(viewer)))
    .groupBy(mediaItem.titleId, isMainFile, notSpecial, watchedAs)
    .as("watched_parts")

  const perTitle = db
    .select({
      watched: sql<boolean>`coalesce(
        bool_and(${parts.done}) filter (where ${parts.main} and (${!hidesSpecials} or ${parts.notSpecial})),
        bool_and(${parts.done}) filter (where ${parts.main}),
        bool_and(${parts.done}))`.as("watched"),
    })
    .from(parts)
    .groupBy(parts.titleId)
    .as("per_title")

  const [row] = await db
    .select({
      watched: sql<number>`count(*) filter (where ${perTitle.watched})`.mapWith(
        Number,
      ),
    })
    .from(perTitle)
  return row?.watched ?? 0
}

/** Percentage (0–100, rounded to 1 decimal) of visible titles watched. */
export function watchedPercentage(watched: number, total: number): number {
  if (total <= 0 || watched <= 0) return 0
  return Math.min(100, Math.round((watched / total) * 1000) / 10)
}

/** Files that arrived per bucket, with the running total. */
async function growthOf(
  viewer: Seer,
  window: DateWindow,
  zone: string,
): Promise<{ unit: StatsUnit; buckets: LibraryGrowthBucket[] }> {
  const local = sql`(${arrived} at time zone ${zone})`
  const bounds = timeWindow(arrived, window, zone)
  const [span] = await db
    .select({
      first: sql<string>`to_char(coalesce(min(${local}), now() at time zone ${zone}), 'YYYY-MM-DD')`,
      today: todayIn(zone),
    })
    .from(mediaItem)
    .where(visibleItems(viewer))
  const today = span?.today ?? new Date().toISOString().slice(0, 10)
  const { unit, starts } = planBuckets(window, today, span?.first ?? today)
  const firstBucketStart = starts[0] ?? today
  const before = sql`${arrived} < ((${firstBucketStart}::date)::timestamp at time zone ${zone})`

  const [[initial], rows] = await Promise.all([
    db
      .select({
        files: sql<number>`count(*) filter (where ${before})`.mapWith(Number),
        sizeBytes:
          sql<number>`coalesce(sum(${mediaItem.sizeBytes}) filter (where ${before}), 0)`.mapWith(
            Number,
          ),
      })
      .from(mediaItem)
      .where(visibleItems(viewer)),
    db
      .select({
        start: sql<string>`to_char(date_trunc(${unit}, ${local}), 'YYYY-MM-DD')`,
        files: count(),
        movies:
          sql<number>`count(*) filter (where ${title.kind} = 'movie')`.mapWith(
            Number,
          ),
        episodes:
          sql<number>`count(*) filter (where ${title.kind} = 'show')`.mapWith(
            Number,
          ),
        sizeBytes: sizeSum(),
      })
      .from(mediaItem)
      .leftJoin(title, eq(title.id, mediaItem.titleId))
      .where(and(visibleItems(viewer), bounds))
      .groupBy(sql`1`),
  ])
  const byStart = new Map(rows.map((row) => [row.start, row]))
  let totalFiles = initial?.files ?? 0
  let totalSizeBytes = initial?.sizeBytes ?? 0
  const buckets = starts.map((start) => {
    const row = byStart.get(start)
    totalFiles += row?.files ?? 0
    totalSizeBytes += row?.sizeBytes ?? 0
    return {
      start,
      movies: row?.movies ?? 0,
      episodes: row?.episodes ?? 0,
      sizeBytes: row?.sizeBytes ?? 0,
      totalFiles,
      totalSizeBytes,
    }
  })
  return { unit, buckets }
}

/** Files and their size per value of `label`, most files first. */
async function qualityBy(
  viewer: Seer,
  label: SQL<string>,
): Promise<Omit<QualityStat, "label">[]> {
  const files = count()
  return db
    .select({ name: label, files, sizeBytes: sizeSum() })
    .from(mediaItem)
    .where(visibleItems(viewer))
    .groupBy(sql`1`)
    .orderBy(desc(files))
}

async function librariesOf(viewer: Seer): Promise<LibraryShare[]> {
  const rows = await db
    .select({
      id: library.id,
      name: library.name,
      kind: library.kind,
      titles:
        sql<number>`(select count(*) from ${title} where ${title.libraryId} = ${library.id})`.mapWith(
          Number,
        ),
      files: count(mediaItem.id),
      sizeBytes: sizeSum(),
      durationSeconds: durationSum(),
    })
    .from(library)
    .leftJoin(mediaItem, eq(mediaItem.libraryId, library.id))
    .where(visibleLibraries(viewer))
    .groupBy(library.id)
    .orderBy(desc(sizeSum()), asc(library.name))
  return rows
}

/** What the libraries hold, how they grew over the range, and in what quality. */
export async function libraryStats(
  viewer: Viewer,
  input: StatsInput,
): Promise<LibraryStats> {
  const zone = await knownZone(input.timeZone)
  const [
    totals,
    watchedTitles,
    growth,
    resolutions,
    videoCodecs,
    dynamic,
    audio,
    libraries,
  ] = await Promise.all([
    libraryTotals(viewer),
    watchedTitlesCount(viewer),
    growthOf(viewer, input, zone),
    qualityBy(viewer, resolution),
    qualityBy(viewer, videoCodec),
    qualityBy(viewer, dynamicRange),
    qualityBy(viewer, audioCodec),
    librariesOf(viewer),
  ])
  const arrived = growth.buckets.reduce(
    (sum, bucket) => ({
      movies: sum.movies + bucket.movies,
      episodes: sum.episodes + bucket.episodes,
      sizeBytes: sum.sizeBytes + bucket.sizeBytes,
    }),
    { movies: 0, episodes: 0, sizeBytes: 0 },
  )
  const totalTitles = totals.movies + totals.shows
  return {
    range: input.range,
    unit: growth.unit,
    totals,
    growth: growth.buckets,
    growthScale: growthScale(growth.buckets.map((bucket) => bucket.totalFiles)),
    arrived,
    resolutions: resolutionRows(resolutions),
    videoCodecs: videoCodecRows(videoCodecs),
    dynamicRange: dynamicRangeRows(dynamic),
    audioCodecs: audioCodecRows(audio),
    libraries,
    watchedTitles,
    watchedPercent: watchedPercentage(watchedTitles, totalTitles),
  }
}
