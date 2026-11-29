import { defineMessages } from "../../catalog"

export default defineMessages("resume", {
  // The resume panel under Settings → Resume, after Jellyfin's.
  "resume.loadFailed": "Couldn't load the resume settings. {error}",
  "resume.checkFields": "Check the fields.",
  "resume.title": "Resume",
  "resume.description":
    "Where stopping a video leaves it, for everyone on the server.",
  "resume.minPercent": "Minimum resume percentage",
  "resume.minPercent.hint":
    "Stopped before this share of its runtime, a video starts from the beginning next time.",
  "resume.maxPercent": "Maximum resume percentage",
  "resume.maxPercent.hint": "Stopped after this share, a video is watched.",
  "resume.minDuration": "Shortest video to resume, in seconds",
  "resume.minDuration.hint":
    "A shorter video has no resume point. Stopped after the minimum, it's watched.",
})
