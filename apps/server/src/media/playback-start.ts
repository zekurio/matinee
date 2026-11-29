import {
  type AudioTrack,
  type HdrFormat,
  type Keyframes,
  type MediaProbe,
  type PlaybackDevice,
  type PlaybackNotice,
  type PlaybackPreferences,
  type PlaybackQuality,
  type PlaybackQualityPreset,
  type PlaybackRestriction,
  type PlaybackStart,
  type PlaybackStartInput,
  type SubtitleTrack,
  type TrackPicks,
  type TranscodeVideoCodec,
  type VideoStream,
  PLAYBACK_QUALITIES,
  audioFormatName,
  mediaHlsPath,
  mediaPlaybackPath,
  mediaStreamPath,
  subtitlePath,
  videoCodecName,
} from "@matinee/contracts"

import {
  allowedQualities,
  originalAllowed,
  type StreamingAccess,
} from "../access/media"
import { pickStreamAudioCodec, streamAudioChannels } from "../transcode/audio"
import { videoBitDepth } from "../transcode/pipeline"
import { baseLayerRange } from "../transcode/range"
import { playbackVideoCodec } from "./playback-codec"

function baseLanguage(tag: string | null): string | null {
  if (!tag) return null
  try {
    return new Intl.Locale(tag).language
  } catch {
    return tag.toLowerCase()
  }
}
const sameLanguage = (a: string | null, b: string | null) =>
  baseLanguage(a) !== null && baseLanguage(a) === baseLanguage(b)
const commentary = (track: AudioTrack) => /commentary/i.test(track.label)
const accepts = (list: readonly string[], value: string) =>
  list.includes("*") || list.includes(value)

/** Whether the device decodes audio in `codec`, ffmpeg's name for it. */
export function decodesAudio(device: PlaybackDevice, codec: string): boolean {
  return (
    accepts(device.audio, codec) ||
    (codec.startsWith("pcm_") && device.audio.includes("pcm_*"))
  )
}

/**
 * Whether one of the device's decoders fits the video. What the probe
 * doesn't say about a stream, like its level, rules nothing out.
 */
export function decodesVideo(
  device: PlaybackDevice,
  video: VideoStream,
): boolean {
  return device.video.some(
    (decoder) =>
      (decoder.codec === "*" || decoder.codec === video.codec) &&
      (decoder.maxWidth === null || video.width <= decoder.maxWidth) &&
      (decoder.maxHeight === null || video.height <= decoder.maxHeight) &&
      (decoder.maxBitDepth === null ||
        (video.bitDepth ?? 8) <= decoder.maxBitDepth) &&
      (decoder.profiles === null ||
        video.profile === null ||
        decoder.profiles.includes(video.profile)) &&
      (decoder.maxLevel === null ||
        video.level === null ||
        video.level <= decoder.maxLevel) &&
      (decoder.hdr === null ||
        video.hdr === null ||
        decoder.hdr.includes(video.hdr)) &&
      (decoder.dolbyVisionProfiles === null ||
        video.dolbyVisionProfile === null ||
        decoder.dolbyVisionProfiles.includes(video.dolbyVisionProfile)),
  )
}

export type StartFacts = {
  probe: MediaProbe
  sizeBytes: number
  durationSeconds: number | null
  access: StreamingAccess
  container: string
  audio: AudioTrack[]
  subtitles: SubtitleTrack[]
  preferences: PlaybackPreferences
  picks: TrackPicks
  originalLanguage: string | null
  resume: number
  audioCodecs: readonly string[]
  videoCodecs: readonly string[]
}

export type PlaybackDecision = Omit<PlaybackStart, "item">

/**
 * The encodes worth offering for a video: those whose frame the video
 * fills in width or height, give or take a crop, since an encode never
 * scales up. The smallest is always there, so an encode has one to use.
 */
export function offeredQualities(
  video: VideoStream | null,
): PlaybackQualityPreset[] {
  if (!video) return []
  const offered = PLAYBACK_QUALITIES.filter(
    (preset) =>
      video.width >= preset.width * 0.9 || video.height >= preset.height * 0.9,
  )
  const smallest = PLAYBACK_QUALITIES.at(-1)
  return offered.length || !smallest ? offered : [smallest]
}

/**
 * The offered quality closest to the one asked for: the largest of them
 * with no more bit rate than it.
 */
