import type { PlaybackMethod, PlaybackQuality } from "@matinee/contracts"
import { onSettled } from "solid-js"

import { canSeekTo, hasPlayed } from "@/components/playback-source"
import { tr } from "@/i18n"
import { ShownError } from "@/lib/shown-error"
import { selectAudio as selectAudioOf, type PlayerStore } from "@/stores/player"
import { usePlayerPreferencesStore } from "@/stores/player-preferences"

import { dismissPlaybackNotices, lostNotice } from "./playback-notices"
import {
  type PlaybackCore,
  playbackClock,
  type SourceStarters,
  sourceStarters,
  useSourceRefs,
} from "./use-playback-source"

export type PlaybackOptions = {
  video: () => HTMLVideoElement | undefined
  store: PlayerStore
  /** Nothing this browser can play is left. */
  onUnplayable: () => void
  /** A source failed and the server couldn't say what plays instead. */
  onFailed: (cause: unknown) => void
}

/**
 * Plays what the server says and seeks within it. The player tells
 * `playback.start` what the viewer picks, and loads the source it answers
 * with: the file as it is, a stream that copies the video, or an encode.
 * A copied stream can't seek by itself, so a seek outside what it has
 * buffered starts a new one from `playback.seek`. A source that fails asks
 * again with its method among the failed ones, and the server falls back.
 *
 * The answer, the source, and the viewer's picks live in the player's
 * store, so the functions here read it when they run. What renders reads
 * the accessors.
 */
export function usePlayback(options: PlaybackOptions) {
  const { video, store } = options
  const refs = useSourceRefs(store)
  const core: PlaybackCore = {
    video,
    store,
    refs,
    onUnplayable: options.onUnplayable,
    onFailed: options.onFailed,
  }
  const { view } = store
  const clock = playbackClock(core)
  const starters = sourceStarters(core)
  // The player's toasts and in-flight seek/start RPCs go when it does.
  onSettled(() => () => {
    starters.cancelRequest()
    dismissPlaybackNotices()
  })
  const { onLoaded, onBuffered, onTimeUpdate, heldStill, setPlayOnLoad } =
    loadEvents(core)
  const seek = seeker(core, clock, starters, onBuffered)
  const { selectAudio, selectQuality, selectSubtitle } = sourceSwitch(
    core,
    clock.now,
    starters,
  )
  const onError = errorFallback(core, clock.position, starters)
  watchStall(options)

  return {
    // Playlists go to useHls and progressive fMP4 streams go to useStream;
    // only direct files bind `<video src>` here.
    src: () => (view.source.method === "direct" ? view.source.url : undefined),
    hls: () =>
      view.source.hls
        ? {
            url: view.source.url,
            start: view.source.start,
            attempt: view.source.attempt,
          }
        : null,
    stream: () =>
      view.source.method !== "direct" && !view.source.hls
        ? { url: view.source.url, attempt: view.source.attempt }
        : null,
    seekTarget: () => refs.seekOnLoad.current,
    onStreamAttach: (attempt: number | null) => {
      refs.attachedStream.current = attempt
    },
    plan: () => view.plan,
    offset: () => view.source.offset,
    tracks: () => view.plan.audioTracks,
    quality: () => view.quality,
    position: clock.position,
    now: clock.now,
    duration: clock.duration,
    seek,
    selectAudio,
    selectQuality,
    selectSubtitle,
    onLoaded,
    onBuffered,
    onTimeUpdate,
    heldStill,
    setPlayOnLoad,
    onError,
  }
}

export type Playback = ReturnType<typeof usePlayback>

/** How long the picture may buffer with nothing arriving before it says so. */
const STALL_NOTICE_MS = 10_000
/** How long before the source counts as gone. */
const STALL_LIMIT_MS = 60_000

/**
 * Watches for a picture that buffers while nothing arrives: after ten
 * seconds the spinner says it waits on the server, and after a minute the
 * player gives up on the source and offers a retry.
 */
