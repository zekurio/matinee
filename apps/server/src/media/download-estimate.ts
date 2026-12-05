import {
  type AudioStream,
  type DownloadAudio,
  downloadAudioBitrate,
  type DownloadSpec,
  type MediaProbe,
  type VideoStream,
} from "@matinee/contracts"

/*
 * About how big a download comes out, from the file's probe and the spec
 * alone. Both the plan a dialog shows and a whole show's sizes come from
 * here, so they agree.
 */

// MP4 headers and fragment boxes, on top of the streams.
const CONTAINER_OVERHEAD = 1.02

/**
 * About what a track takes, for guessing a download's size: probes rarely
 * give audio rates, so these are common rates of each codec.
 */
function nominalBitrate(stream: AudioStream): number {
  const channels = stream.channels ?? 2
  const surround = channels > 2
  const profile = stream.profile ?? ""
  switch (stream.codec) {
    case "truehd":
    case "mlp":
      return surround ? 3_000_000 : 1_500_000
    case "dts":
      if (/MA|HRA|HD/.test(profile)) return 3_000_000
      return surround ? 1_509_000 : 768_000
    case "flac":
    case "alac":
      return 350_000 * channels
    case "eac3":
      return surround ? 640_000 : 224_000
    case "ac3":
      return surround ? 448_000 : 192_000
    case "mp3":
      return 192_000
    case "aac":
    case "opus":
    case "vorbis":
      return 64_000 * channels
    default:
      return stream.codec.startsWith("pcm_")
        ? 768_000 * channels
        : 128_000 * channels
  }
}

/** The file's bit rate, from its probe or else its size and length. */
export function fileBitrate(
  probe: MediaProbe,
  sizeBytes: number,
  duration: number,
): number {
  return probe.format.bitRate ?? Math.round((sizeBytes * 8) / duration)
}

/** The video's bit rate, or what's left of the file's for it. */
export function videoBitrate(
  video: VideoStream,
  fileRate: number,
  audio: readonly AudioStream[],
): number {
  if (video.bitRate) return video.bitRate
  const sound = audio.reduce((sum, stream) => sum + nominalBitrate(stream), 0)
  return Math.max(fileRate - sound, fileRate / 2)
}

/** The rate an encode aims for: never above the source's, which would only spend space. */
export function encodeBitrate(wanted: number, sourceRate: number): number {
  return Math.round(Math.min(wanted, sourceRate))
}

/**
 * A kept track's share of what the file's bit rate leaves after the
 * video, in the proportions `nominalBitrate` gives.
 */
function keptAudioBitrate(
  stream: AudioStream,
  all: readonly AudioStream[],
  fileRate: number,
  video: VideoStream,
): number {
  const nominal = nominalBitrate(stream)
  if (!video.bitRate) return nominal
  const total = all.reduce((sum, entry) => sum + nominalBitrate(entry), 0)
  const left = fileRate - video.bitRate
  return left > 0 && total > 0 ? (nominal / total) * left : nominal
}

/**
 * What an audio track of a download takes: a conversion's rate, at no
 * more channels than the source has, as `buildDownloadAudio` sets it, or
 * a kept track's share of the file.
 */
function audioBitrate(
  stream: AudioStream,
  choice: DownloadAudio,
  probe: MediaProbe,
  fileRate: number,
  video: VideoStream,
): number {
  if (choice.mode === "copy")
    return keptAudioBitrate(stream, probe.audio, fileRate, video)
  const source =
    stream.channels !== null && stream.channels > 0 ? stream.channels : null
  const channels = Math.min(choice.channels, source ?? choice.channels)
  return choice.bitrate ?? downloadAudioBitrate(choice.codec, channels)
}

/**
 * About how many bytes a download of a file with `probe`, `sizeBytes`
 * big, comes to with `spec`. Null without video, a known length, or a
 * track the spec names.
 */
export function estimateDownloadBytes(
  probe: MediaProbe,
  sizeBytes: number,
  spec: DownloadSpec,
): number | null {
  const video = probe.video
  const duration = probe.format.durationSeconds
  if (!video || !duration || duration <= 0) return null
  const fileRate = fileBitrate(probe, sizeBytes, duration)
  const sourceRate = videoBitrate(video, fileRate, probe.audio)
  let rate =
    spec.video.mode === "copy"
      ? sourceRate
      : encodeBitrate(spec.video.bitrate, sourceRate)
  for (const choice of spec.audio) {
    const stream = probe.audio.find((entry) => entry.index === choice.index)
    if (!stream) return null
    rate += audioBitrate(stream, choice, probe, fileRate, video)
  }
  return Math.round(((rate * duration) / 8) * CONTAINER_OVERHEAD)
}