function offeredQuality(
  asked: PlaybackQuality,
  offered: readonly PlaybackQualityPreset[],
): PlaybackQuality {
  if (asked === "original") return asked
  if (offered.some((preset) => preset.id === asked)) return asked
  const bitrate =
    PLAYBACK_QUALITIES.find((preset) => preset.id === asked)?.bitrate ?? 0
  return (
    offered.find((preset) => preset.bitrate <= bitrate)?.id ??
    offered.at(-1)?.id ??
    "original"
  )
}

/** The audio playback starts with, including a decodable same-language stand-in. */
export function playbackAudio(
  input: Pick<PlaybackStartInput, "device" | "audio">,
  facts: Pick<
    StartFacts,
    "audio" | "preferences" | "picks" | "originalLanguage"
  >,
) {
  const { device } = input
  const { preferences, picks } = facts
  const decodes = (codec: string) => decodesAudio(device, codec)
  const primary = facts.audio.find((track) => track.primary) ?? facts.audio[0]
  const language =
    preferences.audioLanguage === "original"
      ? facts.originalLanguage
      : preferences.audioLanguage
  const inLanguage = facts.audio.filter(
    (track) => sameLanguage(track.language, language) && !commentary(track),
  )
  const wanted =
    facts.audio.find((track) => track.index === (input.audio ?? picks.audio)) ??
    inLanguage.find((track) => track === primary) ??
    inLanguage.toSorted((a, b) => (b.channels ?? 0) - (a.channels ?? 0))[0] ??
    primary
  const standIn =
    input.audio === undefined &&
    wanted &&
    !decodes(wanted.codec) &&
    wanted.language
      ? facts.audio
          .filter(
            (track) =>
              track !== wanted &&
              track.language === wanted.language &&
              decodes(track.codec) &&
              !commentary(track),
          )
          .toSorted((a, b) => (b.channels ?? 0) - (a.channels ?? 0))[0]
      : undefined
  return {
    audio: standIn ?? wanted ?? null,
    standIn: standIn ? (wanted ?? null) : null,
  }
}

/** Why access, rather than the device, left no way to play. */
export type RestrictedPlayback = {
  restricted: Exclude<PlaybackRestriction, "bitrate-original">
}

/** Decide without reading files, the database, or a device API. Null means unplayable. */
export function decidePlayback(
  input: PlaybackStartInput,
  facts: StartFacts,
): PlaybackDecision | RestrictedPlayback | null {
  const plan = playbackDecision(input, facts)
  if (plan) return plan
  // A device that could not play even without access limits keeps its
  // usual error, rather than asking the viewer to change their account.
  if (
    !playbackDecision(input, {
      ...facts,
      access: { maxBitrate: null, transcode: true },
    })
  )
    return null
  if (!originalAllowed(facts.access, facts)) {
    if (!facts.access.transcode) return { restricted: "bitrate-transcode" }
    if (input.failed.includes("transcode"))
      return { restricted: "bitrate-failed" }
    return { restricted: "bitrate" }
  }
  return !facts.access.transcode ? { restricted: "transcode" } : null
}

function playbackDecision(
  input: PlaybackStartInput,
  facts: StartFacts,
): PlaybackDecision | null {
  // An encode takes an audio track, so a file without any burns nothing in.
  const encodes = facts.audio.length > 0
  facts = {
    ...facts,
    subtitles: facts.subtitles.map((track) =>
      (track.format === "ASS" || track.format === "SSA") &&
      (input.device.subtitles.includes("ass") ||
        (track.source === "sidecar" &&
          input.device.sidecarSubtitles.includes("ass")))
        ? { ...track, delivery: "ass" }
        : !encodes && track.delivery === "burn-in"
          ? { ...track, delivery: null }
          : track,
    ),
  }
  const audio = playbackAudio(input, facts)
  const file = playbackFile(input, facts, audio.audio)
  const subtitle = playbackSubtitle(input, facts, audio.audio, file)
  const method = playbackMethod(input, facts, audio.audio, file, subtitle)
  return method
    ? playbackAnswer(input, facts, audio, file, subtitle, method)
    : null
}

type FilePlayback = ReturnType<typeof playbackFile>
type SubtitlePlayback = ReturnType<typeof playbackSubtitle>
type MethodPlayback = NonNullable<ReturnType<typeof playbackMethod>>

