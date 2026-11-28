import type {
  PlaybackNoticeAudio,
  PlaybackNoticeVideo,
  PlaybackStart,
} from "@matinee/contracts"

import { tr } from "@/i18n"
import { toast } from "@/kit/toast"
import { errorMessage } from "@/lib/rpc"

const NOTICE_ID = "playback-notice"
const ERROR_ID = "playback-error"
const SUBTITLES_ID = "subtitles-loading"
// Most tracks are there at once. Only one that keeps the viewer waiting
// gets a toast.
const SUBTITLES_DELAY_MS = 800

// The notice shown for the latest answer, so the same one doesn't repeat
// for each answer that says it again.
let shown: string | null = null

export function dismissPlaybackNotices() {
  shown = null
  toast.dismiss(NOTICE_ID)
  toast.dismiss(ERROR_ID)
  toast.dismiss(SUBTITLES_ID)
}

type Notice = { title: string; description?: string }

/** `Opus stereo`, or `Opus` for a mono track. */
function audioTo(audio: PlaybackNoticeAudio): string {
  return audio.stereo
    ? tr("player.notice.stereo", { codec: audio.codec })
    : audio.codec
}

/** `H.264 1080p`, or `H.264 at original size`. */
function videoTo(video: PlaybackNoticeVideo): string {
  const size =
    video.height === null
      ? tr("player.notice.originalSize")
      : `${video.height}p`
  return `${video.codec} ${size}`
}

/** The toast for an encode that burns in a subtitle, which the viewer picked. */
function burnInNotice(
  video: PlaybackNoticeVideo,
  audio: PlaybackNoticeAudio | null,
): Notice {
  const quality = videoTo(video)
  const { from } = video
  let description: string
  if (audio) {
    const both = { quality, audioFrom: audio.from, audioTo: audioTo(audio) }
    description =
      from === null
        ? tr("player.notice.burnInVideoToAudio", both)
        : tr("player.notice.burnInVideoAudio", { ...both, from })
  } else {
    description =
      from === null
        ? tr("player.notice.burnInVideoTo", { quality })
        : tr("player.notice.burnInVideo", { quality, from })
  }
  return { title: tr("player.notice.burnIn"), description }
}

/** The server's notice for an answer, in the viewer's words. */
function noticeFor(plan: PlaybackStart): Notice | null {
  const notice = plan.notice
  if (!notice) return null
  const { video, audio } = notice
  switch (notice.kind) {
    case "burn-in":
      return video ? burnInNotice(video, audio) : null
    case "stand-in":
      return plan.audio && plan.standIn
        ? {
            title: tr("player.notice.standIn", { format: plan.audio.format }),
            description: tr("player.notice.standInDetail", {
              track: plan.standIn.label,
            }),
          }
        : null
    case "transcode": {
      if (!video) return null
      const quality = videoTo(video)
      return {
        title:
          video.from === null
            ? tr("player.notice.videoTo", { quality })
            : tr("player.notice.video", { from: video.from, quality }),
        description: audio
          ? tr("player.notice.audio", { from: audio.from, to: audioTo(audio) })
          : undefined,
      }
    }
    case "audio":
      return audio
        ? {
            title: tr("player.notice.audioTitle", {
              from: audio.from,
              to: audioTo(audio),
            }),
          }
        : null
  }
}

/**
 * A toast about what the server does for `plan`, in place of the last
 * one, unless it says what the last one did.
 */
export function playbackNotice(plan: PlaybackStart) {
  const notice = noticeFor(plan)
  const key = notice && `${notice.title}\n${notice.description ?? ""}`
  if (key === shown) return
  shown = key
  if (!notice) return
  toast.message(notice.title, {
    id: NOTICE_ID,
    description: notice.description,
    position: "top-center",
  })
}

/**
 * The toast for a subtitle track that is still on its way, such as one the
 * server pulls out of a large file for the first time, which reads all of
 * it. It shows once the track keeps the viewer waiting, and goes when the
 * returned function is called.
 */
export function subtitlesLoadingNotice(): () => void {
  const timer = setTimeout(() => {
    toast.loading(tr("player.notice.subtitles"), {
      id: SUBTITLES_ID,
      position: "top-center",
    })
  }, SUBTITLES_DELAY_MS)
  return () => {
    clearTimeout(timer)
    toast.dismiss(SUBTITLES_ID)
  }
}

/** The toast for a subtitle track the server couldn't burn in. */
export function burnInFailedNotice() {
  toast.error(tr("player.error.burnIn"), {
    id: ERROR_ID,
    description: tr("player.error.burnInDetail"),
    position: "top-center",
  })
}

/** The toast for a quality that didn't play, so the original does. */
export function qualityFailedNotice() {
  toast.error(tr("player.error.revert"), {
    id: ERROR_ID,
    description: tr("player.error.revertToQuality"),
    position: "top-center",
  })
}

/** The toast for a switch or seek the server turned down. */
export function switchFailedNotice(cause: unknown) {
  toast.error(tr("player.error.revert"), {
    id: ERROR_ID,
    description: errorMessage(cause),
    position: "top-center",
  })
}

/** The toast for a source that stopped after it played, with a retry. */
export function lostNotice(retry: () => void) {
  toast.error(tr("player.error.lost"), {
    id: "playback-lost",
    description: tr("player.error.lostDetail"),
    position: "top-center",
    action: { label: tr("player.error.retry"), onClick: retry },
  })
}
