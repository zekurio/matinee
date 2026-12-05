import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  type AudioTrack,
  type PlaybackDevice,
  type PlaybackStartInput,
  type SubtitleTrack,
  type VideoStream,
} from "@matinee/contracts"

import { parseStoredPlayback } from "../auth/profile-rules"
import { dynamicRangesOf } from "./display-probe"
import { decidePlayback, snapPlayback, type StartFacts } from "./playback-start"
import {
  matchSeriesAudioTrack,
  matchSeriesSubtitleTrack,
  resolveSubtitleSelectionMode,
  selectAudioTrack,
  selectSubtitleTrack,
} from "./playback-tracks"

const enAudio: AudioTrack = {
  index: 1,
  label: "English",
  language: "en",
  title: "English 5.1",
  codec: "ac3",
  format: "AC-3",
  channels: 6,
  layout: "5.1",
  detail: { format: "AC-3", layout: "5.1", channels: null },
  primary: true,
}

const jaAudio: AudioTrack = {
  index: 2,
  label: "Japanese",
  language: "ja",
  title: "Japanese Original",
  codec: "flac",
  format: "FLAC",
  channels: 2,
  layout: "Stereo",
  detail: { format: "FLAC", layout: "Stereo", channels: null },
  primary: false,
}

const jaAacAudio: AudioTrack = {
  index: 3,
  label: "Japanese",
  language: "ja",
  title: "Japanese Stereo",
  codec: "aac",
  format: "AAC",
  channels: 2,
  layout: "Stereo",
  detail: { format: "AAC", layout: "Stereo", channels: null },
  primary: false,
}

const jaCommentary: AudioTrack = {
  index: 4,
  label: "Japanese Commentary",
  language: "ja",
  title: "Director's Commentary",
  codec: "aac",
  format: "AAC",
  channels: 2,
  layout: "Stereo",
  detail: { format: "AAC", layout: "Stereo", channels: null },
  primary: false,
}

const enFullSub: SubtitleTrack = {
  id: "stream-5",
  label: "English",
  language: "en",
  title: "English",
  forced: false,
  sdh: false,
  default: false,
  source: "embedded",
  format: "ASS",
  delivery: "webvtt",
}

const enSdhSub: SubtitleTrack = {
  id: "stream-6",
  label: "English SDH",
  language: "en",
  title: "English SDH",
  forced: false,
  sdh: true,
  default: false,
  source: "embedded",
  format: "SubRip",
  delivery: "webvtt",
}

const enForcedSub: SubtitleTrack = {
  id: "stream-7",
  label: "English Forced",
  language: "en",
  title: "Signs & Songs",
  forced: true,
  sdh: false,
  default: false,
  source: "embedded",
  format: "ASS",
  delivery: "webvtt",
}

const deDefaultSub: SubtitleTrack = {
  id: "stream-8",
  label: "German",
  language: "de",
  title: "Deutsch",
  forced: false,
  sdh: false,
  default: true,
  source: "embedded",
  format: "SubRip",
  delivery: "webvtt",
}

const allSubs = [enFullSub, enSdhSub, enForcedSub, deDefaultSub]

test("resolveSubtitleSelectionMode honors overrides and parseStoredPlayback normalizes legacy rows", () => {
  assert.equal(resolveSubtitleSelectionMode({ subtitleMode: "smart" }), "smart")
  assert.equal(
    resolveSubtitleSelectionMode({ subtitleMode: "none" }, "onlyForced"),
    "onlyForced",
  )

  const legacyPairs = [
    ["default", "default"],
    ["foreign", "smart"],
    ["always", "always"],
    ["forced", "onlyForced"],
    ["off", "none"],
  ] as const
  for (const [legacy, modern] of legacyPairs) {
    const parsed = parseStoredPlayback({
      ...DEFAULT_PLAYBACK_PREFERENCES,
      subtitleMode: legacy,
    })
    assert.equal(parsed?.subtitleMode, modern)
  }

  const prefersExplicit = parseStoredPlayback({
    ...DEFAULT_PLAYBACK_PREFERENCES,
    subtitleMode: "off",
    subtitleSelectionMode: "onlyForced",
  })
  assert.equal(prefersExplicit?.subtitleMode, "onlyForced")
})