/** What plays from the file, including subtitles the device draws. */
function playbackFile(
  input: PlaybackStartInput,
  facts: StartFacts,
  audio: AudioTrack | null,
) {
  const { device } = input
  const { probe } = facts
  const decodes = (codec: string) => decodesAudio(device, codec)
  const primary = facts.audio.find((track) => track.primary) ?? facts.audio[0]
  const video = probe.video
  const videoPlays = !video || decodesVideo(device, video)
  // Only an encode makes another quality or burns a subtitle in, so once
  // one failed the original plays, without such a subtitle.
  const encodeFailed = input.failed.includes("transcode")
  const original = originalAllowed(facts.access, facts)
  // An encode takes an audio track, so a file without any offers none.
  const qualities = facts.audio.length
    ? allowedQualities(facts.access, offeredQualities(video))
    : []
  const asked = encodeFailed
    ? "original"
    : offeredQuality(input.quality ?? "original", qualities)
  const fileAudio =
    !audio ||
    (decodes(audio.codec) &&
      (device.selectAudio || audio.index === primary?.index))
  const filePlays =
    original &&
    accepts(device.containers, facts.container) &&
    videoPlays &&
    fileAudio &&
    !input.failed.includes("direct") &&
    !input.failed.includes("remux") &&
    asked === "original"
  const embedded = (track: SubtitleTrack) =>
    track.source === "embedded" &&
    accepts(device.embeddedSubtitles, track.format)
  const external = (track: SubtitleTrack) =>
    track.delivery !== null &&
    track.delivery !== "burn-in" &&
    (device.subtitles.includes(track.delivery) ||
      (track.source === "sidecar" &&
        device.sidecarSubtitles.includes(track.delivery)))
  const drawable = (track: SubtitleTrack) =>
    external(track) || (filePlays && embedded(track))
  return {
    video,
    original,
    qualities,
    videoPlays,
    encodeFailed,
    asked,
    fileAudio,
    filePlays,
    embedded,
    external,
    drawable,
    decodes,
  }
}

/** The subtitle picked or remembered, or chosen by the viewer's preferences. */
function playbackSubtitle(
  input: PlaybackStartInput,
  facts: StartFacts,
  audio: AudioTrack | null,
  file: FilePlayback,
) {
  const { device } = input
  const { preferences, picks } = facts
  const { drawable, encodeFailed } = file
  const shown = facts.subtitles.filter(drawable)
  const subtitleLanguage = preferences.subtitleLanguage ?? device.language
  const best = (lang: string | null, forced = false) =>
    shown
      .filter(
        (track) =>
          track.forced === forced && sameLanguage(track.language, lang),
      )
      .toSorted(
        (a, b) =>
          (b.language === lang ? 4 : 0) +
          (b.default ? 2 : 0) +
          (b.sdh ? 0 : 1) -
          ((a.language === lang ? 4 : 0) +
            (a.default ? 2 : 0) +
            (a.sdh ? 0 : 1)),
      )[0] ?? null
  const forced = () =>
    best(audio?.language ?? null, true) ?? best(subtitleLanguage, true)
  const defaults = () => {
    switch (preferences.subtitleMode) {
      case "off":
        return null
      case "forced":
        return forced()
      case "always":
        return best(subtitleLanguage) ?? forced()
      case "foreign":
        return audio?.language &&
          !sameLanguage(audio.language, subtitleLanguage)
          ? (best(subtitleLanguage) ?? forced())
          : forced()
      case "default": {
        const flagged = shown.filter((track) => track.default)
        return (
          forced() ??
          (shown.length > 1 && flagged.length === shown.length
            ? null
            : (flagged[0] ?? null))
        )
      }
    }
  }
  const remembered =
    picks.subtitle?.trackId === null
      ? null
      : shown.find((track) => track.id === picks.subtitle?.trackId)
  const picked = input.subtitlesOn
    ? (best(subtitleLanguage) ??
      shown.find((track) => track.default && !track.forced) ??
      shown.find((track) => !track.forced) ??
      shown[0] ??
      null)
    : input.subtitle
      ? (facts.subtitles.find(
          (track) => track.id === input.subtitle?.trackId,
        ) ?? null)
      : remembered === undefined
        ? defaults()
        : remembered
  const subtitle = picked && encodeFailed && !drawable(picked) ? null : picked
  const burn = subtitle !== null && !drawable(subtitle)
  return { subtitle, burn }
}

