import {
  type MediaChapter,
  type MediaSegmentInput,
  type MediaSegmentKind,
  StoredMediaSegment,
} from "@matinee/contracts"
import { type SchemaBoundaryInput, t } from "@matinee/contracts/schema"
import {
  mediaItem,
  type MediaItemRow,
  mediaSegments,
  type MediaSegmentsRow,
} from "@matinee/db"
import { and, eq } from "drizzle-orm"

import { db } from "../db"
import { env } from "../env"
import { ShownError } from "../errors"
import { log } from "../log"
import { sameFile } from "./file-version"
import { episodeOrder } from "./items"
import { keyframesNear } from "./playback"
import { processFailureKind, runProcess } from "./process"
import { sharedAudio } from "./segment-match"

/** Raise to look at every item again, after a change to the search. */
export const SEGMENTS_VERSION = 3
/** Episodes each one is compared with, the nearest in the season first. */
export const MAX_PEERS = 3
/** Credits that end this close to the end of the file run to the end. */
export const END_SLACK_SECONDS = 5

const REGION_SHARE = 0.25
const REGION_MAX_SECONDS = 600
const INTRO_SECONDS = { min: 15, max: 120 }
const CREDITS_SECONDS = { min: 15, max: 450 }
const SILENCE_DB = -50
const SILENCE_SECONDS = 0.33
const SILENCE_REACH_SECONDS = 2
const CUT_REACH_SECONDS = 1
const FINGERPRINT_TIMEOUT_MS = 5 * 60_000
const CHAPTERS_TIMEOUT_MS = 30_000
const SILENCE_TIMEOUT_MS = 30_000

export type SeasonJob = {
  kind: "season"
  titleId: string
  seasonNumber: number
  label: string
}

export type MovieJob = {
  kind: "movie"
  titleId: string
  mediaItemId: string
  label: string
}

export type SegmentJob = SeasonJob | MovieJob

const StoredSegmentsList = t.array(StoredMediaSegment)

export function durationOf(item: MediaItemRow): number {
  return item.probe?.format.durationSeconds ?? item.durationSeconds ?? 0
}

/** Parse the `jsonb` segments column, supporting `"manual"` and `firstAppearance`. */
export function readStoredSegments(
  raw: SchemaBoundaryInput,
): StoredMediaSegment[] {
  const parsed = StoredSegmentsList.safeParse(raw)
  return parsed.success ? parsed.data : []
}

/**
 * Preserve every `"manual"` segment from `existing` when re-analyzing an item,
 * filling in only unedited segment kinds from `detected`.
 */
export function preserveManualSegments(
  existing: readonly StoredMediaSegment[],
  detected: readonly StoredMediaSegment[],
): StoredMediaSegment[] {
  const manual = existing.filter((segment) => segment.source === "manual")
  if (manual.length === 0) {
    return [...detected].sort((a, b) => a.start - b.start)
  }
  const manualKinds = new Set(manual.map((segment) => segment.kind))
  const kept = detected.filter((segment) => !manualKinds.has(segment.kind))
  return [...manual, ...kept].sort((a, b) => a.start - b.start)
}

/**
 * Validate manual segments supplied by an admin, ensuring `start >= 0`,
 * `end > start`, and `end` bounded by `durationSeconds` when known.
 */
export function validateManualSegments(
  segments: readonly MediaSegmentInput[],
  durationSeconds: number | null,
): StoredMediaSegment[] {
  const maxDuration =
    durationSeconds !== null && durationSeconds > 0 ? durationSeconds : null
  const validated: StoredMediaSegment[] = []
  for (const segment of segments) {
    if (
      !Number.isFinite(segment.start) ||
      !Number.isFinite(segment.end) ||
      segment.start < 0 ||
      segment.end <= segment.start
    ) {
      throw new ShownError("Segment end time must be after its start time.")
    }
    if (maxDuration !== null && segment.end > maxDuration + 0.5) {
      throw new ShownError(
        "Segment end time can't exceed the video's duration.",
      )
    }
    const end =
      maxDuration !== null ? Math.min(segment.end, maxDuration) : segment.end
    if (end <= segment.start) {
      throw new ShownError("Segment end time must be after its start time.")
    }
    validated.push({
      kind: segment.kind,
      start: segment.start,
      end,
      source: "manual",
    })
  }
  validated.sort((a, b) => a.start - b.start)
  return validated
}

