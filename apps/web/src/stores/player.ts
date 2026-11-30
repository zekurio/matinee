import type {
  MediaSegment,
  PlaybackDevice,
  PlaybackMethod,
  PlaybackQuality,
  PlaybackStart,
} from "@matinee/contracts"
import { type Accessor, createContext, useContext } from "solid-js"

import type {
  PlaybackPicks,
  PlaybackSource,
} from "@/components/playback-source"
import type { IconNode } from "@/kit/icon"

import { createPlainStore, type PlainStore } from "./plain-store"

/** A note over the picture, like the volume after a key press. */
type Flash = { id: number; icon: IconNode | null; text: string }

/** Sleep timer state for the current player sitting. */
export type SleepTimer =
  | { mode: "off" }
  | { mode: "end" }
  | { mode: "minutes"; minutes: number; endsAt: number }

/** What a player starts with: the first answer and the saved preferences. */
export type PlayerStart = {
  itemId: string
  /** Names this sitting with the file, for statistics and streams. */
  sessionId: string
  /** What this browser plays, the same for the whole sitting. */
  device: PlaybackDevice
  /**
   * The server's latest answer for how the file plays: the tracks, the
   * subtitle, and the source it last loaded.
   */
  plan: PlaybackStart
  /** What the video loads now. */
  source: PlaybackSource
  /** What the viewer picked, which every start carries again. */
  picks: PlaybackPicks
  duration: number
  volume: number
  muted: boolean
}

export type PlayerState = PlayerStart & {
  // The video's own state, mirrored through its events.
  /** Playing, or set to play once the source on its way loads. */
  playing: boolean
  /** Played to the end, and not started or moved since. */
  ended: boolean
  /** Loading or buffering. */
  waiting: boolean
  /**
   * Buffering with nothing arriving for long enough that the player says
   * it waits on the server.
   */
  stalled: boolean
  /** Seconds into the file at the last time update or seek. */
  time: number
  /** How far the file is buffered past where it plays, in its own time. */
  buffered: number
  speed: number

  // The controls.
  /** Where the seek bar is dragged to, until it's let go. */
  scrub: number | null
  /** The pointer and keyboard have rested a while. */
  idle: boolean
  /** Keyboard focus is in the controls. */
  focused: boolean
  /** The id of the menu that is open. */
  openMenu: string | null
  flash: Flash | null

  // The source.
  /** The quality in the menu: the one that plays, or the one on its way. */
  quality: PlaybackQuality
  /** The methods that failed in this sitting, which the server skips. */
  failed: PlaybackMethod[]
  /** Where a switch is headed, shown until the new source loads. */
  pending: number | null
  /** The segment the viewer skipped, whose button stays away until they seek. */
  skipped: MediaSegment | null

  // Subtitles.
  /** The last track picked in this file, which C brings back. */
  pickedSubtitle: string | null
  /**
   * Milliseconds the viewer moved the subtitles by in this file, later
   * when positive. Burned-in subtitles can't move.
   */
  subtitleDelay: number
  /** The playback stats show over the picture. */
  statsOpen: boolean
  /** Sleep timer that pauses playback once elapsed or at end of video. */
  sleepTimer: SleepTimer

  setPlaying: (playing: boolean) => void
  setEnded: (ended: boolean) => void
  /** For the video's `pause`, when the player wasn't holding it still. */
  paused: () => void
  setWaiting: (waiting: boolean) => void
  setStalled: (stalled: boolean) => void
  setTime: (time: number) => void
  setDuration: (duration: number) => void
  setBuffered: (buffered: number) => void
  setVolume: (volume: number, muted: boolean) => void
  setSpeed: (speed: number) => void
  setScrub: (scrub: number | null) => void
  /** Ends a drag of the seek bar at `time`. */
  commitScrub: (time: number) => void
  setIdle: (idle: boolean) => void
  setFocused: (focused: boolean) => void
  /**
   * Opens or closes a menu by its id. Closing one that isn't open does
   * nothing, so a menu opened as another closes stays open.
   */
  setMenuOpen: (menu: string, open: boolean) => void
  showFlash: (icon: IconNode | null, text: string) => void
  hideFlash: () => void
  /** Takes an answer, with the source to load when it needs a new one. */
  setPlan: (plan: PlaybackStart, source?: PlaybackSource) => void
  setSource: (source: PlaybackSource) => void
  /** Changes some of the viewer's picks. */
  pick: (change: PlaybackPicks) => void
  /** Puts the picks and failures back as they were, for a switch that failed. */
  restore: (picks: PlaybackPicks, failed: PlaybackMethod[]) => void
  addFailed: (method: PlaybackMethod) => void
  setQuality: (quality: PlaybackQuality) => void
  setPending: (at: number | null) => void
  setSkipped: (segment: MediaSegment | null) => void
  /** The last track the viewer turned on, for C. */
  setPickedSubtitle: (trackId: string) => void
  setSubtitleDelay: (ms: number) => void
  setStatsOpen: (open: boolean) => void
  setSleepTimer: (timer: SleepTimer) => void
  /** What this browser plays, less what failed to draw here. */
  setDevice: (device: PlaybackDevice) => void
}