test("dynamicRangesOf lists Dolby Vision base layer fallbacks", () => {
  const baseVideo: VideoStream = {
    index: 0,
    codec: "hevc",
    codecTag: "hvc1",
    profile: "Main 10",
    level: 150,
    width: 3840,
    height: 2160,
    frameRate: 23.976,
    bitRate: 20_000_000,
    pixelFormat: "yuv420p10le",
    bitDepth: 10,
    colorTransfer: "smpte2084",
    colorPrimaries: "bt2020",
    colorSpace: "bt2020nc",
    colorRange: "tv",
    interlaced: false,
    hdr: null,
    dolbyVisionProfile: null,
    dolbyVision: null,
    hdr10Plus: false,
    masteringDisplay: true,
    contentLightLevel: null,
  }
  assert.deepEqual(dynamicRangesOf(baseVideo), [])
  assert.deepEqual(dynamicRangesOf({ ...baseVideo, hdr: "hdr10" }), ["HDR10"])
  assert.deepEqual(
    dynamicRangesOf({ ...baseVideo, hdr: "hdr10", hdr10Plus: true }),
    ["HDR10+"],
  )
  assert.deepEqual(
    dynamicRangesOf({
      ...baseVideo,
      hdr: "dolby-vision",
      dolbyVision: {
        profile: 8,
        level: 6,
        rpuPresent: true,
        elPresent: false,
        blPresent: true,
        blCompatibilityId: 1,
      },
    }),
    ["Dolby Vision", "HDR10"],
  )
  assert.deepEqual(
    dynamicRangesOf({
      ...baseVideo,
      hdr: "dolby-vision",
      hdr10Plus: true,
      dolbyVision: {
        profile: 8,
        level: 6,
        rpuPresent: true,
        elPresent: false,
        blPresent: true,
        blCompatibilityId: 6,
      },
    }),
    ["Dolby Vision", "HDR10+"],
  )
  assert.deepEqual(
    dynamicRangesOf({
      ...baseVideo,
      hdr: "dolby-vision",
      dolbyVision: {
        profile: 8,
        level: 6,
        rpuPresent: true,
        elPresent: false,
        blPresent: true,
        blCompatibilityId: 4,
      },
    }),
    ["Dolby Vision", "HLG"],
  )
  assert.deepEqual(
    dynamicRangesOf({
      ...baseVideo,
      hdr: "dolby-vision",
      dolbyVision: {
        profile: 5,
        level: 6,
        rpuPresent: true,
        elPresent: false,
        blPresent: true,
        blCompatibilityId: 0,
      },
    }),
    ["Dolby Vision"],
  )
})

test("selectAudioTrack honors 'original' preference, skips commentary, and picks a decodable stand-in", () => {
  const result = selectAudioTrack({
    tracks: [enAudio, jaAudio, jaAacAudio, jaCommentary],
    preferredLanguage: "original",
    originalLanguage: "ja",
    rememberedIndex: null,
    decodes: (codec) => codec === "aac",
  })

  // Wanted FLAC Japanese original (not commentary), stood in with decodable Japanese AAC.
  assert.equal(result.audio?.index, jaAacAudio.index)
  assert.equal(result.standIn?.index, jaAudio.index)

  // Explicit choice disables stand-in substitution.
  const explicit = selectAudioTrack({
    tracks: [enAudio, jaAudio, jaAacAudio],
    preferredLanguage: "original",
    originalLanguage: "ja",
    explicitIndex: jaAudio.index,
    rememberedIndex: null,
    decodes: (codec) => codec === "aac",
  })
  assert.equal(explicit.audio?.index, jaAudio.index)
  assert.equal(explicit.standIn, null)
})

test("selectSubtitleTrack implements all 5 subtitle selection modes", () => {
  const base = {
    tracks: allSubs,
    drawable: () => true,
    preferredLanguage: "en",
    deviceLanguage: "en",
    rememberedPick: null,
    encodeFailed: false,
  }

  // none: always off
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "ja", mode: "none" })
      .subtitle,
    null,
  )

  // onlyForced: picks forced track even with foreign audio
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "ja", mode: "onlyForced" })
      .subtitle?.id,
    enForcedSub.id,
  )

  // smart: full preferred subtitle when audio is foreign, forced when audio matches
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "ja", mode: "smart" })
      .subtitle?.id,
    enFullSub.id,
  )
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "en", mode: "smart" })
      .subtitle?.id,
    enForcedSub.id,
  )

  // always: picks preferred non-SDH full subtitle even when audio matches
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "en", mode: "always" })
      .subtitle?.id,
    enFullSub.id,
  )

  // default: prefers forced track, else container default track
  assert.equal(
    selectSubtitleTrack({ ...base, audioLanguage: "en", mode: "default" })
      .subtitle?.id,
    enForcedSub.id,
  )
  assert.equal(
    selectSubtitleTrack({
      ...base,
      tracks: [enFullSub, deDefaultSub],
      audioLanguage: "en",
      mode: "default",
    }).subtitle?.id,
    deDefaultSub.id,
  )
})