/** The method and quality that play, or null when none is left. */
function playbackMethod(
  input: PlaybackStartInput,
  facts: StartFacts,
  audio: AudioTrack | null,
  file: FilePlayback,
  picked: SubtitlePlayback,
) {
  const { device } = input
  const { asked, qualities, videoPlays, fileAudio, filePlays, decodes } = file
  const { burn } = picked
  let quality = asked
  const reasons: PlaybackStart["reasons"] = []
  if (!file.original) reasons.push("limit")
  if (!accepts(device.containers, facts.container)) reasons.push("container")
  if (!videoPlays) reasons.push("video")
  if (audio && !decodes(audio.codec)) reasons.push("audio")
  if (!fileAudio && audio && decodes(audio.codec))
    reasons.push("audio-selection")
  if (burn) reasons.push("subtitle")
  if (quality !== "original") reasons.push("quality")
  if (input.failed.length) reasons.push("failed")
  let method: PlaybackStart["method"] = "direct"
  if (
    !file.original ||
    burn ||
    !videoPlays ||
    quality !== "original" ||
    input.failed.includes("remux")
  )
    method = "transcode"
  else if (!filePlays) method = "remux"
  if (input.failed.includes(method)) return null
  if (
    method === "transcode" &&
    (!facts.access.transcode || (!file.original && !qualities.length))
  )
    return null
  if (method === "transcode" && quality === "original")
    quality =
      (file.original
        ? qualities.find((preset) => preset.bitrate <= 20_000_000)?.id
        : qualities[0]?.id) ??
      qualities.at(-1)?.id ??
      "720p-4"
  const encodeVideo = device.encodeVideo.filter((codec) =>
    facts.videoCodecs.includes(codec),
  )
  if (method !== "direct" && !audio) return null
  if (method === "transcode" && (!encodeVideo.length || (burn && !device.hls)))
    return null
  // Serve remuxes over fMP4 HLS whenever the device speaks HLS and the file
  // has video with a known duration. This unblocks Safari (which rejects
  // progressive empty_moov fMP4 pipes) and shares cached remux segments across
  // viewers and seeks.
  const canHlsRemux =
    facts.probe.video !== null && (facts.probe.format.durationSeconds ?? 0) > 0
  const hls =
    device.hls &&
    (method === "transcode" || (method === "remux" && canHlsRemux))
  return { method, quality, reasons, encodeVideo, hls }
}

/**
 * What to tell the viewer about an answer: a subtitle burned in, a
 * stand-in audio track, an encode the device needs, or audio converted.
 * An encode at a quality the viewer picked says so in the menu, so it gets
 * none.
 */
export function playbackNotice(
  plan: Pick<
    PlaybackDecision,
    | "method"
    | "reasons"
    | "quality"
    | "audio"
    | "standIn"
    | "convertedAudio"
    | "convertedVideo"
    | "subtitleMode"
  >,
  video: VideoStream | null,
  outputAudioChannels?: number,
): PlaybackNotice | null {
  const audio =
    plan.audio && plan.convertedAudio !== null
      ? {
          from: plan.audio.format,
          codec: audioFormatName(plan.convertedAudio),
          stereo:
            outputAudioChannels !== undefined
              ? outputAudioChannels === 2 && plan.audio.channels !== 1
              : plan.audio.channels !== 1,
        }
      : null
  const encode =
    plan.method === "transcode" && plan.convertedVideo
      ? {
          from: video ? videoCodecName(video.codec) : null,
          codec: videoCodecName(plan.convertedVideo),
          height:
            PLAYBACK_QUALITIES.find((preset) => preset.id === plan.quality)
              ?.height ?? null,
        }
      : null
  if (plan.subtitleMode === "burn-in" && encode)
    return { kind: "burn-in", video: encode, audio }
  if (plan.standIn && plan.audio)
    return { kind: "stand-in", video: null, audio: null }
  if (encode && !plan.reasons.includes("quality"))
    return { kind: "transcode", video: encode, audio }
  if (plan.method === "remux" && audio)
    return { kind: "audio", video: null, audio }
  return null
}

/**
 * Whether a live encode in `outputCodec` should preserve HDR instead of
 * tone mapping to SDR: the source must have a 10-bit HDR10 or HLG base
 * layer (Dolby Vision Profile 5 has none), the output codec must support
 * 10-bit HDR (HEVC or AV1), and the device must declare a 10-bit decoder
 * for that codec accepting that HDR format.
 */
export function shouldKeepHdr(
  device: PlaybackDevice,
  video: VideoStream | null,
  outputCodec: TranscodeVideoCodec | null,
): boolean {
  if (!video || !outputCodec || outputCodec === "h264") return false
  if (videoBitDepth(video) < 10) return false
  const base = baseLayerRange(video)
  if (base === null || base === "SDR") return false
  const format: HdrFormat = base === "HLG" ? "hlg" : "hdr10"
  return device.video.some(
    (decoder) =>
      (decoder.codec === "*" || decoder.codec === outputCodec) &&
      (decoder.maxBitDepth === null || decoder.maxBitDepth >= 10) &&
      (decoder.profiles === null ||
        outputCodec !== "hevc" ||
        decoder.profiles.includes("Main 10")) &&
      (decoder.hdr === null || decoder.hdr.includes(format)),
  )
}

