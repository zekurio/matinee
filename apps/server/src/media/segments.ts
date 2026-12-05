import type {
  MediaSegmentsResponse,
  PlaybackStart,
  SetMediaSegmentsInput,
  StoredMediaSegment,
} from "@matinee/contracts"
import { mediaItem, type MediaItemRow, mediaSegments, title } from "@matinee/db"
import { and, eq, isNull, sql } from "drizzle-orm"

import { db } from "../db"
import { defineQueue, type Priority } from "../jobs/queue"
import { log } from "../log"
import { sameFile } from "./file-version"
import { isMainFile } from "./items"
import { processFailureKind } from "./process"
import {
  detectChapterSegments,
  durationOf,
  END_SLACK_SECONDS,
  findMovie,
  findSeason,
  markChapterFirstAppearances,
  MAX_PEERS,
  preserveManualSegments,
  readStoredSegments,
  type SegmentJob,
  SEGMENTS_VERSION,
  validateManualSegments,
} from "./segments-detect"

export {
  detectChapterSegments,
  markChapterFirstAppearances,
  preserveManualSegments,
  readStoredSegments,
  validateManualSegments,
}

// A failure is tried again after this, by the next scan or task run.
const RETRY_AFTER_MS = 12 * 60 * 60 * 1000

function jobKey(job: SegmentJob): string {
  return job.kind === "season"
    ? `${job.titleId}:${job.seasonNumber}`
    : `movie:${job.mediaItemId}`
}

/**
 * Seasons and movies: chapters for each file, and chromaprint over a few
 * minutes at each end of show episodes without them.
 */
export const segmentSearches = defineQueue<SegmentJob, void>({
  id: "media-segments",
  name: "Intros and credits",
  description:
    "Find the intro and credits of each episode and movie, for Skip intro/credits and for offering the next episode while the credits roll.",
  concurrency: 1,
  key: jobKey,
  label: (job) => job.label,
  group: (job) => job.titleId,
  retryAfterMs: RETRY_AFTER_MS,
  failure: (job) => `Couldn't find the intros and credits of ${job.label}`,
  // Without ffmpeg or ffprobe no file can be read.
  fatal: (cause) =>
    processFailureKind(cause) === "start"
      ? {
          message: `Skipping intros and credits: ${cause instanceof Error ? cause.message : String(cause)}`,
          drop: () => true,
        }
      : null,
  summary: ({ completed, failed, ms }) =>
    completed + failed > 1
      ? `Intros and credits: ${completed} item${completed === 1 ? "" : "s"} done in ${Math.round(ms / 1000)} s${failed > 0 ? `, ${failed} failed` : ""}`
      : null,
  run: (job, { signal }) =>
    job.kind === "season" ? findSeason(job, signal) : findMovie(job, signal),
})

/** Seasons and movies with a file that wasn't looked at as it is now. */
async function dueJobs(libraryId?: string): Promise<SegmentJob[]> {
  // ACCESS: A background job over every library, for any viewer later.
  const [seasonRows, movieRows] = await Promise.all([
    db
      .selectDistinct({
        titleId: title.id,
        name: title.name,
        seasonNumber: mediaItem.seasonNumber,
      })
      .from(mediaItem)
      .innerJoin(title, eq(title.id, mediaItem.titleId))
      .leftJoin(
        mediaSegments,
        and(
          eq(mediaSegments.mediaItemId, mediaItem.id),
          eq(mediaSegments.sizeBytes, mediaItem.sizeBytes),
          eq(mediaSegments.modifiedAt, mediaItem.modifiedAt),
          eq(mediaSegments.version, SEGMENTS_VERSION),
        ),
      )
      .where(
        and(
          eq(title.kind, "show"),
          isNull(mediaSegments.mediaItemId),
          sql`${mediaItem.seasonNumber} is not null`,
          sql`${mediaItem.probe} is not null`,
          sql`coalesce((${mediaItem.probe} -> 'format' ->> 'durationSeconds')::float8, ${mediaItem.durationSeconds}) > 0`,
          libraryId ? eq(mediaItem.libraryId, libraryId) : undefined,
        ),
      ),
    db
      .select({
        titleId: title.id,
        name: title.name,
        mediaItemId: mediaItem.id,
      })
      .from(mediaItem)
      .innerJoin(title, eq(title.id, mediaItem.titleId))
      .leftJoin(
        mediaSegments,
        and(
          eq(mediaSegments.mediaItemId, mediaItem.id),
          eq(mediaSegments.sizeBytes, mediaItem.sizeBytes),
          eq(mediaSegments.modifiedAt, mediaItem.modifiedAt),
          eq(mediaSegments.version, SEGMENTS_VERSION),
        ),
      )
      .where(
        and(
          eq(title.kind, "movie"),
          isMainFile,
          isNull(mediaSegments.mediaItemId),
          sql`${mediaItem.probe} is not null`,
          sql`coalesce((${mediaItem.probe} -> 'format' ->> 'durationSeconds')::float8, ${mediaItem.durationSeconds}) > 0`,
          libraryId ? eq(mediaItem.libraryId, libraryId) : undefined,
        ),
      ),
  ])
  const jobs: SegmentJob[] = []
  for (const row of seasonRows) {
    if (row.seasonNumber === null) continue
    jobs.push({
      kind: "season",
      titleId: row.titleId,
      seasonNumber: row.seasonNumber,
      label: `${row.name}, season ${row.seasonNumber}`,
    })
  }
  for (const row of movieRows) {
    jobs.push({
      kind: "movie",
      titleId: row.titleId,
      mediaItemId: row.mediaItemId,
      label: row.name,
    })
  }
  return jobs
}

/**
 * Queue every season and movie with a file not looked at yet, in a library or
 * all of them. Resolves once those jobs end.
 */
