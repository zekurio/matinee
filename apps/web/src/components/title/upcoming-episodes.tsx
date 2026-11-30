import type { MissingEpisode } from "@matinee/contracts"
import { Calendar } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { ProgressRing } from "@/components/catalog/catalog-card"
import { Picture, tone } from "@/components/picture"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import {
  formatDate,
  formatPercent,
  formatRuntime,
  parseDay,
} from "@/lib/format"
import { art, present } from "@/lib/media"

const INITIAL_LIMIT = 6

/**
 * Upcoming or missing episodes of a local season, below its playable
 * episodes. Non-playable and lightly dimmed, with air dates and live
 * Sonarr status when connected.
 */
export function UpcomingEpisodes(props: {
  toneKey: string
  episodes: readonly MissingEpisode[]
}) {
  const [expanded, setExpanded] = createSignal(false)
  const shown = () =>
    expanded() ? props.episodes : props.episodes.slice(0, INITIAL_LIMIT)
  const remaining = () => Math.max(0, props.episodes.length - INITIAL_LIMIT)
  const allUpcoming = () => props.episodes.every((ep) => ep.upcoming)

  return (
    <Show when={props.episodes.length > 0}>
      <section aria-labelledby="upcoming-episodes-heading">
        <h2
          id="upcoming-episodes-heading"
          class="mb-3 text-xl font-semibold tracking-tight"
        >
          {tr(
            allUpcoming()
              ? "title.upcoming.heading"
              : "title.upcoming.moreHeading",
          )}
        </h2>
        <ul class="grid grid-cols-1 gap-3 xl:grid-cols-2 xl:gap-x-8">
          <For each={shown()} keyed={(ep) => `${ep.season}:${ep.episode}`}>
            {(ep) => (
              <li>
                <UpcomingEpisodeRow toneKey={props.toneKey} episode={ep()} />
              </li>
            )}
          </For>
        </ul>
        <Show when={remaining() > 0}>
          <div class="mt-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded()
                ? tr("title.upcoming.showLess")
                : tr("title.upcoming.showMore", { count: remaining() })}
            </Button>
          </div>
        </Show>
      </section>
    </Show>
  )
}

function UpcomingEpisodeRow(props: {
  toneKey: string
  episode: MissingEpisode
}) {
  const ep = () => props.episode
  const airDate = () => {
    const day = ep().airDate
    return day ? parseDay(day) : null
  }
  const facts = () => {
    const date = airDate()
    const status = ep().downloading
      ? ep().progress !== null
        ? tr("title.upcoming.downloadingPercent", {
            percent: formatPercent(ep().progress ?? 0),
          })
        : tr("title.upcoming.downloading")
      : date
        ? formatDate(date)
        : ep().upcoming
          ? tr("title.upcoming.tba")
          : null
    return [
      tr("title.episode.number", { number: ep().episode }),
      formatRuntime(ep().runtimeMinutes),
      status,
      !ep().downloading && ep().monitored
        ? tr("title.upcoming.monitored")
        : null,
    ]
      .filter(Boolean)
      .join(" · ")
  }
  const stillSources = () => present(art(ep().still, "small"))

  return (
    <div class="flex items-center gap-3 opacity-80 max-sm:items-start sm:gap-4">
      <div
        class={[
          "border-border/60 relative aspect-video w-36 shrink-0 overflow-hidden rounded-md border sm:w-56",
          tone(props.toneKey),
        ].join(" ")}
      >
        <Picture
          sources={stillSources()}
          fallback={
            <div class="text-muted-foreground flex size-full flex-col items-center justify-center gap-1">
              <Show
                when={ep().downloading}
                fallback={<Icon icon={Calendar} class="size-5 opacity-70" />}
              >
                <ProgressRing progress={ep().progress} class="size-5" />
              </Show>
              <span class="text-xs font-medium">
                {`S${ep().season}E${ep().episode}`}
              </span>
            </div>
          }
        />
        <Show when={ep().downloading && stillSources().length > 0}>
          <span class="bg-background/90 border-foreground/10 absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full border shadow-sm">
            <ProgressRing progress={ep().progress} class="size-4" />
          </span>
        </Show>
      </div>
      <div class="min-w-0 flex-1">
        <p class="truncate text-sm leading-5 font-medium">
          {ep().name ?? tr("title.episode.number", { number: ep().episode })}
        </p>
        <p class="text-muted-foreground text-13px truncate leading-5">
          {facts()}
        </p>
        <Show when={ep().overview}>
          {(overview) => (
            <p class="text-muted-foreground/80 mt-0.5 line-clamp-2 text-xs max-sm:line-clamp-3">
              {overview()}
            </p>
          )}
        </Show>
      </div>
    </div>
  )
}
