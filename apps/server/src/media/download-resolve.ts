import {
  type DownloadChoices,
  type DownloadSpec,
  type DownloadVideoPreset,
  type DownloadWishes,
  type PlaybackDevice,
  type TranscodeAudioCodec,
  type TranscodeVideoCodec,
  type VideoStream,
  DOWNLOAD_AUDIO_CHANNELS,
  DOWNLOAD_VIDEO_PRESETS,
  canCopyAudio,
  canCopyVideo,
} from "@matinee/contracts"

import { DOWNLOAD_VIDEO_OFF } from "../access/media"
import type { Access } from "../access/policy"
import { DownloadSpecError } from "./download-encode"
import { fileBitrate, videoBitrate } from "./download-estimate"
import {
  decodesAudio,
  decodesVideo,
  playbackAudio,
  shouldKeepHdr,
  type StartFacts,
} from "./playback-start"

/** Downloads use device facts but never the streaming bit rate limit. */
export type DownloadFacts = Omit<StartFacts, "access" | "durationSeconds"> & {
  access: Pick<Access, "transcode">
}

/** Container and device facts for both default selection and form edits. */
export function downloadChoices(
  device: PlaybackDevice,
  wishes: DownloadWishes,
  facts: DownloadFacts,
): DownloadChoices {
  const video = facts.probe.video
  const mkv = wishes.container === "mkv"
  const presets = video
    ? DOWNLOAD_VIDEO_PRESETS.filter(
        (preset) =>
          preset.height <= video.height ||
          Math.round((preset.height * 16) / 9) <= video.width,
      )
    : []
  const smallest = DOWNLOAD_VIDEO_PRESETS.at(-1)
  const codecs = mkv
    ? (["h264", "hevc", "av1"] satisfies TranscodeVideoCodec[]).filter(
        (codec) => facts.videoCodecs.includes(codec),
      )
    : device.encodeVideo.filter((codec) => facts.videoCodecs.includes(codec))
  const conversions = (["aac", "opus"] satisfies TranscodeAudioCodec[]).filter(
    (codec) =>
      facts.audioCodecs.includes(codec) && (mkv || decodesAudio(device, codec)),
  )
  return {
    keepsVideo:
      video !== null &&
      (mkv || (canCopyVideo(video.codec) && decodesVideo(device, video))),
    // A size is no use without a codec to encode it in.
    presets:
      !video || codecs.length === 0
        ? []
        : presets.length || !smallest
          ? presets
          : [smallest],
    codecs,
    hdrCodecs: video?.hdr
      ? codecs.filter((codec) => codec === "hevc" || codec === "av1")
      : [],
    audio: facts.audio.map((track) => {
      const most = track.channels ?? 2
      const counts = DOWNLOAD_AUDIO_CHANNELS.filter(
        (count) => count <= Math.max(most, 1) && (count > 1 || most === 1),
      )
      return {
        track,
        keep:
          mkv ||
          (canCopyAudio(track.codec) && decodesAudio(device, track.codec)),
        conversions: conversions.flatMap((codec) =>
          counts.map((channels) => ({ codec, channels })),
        ),
      }
    }),
    subtitles: facts.subtitles.filter((track) =>
      mkv ? track.delivery !== null : track.delivery === "webvtt",
    ),
    burnIn:
      mkv || codecs.length === 0
        ? []
        : facts.subtitles.filter(
            (track) => track.delivery === "pgs" || track.delivery === "burn-in",
          ),
  }
}

function language(tag: string | null): string | null {
  if (!tag) return null
  try {
    return new Intl.Locale(tag).language
  } catch {
    return tag.toLowerCase()
  }
}

/**
 * Whether the device plays the file as it is: its container, its video,
 * and the audio it would pick, which must be the default track unless the
 * device can switch tracks.
 */
export function originalPlays(
  device: PlaybackDevice,
  facts: Pick<
    DownloadFacts,
    | "probe"
    | "container"
    | "audio"
    | "preferences"
    | "picks"
    | "originalLanguage"
  >,
): boolean {
  const { audio: preferred } = playbackAudio({ device }, facts)
  const primary = facts.audio.find((track) => track.primary) ?? facts.audio[0]
  return (
    (device.containers.includes("*") ||
      device.containers.includes(facts.container)) &&
    (!facts.probe.video || decodesVideo(device, facts.probe.video)) &&
    (!preferred ||
      (decodesAudio(device, preferred.codec) &&
        (device.selectAudio || preferred.index === primary?.index)))
  )
}