function audioOf(item: MediaItemRow) {
  const audio = item.probe?.audio ?? []
  return audio.find((stream) => stream.default) ?? audio[0] ?? null
}

const Chapters = t.object({
  chapters: t
    .array(
      t.object({
        start_time: t.coerce.number().optional().catch(undefined),
        end_time: t.coerce.number().optional().catch(undefined),
        tags: t
          .object({ title: t.string().optional().catch(undefined) })
          .optional()
          .catch(undefined),
      }),
    )
    .catch([]),
})

const CHAPTER_KINDS: [MediaSegmentKind, RegExp][] = [
  [
    "recap",
    /^(recap|previously( on\b.*)?|last time( on\b.*)?|zusammenfassung|rückblick|was bisher geschah)$/,
  ],
  [
    "intro",
    /^(intro(duction)?|op ?\d*|opening( (credits|theme|titles|song|sequence))?|main titles?|title sequence|vorspann)$/,
  ],
  [
    "credits",
    /^(ed ?\d*|ending( (credits|theme|song))?|end(ing)? credits|credits|closing( credits)?|outro|abspann)$/,
  ],
  ["preview", /^(preview|next episode( preview)?|next time|vorschau)$/],
]

function chapterName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^[\s\d.:)\]\-–—]+/, "")
    .replace(/[\s.:\-–—]+$/, "")
    .replace(/\s+/g, " ")
}

/** Detect skip segments from parsed `MediaChapter` markers. */
export function detectChapterSegments(
  chapters: readonly MediaChapter[],
  duration: number,
): StoredMediaSegment[] {
  if (duration <= 0) return []
  const found: StoredMediaSegment[] = []
  for (const chapter of chapters) {
    const { startSeconds: start, endSeconds: end, title: name } = chapter
    if (!name) continue
    const kind = CHAPTER_KINDS.find(([, pattern]) =>
      pattern.test(chapterName(name)),
    )?.[0]
    if (!kind || end - start < 3) continue
    const early = kind === "intro" || kind === "recap"
    if (early !== start < duration / 2) continue
    if (found.some((segment) => segment.kind === kind)) continue
    found.push({
      kind,
      start,
      end: Math.min(end, duration),
      source: "chapters",
    })
  }
  return found
}

async function chapterSegments(
  item: MediaItemRow,
  signal: AbortSignal,
): Promise<StoredMediaSegment[]> {
  const duration = durationOf(item)
  if (item.probe?.chapters !== undefined) {
    return detectChapterSegments(item.probe.chapters, duration)
  }
  const lines: string[] = []
  await runProcess({
    name: "ffprobe",
    command: env.MATINEE_FFPROBE_PATH,
    args: ["-v", "error", "-print_format", "json", "-show_chapters", item.path],
    timeoutMs: CHAPTERS_TIMEOUT_MS,
    signal,
    onStdoutLine: (line) => lines.push(line),
  })
  let json: SchemaBoundaryInput
  try {
    json = JSON.parse(lines.join("\n"))
  } catch {
    return []
  }
  const chapters: MediaChapter[] = []
  for (const chapter of Chapters.parse(json).chapters) {
    const start = chapter.start_time
    const end = chapter.end_time
    if (start === undefined || end === undefined || start < 0 || end <= start)
      continue
    chapters.push({
      title: chapter.tags?.title?.trim() || null,
      startSeconds: start,
      endSeconds: end,
    })
  }
  return detectChapterSegments(chapters, duration)
}

type Fingerprints = {
  head: Uint32Array
  tail: Uint32Array
  tailStart: number
}

async function fingerprint(
  item: MediaItemRow,
  audioIndex: number,
  start: number,
  seconds: number,
  signal: AbortSignal,
): Promise<Uint32Array> {
  const chunks: Buffer[] = []
  await runProcess({
    name: "ffmpeg",
    command: env.MATINEE_FFMPEG_PATH,
    args: [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      ...(start > 0 ? ["-ss", String(start)] : []),
      "-t",
      String(seconds),
      "-i",
      item.path,
      "-map",
      `0:${audioIndex}`,
      "-ac",
      "2",
      "-f",
      "chromaprint",
      "-fp_format",
      "raw",
      "-",
    ],
    timeoutMs: FINGERPRINT_TIMEOUT_MS,
    signal,
    priority: 10,
    idleIo: true,
    onStdoutData: (chunk) => chunks.push(chunk),
  })
  const bytes = Buffer.concat(chunks)
  const points = new Uint32Array(Math.floor(bytes.length / 4))
  for (let i = 0; i < points.length; i++) points[i] = bytes.readUInt32LE(i * 4)
  return points
}