function watchStall(options: PlaybackOptions) {
  const { store } = options
  onSettled(() => {
    let mark: string | null = null
    let since = 0
    const timer = window.setInterval(() => {
      const state = store.getState()
      // A source on its way, a scrub, or a pause isn't the server stalling.
      const buffering =
        state.waiting &&
        state.playing &&
        state.pending === null &&
        state.scrub === null
      const at = `${state.time}:${state.buffered}`
      const now = performance.now()
      if (!buffering || at !== mark) {
        mark = buffering ? at : null
        since = now
        if (state.stalled) state.setStalled(false)
        return
      }
      const waited = now - since
      if (waited >= STALL_LIMIT_MS) {
        state.setStalled(false)
        options.onFailed(new ShownError(tr("player.error.unreachable")))
      } else if (waited >= STALL_NOTICE_MS && !state.stalled) {
        state.setStalled(true)
      }
    }, 250)
    return () => window.clearInterval(timer)
  })
}

function seeker(
  { video, store, refs }: PlaybackCore,
  { duration }: ReturnType<typeof playbackClock>,
  { ask, seekStream, release, cancelRequest }: SourceStarters,
  begin: () => void,
) {
  return (to: number) => {
    const el = video()
    if (!el) return
    const target = Math.max(0, Math.min(duration() || to, to))
    // An answer on its way would start where the viewer was, so ask again.
    if (refs.asking.current) {
      void ask({ at: target, still: true })
      return
    }
    const state = store.getState()
    const { source } = state
    const inSource = target - source.offset
    // The file and HLS seek by themselves, and so does any stream within
    // what it buffered.
    if (source.method === "direct" || source.hls) {
      el.currentTime = inSource
      return
    }
    if (
      !refs.awaitingLoad.current &&
      inSource >= 0 &&
      canSeekTo(el, inSource)
    ) {
      // Cancel any in-flight stream seek before reusing what is already loaded.
      refs.generation.current++
      cancelRequest()
      // A copied stream still waiting for the frames up to its start
      // plays from here instead, or it would jump back there later.
      if (refs.seekOnLoad.current !== null) {
        refs.seekOnLoad.current = inSource
        refs.startsAt.current = target
        state.setPending(target)
        begin()
        return
      }
      if (state.pending !== null) {
        state.setPending(null)
        el.currentTime = inSource
        release()
        return
      }
      el.currentTime = inSource
      return
    }
    if (source.method === "remux") void seekStream(target)
    // An encode that isn't HLS starts anywhere, from a new answer.
    else void ask({ at: target, still: true })
  }
}

function sourceSwitch(
  { store }: PlaybackCore,
  now: () => number,
  { ask }: SourceStarters,
) {
  /** Plays another audio track. False when it's the one that plays. */
  const selectAudio = (index: number): boolean => {
    if (index === selectAudioOf(store.getState())) return false
    void ask({ picks: { audio: index }, at: now(), still: true })
    return true
  }

  const selectQuality = (next: PlaybackQuality) => {
    const state = store.getState()
    if (next === state.quality) return
    usePlayerPreferencesStore.getState().setQuality(next)
    void ask({ picks: { quality: next }, at: now(), still: true })
  }

  /** Shows a subtitle track, or none for null. */
  const selectSubtitle = (trackId: string | null | undefined) => {
    const state = store.getState()
    if (trackId != null) state.setPickedSubtitle(trackId)
    void ask({
      picks: trackId === undefined ? undefined : { subtitle: { trackId } },
      subtitlesOn: trackId === undefined,
      at: now(),
      still: false,
    })
  }

  return { selectAudio, selectQuality, selectSubtitle }
}

function matchesSource(
  el: HTMLVideoElement,
  source: {
    method: PlaybackMethod
    hls: boolean
    url: string
    attempt: number
  },
  attachedStream: number | null,
): boolean {
  const attr = el.getAttribute("src")
  if (source.hls) {
    return attr === null || attr.startsWith("blob:") || attr === source.url
  }
  if (source.method !== "direct") {
    return attachedStream === source.attempt
  }
  return attr !== null && attr === source.url
}

