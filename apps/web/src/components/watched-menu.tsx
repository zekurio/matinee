import type {
  MediaItem,
  NextUpEntry,
  Season,
  TitleSummary,
  WatchedAt,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from "@tanstack/solid-query"
import { Calendar, CalendarClock, CalendarOff, Check } from "lucide"

import type { WatchedState } from "@/components/card-actions"
import { titleActionButton } from "@/components/favorite-button"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { DropdownMenuItem } from "@/kit/dropdown-menu"
import { Icon } from "@/kit/icon"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { invalidateViewerState } from "@/lib/viewer-state"

/** The item as it looks once marked. */
function withWatched(item: MediaItem, watched: boolean): MediaItem {
  if (!watched) return { ...item, progress: null }
  return {
    ...item,
    progress: {
      positionSeconds:
        item.progress?.positionSeconds ?? item.durationSeconds ?? 0,
      completed: true,
      updatedAt: new Date(),
    },
  }
}

/**
 * Show a change in the cached file lists before the server answers. The
 * refetch after it puts the real state back if the call fails.
 */
async function patchLists(
  queryClient: QueryClient,
  match: (item: MediaItem) => boolean,
  watched: boolean,
) {
  const keys = [orpc.titles.items.key(), orpc.home.key()]
  // A refetch already on its way would land on top of the patch.
  await Promise.all(
    keys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
  )
  const patch = (items: MediaItem[]) =>
    items.map((item) => (match(item) ? withWatched(item, watched) : item))
  queryClient.setQueriesData<MediaItem[]>(
    { queryKey: orpc.titles.items.key() },
    (old) => old && patch(old),
  )
  // Either way the file is no longer in progress. Next up only holds files
  // nobody started, so a watched one leaves it too.
  queryClient.setQueriesData<MediaItem[]>(
    { queryKey: orpc.home.continueWatching.key() },
    (old) => old?.filter((item) => !match(item)),
  )
  if (watched) {
    queryClient.setQueriesData<NextUpEntry[]>(
      { queryKey: orpc.home.nextUp.key() },
      (old) => old?.filter((entry) => !match(entry.item)),
    )
  }
}

/** Says a mark didn't go through. */
function markFailed(error: Error, input: { watched: boolean }) {
  toast.error(
    tr(input.watched ? "media.markWatchedFailed" : "media.markUnwatchedFailed"),
    { description: errorMessage(error) },
  )
}

/**
 * Whether the user watched the title, as it should look right now, a way
 * to mark it, and for a show, how many items are left. A mark shows at
 * once and stays until the server's counts have come back.
 */
export function useTitleWatched(
  title: () => Pick<TitleSummary, "id" | "watched" | "unwatchedCount">,
) {
  const queryClient = useQueryClient()
  const set = useMutation(() => ({
    mutationFn: (input: {
      titleId: string
      watched: boolean
      watchedAt?: WatchedAt
    }) => client.playback.setTitleWatched(input),
    // Extras keep their marks.
    onMutate: (input) =>
      patchLists(
        queryClient,
        (item) => item.title?.id === input.titleId && !item.extra,
        input.watched,
      ),
    onError: markFailed,
    // Returned, so the mutation stays pending, and its mark shows, until
    // the refetched counts are in.
    onSettled: () => invalidateViewerState(queryClient),
  }))
  const pending = () =>
    set.isPending && !set.failureCount ? set.variables?.watched : undefined
  return {
    pending,
    on: () => pending() ?? title().watched,
    /**
     * A show's items left to watch; null for a movie. Marked watched, none
     * are; marked unwatched, the count catches up when the server answers.
     */
    left: () => {
      const count = title().unwatchedCount ?? null
      return count !== null && pending() === true ? 0 : count
    },
    mark: (watched: boolean, watchedAt?: WatchedAt) => {
      if (!set.isPending)
        set.mutate({ titleId: title().id, watched, watchedAt })
    },
  }
}

/**
 * Whether the user watched the file, and a way to mark it: watched at a
 * time, or unwatched, which also clears the resume point. A change shows
 * at once.
 */
export function useItemWatched(item: () => MediaItem): WatchedState {
  const queryClient = useQueryClient()
  const set = useMutation(() => ({
    mutationFn: (input: {
      item: MediaItem
      watched: boolean
      /** As in `playback.setWatched`: when, now if unset. */
      watchedAt?: WatchedAt
    }) =>
      client.playback.setWatched({
        itemId: input.item.id,
        watched: input.watched,
        watchedAt: input.watchedAt,
      }),
    onMutate: (input) =>
      patchLists(
        queryClient,
        (other) => other.id === input.item.id,
        input.watched,
      ),
    onError: markFailed,
    // Returned, as in useTitleWatched, so the mark holds until the
    // refetched progress is in. A failed one stops showing at once.
    onSettled: () => invalidateViewerState(queryClient),
  }))
  return {
    on: () =>
      (set.isPending && !set.failureCount
        ? set.variables?.watched
        : undefined) ??
      item().progress?.completed ??
      false,
    // A second press while the first is on its way, as in a double click,
    // would undo it.
    mark: (watched, watchedAt) => {
      if (!set.isPending) set.mutate({ item: item(), watched, watchedAt })
    },
  }
}

/**
 * As {@link useTitleWatched}, for one season of a show, from the season's
 * counts, which count each episode once whatever its versions and leave
 * extras out. A mark shows at once and stays until the counts have come
 * back.
 */
export function useSeasonWatched(
  title: () => Pick<TitleSummary, "id">,
  season: () => Season,
): WatchedState & { left: () => number } {
  const queryClient = useQueryClient()
  const set = useMutation(() => ({
    mutationFn: (input: {
      titleId: string
      /** As in `titles.items`: null is the files without a season. */
      season: number | null
      watched: boolean
      watchedAt?: WatchedAt
    }) => client.playback.setTitleWatched(input),
    onMutate: (input) =>
      patchLists(
        queryClient,
        (item) =>
          item.title?.id === input.titleId &&
          item.seasonNumber === input.season &&
          !item.extra,
        input.watched,
      ),
    onError: markFailed,
    // Returned, as in useTitleWatched, so the mark holds until the
    // refetched counts are in.
    onSettled: () => invalidateViewerState(queryClient),
  }))
  const pending = () =>
    set.isPending && !set.failureCount ? set.variables?.watched : undefined
  const left = () => {
    const { itemCount, watchedCount } = season()
    const mark = pending()
    if (mark === undefined) return Math.max(0, itemCount - watchedCount)
    return mark ? 0 : itemCount
  }
  return {
    on: () => left() === 0,
    left,
    mark: (watched, watchedAt) => {
      if (set.isPending) return
      set.mutate({
        titleId: title().id,
        season: season().number,
        watched,
        watchedAt,
      })
    },
  }
}

/**
 * When the user watched it, as Trakt asks, for "Mark watched on…" in the
 * "⋯" menu: on the release date, on a date they pick in a
 * `WatchedDateDialog`, which the menu's owner renders, or some time they
 * don't remember, which counts in no chart. Just now is the tick's.
 */
export function WatchedAtItems(props: {
  /** `watchedAt` as in `playback.setWatched`. */
  onSelect: (watchedAt: WatchedAt) => void
  /** "Other date" was picked. */
  onPickDate: () => void
}) {
  return (
    <>
      <DropdownMenuItem onSelect={() => props.onSelect("released")}>
        <Icon icon={Calendar} />
        {tr("media.watchedAt.released")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => props.onPickDate()}>
        <Icon icon={CalendarClock} />
        {tr("media.watchedAt.other")}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => props.onSelect("unknown")}>
        <Icon icon={CalendarOff} />
        {tr("media.watchedAt.unknown")}
      </DropdownMenuItem>
    </>
  )
}

/**
 * The tick beside Play on a movie's, show's, season's, or episode's page,
 * which marks it watched now, or unwatched, at once. Another time is in
 * the "⋯" menu beside it.
 */
export function WatchedButton(props: { watched: WatchedState }) {
  const label = () =>
    tr(props.watched.on() ? "media.markUnwatched" : "media.markWatched")
  return (
    <Button
      variant="secondary"
      size="icon-lg"
      aria-pressed={props.watched.on() ? "true" : "false"}
      aria-label={label()}
      title={label()}
      onClick={() => props.watched.mark(!props.watched.on())}
      class={cn(titleActionButton, props.watched.on() && "text-primary")}
    >
      <Icon icon={Check} class="size-5" />
    </Button>
  )
}
