import type { MediaItem } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { Link } from "@tanstack/solid-router"
import { Play } from "lucide"
import { Show } from "solid-js"

import { ActionsMenu } from "@/components/actions-menu"
import { CardActions, CardScrim } from "@/components/card-actions"
import { useItemFavorite } from "@/components/favorite-button"
import { FilePicker } from "@/components/title/file-picker"
import { MediaInfoLine } from "@/components/title/media-info"
import { Score } from "@/components/title/score"
import { useItemWatched } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { formatDate, formatRuntime } from "@/lib/format"
import {
  episodeCode,
  isResuming,
  itemLabel,
  landscapeSources,
  progressRatio,
  timeLeft,
} from "@/lib/media"

import {
  createVersionSelection,
  ItemLink,
  spokenName,
  textLink,
  Thumb,
  ThumbPlayButton,
  UnwatchBadge,
} from "./primitives"

/**
 * An episode or movie as a card: its still, then its text. By default the
 * show leads and the episode follows, for "continue watching", profiles,
 * and favorites. With `lead="episode"`, for a row of one season's
 * episodes, the episode's name leads, then "Episode 4 · 24m" or the time
 * left, and its score. The still and the names open their pages, the
 * button on the still plays, and the icons in its corner mark it watched
 * or a favorite, with its "⋯" menu.
 */
export function EpisodeCard(props: {
  item: MediaItem
  lead?: "show" | "episode"
  /** Other file versions of this episode, when more than one exists. */
  versions?: MediaItem[]
}) {
  const version = createVersionSelection(
    () => props.item,
    () => props.versions,
  )
  const label = () => itemLabel(version.active())
  const name = () => spokenName(version.active())
  const watched = useItemWatched(version.active)
  const favorite = useItemFavorite(version.active)
  const resuming = () =>
    watched.on() === (version.active().progress?.completed ?? false) &&
    isResuming(version.active())
  return (
    <div class="group/card">
      <div class="relative">
        <ItemLink
          item={version.active()}
          hidden
          class="block rounded-md outline-none"
        >
          <Thumb
            sources={landscapeSources(version.active())}
            toneKey={label().showKey}
            progress={resuming() ? progressRatio(version.active()) : null}
            class="w-full"
          >
            <CardScrim />
          </Thumb>
        </ItemLink>
        <Show when={version.list()}>
          {(list) => (
            <FilePicker
              files={list()}
              selected={version.active()}
              onSelect={version.pick}
              look="overlay"
              class="absolute top-1.5 left-1.5 z-10"
            />
          )}
        </Show>
        <UnwatchBadge
          name={name()}
          watched={watched}
          touch
          class="absolute top-1.5 right-1.5"
        />
        <ThumbPlayButton item={version.active()} label={name()} />
        <CardActions
          name={name()}
          watched={watched}
          favorite={favorite}
          menu={
            <ActionsMenu
              target={{ kind: "item", item: version.active(), name: name() }}
              look="card"
            />
          }
          touch
          class="absolute right-1 bottom-1.5 [@media(pointer:coarse)]:bottom-3"
        />
      </div>
      <span class="mt-2 block min-w-0">
        <Show
          when={props.lead === "episode"}
          fallback={<ShowEpisodeText item={version.active()} />}
        >
          <EpisodeText item={version.active()} />
        </Show>
      </span>
    </div>
  )
}

/**
 * The show, then the episode, or a movie's name and year. A file in
 * progress shows its time left in place of the year, or after the
 * episode, where the episode's name gives way first.
 */
