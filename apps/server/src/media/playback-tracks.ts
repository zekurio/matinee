import type {
  AudioTrack,
  PlaybackPreferences,
  SubtitleMode,
  SubtitlePick,
  SubtitleSelectionMode,
  SubtitleTrack,
} from "@matinee/contracts"

/*
 * Pure audio and subtitle selection rules: language matching, `"original"`
 * audio preference, Jellyfin's 5 subtitle selection modes, and cross-episode
 * (series-level) track memory matching by `(language, forced, sdh)`.
 */

/** Base ISO language subtag (e.g. `"en-US"` -> `"en"`), or null when unset. */
export function baseLanguage(tag: string | null | undefined): string | null {
  if (!tag) return null
  try {
    return new Intl.Locale(tag).language
  } catch {
    return tag.toLowerCase()
  }
}

/** Whether two language tags share the same base language. */
export function sameLanguage(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const left = baseLanguage(a)
  return left !== null && left === baseLanguage(b)
}

export function isCommentaryTrack(
  track: Pick<AudioTrack, "label" | "title">,
): boolean {
  return (
    /commentary/i.test(track.label) || /commentary/i.test(track.title ?? "")
  )
}

/** Map legacy `SubtitleMode` to the 5-mode `SubtitleSelectionMode`. */
export function subtitleModeToSelection(
  mode: SubtitleMode,
): SubtitleSelectionMode {
  switch (mode) {
    case "default":
      return "default"
    case "foreign":
      return "smart"
    case "always":
      return "always"
    case "forced":
      return "onlyForced"
    case "off":
      return "none"
  }
}

/** Map `SubtitleSelectionMode` back to legacy `SubtitleMode`. */
export function selectionToSubtitleMode(
  mode: SubtitleSelectionMode,
): SubtitleMode {
  switch (mode) {
    case "default":
      return "default"
    case "smart":
      return "foreign"
    case "always":
      return "always"
    case "onlyForced":
      return "forced"
    case "none":
      return "off"
  }
}

/** Resolve the active subtitle selection mode from override + user preferences. */
export function resolveSubtitleSelectionMode(
  preferences: Pick<
    PlaybackPreferences,
    "subtitleMode" | "subtitleSelectionMode"
  >,
  override?: SubtitleSelectionMode,
): SubtitleSelectionMode {
  return (
    override ??
    preferences.subtitleSelectionMode ??
    subtitleModeToSelection(preferences.subtitleMode)
  )
}

export type AudioSelectionInput = {
  tracks: readonly AudioTrack[]
  preferredLanguage: PlaybackPreferences["audioLanguage"]
  originalLanguage: string | null
  explicitIndex?: number
  rememberedIndex: number | null
  decodes: (codec: string) => boolean
}

export type AudioSelection = {
  audio: AudioTrack | null
  standIn: AudioTrack | null
}

/** Pick the starting audio track, supporting `"original"` and decodable stand-ins. */
export function selectAudioTrack(input: AudioSelectionInput): AudioSelection {
  const { tracks, explicitIndex, rememberedIndex, decodes } = input
  const primary = tracks.find((track) => track.primary) ?? tracks[0]
  const language =
    input.preferredLanguage === "original"
      ? input.originalLanguage
      : input.preferredLanguage
  const inLanguage = tracks.filter(
    (track) =>
      sameLanguage(track.language, language) && !isCommentaryTrack(track),
  )
  const wanted =
    tracks.find(
      (track) => track.index === (explicitIndex ?? rememberedIndex),
    ) ??
    inLanguage.find((track) => track === primary) ??
    inLanguage.toSorted((a, b) => (b.channels ?? 0) - (a.channels ?? 0))[0] ??
    primary

  const standIn =
    explicitIndex === undefined &&
    wanted &&
    !decodes(wanted.codec) &&
    wanted.language
      ? tracks
          .filter(
            (track) =>
              track !== wanted &&
              sameLanguage(track.language, wanted.language) &&
              decodes(track.codec) &&
              !isCommentaryTrack(track),
          )
          .toSorted((a, b) => (b.channels ?? 0) - (a.channels ?? 0))[0]
      : undefined

  return {
    audio: standIn ?? wanted ?? null,
    standIn: standIn ? (wanted ?? null) : null,
  }
}

export type SubtitleSelectionInput = {
  tracks: readonly SubtitleTrack[]
  drawable: (track: SubtitleTrack) => boolean
  audioLanguage: string | null
  preferredLanguage: string | null
  deviceLanguage: string | null
  mode: SubtitleSelectionMode
  explicitPick?: SubtitlePick
  subtitlesOn?: boolean
  rememberedPick: SubtitlePick | null
  encodeFailed: boolean
  burnSubtitles?: boolean
}

function rankSubtitle(
  tracks: readonly SubtitleTrack[],
  lang: string | null,
  forced = false,
): SubtitleTrack | null {
  return (
    tracks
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
  )
}

export type SubtitleSelection = {
  subtitle: SubtitleTrack | null
  burn: boolean
}

