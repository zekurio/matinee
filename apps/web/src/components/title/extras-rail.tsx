import type { MediaItem, MediaItemRole, Title } from "@matinee/contracts"
import { useQuery } from "@tanstack/solid-query"
import { Link } from "@tanstack/solid-router"
import { createMemo, For, Show } from "solid-js"

import { ActionsMenu } from "@/components/actions-menu"
import { CardActions, CardScrim } from "@/components/card-actions"
import { useItemFavorite } from "@/components/favorite-button"
import {
  textLink,
  Thumb,
  ThumbPlayButton,
  UnwatchBadge,
} from "@/components/media-item"
import { Rail, RailItem } from "@/components/rail"
import { useItemWatched } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { formatRuntime } from "@/lib/format"
import {
  art,
  frame,
  itemLabel,
  present,
  progressRatio,
  timeLeft,
} from "@/lib/media"
import { orpc } from "@/lib/rpc"

/** Localized label for an extra's role. Null for a main feature/episode. */
export function extraRoleLabel(role: MediaItemRole): string | null {
  switch (role) {
    case "main":
      return null
    case "trailer":
      return tr("title.extra.trailer")
    case "featurette":
      return tr("title.extra.featurette")
    case "behind_the_scenes":
      return tr("title.extra.behind_the_scenes")
    case "deleted_scene":
      return tr("title.extra.deleted_scene")
    case "interview":
      return tr("title.extra.interview")
    case "scene":
      return tr("title.extra.scene")
    case "short":
      return tr("title.extra.short")
    case "sample":
      return tr("title.extra.sample")
    case "other":
      return tr("title.extra.other")
  }
}

/**
 * Bonus material for a movie or show: trailers, featurettes, behind the
 * scenes, deleted scenes, interviews, and other extras. Reuses the movie's
 * `titles.items` query; asks shows for extras only.
 */
export function ExtrasRail(props: { title: Title }) {
  const items = useQuery(() =>
    orpc.titles.items.queryOptions({
      input:
        props.title.kind === "movie"
          ? { id: props.title.id }
          : { id: props.title.id, extras: true },
    }),
  )
  const extras = createMemo(() =>
    items.isSuccess ? items.data.filter((item) => item.role !== "main") : [],
  )
  return (
    <Show when={extras().length > 0}>
      <Rail title={tr("title.extras")}>
        <For each={extras()} keyed={(item) => item.id}>
          {(item) => (
            <RailItem>
              <ExtraCard item={item()} />
            </RailItem>
          )}
        </For>
      </Rail>
    </Show>
  )
}

function ExtraCard(props: { item: MediaItem }) {
  const label = () => itemLabel(props.item)
  const watched = useItemWatched(() => props.item)
  const favorite = useItemFavorite(() => props.item)
  const role = () => extraRoleLabel(props.item.role)
  const detail = () => {
    const item = props.item
    const resume = item.progress && !item.progress.completed
    const runtime = formatRuntime(
      item.durationSeconds ? Math.round(item.durationSeconds / 60) : null,
    )
    return [role(), (resume ? timeLeft(item) : null) ?? runtime]
      .filter(Boolean)
      .join(" · ")
  }
  const sources = () =>
    present(frame(props.item.id), art(props.item.title?.images.backdrop))
  return (
    <div class="group/card">
      <div class="relative">
        <Link
          to="/watch/$itemId"
          params={{ itemId: props.item.id }}
          tabindex={-1}
          aria-hidden="true"
          class="block rounded-md outline-none"
        >
          <Thumb
            sources={sources()}
            toneKey={label().showKey}
            progress={watched.on() ? null : progressRatio(props.item)}
            class="w-full"
          >
            <CardScrim />
          </Thumb>
        </Link>
        <UnwatchBadge
          name={label().title}
          watched={watched}
          touch
          class="absolute top-1.5 right-1.5"
        />
        <ThumbPlayButton item={props.item} label={label().title} />
        <CardActions
          name={label().title}
          watched={watched}
          favorite={favorite}
          menu={
            <ActionsMenu
              target={{ kind: "item", item: props.item, name: label().title }}
              look="card"
            />
          }
          touch
          class="absolute right-1 bottom-1.5 [@media(pointer:coarse)]:bottom-3"
        />
      </div>
      <span class="mt-2 block min-w-0">
        <span class="block truncate text-sm leading-5 font-medium">
          <Link
            to="/watch/$itemId"
            params={{ itemId: props.item.id }}
            title={label().title}
            class={textLink}
          >
            {label().title}
          </Link>
        </span>
        <Show when={detail()}>
          {(line) => (
            <span class="text-muted-foreground text-13px block truncate leading-5">
              {line()}
            </span>
          )}
        </Show>
      </span>
    </div>
  )
}
