import { defineMessages } from "../../catalog"

export default defineMessages("playbackRules", {
  // The playback rules panel under Settings -> Playback rules.
  "playbackRules.loadFailed": "Couldn't load the playback rules. {error}",
  "playbackRules.checkFields": "Check the fields.",
  "playbackRules.thresholds.title": "Thresholds",
  "playbackRules.watchedPercent": "Mark as watched at (%)",
  "playbackRules.watchedPercent.note":
    "Share of a video watched before it counts as completed and clears from Continue Watching (50-99).",
  "playbackRules.resumeMinSeconds": "Minimum resume position (seconds)",
  "playbackRules.resumeMinSeconds.note":
    "Playback before this point starts from the beginning and stays off Continue Watching (5-600).",
  "playbackRules.playMinSeconds": "Minimum watch time for a play (seconds)",
  "playbackRules.playMinSeconds.note":
    "Sessions shorter than this are left out of play counts, statistics, and history unless completed (10-600).",
  "playbackRules.staleness.title": "Shelf cutoffs",
  "playbackRules.continueWatchingCutoffDays": "Continue Watching cutoff (days)",
  "playbackRules.continueWatchingCutoffDays.note":
    "Hide paused items older than this many days from Continue Watching. Leave empty for no limit.",
  "playbackRules.nextUpCutoffDays": "Next Up cutoff (days)",
  "playbackRules.nextUpCutoffDays.note":
    "Hide shows whose last completed episode is older than this many days from Next Up. Leave empty for no limit.",
  "playbackRules.unlimited": "No limit",
})
