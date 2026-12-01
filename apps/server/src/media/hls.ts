import { env } from "../env"
import { log } from "../log"
import { onSessionTerminated } from "../stats/live"
import { addEncodeSeconds, trackStream } from "../stats/sessions"
import { transcodingSettings } from "../transcode/settings"
import { createHlsPool, hasSegment, playlist } from "./hls-pool"

export type { Job, Watcher } from "./hls-pool"
export { hasSegment, playlist }

const pool = createHlsPool({
  transcodeDir: () => env.transcodeDir,
  ffmpegPath: () => env.MATINEE_FFMPEG_PATH,
  settings: transcodingSettings,
  trackStream,
  addEncodeSeconds,
  warn: (message, cause) => {
    if (cause === undefined) log.warn(message)
    else log.warn(message, cause)
  },
  cacheHours: () => env.MATINEE_TRANSCODE_CACHE_HOURS,
  cacheGb: () => env.MATINEE_TRANSCODE_CACHE_GB,
})

export const {
  openJob,
  knownJob,
  startWatching,
  segmentPath,
  initPath,
  encodingSessions,
  releaseSession,
  stopEncodes,
  sweepTranscodes,
} = pool

onSessionTerminated((sessionId) => {
  releaseSession(sessionId, 0)
})
