import {
  type Title,
  WATCHLIST_STATUSES,
  type WatchlistStatus,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { Bookmark, Check, ChevronDown, Star, X } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import { Icon } from "@/kit/icon"
import { Popover, PopoverContent, PopoverTrigger } from "@/kit/popover"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

const SCORES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

export function watchlistStatusLabel(status: WatchlistStatus): string {
  return tr(`watchlist.status.${status}`)
}

/**
 * Watchlist status selector and 1-10 explicit rating picker for a title page.
 */
export function WatchlistControls(props: { title: Title }) {
  const queryClient = useQueryClient()
  const [ratingOpen, setRatingOpen] = createSignal(false)
  const [hovered, setHovered] = createSignal<number | null>(null)

  const currentStatus = () => props.title.watchlist?.status ?? null
  const currentScore = () => props.title.watchlist?.score ?? null

  const save = useMutation(() => ({
    mutationFn: (input: {
      status?: WatchlistStatus | null
      score?: number | null
    }) => client.watchlist.set({ titleId: props.title.id, ...input }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.titles.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.watchlist.key() }),
        queryClient.invalidateQueries({ queryKey: orpc.home.key() }),
      ])
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const setStatus = (status: WatchlistStatus | null) => {
    save.mutate({ status })
  }

  const setScore = (score: number | null) => {
    setRatingOpen(false)
    save.mutate({ score })
  }

  const previewScore = () => hovered() ?? currentScore() ?? 0

  return (
    <div class="flex flex-wrap items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={save.isPending}
          class={cn(
            buttonVariants({
              variant: currentStatus() ? "default" : "secondary",
              size: "default",
            }),
            "gap-2",
          )}
        >
          <Icon
            icon={Bookmark}
            fill={currentStatus() ? "currentColor" : "none"}
            class="size-4"
          />
          <span>
            {(() => {
              const status = currentStatus()
              return status
                ? watchlistStatusLabel(status)
                : tr("watchlist.status.none")
            })()}
          </span>
          <Icon icon={ChevronDown} class="size-3.5 opacity-70" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} class="min-w-44">
          <For each={WATCHLIST_STATUSES}>
            {(status) => (
              <DropdownMenuItem onSelect={() => setStatus(status)}>
                <span class="flex-1">{watchlistStatusLabel(status)}</span>
                <Show when={currentStatus() === status}>
                  <Icon icon={Check} class="text-primary size-4" />
                </Show>
              </DropdownMenuItem>
            )}
          </For>
          <Show when={currentStatus() !== null}>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setStatus(null)}
            >
              <Icon icon={X} />
              {tr("watchlist.status.clear")}
            </DropdownMenuItem>
          </Show>
        </DropdownMenuContent>
      </DropdownMenu>

      <Popover open={ratingOpen()} onOpenChange={setRatingOpen}>
        <PopoverTrigger
          disabled={save.isPending}
          class={cn(
            buttonVariants({
              variant: currentScore() !== null ? "default" : "secondary",
              size: "default",
            }),
            "gap-1.5",
          )}
        >
          <Icon
            icon={Star}
            fill={currentScore() !== null ? "currentColor" : "none"}
            class="size-4"
          />
          <span>
            {(() => {
              const score = currentScore()
              return score !== null
                ? tr("watchlist.yourRating", { score: String(score) })
                : tr("watchlist.rate")
            })()}
          </span>
        </PopoverTrigger>
        <PopoverContent align="start" sideOffset={6} class="w-auto p-3">
          <div class="flex flex-col gap-2.5">
            <div class="flex items-center justify-between gap-4">
              <span class="text-13px font-medium">
                {tr("watchlist.rateTitle")}
              </span>
              <Show when={previewScore() > 0}>
                <span class="text-primary text-13px font-semibold tabular-nums">
                  {tr("watchlist.yourRating", {
                    score: String(previewScore()),
                  })}
                </span>
              </Show>
            </div>
            <div
              class="flex items-center gap-0.5"
              onPointerLeave={() => setHovered(null)}
            >
              <For each={SCORES}>
                {(value) => {
                  const active = () => value <= previewScore()
                  return (
                    <button
                      type="button"
                      aria-label={tr("watchlist.scoreLabel", {
                        score: String(value),
                      })}
                      aria-pressed={currentScore() === value ? "true" : "false"}
                      onPointerEnter={() => setHovered(value)}
                      onFocus={() => setHovered(value)}
                      onBlur={() => setHovered(null)}
                      onClick={() => setScore(value)}
                      class={cn(
                        "focus-visible:ring-ring grid size-7 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2",
                        active()
                          ? "text-primary hover:bg-primary/15"
                          : "text-muted-foreground/50 hover:text-foreground hover:bg-foreground/10",
                      )}
                    >
                      <Icon
                        icon={Star}
                        fill={active() ? "currentColor" : "none"}
                        class="size-4"
                      />
                    </button>
                  )
                }}
              </For>
            </div>
            <Show when={currentScore() !== null}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="text-muted-foreground hover:text-destructive h-7 justify-start px-2 text-xs"
                onClick={() => setScore(null)}
              >
                <Icon icon={X} class="size-3.5" />
                {tr("watchlist.clearRating")}
              </Button>
            </Show>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