test("matchSeriesAudioTrack and matchSeriesSubtitleTrack preserve series track memory across episodes", () => {
  const ep1Audio = [enAudio, jaAudio]
  const ep2Audio: AudioTrack[] = [
    { ...enAudio, index: 3, codec: "eac3" },
    { ...jaAudio, index: 1, codec: "opus", title: "Japanese" },
  ]
  const matchedAudio = matchSeriesAudioTrack(ep1Audio, jaAudio.index, ep2Audio)
  assert.equal(matchedAudio?.index, 1)

  const ep1Subs = [enFullSub, enSdhSub, enForcedSub]
  const ep2Subs: SubtitleTrack[] = [
    { ...enFullSub, id: "stream-20" },
    { ...enSdhSub, id: "stream-21" },
    { ...enForcedSub, id: "stream-22" },
  ]

  // Matches (language, forced, sdh) accurately even when stream IDs shift.
  assert.deepEqual(matchSeriesSubtitleTrack(ep1Subs, enSdhSub.id, ep2Subs), {
    trackId: "stream-21",
  })
  assert.deepEqual(matchSeriesSubtitleTrack(ep1Subs, enForcedSub.id, ep2Subs), {
    trackId: "stream-22",
  })
  // Explicit off stays off across episodes.
  assert.deepEqual(matchSeriesSubtitleTrack(ep1Subs, null, ep2Subs), {
    trackId: null,
  })
  // Never swaps a forced pick for a full subtitle when the next episode lacks forced.
  assert.equal(
    matchSeriesSubtitleTrack(ep1Subs, enForcedSub.id, [
      { ...enFullSub, id: "stream-20" },
    ]),
    null,
  )
})

test("decidePlayback burns in a text/ASS subtitle when burnSubtitles is requested", () => {
  const video: VideoStream = {
    index: 0,
    codec: "h264",
    codecTag: "avc1",
    profile: "High",
    level: 41,
    width: 1920,
    height: 1080,
    frameRate: 23.976,
    bitRate: 8_000_000,
    pixelFormat: "yuv420p",
    bitDepth: 8,
    colorTransfer: "bt709",
    colorPrimaries: "bt709",
    colorSpace: "bt709",
    colorRange: "tv",
    interlaced: false,
    hdr: null,
    dolbyVisionProfile: null,
    dolbyVision: null,
    hdr10Plus: false,
    masteringDisplay: false,
    contentLightLevel: null,
  }
  const device: PlaybackDevice = {
    containers: ["mp4"],
    video: [
      {
        codec: "h264",
        maxWidth: 1920,
        maxHeight: 1080,
        maxBitDepth: 8,
        profiles: ["High"],
        maxLevel: 41,
        hdr: null,
        dolbyVisionProfiles: null,
      },
    ],
    audio: ["aac"],
    streamAudio: ["aac", "opus"],
    encodeVideo: ["h264"],
    hls: true,
    selectAudio: true,
    subtitles: ["webvtt"],
    sidecarSubtitles: [],
    embeddedSubtitles: [],
    language: "en",
  }
  const facts: StartFacts = {
    probe: {
      format: {
        name: "matroska,webm",
        durationSeconds: 1400,
        bitRate: 8_500_000,
      },
      video,
      audio: [
        {
          index: 1,
          codec: "aac",
          profile: "LC",
          channels: 2,
          channelLayout: "stereo",
          language: "jpn",
          title: "Japanese",
          default: true,
        },
      ],
      subtitles: [
        {
          index: 5,
          codec: "ass",
          kind: "text",
          language: "eng",
          title: "English",
          default: true,
          forced: false,
          hearingImpaired: false,
        },
      ],
      chapters: [],
    },
    sizeBytes: 1_500_000_000,
    durationSeconds: 1400,
    access: { maxBitrate: null, transcode: true },
    container: "mp4",
    audio: [{ ...jaAacAudio, index: 1, primary: true }],
    subtitles: [{ ...enFullSub, id: "stream-5" }],
    preferences: {
      ...DEFAULT_PLAYBACK_PREFERENCES,
      subtitleMode: "smart",
    },
    picks: { audio: null, subtitle: null },
    originalLanguage: "ja",
    resume: 0,
    audioCodecs: ["aac", "opus"],
    videoCodecs: ["h264"],
  }
  const input: PlaybackStartInput = {
    itemId: "00000000-0000-4000-8000-000000000001",
    sessionId: "00000000-0000-4000-8000-000000000002",
    device,
    quality: "original",
    snap: "before",
    failed: [],
    burnSubtitles: true,
  }

  const decision = decidePlayback(input, facts)
  assert.ok(decision && !("restricted" in decision))
  assert.equal(decision.method, "transcode")
  assert.equal(decision.hls, true)
  assert.equal(decision.subtitleMode, "burn-in")
  assert.equal(decision.subtitle?.id, "stream-5")
  assert.equal(decision.subtitleUrl, null)
  assert.ok(decision.url.includes("subtitle=stream-5"))
  assert.ok(decision.reasons.includes("subtitle"))
})

