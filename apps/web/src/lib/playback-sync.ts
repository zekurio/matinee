import {
  DEFAULT_PLAYBACK_PREFERENCES,
  type PlaybackPreferences,
  type SubtitleMode,
  type SubtitleSelectionMode,
  type User,
} from "@matinee/contracts"
import { useQuery } from "@tanstack/solid-query"

import { tr } from "@/i18n"
import { toast } from "@/kit/toast"
import { usePendingPlaybackStore } from "@/stores/playback-preferences"

import { client, errorMessage, orpc, queryClient } from "./rpc"

/*
 * The audio, subtitle, and skip preferences follow the account, so every
 * device signed in to it plays the same languages and skips as far. A change shows at once and is
 * saved a moment later; another device picks it up with its next session
 * read. The codecs and quality stay with each device, in
 * `usePlayerPreferencesStore`.
 */

/** Coalesces bursts, such as a few picks in a row, into one save. */
const SAVE_DELAY_MS = 600

let timer: number | undefined
let saving: Promise<void> | null = null

function sessionUser(): User | null {
  return queryClient.getQueryData(orpc.auth.session.queryKey())?.user ?? null
}

/** The preferences now, for code that runs outside a render. */
export function currentPlaybackPreferences(): PlaybackPreferences {
  return (
    usePendingPlaybackStore.getState().pending ??
    sessionUser()?.playback ??
    DEFAULT_PLAYBACK_PREFERENCES
  )
}

/** Accessor for the account's preferences, with a pending change in place. */
export function usePlaybackPreferences() {
  const session = useQuery(() => orpc.auth.session.queryOptions())
  const pending = usePendingPlaybackStore((state) => state.pending)
  return () =>
    pending() ??
    (session.isSuccess || session.isRefetchError
      ? session.data?.user?.playback
      : undefined) ??
    DEFAULT_PLAYBACK_PREFERENCES
}

const MODE_TO_SELECTION = new Map<SubtitleMode, SubtitleSelectionMode>([
  ["default", "default"],
  ["foreign", "smart"],
  ["always", "always"],
  ["forced", "onlyForced"],
  ["off", "none"],
])

const SELECTION_TO_MODE = new Map<SubtitleSelectionMode, SubtitleMode>([
  ["default", "default"],
  ["smart", "foreign"],
  ["always", "always"],
  ["onlyForced", "forced"],
  ["none", "off"],
])

/** Change some of the preferences. They apply at once and save shortly. */
export function updatePlaybackPreferences(
  change: Partial<PlaybackPreferences>,
): void {
  const current = currentPlaybackPreferences()
  const synced: Partial<PlaybackPreferences> = { ...change }
  if (
    change.subtitleSelectionMode !== undefined &&
    change.subtitleMode === undefined
  ) {
    synced.subtitleMode =
      SELECTION_TO_MODE.get(change.subtitleSelectionMode) ?? "default"
  } else if (
    change.subtitleMode !== undefined &&
    change.subtitleSelectionMode === undefined
  ) {
    synced.subtitleSelectionMode =
      MODE_TO_SELECTION.get(change.subtitleMode) ?? "default"
  }
  const next = { ...current, ...synced }
  if (
    next.audioLanguage === current.audioLanguage &&
    next.subtitleMode === current.subtitleMode &&
    next.subtitleSelectionMode === current.subtitleSelectionMode &&
    next.subtitleLanguage === current.subtitleLanguage &&
    next.rememberSubtitles === current.rememberSubtitles &&
    next.rememberAudio === current.rememberAudio &&
    next.skipBackSeconds === current.skipBackSeconds &&
    next.skipForwardSeconds === current.skipForwardSeconds
  ) {
    return
  }
  usePendingPlaybackStore.getState().setPending(next)
  window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = undefined
    void flushSave()
  }, SAVE_DELAY_MS)
}

/** Saves the pending change, one request at a time. */
async function flushSave(): Promise<void> {
  if (saving) await saving
  const next = usePendingPlaybackStore.getState().pending
  if (!next) return
  // Clears the pending change unless another came while this one saved.
  const settle = () => {
    const { pending, setPending } = usePendingPlaybackStore.getState()
    if (pending === next) setPending(null)
  }
  saving = client.account.playback
    .setPreferences(next)
    .then((user) => {
      queryClient.setQueryData(orpc.auth.session.queryKey(), { user })
      settle()
    })
    .catch((cause: unknown) => {
      // Back to what the account has, so nothing pretends it was saved.
      settle()
      toast.error(tr("player.error.savePreferences"), {
        description: errorMessage(cause),
      })
    })
    .finally(() => {
      saving = null
    })
  await saving
}