export type PlayerStore = PlainStore<PlayerState> & {
  /** The state the player started with. */
  initial: PlayerState
}

/**
 * State for one player, made when it mounts: what the controls, menus, and
 * playback code share. The player mounts again for another file, which
 * starts a fresh store. Its fields are signals, so `timeupdate` only reaches
 * what reads the time.
 */
export function createPlayerStore(start: PlayerStart): PlayerStore {
  const store: PlainStore<PlayerState> = createPlainStore<PlayerState>({
    ...start,
    playing: false,
    ended: false,
    waiting: true,
    stalled: false,
    time: 0,
    buffered: 0,
    speed: 1,
    scrub: null,
    idle: false,
    focused: false,
    openMenu: null,
    flash: null,
    quality: start.plan.quality,
    failed: [],
    pending: null,
    skipped: null,
    pickedSubtitle: null,
    subtitleDelay: 0,
    statsOpen: false,
    sleepTimer: { mode: "off" },

    setPlaying: (playing) => set({ playing }),
    setEnded: (ended) => set({ ended }),
    paused: () => set({ playing: false, waiting: false, stalled: false }),
    setWaiting: (waiting) => set({ waiting }),
    setStalled: (stalled) => set({ stalled }),
    setTime: (time) => set({ time }),
    setDuration: (duration) => set({ duration }),
    setBuffered: (buffered) => set({ buffered }),
    setVolume: (volume, muted) => set({ volume, muted }),
    setSpeed: (speed) => set({ speed }),
    setScrub: (scrub) => set({ scrub }),
    commitScrub: (time) => set({ time, scrub: null }),
    setIdle: (idle) => set({ idle }),
    setFocused: (focused) => set({ focused }),
    setMenuOpen: (menu, open) => {
      const current = store.getState().openMenu
      set({ openMenu: open ? menu : current === menu ? null : current })
    },
    showFlash: (icon, text) =>
      set({ flash: { id: (store.getState().flash?.id ?? 0) + 1, icon, text } }),
    hideFlash: () => set({ flash: null }),
    setPlan: (plan, source) =>
      set(
        source
          ? { plan, source, quality: plan.quality }
          : { plan, quality: plan.quality },
      ),
    setSource: (source) => set({ source }),
    pick: (change) => set({ picks: { ...store.getState().picks, ...change } }),
    restore: (picks, failed) => set({ picks, failed }),
    addFailed: (method) => {
      const { failed } = store.getState()
      if (!failed.includes(method)) set({ failed: [...failed, method] })
    },
    setQuality: (quality) => set({ quality }),
    setPending: (pending) => set({ pending }),
    setSkipped: (skipped) => set({ skipped }),
    setPickedSubtitle: (pickedSubtitle) => set({ pickedSubtitle }),
    setSubtitleDelay: (subtitleDelay) => set({ subtitleDelay }),
    setStatsOpen: (statsOpen) => set({ statsOpen }),
    setSleepTimer: (sleepTimer) => set({ sleepTimer }),
    setDevice: (device) => set({ device }),
  })
  // Each action makes the latest state, as `getState()` reads it.
  function set(change: Partial<PlayerState>) {
    store.setState(change)
  }
  return { ...store, initial: store.getState() }
}

/**
 * The controls hide once the viewer rests while the video plays, unless
 * they're seeking, in the controls by keyboard, or in a menu.
 */
export function selectHidden(state: PlayerState): boolean {
  return (
    state.idle &&
    state.playing &&
    state.scrub === null &&
    !state.focused &&
    state.openMenu === null
  )
}

/** The audio track in the menu: the viewer's pick, else the one that plays. */
export function selectAudio(state: PlayerState): number | null {
  return state.picks.audio ?? state.plan.audio?.index ?? null
}

/** The subtitle in the menu: the viewer's pick, else the one that shows. */
export function selectSubtitle(state: PlayerState): string | null {
  return state.picks.subtitle
    ? state.picks.subtitle.trackId
    : (state.plan.subtitle?.id ?? null)
}

/** The subtitle is part of the picture, so it can't move. */
export function selectBurnedIn(state: PlayerState): boolean {
  return state.plan.subtitleMode === "burn-in"
}

/** A source on its way, or the video waiting for data. */
export function selectBusy(state: PlayerState): boolean {
  return state.pending !== null || state.waiting
}

/**
 * Seconds into the file where the viewer is: where a seek on its way is
 * headed, else the video. The old source still reports its own time
 * while the new one loads.
 */
export function selectNow(state: PlayerState): number {
  return state.pending ?? state.time
}

export const PlayerStoreContext = createContext<PlayerStore>()

/** The player's store, for reading it in handlers. */
export function usePlayerStoreApi(): PlayerStore {
  return useContext(PlayerStoreContext)
}

/** A slice of the player's state, as a read that tracks the fields it uses. */
export function usePlayerStore<Slice>(
  select: (state: PlayerState) => Slice,
): Accessor<Slice> {
  const { view } = usePlayerStoreApi()
  return () => select(view)
}