/** The source and tracks the player loads. */
function playbackAnswer(
  input: PlaybackStartInput,
  facts: StartFacts,
  pickedAudio: ReturnType<typeof playbackAudio>,
  file: FilePlayback,
  pickedSubtitle: SubtitlePlayback,
  chosen: MethodPlayback,
): PlaybackDecision | null {
  const { device } = input
  const { audio, standIn } = pickedAudio
  const { subtitle, burn } = pickedSubtitle
  const { filePlays, embedded, external } = file
  const { method, quality, reasons, encodeVideo, hls } = chosen
  let subtitleMode: PlaybackStart["subtitleMode"] = subtitle
    ? burn
      ? "burn-in"
      : filePlays && method === "direct" && embedded(subtitle)
        ? "player"
        : "client"
    : null
  // Embedded-only tracks cannot survive a remux chosen for another reason.
  if (subtitle && subtitleMode === "client" && !external(subtitle)) return null
  if (!subtitle) subtitleMode = null
  const position = input.position ?? facts.resume
  const maxAudioChannels = device.maxAudioChannels ?? 2
  const needsAudioConvert =
    method !== "direct" &&
    audio !== null &&
    !device.streamAudio.some((codec) => codec === audio.codec)
  const convertedAudio = needsAudioConvert
    ? pickStreamAudioCodec(
        audio.channels,
        device.streamAudio,
        facts.audioCodecs,
        maxAudioChannels,
      )
    : null
  if (needsAudioConvert && convertedAudio === null) return null
  const outputAudioChannels =
    needsAudioConvert && audio
      ? streamAudioChannels(audio.channels, maxAudioChannels)
      : undefined
  const convertedVideo =
    method === "transcode"
      ? playbackVideoCodec(encodeVideo, facts.videoCodecs)
      : null
  const keepHdr =
    method === "transcode" &&
    shouldKeepHdr(device, facts.probe.video, convertedVideo)
  const options = {
    audio: audio?.index ?? 0,
    start: position,
    quality,
    audioCodecs: device.streamAudio,
    audioChannels: maxAudioChannels,
    videoCodecs: encodeVideo,
    session: input.sessionId,
    keepHdr,
  }
  return {
    method,
    url:
      method === "direct"
        ? mediaStreamPath(input.itemId)
        : hls
          ? mediaHlsPath(input.itemId, {
              ...options,
              subtitle: burn ? subtitle?.id : null,
            })
          : mediaPlaybackPath(input.itemId, options),
    hls,
    offset: method === "direct" || hls ? 0 : position,
    start: method === "direct" || hls ? position : 0,
    position,
    audio,
    convertedVideo,
    convertedAudio,
    standIn,
    subtitle,
    subtitleMode,
    subtitleUrl:
      subtitle && subtitleMode === "client"
        ? subtitlePath(
            input.itemId,
            subtitle.id,
            subtitle.delivery === "ass" ? "ass" : undefined,
          )
        : null,
    audioTracks: facts.audio,
    subtitleTracks: facts.subtitles,
    quality,
    qualities: file.qualities,
    original: file.original,
    reasons,
    notice: playbackNotice(
      {
        method,
        reasons,
        quality,
        audio,
        standIn,
        convertedAudio,
        convertedVideo,
        subtitleMode,
      },
      facts.probe.video,
      outputAudioChannels,
    ),
    previous: null,
    next: null,
    upNextAt: null,
    segments: [],
    chapters: facts.probe.chapters ?? [],
  }
}

/** Snap a copied stream and rebuild its URL on the same timeline. */
export function snapPlayback(
  plan: PlaybackDecision,
  input: PlaybackStartInput,
  keyframes: Keyframes,
): PlaybackDecision {
  const at = plan.position
  const position =
    input.snap === "nearest" &&
    keyframes.after !== null &&
    keyframes.after - at < at - keyframes.before
      ? keyframes.after
      : keyframes.before
  return {
    ...plan,
    position,
    offset: position,
    start: 0,
    url: mediaPlaybackPath(input.itemId, {
      audio: plan.audio?.index ?? 0,
      start: position,
      quality: plan.quality,
      audioCodecs: input.device.streamAudio,
      audioChannels: input.device.maxAudioChannels,
      videoCodecs: input.device.encodeVideo,
      session: input.sessionId,
    }),
  }
}
