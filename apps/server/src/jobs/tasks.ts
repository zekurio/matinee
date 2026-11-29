import { library } from "@matinee/db"
import { sql } from "drizzle-orm"

import { deleteAllExpired } from "../auth/expired"
import { syncOidcAccounts } from "../auth/oidc-refresh"
import { deleteExpiredSessions } from "../auth/session"
import { CACHE_HOURS, forgetBrowsedPages } from "../catalog/cache"
import { prepareDiscover } from "../catalog/discover"
import { db } from "../db"
import { env } from "../env"
import { DETACHED_DAYS, forgetDetachedWatchState } from "../library/detached"
import { groupingDone, groupingStale } from "../library/grouping"
import { scans } from "../library/scanner"
import { log } from "../log"
import { prefetchArtwork } from "../media/artwork"
import { sweepDownloads } from "../media/downloads"
import { sweepTranscodes } from "../media/hls"
import { probeMissing } from "../media/probe"
import { findMissingSegments } from "../media/segments"
import { prepareMissingSubtitles } from "../media/subtitles"
import { makeMissingTrickplay, sweepTrickplay } from "../media/trickplay"
import { refreshMetadata } from "../metadata/refresh"
import { events } from "../realtime/events"
import { queueStaleRecommendations } from "../recommendations/compute"
import { forgetOldImpressions } from "../recommendations/read"
import { arrivals } from "../requests/arrival"
import { dispatchQueued, retryUnreachable } from "../requests/dispatch"
import { pollProgress } from "../requests/poll"
import type { TaskDefinition } from "./scheduler"

// Queue database work on approval, scope edits and retries without waiting for the sweep.
events.subscribe("requests", () => {
  void dispatchQueued().catch((cause) =>
    log.error("Cannot queue accepted requests", cause),
  )
})

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

/**
 * Full scans of every library, the longest unscanned first. After an
 * upgrade that changed how files group into titles, the first run also
 * regroups every library, once.
 */
const scanLibraries: TaskDefinition = {
  id: "scan-libraries",
  name: "Scan libraries",
  description:
    "Look for new, changed, and removed files in every library, for changes the folder watcher can't see, like a network share written by another host.",
  queue: "library-scan",
  // Files may have arrived while the server was down. Scan once dev
  // restarts and a busy startup have passed.
  startupDelayMs: MINUTE_MS,
  intervalMs:
    env.MATINEE_SCAN_INTERVAL_HOURS > 0
      ? env.MATINEE_SCAN_INTERVAL_HOURS * HOUR_MS
      : null,
  run: async ({ signal, progress }) => {
    const rows = await db
      .select({ id: library.id })
      .from(library)
      .orderBy(sql`${library.lastScannedAt} asc nulls first`)
    const regroup = await groupingStale()
    const startedAt = new Date()
    let done = 0
    const scanned = rows.map((row) =>
      scans
        .run({ libraryId: row.id, targets: null, regroup })
        .catch(() => {
          // Logged by the queue.
        })
        .finally(() => progress(++done / rows.length)),
    )
    signal.addEventListener("abort", () => {
      for (const row of rows) scans.cancel(row.id)
    })
    await Promise.all(scanned)
    if (!regroup || signal.aborted) return
    // A full scan that finishes stamps its library. One that failed or
    // stopped regroups on the next run.
    const behind = await db
      .select({ id: library.id })
      .from(library)
      .where(
        sql`${library.lastScannedAt} is null or ${library.lastScannedAt} < ${startedAt}`,
      )
      .limit(1)
    if (behind.length === 0) await groupingDone()
  },
}

const refreshStale: TaskDefinition = {
  id: "refresh-metadata",
  name: "Refresh metadata",
  description:
    "Fetch metadata for titles without a match and for ones that went stale, for new episodes and artwork.",
  queue: "metadata",
  startupDelayMs: 0,
  intervalMs: 24 * HOUR_MS,
  run: ({ signal }) => refreshMetadata({ signal }),
}

const probeMedia: TaskDefinition = {
  id: "probe-media",
  name: "Read media info",
  description:
    "Run ffprobe on files that weren't read yet. Scans queue their new files on their own.",
  queue: "media-probe",
  startupDelayMs: 0,
  intervalMs: 24 * HOUR_MS,
  run: ({ signal }) => probeMissing({ signal }),
}

const readDiscover: TaskDefinition = {
  id: "prepare-discover",
  name: "Prepare Discover",
  description:
    "Read Discover's rows ahead and fetch their posters, so they show their blurred placeholders the first time someone opens Discover.",
  queue: "artwork",
  startupDelayMs: 2 * MINUTE_MS,
  // As long as a feed stays cached.
  intervalMs: CACHE_HOURS.feed * HOUR_MS,
  run: ({ signal }) => prepareDiscover({ signal }),
}

const recommendTitles: TaskDefinition = {
  id: "recommend-titles",
  name: "Update recommendations",
  description:
    "Work out recommendations again for people who watched something since, or whose list is a day old. Finishing a title or marking a favorite queues the person on its own.",
  queue: "recommendations",
  startupDelayMs: 5 * MINUTE_MS,
  intervalMs: 6 * HOUR_MS,
  run: async () => {
    await forgetOldImpressions()
    await queueStaleRecommendations()
  },
}