function loadEvents({ video, store, refs }: PlaybackCore) {
  const {
    awaitingLoad,
    attachedStream,
    streamEof,
    seekOnLoad,
    startsAt,
    playOnLoad,
    holding,
    played,
  } = refs

  /**
   * Plays the source that loaded from its start. A copied stream begins on
   * the keyframe before it and can only seek within what it has, so it
   * waits for the frames up to its start, which come in quickly; until
   * then the seek bar stays where the viewer asked. Once the stream has
   * all it will send, it goes as far as it can.
   */
  const begin = (eof = false) => {
    if (eof) streamEof.current = true
    const el = video()
    // Nothing on its way, or it hasn't loaded yet.
    if (!el || startsAt.current === null || awaitingLoad.current) return
    if (el.readyState < HTMLMediaElement.HAVE_METADATA) return
    const { source } = store.getState()
    if (!matchesSource(el, source, attachedStream.current)) return
    const target = seekOnLoad.current
    if (target !== null) {
      const copied = source.method === "remux" && !source.hls
      const mse = copied && el.getAttribute("src") !== source.url
      const done = mse
        ? streamEof.current
        : el.networkState === HTMLMediaElement.NETWORK_IDLE
      const firstStart = el.buffered.length > 0 ? el.buffered.start(0) : null
      const atStart =
        firstStart !== null && target < firstStart && firstStart - target < 0.5
      if (copied && !done && !atStart && !canSeekTo(el, target)) return
      const land = atStart ? firstStart : target
      if (!source.hls || Math.abs(el.currentTime - land) > 0.5) {
        el.currentTime = land
      }
      seekOnLoad.current = null
    }
    startsAt.current = null
    store.getState().setTime(source.offset + el.currentTime)
    store.getState().setPending(null)
    if (playOnLoad.current) {
      el.play().catch(() => {
        // Autoplay is blocked until the viewer interacts; they press play.
      })
    }
  }

  /** For the video's `loadedmetadata`. */
  const onLoaded = () => {
    const el = video()
    if (
      !el ||
      !matchesSource(el, store.getState().source, attachedStream.current)
    )
      return
    // A new source drops the hold's pause event if it hadn't fired yet.
    holding.current = false
    awaitingLoad.current = false
    begin()
  }

  /** For the video's `timeupdate`: notes the methods that play. */
  const onTimeUpdate = () => {
    const el = video()
    const { method } = store.getState().source
    if (el && !played.current.has(method) && hasPlayed(el)) {
      played.current.add(method)
    }
  }

  /**
   * For the video's `pause`: whether the player paused it itself, holding
   * the old source still while a new one loads. Asking clears it.
   */
  const heldStill = () => {
    const held = holding.current
    holding.current = false
    return held
  }

  /** Whether the source on its way plays once it loads. */
  const setPlayOnLoad = (on: boolean) => {
    playOnLoad.current = on
  }

  return { onLoaded, onBuffered: begin, onTimeUpdate, heldStill, setPlayOnLoad }
}

/**
 * For the video's `error`: ask the server what plays without the method
 * that failed, or offer the same source again when it played before.
 */
function errorFallback(
  { video, store, refs }: PlaybackCore,
  position: () => number,
  { ask }: SourceStarters,
) {
  const { played, playOnLoad, startsAt, handled } = refs

  return (reported?: number) => {
    const code = reported ?? video()?.error?.code
    if (code === undefined || code === MediaError.MEDIA_ERR_ABORTED) return
    const state = store.getState()
    const { source, plan } = state
    if (handled.current === source) return
    handled.current = source
    state.setPending(null)
    // A source that failed before it loaded still owes its start.
    const at = startsAt.current ?? position()
    // The browser played this method already, so falling back to another
    // or giving up would be wrong. Offer the same one again.
    if (
      played.current.has(source.method) &&
      code !== MediaError.MEDIA_ERR_DECODE
    ) {
      lostNotice(() => {
        playOnLoad.current = true
        void ask({ at, still: true, reload: true })
      })
      return
    }
    void ask({ failed: { source, plan }, at, still: false })
  }
}