/**
 * Whether an encode at `preset` would make `video` smaller: a picture
 * larger than the box `buildDownload` scales into, or a rate above the
 * preset's, by the same reckoning as the size estimate. A rate the probe
 * and the file's length can't tell counts as above.
 */
function presetShrinks(
  video: VideoStream,
  preset: DownloadVideoPreset,
  facts: Pick<DownloadFacts, "probe" | "sizeBytes">,
): boolean {
  const maxWidth = Math.round((preset.height * 16) / 9 / 2) * 2
  if (video.width > maxWidth || video.height > preset.height) return true
  const { format, audio } = facts.probe
  const duration = format.durationSeconds ?? 0
  if (video.bitRate === null && format.bitRate === null && duration <= 0)
    return true
  const rate = videoBitrate(
    video,
    fileBitrate(facts.probe, facts.sizeBytes, duration),
    audio,
  )
  return rate > preset.bitrate
}

/** No filesystem or database work. The existing planner validates the returned spec. */
export function resolveDownload(
  device: PlaybackDevice,
  wishes: DownloadWishes,
  facts: DownloadFacts,
) {
  const video = facts.probe.video
  if (!video)
    throw new DownloadSpecError("Only videos can be downloaded this way.")
  const choices = downloadChoices(device, wishes, facts)
  const { audio: preferred } = playbackAudio({ device }, facts)
  const selected =
    wishes.audio === "all"
      ? preferred
        ? [preferred, ...facts.audio.filter((track) => track !== preferred)]
        : facts.audio
      : wishes.audio === "none"
        ? []
        : wishes.audio === "selected"
          ? wishes.audioIndices.map((index) => {
              const track = facts.audio.find((entry) => entry.index === index)
              if (!track)
                throw new DownloadSpecError(
                  "The selected audio tracks aren't available in this file.",
                )
              return track
            })
          : preferred
            ? [preferred]
            : []
  if (selected.length > 16)
    throw new DownloadSpecError("A download can hold at most 16 audio tracks.")
  const preset =
    wishes.preset ??
    choices.presets.find((entry) => entry.height <= 1080) ??
    choices.presets[0]
  const codec = wishes.codec ?? choices.codecs[0]
  // A preset that wouldn't shrink the video keeps it, unless the wishes
  // name another codec.
  const copy =
    choices.keepsVideo &&
    (wishes.preset === null ||
      (!presetShrinks(video, wishes.preset, facts) &&
        (wishes.codec === null || wishes.codec === video.codec)))
  if (!copy && !facts.access.transcode)
    throw new DownloadSpecError(DOWNLOAD_VIDEO_OFF)
  if (!copy && (!preset || !codec || !choices.codecs.includes(codec)))
    throw new DownloadSpecError(
      "The server can't encode video in a codec this device plays.",
    )
  const languages = new Set(
    [
      language(facts.preferences.subtitleLanguage ?? device.language),
      language(preferred?.language ?? null),
    ].filter((tag) => tag !== null),
  )
  const subtitles =
    wishes.subtitles === "none"
      ? []
      : choices.subtitles
          .filter(
            (track) =>
              wishes.subtitles === "all" ||
              languages.has(language(track.language) ?? ""),
          )
          .slice(0, wishes.subtitles === "all" ? 32 : 8)
          .map((track) => track.id)
  const spec: DownloadSpec = {
    container: wishes.container,
    video:
      !copy && preset && codec
        ? {
            mode: "encode",
            codec,
            maxHeight: preset.height,
            bitrate: preset.bitrate,
            // The rule a streamed encode follows, from the same report.
            keepHdr: shouldKeepHdr(device, facts.probe.video, codec),
          }
        : { mode: "copy" },
    audio: selected.map((track) => {
      const choice = choices.audio.find(
        (entry) => entry.track.index === track.index,
      )
      if (choice?.keep) return { index: track.index, mode: "copy" }
      // The first conversion is stereo, or mono from mono.
      const conversion = choice?.conversions[0]
      if (!conversion)
        throw new DownloadSpecError(
          "No audio conversion is available for this device.",
        )
      return { index: track.index, mode: "encode", ...conversion }
    }),
    subtitles,
    burnIn: null,
  }
  return { originalPlays: originalPlays(device, facts), choices, spec }
}