async function fingerprints(
  item: MediaItemRow,
  signal: AbortSignal,
): Promise<Fingerprints | null> {
  const audio = audioOf(item)
  const duration = durationOf(item)
  if (!audio || duration <= 0) return null
  const seconds = Math.min(duration * REGION_SHARE, REGION_MAX_SECONDS)
  const tailStart = duration - seconds
  const head = await fingerprint(item, audio.index, 0, seconds, signal)
  const tail = await fingerprint(item, audio.index, tailStart, seconds, signal)
  return { head, tail, tailStart }
}

function sharedIntro(
  a: Fingerprints,
  b: Fingerprints,
): StoredMediaSegment | null {
  const shared = sharedAudio(a.head, b.head)?.a
  if (!shared) return null
  const length = shared.end - shared.start
  if (length < INTRO_SECONDS.min || length > INTRO_SECONDS.max) return null
  const start = shared.start < 1 ? 0 : shared.start
  return { kind: "intro", start, end: shared.end, source: "audio" }
}

function sharedCredits(
  a: Fingerprints,
  b: Fingerprints,
  duration: number,
): StoredMediaSegment | null {
  const shared = sharedAudio(a.tail, b.tail)?.a
  if (!shared) return null
  const length = shared.end - shared.start
  if (length < CREDITS_SECONDS.min || length > CREDITS_SECONDS.max) return null
  const end = a.tailStart + shared.end
  return {
    kind: "credits",
    start: a.tailStart + shared.start,
    end: duration - end < END_SLACK_SECONDS ? duration : end,
    source: "audio",
  }
}

type Span = { start: number; end: number }

const SILENCE_START = /silence_start: (-?[\d.]+)/
const SILENCE_END = /silence_end: (-?[\d.]+)/

async function silences(
  item: MediaItemRow,
  audioIndex: number,
  from: number,
  seconds: number,
  signal: AbortSignal,
): Promise<Span[]> {
  const found: Span[] = []
  let start: number | null = null
  const at = (match: RegExpExecArray | null) =>
    match ? from + Math.max(0, Number(match[1])) : null
  await runProcess({
    name: "ffmpeg",
    command: env.MATINEE_FFMPEG_PATH,
    args: [
      "-hide_banner",
      "-nostats",
      "-nostdin",
      ...(from > 0 ? ["-ss", String(from)] : []),
      "-t",
      String(seconds),
      "-i",
      item.path,
      "-map",
      `0:${audioIndex}`,
      "-af",
      `silencedetect=noise=${SILENCE_DB}dB:duration=${SILENCE_SECONDS}`,
      "-f",
      "null",
      "-",
    ],
    timeoutMs: SILENCE_TIMEOUT_MS,
    signal,
    priority: 10,
    idleIo: true,
    onStderrLine: (line) => {
      start = at(SILENCE_START.exec(line)) ?? start
      const end = at(SILENCE_END.exec(line))
      if (end !== null && start !== null) {
        found.push({ start, end })
        start = null
      }
    },
  })
  if (start !== null) found.push({ start, end: from + seconds })
  return found
}

function closest<T>(
  list: readonly T[],
  to: number,
  time: (value: T) => number,
): T | undefined {
  let best: T | undefined
  for (const value of list) {
    if (
      best === undefined ||
      Math.abs(time(value) - to) < Math.abs(time(best) - to)
    ) {
      best = value
    }
  }
  return best
}

async function edgeAfter(
  item: MediaItemRow,
  audioIndex: number,
  end: number,
  signal: AbortSignal,
): Promise<number> {
  const from = Math.max(0, end - SILENCE_REACH_SECONDS)
  const quiet = await silences(
    item,
    audioIndex,
    from,
    end + SILENCE_REACH_SECONDS - from,
    signal,
  )
  const silence = closest(quiet, end, (span) => span.start)
  signal.throwIfAborted()
  const keyframes = await keyframesNear(item, silence?.start ?? end)
  const cuts = keyframes
    ? [keyframes.before, keyframes.after].filter((cut) => cut !== null)
    : []
  if (silence) {
    return (
      cuts.find(
        (cut) => cut >= silence.start - 0.001 && cut <= silence.end + 0.001,
      ) ?? silence.start
    )
  }
  const cut = closest(cuts, end, (cut) => cut)
  return cut !== undefined && Math.abs(cut - end) <= CUT_REACH_SECONDS
    ? cut
    : end
}