/** Pick the starting subtitle track and whether it needs server burn-in. */
export function selectSubtitleTrack(
  input: SubtitleSelectionInput,
): SubtitleSelection {
  const { tracks, drawable, encodeFailed, burnSubtitles = false } = input
  const shown = tracks.filter(drawable)
  // When explicit burn-in is requested, any track with a known delivery is eligible.
  const pool =
    burnSubtitles && !encodeFailed
      ? tracks.filter((track) => track.delivery !== null)
      : shown
  const subtitleLanguage = input.preferredLanguage ?? input.deviceLanguage
  const best = (lang: string | null, forced = false) =>
    rankSubtitle(pool, lang, forced)
  const forced = () =>
    best(input.audioLanguage, true) ?? best(subtitleLanguage, true)

  const fromMode = (): SubtitleTrack | null => {
    switch (input.mode) {
      case "none":
        return null
      case "onlyForced":
        return forced()
      case "always":
        return (
          best(subtitleLanguage) ??
          forced() ??
          pool.find((track) => track.default && !track.forced) ??
          pool.find((track) => !track.forced) ??
          pool[0] ??
          null
        )
      case "smart":
        return input.audioLanguage &&
          !sameLanguage(input.audioLanguage, subtitleLanguage)
          ? (best(subtitleLanguage) ?? forced())
          : forced()
      case "default": {
        const flagged = pool.filter((track) => track.default)
        return (
          forced() ??
          (pool.length > 1 && flagged.length === pool.length
            ? null
            : (flagged[0] ?? null))
        )
      }
    }
  }

  const remembered =
    input.rememberedPick?.trackId === null
      ? null
      : pool.find((track) => track.id === input.rememberedPick?.trackId)

  const picked = input.subtitlesOn
    ? (best(subtitleLanguage) ??
      pool.find((track) => track.default && !track.forced) ??
      pool.find((track) => !track.forced) ??
      pool[0] ??
      null)
    : input.explicitPick
      ? (tracks.find((track) => track.id === input.explicitPick?.trackId) ??
        null)
      : remembered === undefined
        ? fromMode()
        : remembered

  const subtitle = picked && encodeFailed && !drawable(picked) ? null : picked
  const burn =
    subtitle !== null && !encodeFailed && (burnSubtitles || !drawable(subtitle))
  return { subtitle, burn }
}

/**
 * Match a remembered audio track from another episode of the same series.
 * Matches by language (even when codec or stream index shifts across releases),
 * falling back to title/codec/position for untagged streams.
 */
export function matchSeriesAudioTrack(
  fromTracks: readonly AudioTrack[],
  pickedIndex: number,
  targetTracks: readonly AudioTrack[],
): AudioTrack | null {
  const pickedAt = fromTracks.findIndex((track) => track.index === pickedIndex)
  const picked = fromTracks[pickedAt]
  if (!picked) return null
  const pickedCommentary = isCommentaryTrack(picked)

  let best: AudioTrack | null = null
  let bestScore = 2
  for (let at = 0; at < targetTracks.length; at++) {
    const track = targetTracks[at]
    if (!track || isCommentaryTrack(track) !== pickedCommentary) continue
    let score = 0
    if (sameLanguage(picked.language, track.language)) {
      score += 3
      if (picked.language === track.language) score += 1
    }
    if (picked.title && picked.title === track.title) score += 2
    if (picked.codec === track.codec) score += 1
    if (pickedAt === at) score += 1
    if (score > bestScore) {
      best = track
      bestScore = score
    }
  }
  return best
}

/**
 * Match a remembered subtitle track from another episode of the same series
 * by `(language, forced, sdh)`. Explicit "off" (`null`) stays off. A forced
 * track never stands in for a full track or vice versa.
 */
export function matchSeriesSubtitleTrack(
  fromTracks: readonly SubtitleTrack[],
  pickedTrackId: string | null,
  targetTracks: readonly SubtitleTrack[],
): SubtitlePick | null {
  if (pickedTrackId === null) return { trackId: null }
  const pickedAt = fromTracks.findIndex((track) => track.id === pickedTrackId)
  const picked = fromTracks[pickedAt]
  if (!picked) return null

  let best: SubtitleTrack | null = null
  let bestScore = 2
  for (let at = 0; at < targetTracks.length; at++) {
    const track = targetTracks[at]
    if (!track || track.delivery === null) continue
    if (picked.forced !== track.forced) continue
    // When the picked track has a language, never jump to an unrelated language.
    if (picked.language && !sameLanguage(picked.language, track.language)) {
      continue
    }
    let score = 0
    if (sameLanguage(picked.language, track.language)) {
      score += 3
      if (picked.language === track.language) score += 1
    }
    if (picked.sdh === track.sdh) score += 2
    if (picked.title && picked.title === track.title) score += 2
    if (picked.format === track.format) score += 1
    if (pickedAt === at) score += 1
    if (score > bestScore) {
      best = track
      bestScore = score
    }
  }
  return best ? { trackId: best.id } : null
}