test("decidePlayback serves indexed remuxes over HLS and unindexed ones over /play", () => {
  const video: VideoStream = {
    index: 0,
    codec: "h264",
    codecTag: "avc1",
    profile: "High",
    level: 41,
    width: 1920,
    height: 1080,
    frameRate: 23.976,
    bitRate: 8_000_000,
    pixelFormat: "yuv420p",
    bitDepth: 8,
    colorTransfer: "bt709",
    colorPrimaries: "bt709",
    colorSpace: "bt709",
    colorRange: "tv",
    interlaced: false,
    hdr: null,
    dolbyVisionProfile: null,
    dolbyVision: null,
    hdr10Plus: false,
    masteringDisplay: false,
    contentLightLevel: null,
  }
  const device: PlaybackDevice = {
    containers: ["mp4"],
    video: [
      {
        codec: "h264",
        maxWidth: 1920,
        maxHeight: 1080,
        maxBitDepth: 8,
        profiles: ["High"],
        maxLevel: 51,
        hdr: null,
        dolbyVisionProfiles: null,
      },
    ],
    audio: ["aac"],
    streamAudio: ["aac"],
    encodeVideo: ["h264"],
    hls: true,
    selectAudio: false,
    subtitles: ["webvtt"],
    sidecarSubtitles: [],
    embeddedSubtitles: [],
    language: "en",
  }
  const facts: StartFacts = {
    probe: {
      format: {
        name: "matroska,webm",
        durationSeconds: 1400,
        bitRate: 8_500_000,
      },
      video,
      audio: [
        {
          index: 1,
          codec: "aac",
          profile: "LC",
          channels: 2,
          channelLayout: "stereo",
          language: "eng",
          title: "English",
          default: true,
        },
      ],
      subtitles: [],
      chapters: [],
    },
    sizeBytes: 1_500_000_000,
    durationSeconds: 1400,
    access: { maxBitrate: null, transcode: true },
    container: "mkv",
    audio: [{ ...jaAacAudio, index: 1, language: "en", primary: true }],
    subtitles: [],
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    picks: { audio: null, subtitle: null },
    originalLanguage: "en",
    resume: 0,
    audioCodecs: ["aac", "opus"],
    videoCodecs: ["h264"],
  }
  const input: PlaybackStartInput = {
    itemId: "00000000-0000-4000-8000-000000000001",
    sessionId: "00000000-0000-4000-8000-000000000002",
    device,
    quality: "original",
    snap: "before",
    failed: [],
  }

  const indexed = decidePlayback(input, { ...facts, hlsRemux: true })
  assert.ok(indexed && !("restricted" in indexed))
  assert.equal(indexed.method, "remux")
  assert.equal(indexed.hls, true)
  assert.ok(indexed.url.includes("/hls/main.m3u8?"))
  assert.ok(indexed.url.includes("quality=original"))

  const fallback = decidePlayback(input, facts)
  assert.ok(fallback && !("restricted" in fallback))
  assert.equal(fallback.method, "remux")
  assert.equal(fallback.hls, false)
  assert.ok(fallback.url.includes("/play?"))
  assert.ok(!fallback.url.includes("/hls/"))

  const before = snapPlayback(
    { ...fallback, position: 124.5 },
    { ...input, position: 124.5, snap: "before" },
    { before: 120, after: 125 },
  )
  assert.equal(before.offset, 120)
  assert.equal(before.start, 4.5)
  assert.equal(before.position, 124.5)
  assert.ok(before.url.includes("start=120"))

  const nearest = snapPlayback(
    { ...fallback, position: 124.5 },
    { ...input, position: 124.5, snap: "nearest" },
    { before: 120, after: 125 },
  )
  assert.equal(nearest.offset, 125)
  assert.equal(nearest.start, 0)
  assert.equal(nearest.position, 125)
  assert.ok(nearest.url.includes("start=125"))
})