async function settled(
  item: MediaItemRow,
  segment: StoredMediaSegment,
  signal: AbortSignal,
): Promise<StoredMediaSegment> {
  const audio = audioOf(item)
  if (!audio || durationOf(item) - segment.end < END_SLACK_SECONDS) {
    return segment
  }
  const end = await edgeAfter(item, audio.index, segment.end, signal).catch(
    unreadable(item, segment.end),
  )
  return end > segment.start ? { ...segment, end } : segment
}

function unreadable<T>(item: MediaItemRow, instead: T) {
  return (cause: unknown): T => {
    if (processFailureKind(cause) !== "exit") throw cause
    log.warn(
      `Couldn't read ${item.relativePath} for its intro and credits`,
      cause,
    )
    return instead
  }
}

async function seasonFiles(job: SeasonJob) {
  // ACCESS: A background job over every library, for any viewer later.
  return db
    .select({ item: mediaItem, found: mediaSegments })
    .from(mediaItem)
    .leftJoin(mediaSegments, eq(mediaSegments.mediaItemId, mediaItem.id))
    .where(
      and(
        eq(mediaItem.titleId, job.titleId),
        eq(mediaItem.seasonNumber, job.seasonNumber),
      ),
    )
    .orderBy(...episodeOrder)
}

function current(
  found: MediaSegmentsRow | null,
  item: MediaItemRow,
  peers: number,
): boolean {
  return (
    found !== null &&
    found.version === SEGMENTS_VERSION &&
    sameFile(found, item) &&
    found.peers >= peers
  )
}

type PeerEpisode = {
  item: MediaItemRow
  earlier: boolean
}

async function sharedWithPeers(
  item: MediaItemRow,
  peers: readonly PeerEpisode[],
  printsOf: (item: MediaItemRow) => Promise<Fingerprints | null>,
): Promise<StoredMediaSegment[]> {
  const own = await printsOf(item)
  if (!own) return []
  const length = (segment: StoredMediaSegment | null) =>
    segment ? segment.end - segment.start : 0
  let intro: StoredMediaSegment | null = null
  let credits: StoredMediaSegment | null = null
  let introMatchedEarlier = false
  let creditsMatchedEarlier = false
  for (const peer of peers) {
    const theirs = await printsOf(peer.item)
    if (!theirs) continue
    const nextIntro = sharedIntro(own, theirs)
    if (nextIntro) {
      if (peer.earlier) introMatchedEarlier = true
      if (length(nextIntro) > length(intro)) intro = nextIntro
    }
    const nextCredits = sharedCredits(own, theirs, durationOf(item))
    if (nextCredits) {
      if (peer.earlier) creditsMatchedEarlier = true
      if (length(nextCredits) > length(credits)) credits = nextCredits
    }
  }
  const results: StoredMediaSegment[] = []
  if (intro) results.push({ ...intro, firstAppearance: !introMatchedEarlier })
  if (credits)
    results.push({ ...credits, firstAppearance: !creditsMatchedEarlier })
  return results
}

/**
 * Mark `firstAppearance` on chapter-derived segments in a season: true when
 * this is the first episode in the season (`episodeIndex === 0`) or no earlier
 * episode in the season carried a segment of the same kind.
 */
export function markChapterFirstAppearances(
  segments: readonly StoredMediaSegment[],
  episodeIndex: number,
  seenEarlierKinds: ReadonlySet<MediaSegmentKind>,
): StoredMediaSegment[] {
  return segments.map((segment) =>
    segment.source === "chapters"
      ? {
          ...segment,
          firstAppearance:
            episodeIndex === 0 || !seenEarlierKinds.has(segment.kind),
        }
      : segment,
  )
}