const fetchArtwork: TaskDefinition = {
  id: "prefetch-artwork",
  name: "Fetch artwork",
  description:
    "Download images the server has no blurred placeholder for yet, posters and backdrops first. Metadata fetches queue their images on their own; this catches up after a restart or a failed download.",
  queue: "artwork",
  // After the startup metadata fetch has had a head start.
  startupDelayMs: MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: (context) => prefetchArtwork(context),
}

const prepareSubtitles: TaskDefinition = {
  id: "prepare-subtitles",
  name: "Prepare subtitles",
  description:
    "Cache indexed text subtitles and delete outputs of removed or changed files. Picture subtitles stay on demand.",
  queue: "subtitle-prepare",
  startupDelayMs: MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: (context) => prepareMissingSubtitles(context),
}

const makeTrickplay: TaskDefinition = {
  id: "make-trickplay",
  name: "Make trickplay images",
  description:
    "Make the seek bar's thumbnails for videos without them, or whose file or settings changed, newest first. Scans queue their new files on their own. Also deletes the images of files that are gone.",
  queue: "trickplay",
  // Only on its interval, not after every restart: a run can take hours.
  startupDelayMs: null,
  intervalMs: 24 * HOUR_MS,
  run: async ({ signal, progress }) => {
    await sweepTrickplay()
    await makeMissingTrickplay({ signal, progress })
  },
}

const findSegments: TaskDefinition = {
  id: "find-segments",
  name: "Find intros and credits",
  description:
    "Look for the intro and credits of episodes not looked at yet, or whose file changed, in their chapters and in the audio they share with their season. Scans queue their new files on their own.",
  queue: "media-segments",
  startupDelayMs: 5 * MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: ({ signal, progress }) => findMissingSegments({ signal, progress }),
}

const cleanTranscodes: TaskDefinition = {
  id: "clean-transcodes",
  name: "Clean up encodes",
  description: `Delete encodes nobody played for ${env.MATINEE_TRANSCODE_CACHE_HOURS} hours, then the least recently played past ${env.MATINEE_TRANSCODE_CACHE_GB} GB, and downloads nobody fetched from for ${env.MATINEE_TRANSCODE_CACHE_HOURS} hours.`,
  queue: null,
  startupDelayMs: 0,
  intervalMs: 10 * MINUTE_MS,
  run: async () => {
    await sweepTranscodes()
    await sweepDownloads()
  },
}

const cleanSessions: TaskDefinition = {
  id: "clean-sessions",
  name: "Delete expired sessions",
  description: "Remove sign-ins that expired from the database.",
  queue: null,
  startupDelayMs: 0,
  intervalMs: 6 * HOUR_MS,
  run: async () => {
    await deleteExpiredSessions()
    // Sign-in challenges and device codes too, which expire in minutes.
    await deleteAllExpired()
  },
}

const forgetDetached: TaskDefinition = {
  id: "forget-detached-watch-state",
  name: "Forget watch state of removed files and titles",
  description: `Delete what users had on files, and their favorites of titles, that went ${DETACHED_DAYS} days ago and never came back, such as a release that wasn't replaced.`,
  queue: null,
  startupDelayMs: 10 * MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: forgetDetachedWatchState,
}

const forgetBrowsed: TaskDefinition = {
  id: "forget-browsed-pages",
  name: "Forget browsed catalog pages",
  description:
    "Delete pages of the filtered catalog and search results that nobody opened for a week.",
  queue: null,
  startupDelayMs: 5 * MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: () => forgetBrowsedPages(),
}

const syncProviderAccounts: TaskDefinition = {
  id: "sync-oidc-accounts",
  name: "Sync provider accounts",
  description:
    "Refresh roles, pictures, and access from the sign-in provider for accounts with a refresh token.",
  queue: null,
  startupDelayMs: 3 * MINUTE_MS,
  intervalMs: 6 * HOUR_MS,
  run: (context) => syncOidcAccounts(context),
}

/** The scheduled tasks, in the order admins see them. */
export const TASKS: TaskDefinition[] = [
  {
    id: "dispatch-requests",
    name: "Send requests",
    description:
      "Find accepted requests waiting to be sent, and send again the ones whose connection was out of reach once it answers.",
    queue: "request-dispatch",
    startupDelayMs: 0,
    intervalMs: MINUTE_MS,
    run: async () => {
      await retryUnreachable()
      await dispatchQueued()
    },
  },
  {
    id: "poll-requests",
    name: "Read request progress",
    description: "Check active requests through each connection once.",
    queue: "request-progress",
    startupDelayMs: 0,
    intervalMs: MINUTE_MS,
    run: pollProgress,
  },
  {
    id: "reconcile-requests",
    name: "Reconcile request arrivals",
    description: "Find playable films and seasons for accepted requests.",
    queue: "request-arrival",
    startupDelayMs: 0,
    intervalMs: 5 * MINUTE_MS,
    run: async () => {
      await arrivals.run(null)
    },
  },
  scanLibraries,
  refreshStale,
  probeMedia,
  fetchArtwork,
  readDiscover,
  recommendTitles,
  prepareSubtitles,
  makeTrickplay,
  findSegments,
  cleanTranscodes,
  cleanSessions,
  forgetDetached,
  forgetBrowsed,
  syncProviderAccounts,
]
