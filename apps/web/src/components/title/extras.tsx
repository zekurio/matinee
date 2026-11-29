import type { Title } from "@matinee/contracts"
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
import { Rail, RailItem, sectionTitle } from "@/components/rail"
import { tr } from "@/i18n"
import { Skeleton } from "@/kit/skeleton"
import { errorMessage } from "@/lib/rpc"

import { extrasOptions } from "./title-queries"

/**
 * A title's extras, as Jellyfin's Special Features: its trailers,
 * featurettes, and the like, after the rest of its page, each by its
 * still, playing on its own. Nothing when it has none. Extras count in no
 * watch state, so this is also how a movie of nothing but extras plays.
 */
export function TitleExtras(props: { title: Title }) {
  return (
    <Show when={props.title.extraCount > 0}>
      <Errored fallback={extrasQueryError}>
        <Loading fallback={<ExtrasSkeleton count={props.title.extraCount} />}>
          <ExtraList titleId={props.title.id} />
        </Loading>
      </Errored>
    </Show>
  )
}

function ExtraList(props: { titleId: string }) {
  const titleId = createMemo(() => props.titleId)
  const items = useQuery(() => extrasOptions(titleId()))
  return (
    <Rail title={tr("title.extras")}>
      <For each={items.data} keyed={(item) => item.id}>
        {(item) => (
          <RailItem>
            <EpisodeCard item={item()} lead="episode" />
          </RailItem>
        )}
      </For>
    </Rail>
  )
}

function ExtrasSkeleton(props: { count: number }) {
  return (
    <Rail title={tr("title.extras")}>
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

const extrasQueryError: ComponentProps<typeof Errored>["fallback"] = (
  cause,
) => (
  <section>
    <h2 class={[sectionTitle, "mb-3"]}>{tr("title.extras")}</h2>
    <p class="text-muted-foreground text-sm">
      {tr("title.extras.error", { error: errorMessage(cause()) })}
    </p>
  </section>
)