async function saveIfUnchanged(
  item: MediaItemRow,
  merged: StoredMediaSegment[],
  peers: number,
): Promise<void> {
  // ACCESS: The file is one already loaded by the background job.
  const [now] = await db
    .select({
      sizeBytes: mediaItem.sizeBytes,
      modifiedAt: mediaItem.modifiedAt,
    })
    .from(mediaItem)
    .where(eq(mediaItem.id, item.id))
  if (!now || !sameFile(now, item)) return
  const values = {
    mediaItemId: item.id,
    sizeBytes: item.sizeBytes,
    modifiedAt: item.modifiedAt,
    version: SEGMENTS_VERSION,
    segments: merged,
    peers,
    analyzedAt: new Date(),
  }
  await db
    .insert(mediaSegments)
    .values(values)
    .onConflictDoUpdate({ target: mediaSegments.mediaItemId, set: values })
}

/** Look at the season's episodes that changed, or that have more to compare with now. */
export async function findSeason(
  job: SeasonJob,
  signal: AbortSignal,
): Promise<void> {
  const rows = await seasonFiles(job)
  const files = rows.filter(
    (row) => row.item.probe !== null && durationOf(row.item) > 0,
  )
  const audible = files.filter((row) => audioOf(row.item) !== null)
  const peersFor = (item: MediaItemRow) =>
    audioOf(item) ? Math.min(MAX_PEERS, audible.length - 1) : 0
  const due = files.filter(
    (row) => !current(row.found, row.item, peersFor(row.item)),
  )
  if (due.length === 0) return

  const prints = new Map<string, Promise<Fingerprints | null>>()
  const printsOf = (item: MediaItemRow) => {
    let pending = prints.get(item.id)
    if (!pending) {
      pending = fingerprints(item, signal).catch(unreadable(item, null))
      prints.set(item.id, pending)
    }
    return pending
  }

  const dueIds = new Set(due.map((row) => row.item.id))
  const seenEarlierKinds = new Set<MediaSegmentKind>()

  for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
    const entry = files[fileIndex]
    if (!entry) continue
    const { item, found } = entry
    const existing = found ? readStoredSegments(found.segments) : []
    if (!dueIds.has(item.id)) {
      for (const segment of existing) seenEarlierKinds.add(segment.kind)
      continue
    }
    signal.throwIfAborted()
    const rawChapters = await chapterSegments(item, signal).catch(
      unreadable<StoredMediaSegment[]>(item, []),
    )
    const detected = markChapterFirstAppearances(
      rawChapters,
      fileIndex,
      seenEarlierKinds,
    )
    const has = (kind: MediaSegmentKind) =>
      detected.some((segment) => segment.kind === kind)
    const index = audible.findIndex((row) => row.item.id === item.id)
    const peers: PeerEpisode[] = audible
      .map((row, at) => ({
        item: row.item,
        earlier: at < index,
        distance: Math.abs(at - index),
      }))
      .filter(({ distance }) => index >= 0 && distance > 0)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_PEERS)
      .map(({ item: peerItem, earlier }) => ({ item: peerItem, earlier }))
    if (peers.length > 0 && (!has("intro") || !has("credits"))) {
      const shared = await sharedWithPeers(item, peers, printsOf)
      for (const segment of shared) {
        if (has(segment.kind)) continue
        detected.push(await settled(item, segment, signal))
      }
    }
    const merged = preserveManualSegments(existing, detected)
    for (const segment of merged) seenEarlierKinds.add(segment.kind)
    await saveIfUnchanged(item, merged, peers.length)
  }
}

/** Detect chapter-based segments (such as closing credits / post-credits) on a movie. */
export async function findMovie(
  job: MovieJob,
  signal: AbortSignal,
): Promise<void> {
  // ACCESS: A background job over every library, for any viewer later.
  const [row] = await db
    .select({ item: mediaItem, found: mediaSegments })
    .from(mediaItem)
    .leftJoin(mediaSegments, eq(mediaSegments.mediaItemId, mediaItem.id))
    .where(eq(mediaItem.id, job.mediaItemId))
  if (!row || row.item.probe === null || durationOf(row.item) <= 0) return
  if (current(row.found, row.item, 0)) return

  signal.throwIfAborted()
  const existing = row.found ? readStoredSegments(row.found.segments) : []
  const chapters = await chapterSegments(row.item, signal).catch(
    unreadable<StoredMediaSegment[]>(row.item, []),
  )
  const detected = chapters.map((segment) => ({
    ...segment,
    firstAppearance: true,
  }))
  const merged = preserveManualSegments(existing, detected)
  await saveIfUnchanged(row.item, merged, 0)
}
