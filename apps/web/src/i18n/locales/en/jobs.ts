import { defineMessages, plural } from "../../catalog"

export default defineMessages("jobs", {
  "jobs.task.dispatch-requests.name": "Send requests",
  "jobs.task.dispatch-requests.description":
    "Find accepted requests waiting to be sent, and send again the ones whose connection was out of reach once it answers.",
  "jobs.task.poll-requests.name": "Read request progress",
  "jobs.task.poll-requests.description":
    "Check active requests through each connection once.",
  "jobs.task.reconcile-requests.name": "Reconcile request arrivals",
  "jobs.task.reconcile-requests.description":
    "Find playable films and seasons for accepted requests.",

  "jobs.queue.request-dispatch.name": "Request delivery",
  "jobs.queue.request-dispatch.description":
    "Send accepted titles to their library connection.",
  "jobs.queue.request-progress.name": "Request progress",
  "jobs.queue.request-progress.description":
    "Check progress for titles on their way.",
  "jobs.queue.request-arrival.name": "Request arrivals",
  "jobs.queue.request-arrival.description":
    "Match library arrivals to their requests.",
  "jobs.queue.catalog.name": "Catalog",
  "jobs.queue.catalog.description":
    "Refresh cached catalog and Discover responses.",
  "jobs.queue.title-features.name": "Title features",
  "jobs.queue.title-features.description":
    "Fetch the genres, keywords, and people of titles from TMDB, for recommendations.",
  "jobs.queue.recommendations.name": "Recommendations",
  "jobs.queue.recommendations.description":
    "Work out each person's recommendations from what they watched.",

  // The jobs panel under Settings → Jobs.
  "jobs.queues": "Background work",
  "jobs.loadFailed": "Couldn't load the jobs. {error}",
  "jobs.retry": "Try again",

  // The labels over a row's facts.
  "jobs.fact.status": "Status",
  "jobs.fact.lastRun": "Last run",
  "jobs.fact.currentRun": "Current run",
  "jobs.fact.nextRun": "Next run",

  // Queues, by their id. The server sends the same words in English.
  "jobs.queue.library-scan.name": "Library scans",
  "jobs.queue.library-scan.description":
    "Walk library folders for new, changed, and removed files.",
  "jobs.queue.media-probe.name": "Media info",
  "jobs.queue.media-probe.description":
    "Read the streams of new and changed files with ffprobe.",
  "jobs.queue.metadata.name": "Metadata",
  "jobs.queue.metadata.description":
    "Fetch details, artwork, and episodes from TMDB or TheTVDB.",
  "jobs.queue.thumbnails.name": "Thumbnails",
  "jobs.queue.thumbnails.description":
    "Take a frame from videos that have no artwork.",
  "jobs.queue.subtitle-prepare.name": "Prepare subtitles",
  "jobs.queue.subtitle-prepare.description":
    "Cache indexed text subtitles without reading video streams.",
  "jobs.task.prepare-subtitles.name": "Prepare subtitles",
  "jobs.task.prepare-subtitles.description":
    "Cache indexed text subtitles and delete outputs of removed or changed files. Picture subtitles stay on demand.",
  "jobs.queue.trickplay.name": "Trickplay images",
  "jobs.queue.trickplay.description":
    "Make the thumbnails the seek bar shows while scrubbing.",
  "jobs.queue.media-segments.name": "Intros and credits",
  "jobs.queue.media-segments.description":
    "Find the intro and credits of each episode, for Skip intro and for offering the next episode while the credits roll.",
  "jobs.queue.artwork.name": "Artwork",
  "jobs.queue.artwork.description":
    "Download images from the metadata provider, scale them, and read their blurred placeholders.",
  "jobs.queue.subtitle-fonts.name": "Subtitle fonts",
  "jobs.queue.subtitle-fonts.description":
    "Extract font attachments for styled subtitles.",
  "jobs.queue.subtitles.name": "Subtitles",
  "jobs.queue.subtitles.description":
    "Convert subtitles to WebVTT, and copy PGS subtitles out of videos.",
  "jobs.queue.avatars.name": "Profile pictures",
  "jobs.queue.avatars.description":
    "Crop and scale the pictures people upload.",
  "jobs.queue.downloads.name": "Download encodes",
  "jobs.queue.downloads.description":
    "Encode the video of downloads in another size or codec, while the app or browser fetches them.",
  "jobs.queue.download-copies.name": "Download copies",
  "jobs.queue.download-copies.description":
    "Put together downloads that keep their video as it is, while the app or browser fetches them.",
  "jobs.queue.webhooks.name": "Webhooks",
  "jobs.queue.webhooks.description":
    "Deliver outbound notifications to configured webhook targets.",

  // A queue's row, joined with " · ".
  "jobs.queue.running": "{active} of {concurrency} running",
  "jobs.queue.waiting": plural({
    one: "{count} waiting",
    other: "{count} waiting",
  }),
  "jobs.queue.idle": "Idle",
  "jobs.queue.done": plural({ one: "{count} done", other: "{count} done" }),
  "jobs.queue.failed": plural({
    one: "{count} failed",
    other: "{count} failed",
  }),
  "jobs.queue.paused": "Paused",
  "jobs.queue.actions": "{queue} actions",
  "jobs.queue.details": "Details",
  "jobs.queue.pause": "Pause",
  "jobs.queue.resume": "Resume",
  "jobs.queue.clear": "Clear waiting jobs",
  "jobs.queue.pauseFailed": "Couldn't pause {queue}",
  "jobs.queue.resumeFailed": "Couldn't resume {queue}",
  "jobs.queue.clearFailed": "Couldn't clear {queue}",

  // Scheduled tasks, by their id. The server sends the same words in
  // English; it fills in the cache limits of clean-transcodes itself.
  "jobs.task.scan-libraries.name": "Scan libraries",
  "jobs.task.scan-libraries.description":
    "Look for new, changed, and removed files in every library, for changes the folder watcher can't see, like a network share written by another host.",
  "jobs.task.refresh-metadata.name": "Refresh metadata",
  "jobs.task.refresh-metadata.description":
    "Fetch metadata for titles without a match and for ones that went stale, for new episodes and artwork.",
  "jobs.task.probe-media.name": "Read media info",
  "jobs.task.probe-media.description":
    "Run ffprobe on files that weren't read yet. Scans queue their new files on their own.",
  "jobs.task.prefetch-artwork.name": "Fetch artwork",
  "jobs.task.prefetch-artwork.description":
    "Download images the server has no blurred placeholder for yet, posters and backdrops first. Metadata fetches queue their images on their own; this catches up after a restart or a failed download.",
  "jobs.task.prepare-discover.name": "Prepare Discover",
  "jobs.task.prepare-discover.description":
    "Read Discover's rows ahead and fetch their posters, so they show their blurred placeholders the first time someone opens Discover.",
  "jobs.task.recommend-titles.name": "Update recommendations",
  "jobs.task.recommend-titles.description":
    "Work out recommendations again for people who watched something since, or whose list is a day old. Finishing a title or marking a favorite queues the person on its own.",
  "jobs.task.make-trickplay.name": "Make trickplay images",
  "jobs.task.make-trickplay.description":
    "Make the seek bar's thumbnails for videos without them, or whose file or settings changed, newest first. Scans queue their new files on their own. Also deletes the images of files that are gone.",
  "jobs.task.find-segments.name": "Find intros and credits",
  "jobs.task.find-segments.description":
    "Look for the intro and credits of episodes not looked at yet, or whose file changed, in their chapters and in the audio they share with their season. Scans queue their new files on their own.",
  "jobs.task.clean-transcodes.name": "Clean up encodes",
  "jobs.task.clean-sessions.name": "Delete expired sessions",
  "jobs.task.clean-sessions.description":
    "Remove sign-ins that expired from the database.",
  "jobs.task.forget-detached-watch-state.name":
    "Forget watch state of removed files",
  "jobs.task.forget-detached-watch-state.description":
    "Delete what users had on files that went 90 days ago and never came back, such as a release that wasn't replaced.",
  "jobs.task.forget-browsed-pages.name": "Forget browsed catalog pages",
  "jobs.task.forget-browsed-pages.description":
    "Delete pages of the filtered catalog and search results that nobody opened for a week.",

  "jobs.task.sync-oidc-accounts.name": "Sync provider accounts",
  "jobs.task.sync-oidc-accounts.description":
    "Refresh roles, pictures, and access from the sign-in provider for accounts with a refresh token.",

  // A task's row.
  "jobs.task.neverRan": "Hasn't run yet",
  "jobs.task.took": "Took {took}",
  "jobs.task.cancelledAfter": "Cancelled after {took}",
  "jobs.task.failed": "Failed",
  "jobs.task.failedWith": "Failed: {error}",
  "jobs.task.failedUnknown": "This failed. The server log has the details.",
  "jobs.task.running": "Running…",
  "jobs.task.started": "Started {when}",
  "jobs.task.percent": "{percent}%",
  "jobs.task.progress": "{task} progress",
  "jobs.task.run": "Run now",
  "jobs.task.cancel": "Cancel",
  "jobs.task.startFailed": "Couldn't start {task}",
  "jobs.task.cancelFailed": "Couldn't cancel {task}",

  // When a task runs, in a sentence.
  "jobs.schedule.manual": "Runs when you start it",
  "jobs.schedule.atStartup": "Runs at startup",
  "jobs.schedule.afterStartup": "Runs {delay} after startup",
  // {every} is one of the four below, like "Every 5 minutes".
  "jobs.schedule.every.atStartup": "{every} and at startup",
  "jobs.schedule.every.afterStartup": "{every} and {delay} after startup",
  "jobs.schedule.everySeconds": plural({
    one: "Every second",
    other: "Every {count} seconds",
  }),
  "jobs.schedule.everyMinutes": plural({
    one: "Every minute",
    other: "Every {count} minutes",
  }),
  "jobs.schedule.everyHours": plural({
    one: "Every hour",
    other: "Every {count} hours",
  }),
  "jobs.schedule.everyDays": plural({
    one: "Every day",
    other: "Every {count} days",
  }),
  "jobs.schedule.notScheduled": "Not scheduled",
  "jobs.schedule.afterThisRun": "After this run",

  // How many jobs each queue runs at once.
  "jobs.concurrency": "Concurrency",
  // The Android app shows this beside its concurrency stepper.
  "jobs.concurrency.limits": "Default {default}, max {max}.",
  "jobs.concurrency.decrease": "Decrease {queue}",
  "jobs.concurrency.increase": "Increase {queue}",
  "jobs.concurrency.atOnce": plural({
    one: "{count} job at once",
    other: "{count} jobs at once",
  }),

  // A queue's details dialog.
  "jobs.details.running": "Running",
  "jobs.details.nothingRunning": "Nothing is running.",
  "jobs.details.pausedNothingRunning": "Paused. Nothing is running.",
  "jobs.details.runningFor": "For {span}",
  "jobs.details.failures": "Recent failures",
  "jobs.details.noFailures": "None since the server started.",
  "jobs.details.kept": "The last five since the server started.",
  "jobs.details.retryOnRestart":
    "The last five since the server started. Each is tried again after the server restarts.",
  "jobs.details.retryAfter":
    "The last five since the server started. Each is tried again after {span}.",
})
