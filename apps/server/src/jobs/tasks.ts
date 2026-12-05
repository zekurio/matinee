import { library } from "@matinee/db"
import { asc } from "drizzle-orm"

import { deleteAllExpired } from "../auth/expired"
import { deleteExpiredInvites } from "../auth/invites"
import { syncOidcAccounts } from "../auth/oidc-refresh"
import { deleteExpiredRecoveryLinks } from "../auth/recovery"
import { deleteExpiredSessions } from "../auth/session"
import { CACHE_HOURS, forgetStaleCache } from "../catalog/cache"
import { prepareDiscover } from "../catalog/discover"
import { db, nullsFirst } from "../db"
import { env } from "../env"
import { DETACHED_DAYS, forgetDetachedWatchState } from "../library/detached"
import { scans } from "../library/scanner"
import { log } from "../log"
import { prefetchArtwork, sweepUnusedArtwork } from "../media/artwork-sweep"
import { sweepDownloads } from "../media/downloads"
import { sweepTranscodes } from "../media/hls"
import { probeMissing } from "../media/probe"
import { findMissingSegments } from "../media/segments"
import { sweepSubtitleFonts } from "../media/subtitle-fonts"
import { prepareMissingSubtitles } from "../media/subtitles"
import { makeMissingTrickplay, sweepTrickplay } from "../media/trickplay"
import { refreshMetadata } from "../metadata/refresh"
import { events } from "../realtime/events"
import { queueStaleRecommendations } from "../recommendations/compute"
import { forgetUnusedTitleFeatures } from "../recommendations/features"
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

/** Full scans of every library, the longest unscanned first. */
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
      .orderBy(nullsFirst(asc(library.lastScannedAt)))
    let done = 0
    const scanned = rows.map((row) =>
      scans
        .run({ libraryId: row.id, targets: null, regroup: false })
        .catch(() => {
          // Logged by the queue.
        })
        .finally(() => progress(++done / rows.length)),
    )
    signal.addEventListener("abort", () => {
      for (const row of rows) scans.cancel(row.id)
    })
    await Promise.all(scanned)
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
    await forgetUnusedTitleFeatures()
    await queueStaleRecommendations()
  },
}

const fetchArtwork: TaskDefinition = {
  id: "prefetch-artwork",
  name: "Fetch artwork",
  description:
    "Download images the server has no blurred placeholder for yet, posters and backdrops first. Metadata fetches queue their images on their own; this catches up after a restart or a failed download. Also removes uncredited people and old unused provider images.",
  queue: "artwork",
  // After the startup metadata fetch has had a head start.
  startupDelayMs: MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: async (context) => {
    await sweepUnusedArtwork()
    await prefetchArtwork(context)
  },
}

const prepareSubtitles: TaskDefinition = {
  id: "prepare-subtitles",
  name: "Prepare subtitles",
  description:
    "Cache indexed text subtitles and delete outputs of removed or changed files. Picture subtitles stay on demand.",
  queue: "subtitle-prepare",
  startupDelayMs: MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: async (context) => {
    await sweepSubtitleFonts()
    await prepareMissingSubtitles(context)
  },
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
  description:
    "Remove expired sign-ins, challenges, device codes, and invites from the database.",
  queue: null,
  startupDelayMs: 0,
  intervalMs: 6 * HOUR_MS,
  run: async () => {
    await deleteExpiredSessions()
    // Sign-in challenges, device codes, expired invites, and expired recovery links too.
    await deleteAllExpired()
    await deleteExpiredInvites()
    await deleteExpiredRecoveryLinks()
  },
}

const forgetDetached: TaskDefinition = {
  id: "forget-detached-watch-state",
  name: "Forget watch state of removed files",
  description: `Delete what users had on files that went ${DETACHED_DAYS} days ago and never came back, such as a release that wasn't replaced.`,
  queue: null,
  startupDelayMs: 10 * MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: forgetDetachedWatchState,
}

const forgetBrowsed: TaskDefinition = {
  id: "forget-browsed-pages",
  name: "Forget browsed catalog pages",
  description:
    "Delete browsed catalog pages and searches older than a week, and older cached provider responses after a month.",
  queue: null,
  startupDelayMs: 5 * MINUTE_MS,
  intervalMs: 24 * HOUR_MS,
  run: () => forgetStaleCache(),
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
    // Reads each connection's queue, which is cheap, so progress moves
    // about as often as the connection's own page refreshes it.
    intervalMs: 15_000,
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