function ShowEpisodeText(props: { item: MediaItem }) {
  const label = () => itemLabel(props.item)
  const code = () => episodeCode(props.item)
  const left = () => (isResuming(props.item) ? timeLeft(props.item) : null)
  const episode = () => {
    const at = code()
    return at ? tr("media.codeTitle", { code: at, title: label().title }) : null
  }
  return (
    <>
      <span class="block truncate text-sm leading-5 font-medium">
        <Show
          when={code()}
          fallback={
            <ItemLink item={props.item} label={label().title} class={textLink}>
              {label().title}
            </ItemLink>
          }
        >
          <Show when={props.item.title} fallback={label().showName}>
            {(title) => (
              <Link
                to="/titles/$titleId"
                params={{ titleId: title().id }}
                title={label().show}
                class={textLink}
              >
                {label().showName}
              </Link>
            )}
          </Show>
        </Show>
      </span>
      <Show
        when={episode()}
        fallback={
          <span class="text-muted-foreground text-13px block truncate leading-5">
            {left() ?? label().year}
          </span>
        }
      >
        {(text) => (
          <span class="text-muted-foreground text-13px flex min-w-0 leading-5">
            <ItemLink
              item={props.item}
              label={text()}
              class={cn(textLink, "hover:text-foreground truncate")}
            >
              {text()}
            </ItemLink>
            <Show when={left()}>
              {(time) => (
                <span class="shrink-0 whitespace-pre">{` · ${time()}`}</span>
              )}
            </Show>
          </span>
        )}
      </Show>
    </>
  )
}

/**
 * An episode in a list: its still, then its name, "Episode 4 · 24m" or the
 * time left, its score, and its overview, with Play at the end of the row.
 * The still and the name open the episode's page, and the icons on the
 * still mark it watched or a favorite, with its "⋯" menu.
 *
 * `featured` is the one episode a show's page puts up next: a larger
 * still with Play on it, "S1, E4", the air date, and the file's streams,
 * and the overview under the whole row on a phone.
 */
export function EpisodeRow(props: {
  item: MediaItem
  featured?: boolean
  /** Other file versions of this episode, when more than one exists. */
  versions?: MediaItem[]
}) {
  const version = createVersionSelection(
    () => props.item,
    () => props.versions,
  )
  const label = () => itemLabel(version.active())
  const name = () => spokenName(version.active())
  const watched = useItemWatched(version.active)
  const favorite = useItemFavorite(version.active)
  const resume = () =>
    watched.on() === (version.active().progress?.completed ?? false) &&
    isResuming(version.active())
  return (
    <div
      class={cn(
        "relative flex flex-wrap gap-x-3 gap-y-2 sm:flex-nowrap sm:gap-x-4",
        props.featured ? "items-start" : "items-center max-sm:items-start",
      )}
    >
      <div
        class={cn(
          "group/card relative shrink-0",
          props.featured
            ? "w-48 max-w-[54%] sm:w-64 sm:max-w-none lg:w-72"
            : "w-36 sm:w-56",
        )}
      >
        <ItemLink item={version.active()} hidden class="block rounded-md">
          <Thumb
            sources={landscapeSources(
              version.active(),
              props.featured ? "large" : "small",
            )}
            toneKey={label().showKey}
            progress={resume() ? progressRatio(version.active()) : null}
            class="w-full"
          >
            <CardScrim />
          </Thumb>
        </ItemLink>
        <UnwatchBadge
          name={name()}
          watched={watched}
          touch={props.featured}
          class="absolute top-1.5 right-1.5"
        />
        <Show when={props.featured}>
          <ThumbPlayButton item={version.active()} label={name()} />
        </Show>
        <CardActions
          name={name()}
          watched={watched}
          favorite={favorite}
          menu={
            <ActionsMenu
              target={{ kind: "item", item: version.active(), name: name() }}
              look="card"
            />
          }
          touch={props.featured}
          class={
            props.featured
              ? "absolute right-1 bottom-1.5 [@media(pointer:coarse)]:bottom-3"
              : "absolute right-1 bottom-1"
          }
        />
      </div>
      <span class={cn("block min-w-0 flex-1", props.featured && "py-0.5")}>
        <EpisodeText
          item={version.active()}
          stretch={!props.featured}
          featured={props.featured}
        />
        <Show when={props.featured}>
          <MediaInfoLine item={version.active()} />
        </Show>
        <Show when={version.active().episode?.overview}>
          {(overview) => (
            <span
              class={cn(
                "block",
                props.featured
                  ? "text-muted-foreground mt-2 line-clamp-3 text-sm max-sm:hidden"
                  : "text-muted-foreground/80 mt-0.5 line-clamp-2 text-xs max-sm:line-clamp-3",
              )}
            >
              {overview()}
            </span>
          )}
        </Show>
        <Show when={version.list()}>
          {(list) => (
            <div class="relative z-10 mt-1.5">
              <FilePicker
                files={list()}
                selected={version.active()}
                onSelect={version.pick}
                look="compact"
              />
            </div>
          )}
        </Show>
      </span>
      <Show
        when={props.featured}
        fallback={
          <Link
            to="/watch/$itemId"
            params={{ itemId: version.active().id }}
            aria-label={
              resume()
                ? tr("media.resume", { name: name() })
                : tr("media.play", { name: name() })
            }
            class={buttonVariants({
              variant: "ghost",
              size: "icon",
              className: "shrink-0 max-sm:hidden",
            })}
          >
            <Icon icon={Play} fill="currentColor" class="size-4" />
          </Link>
        }
      >
        <Show when={version.active().episode?.overview}>
          {(overview) => (
            <p class="text-muted-foreground text-13px line-clamp-3 w-full sm:hidden">
              {overview()}
            </p>
          )}
        </Show>
      </Show>
    </div>
  )
}

