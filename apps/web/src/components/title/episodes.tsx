import type { Season, Title } from "@matinee/contracts"
import type { JSX } from "@solidjs/web"
import { useQuery } from "@tanstack/solid-query"
import {
  type ComponentProps,
  createMemo,
  Errored,
  For,
  Loading,
  Repeat,
  Show,
} from "solid-js"

import { EpisodeCard } from "@/components/media-item"
import { Rail, RailItem } from "@/components/rail"
import { tr } from "@/i18n"
import { Skeleton } from "@/kit/skeleton"
import { seasonName } from "@/lib/media"
import { errorMessage } from "@/lib/rpc"

import { groupEpisodes } from "./episode-groups"
import { seasonItemsOptions } from "./title-queries"

/**
 * A one-season show's episodes as a row of stills, under the season's
 * name, as the library's one season may be any of the show's. `rest`
 * ends the row.
 */
export function ShowEpisodes(props: {
  title: Title
  season: Season
  rest?: JSX.Element
}) {
  const season = createMemo(() => ({ number: props.season.number }), {
    equals: (a, b) => a.number === b.number,
  })
  const heading = () => seasonName(props.season.number)
  return (
    <div id="title-episodes">
      <Show when={season()} keyed>
        {(season) => (
          <Errored fallback={episodesQueryError}>
            <Loading
              fallback={
                <EpisodesSkeleton
                  heading={heading()}
                  count={props.season.itemCount}
                />
              }
            >
              <EpisodeList
                titleId={props.title.id}
                nextId={props.title.next?.id ?? null}
                season={season.number}
                heading={heading()}
                rest={props.rest}
              />
            </Loading>
          </Errored>
        )}
      </Show>
    </div>
  )
}

function EpisodeList(props: {
  titleId: string
  nextId: string | null
  season: number | null
  heading: string
  rest: JSX.Element
}) {
  const titleId = createMemo(() => props.titleId)
  const items = useQuery(() => seasonItemsOptions(titleId(), props.season))
  const episodes = createMemo(() =>
    items.isSuccess ? groupEpisodes(items.data, props.nextId) : [],
  )
  return (
    <Rail title={props.heading}>
      <For each={episodes()} keyed={(group) => group.key}>
        {(group) => (
          <RailItem>
            <EpisodeCard
              item={group().primary}
              versions={group().versions}
              lead="episode"
            />
          </RailItem>
        )}
      </For>
      {props.rest}
    </Rail>
  )
}

function EpisodesSkeleton(props: { heading: string; count: number }) {
  return (
    <Rail title={props.heading}>
      <Repeat count={Math.min(props.count, 6)}>
        {() => (
          <RailItem>
            <Skeleton class="aspect-video" />
            <Skeleton class="mt-2 h-5 w-2/3" />
            <Skeleton class="mt-1 h-4 w-1/3" />
          </RailItem>
        )}
      </Repeat>
    </Rail>
  )
}

const episodesQueryError: ComponentProps<typeof Errored>["fallback"] = (
  cause,
) => {
  return (
    <section>
      <h2 class="mb-3 text-xl font-semibold tracking-tight">
        {tr("title.episodes")}
      </h2>
      <p class="text-muted-foreground text-sm">
        {tr("title.episodes.error", { error: errorMessage(cause()) })}
      </p>
    </section>
  )
}