export async function findMissingSegments(
  options: {
    libraryId?: string
    priority?: Priority
    signal?: AbortSignal
    progress?: (fraction: number) => void
  } = {},
): Promise<void> {
  const pending = await dueJobs(options.libraryId)
  let done = 0
  const jobs = pending.map((job) =>
    segmentSearches
      .run(job, { priority: options.priority ?? "low" })
      .catch(() => {
        // Logged by the queue.
      })
      .finally(() => options.progress?.(++done / pending.length)),
  )
  options.signal?.addEventListener("abort", () => {
    for (const job of pending) segmentSearches.cancel(jobKey(job))
  })
  await Promise.all(jobs)
}

/** Queue the seasons and movies a library's new files belong to and leave them to the queue. */
export function queueSegments(libraryId: string): void {
  findMissingSegments({ libraryId, priority: "normal" }).catch(
    (cause: unknown) =>
      log.error(
        `Couldn't queue intros and credits for library ${libraryId}`,
        cause,
      ),
  )
}

/** What a player offers for an episode or movie. */
export type Offer = Pick<PlaybackStart, "segments" | "upNextAt">

function jobForItem(
  item: MediaItemRow,
  parent: { id: string; name: string; kind: string } | null,
): SegmentJob | null {
  if (!parent) return null
  if (parent.kind === "show" && item.seasonNumber !== null) {
    return {
      kind: "season",
      titleId: parent.id,
      seasonNumber: item.seasonNumber,
      label: `${parent.name}, season ${item.seasonNumber}`,
    }
  }
  if (parent.kind === "movie" && durationOf(item) > 0) {
    return {
      kind: "movie",
      titleId: parent.id,
      mediaItemId: item.id,
      label: parent.name,
    }
  }
  return null
}

/**
 * What a player offers for an episode or movie: the parts to skip, and where
 * to start offering the next episode. An item not looked at yet goes to the
 * front of the queue, for the next time it plays or is downloaded.
 */
export async function playerSegments(
  item: MediaItemRow,
  parent: { id: string; name: string; kind: string } | null,
  hasNext: boolean,
): Promise<Offer> {
  const duration = durationOf(item)
  const [row] = await db
    .select()
    .from(mediaSegments)
    .where(eq(mediaSegments.mediaItemId, item.id))
  const found =
    row && sameFile(row, item) ? readStoredSegments(row.segments) : []
  if (!row || row.version !== SEGMENTS_VERSION || !sameFile(row, item)) {
    const job = jobForItem(item, parent)
    if (job && !segmentSearches.hasFailed(jobKey(job))) {
      segmentSearches.push(job, { priority: "high" })
    }
  }
  return offer(found, duration, hasNext)
}

/** Read stored segments and duration for an item, for admin editing. */
export async function getItemSegments(
  item: MediaItemRow,
): Promise<MediaSegmentsResponse> {
  const [row] = await db
    .select()
    .from(mediaSegments)
    .where(eq(mediaSegments.mediaItemId, item.id))
  const segments =
    row && sameFile(row, item) ? readStoredSegments(row.segments) : []
  const duration = durationOf(item)
  return { segments, durationSeconds: duration > 0 ? duration : null }
}

/**
 * Save manual admin segments (`source: "manual"`), or clear manual overrides
 * and re-queue automatic detection when `input.reset` is true.
 */
export async function setItemSegments(
  item: MediaItemRow,
  input: SetMediaSegmentsInput,
): Promise<MediaSegmentsResponse> {
  const duration = durationOf(item)
  const durationSeconds = duration > 0 ? duration : null
  if (input.reset) {
    await db.delete(mediaSegments).where(eq(mediaSegments.mediaItemId, item.id))
    // ACCESS: The parent title is keyed by the visible item passed by the caller.
    const [parent] = item.titleId
      ? await db
          .select({ id: title.id, name: title.name, kind: title.kind })
          .from(title)
          .where(eq(title.id, item.titleId))
      : []
    const job = jobForItem(item, parent ?? null)
    if (job) {
      segmentSearches.push(job, { priority: "high" })
    }
    return { segments: [], durationSeconds }
  }
  const validated = validateManualSegments(
    input.segments ?? [],
    durationSeconds,
  )
  const values = {
    mediaItemId: item.id,
    sizeBytes: item.sizeBytes,
    modifiedAt: item.modifiedAt,
    version: SEGMENTS_VERSION,
    segments: validated,
    peers: MAX_PEERS,
    analyzedAt: new Date(),
  }
  await db
    .insert(mediaSegments)
    .values(values)
    .onConflictDoUpdate({ target: mediaSegments.mediaItemId, set: values })
  return { segments: validated, durationSeconds }
}

function upNextLead(duration: number): number | null {
  if (duration < 10 * 60) return null
  if (duration >= 50 * 60) return 40
  if (duration >= 40 * 60) return 35
  return 30
}

/** What a player offers, from what was found in the file. */
export function offer(
  found: readonly StoredMediaSegment[],
  duration: number,
  hasNext: boolean,
): Offer {
  const valid = found.filter(
    (segment) => segment.end > segment.start && segment.start < duration,
  )
  const credits = valid.findLast(
    (segment) => segment.kind === "credits" && segment.start >= duration * 0.5,
  )
  const lead = upNextLead(duration)
  const upNextAt = !hasNext
    ? null
    : credits
      ? credits.start
      : lead === null
        ? null
        : duration - lead
  const segments = valid
    .filter(
      (segment) =>
        segment.kind !== "credits" ||
        duration - segment.end >= END_SLACK_SECONDS,
    )
    .map(({ kind, start, end, firstAppearance }) => ({
      kind,
      start,
      end,
      firstAppearance: firstAppearance ?? false,
    }))
  return { segments, upNextAt }
}