/**
 * The episode's name, then "Episode 4 · 24m" or the time left, and its
 * score. `featured` says "S1, E4" and the air date instead, for an
 * episode away from its season's list.
 */
function EpisodeText(props: {
  item: MediaItem
  /** On a phone, the name's link covers the whole row around it. */
  stretch?: boolean
  featured?: boolean
}) {
  const label = () => itemLabel(props.item)
  const detail = () => {
    const item = props.item
    const resume = isResuming(item)
    const number = props.featured
      ? episodeCode(item)
      : item.episodeNumber === null
        ? null
        : item.seasonNumber === 0
          ? tr("media.special", { number: String(item.episodeNumber) })
          : tr("media.episode", { number: String(item.episodeNumber) })
    const aired =
      props.featured && item.episode?.airDate
        ? formatDate(new Date(`${item.episode.airDate}T12:00:00`))
        : null
    const runtime = formatRuntime(
      item.episode?.runtimeMinutes ??
        (item.durationSeconds ? Math.round(item.durationSeconds / 60) : null),
    )
    return [number, aired, (resume ? timeLeft(item) : null) ?? runtime]
      .filter(Boolean)
      .join(" · ")
  }
  return (
    <>
      <span
        class={cn(
          "block text-sm",
          props.featured ? "sm:text-15px line-clamp-2" : "truncate leading-5",
          label().untitled ? "font-normal" : "font-medium",
        )}
      >
        <ItemLink
          item={props.item}
          label={label().title}
          class={cn(
            textLink,
            props.stretch && "max-sm:after:absolute max-sm:after:inset-0",
          )}
        >
          {label().title}
        </ItemLink>
      </span>
      <EpisodeDetail
        detail={detail()}
        score={props.item.episode?.rating ?? null}
        class={props.featured ? "mt-1" : undefined}
      />
    </>
  )
}

/**
 * The muted line under an episode's name on a card: what it says, like
 * "Episode 4 · 24m", then the episode's score by its star, which stays
 * whole while the words give way.
 */
export function EpisodeDetail(props: {
  detail: string
  score: number | null
  class?: string
}) {
  return (
    <Show when={props.detail || props.score !== null}>
      <span
        class={cn(
          "text-muted-foreground text-13px flex min-w-0 items-center gap-2 leading-5",
          props.class,
        )}
      >
        <Show when={props.detail}>
          <span class="truncate">{props.detail}</span>
        </Show>
        <Score score={props.score} small class="shrink-0" />
      </span>
    </Show>
  )
}
