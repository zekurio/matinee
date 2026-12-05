import type { MediaItem } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { Link } from "@tanstack/solid-router"
import { Check, Film, Play } from "lucide"
import { type Accessor, createSignal, type ParentProps, Show } from "solid-js"

import type { WatchedState } from "@/components/card-actions"
import { Picture, tone } from "@/components/picture"
import { tr } from "@/i18n"
import { Icon } from "@/kit/icon"
import {
  episodeCode,
  type ImageSource,
  isResuming,
  itemLabel,
  present,
} from "@/lib/media"

/** The round check on something watched, in the accent. */
export function WatchedBadge(props: { class?: string }) {
  return (
    <span
      role="img"
      aria-label={tr("media.watched")}
      class={cn(
        "bg-primary text-primary-foreground grid size-5 shrink-0 place-items-center rounded-full shadow-sm",
        props.class,
      )}
    >
      <Icon icon={Check} class="size-3" />
    </span>
  )
}

/**
 * The watched badge as a button that marks it unwatched again, for a card
 * whose picture is a link, so it sits beside the link rather than in it.
 * Without `touch`, touch screens, where a tap opens the card, get the
 * badge alone and the tap goes through to the card.
 */
export function UnwatchBadge(props: {
  /** Names the movie, show, or episode for screen readers. */
  name: string
  watched: WatchedState
  touch?: boolean
  class?: string
}) {
  return (
    <Show when={props.watched.on()}>
      <button
        type="button"
        aria-label={tr("media.markNamedUnwatched", { name: props.name })}
        title={tr("media.markUnwatched")}
        onClick={() => props.watched.mark(false)}
        class={cn(
          "focus-visible:ring-ring rounded-full outline-none focus-visible:ring-2",
          !props.touch && "[@media(pointer:coarse)]:pointer-events-none",
          props.class,
        )}
      >
        <WatchedBadge />
      </button>
    </Show>
  )
}

/**
 * The 16:9 slot for a file or title: the best image that loads over its
 * tone, or a film icon when none does, with how far the person is along
 * the bottom. `children` go over the picture.
 */
export function Thumb(
  props: ParentProps<{
    sources: ImageSource[]
    toneKey: string
    /** Share of the file watched, 0 to 1. */
    progress?: number | null
    watched?: boolean
    /** Whether the art answers a pointer on the card around it. */
    hover?: boolean
    class?: string
  }>,
) {
  const hover = () => props.hover !== false
  return (
    <span
      class={cn(
        "relative isolate grid aspect-video shrink-0 place-items-center overflow-hidden rounded-md border shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]",
        {
          "transition-[border-color] group-hover/card:border-foreground/25 motion-reduce:transition-none":
            hover(),
        },
        tone(props.toneKey),
        props.class,
      )}
    >
      <Picture
        sources={props.sources}
        fallback={<Icon icon={Film} class="text-muted-foreground/40 size-5" />}
      />
      <Show when={hover()}>
        <span
          aria-hidden="true"
          class="bg-foreground pointer-events-none absolute inset-0 opacity-0 transition-opacity group-hover/card:opacity-[0.06] group-active/card:opacity-[0.1] motion-reduce:transition-none"
        />
      </Show>
      {props.children}
      <Show when={props.watched}>
        <WatchedBadge class="absolute top-1.5 right-1.5" />
      </Show>
      <Show when={props.progress}>
        {(progress) => (
          <span
            aria-hidden="true"
            class="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-black/45 transition-opacity group-hover/card:opacity-0 group-has-[:focus-visible]/card:opacity-0 group-has-[[aria-expanded=true]]/card:opacity-0 motion-reduce:transition-none"
          >
            <span
              class="bg-primary block h-full w-full origin-left"
              style={{
                transform: `scaleX(${Math.min(1, Math.max(0, progress()))})`,
              }}
            />
          </span>
        )}
      </Show>
    </span>
  )
}

export const cardClass =
  "group/card block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

/** Name and detail under a card, one line each. */
export function CardText(props: {
  primary: string
  secondary?: string | null
  class?: string
}) {
  return (
    <span class={cn("mt-2 block min-w-0", props.class)}>
      <span class="block truncate text-sm leading-5 font-medium">
        {props.primary}
      </span>
      <Show when={props.secondary}>
        <span class="text-muted-foreground text-13px block truncate leading-5">
          {props.secondary}
        </span>
      </Show>
    </span>
  )
}

/**
 * A link to a file's own page: the title's page for a movie, the episode
 * page for anything else.
 */
export function ItemLink(
  props: ParentProps<{
    item: MediaItem
    class?: string
    label?: string
    /** For a second link to the same page, such as a picture beside its name. */
    hidden?: boolean
  }>,
) {
  return (
    <Show
      when={
        props.item.role === "main" &&
        props.item.title?.kind === "movie" &&
        props.item.title
      }
      fallback={
        <Link
          to="/episodes/$itemId"
          params={{ itemId: props.item.id }}
          title={props.label}
          class={props.class}
          tabindex={props.hidden ? -1 : undefined}
          aria-hidden={props.hidden ? "true" : undefined}
        >
          {props.children}
        </Link>
      }
    >
      {(title) => (
        <Link
          to="/titles/$titleId"
          params={{ titleId: title().id }}
          title={props.label}
          class={props.class}
          tabindex={props.hidden ? -1 : undefined}
          aria-hidden={props.hidden ? "true" : undefined}
        >
          {props.children}
        </Link>
      )}
    </Show>
  )
}

// A name in a card's text that leads somewhere. The line clips it, so
// focus shows as an underline rather than a ring.
export const textLink =
  "decoration-foreground/40 underline-offset-2 outline-none hover:underline focus-visible:underline focus-visible:decoration-2"

// The play control in the middle of a card's picture: a bare icon while
// the card is hovered or focused, which gets a blurred circle and the
// accent once the pointer is on it. Touch screens leave it out: a tap
// opens the card's page, which has Play, as in the Android app.
export const playControl =
  "group/play absolute top-1/2 left-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-white opacity-0 transition-opacity outline-none group-hover/card:opacity-100 group-has-[:focus-visible]/card:opacity-100 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none [@media(pointer:coarse)]:hidden"

/** The inside of a {@link playControl}. */
export function PlayGlyph() {
  return (
    <>
      <span
        aria-hidden="true"
        // Blurred only while it shows. A backdrop filter costs a layer
        // even at no opacity, and a library has one of these per card:
        // 1,200 of them took six times as long to paint.
        class="absolute inset-0 rounded-full bg-black/30 opacity-0 transition-opacity group-hover/play:opacity-100 group-focus-visible/play:opacity-100 motion-reduce:transition-none"
      />
      <Icon
        icon={Play}
        fill="currentColor"
        class="group-hover/play:text-primary group-focus-visible/play:text-primary relative size-6 translate-x-0.5 drop-shadow-[0_1px_3px_rgb(0_0_0/0.6)] transition-colors motion-reduce:transition-none"
      />
    </>
  )
}

/** Play or Resume in the middle of a still, inside a `group/card`. */
export function ThumbPlayButton(props: {
  item: MediaItem
  /** Names the file for screen readers. */
  label: string
  class?: string
}) {
  const resume = () => isResuming(props.item)
  return (
    <Link
      to="/watch/$itemId"
      params={{ itemId: props.item.id }}
      aria-label={
        resume()
          ? tr("media.resume", { name: props.label })
          : tr("media.play", { name: props.label })
      }
      class={cn(playControl, props.class)}
    >
      <PlayGlyph />
    </Link>
  )
}

/**
 * A 2:3 poster over the title's tone, or the name on it when there's no
 * poster or it fails to load. `children` sit on top, like a badge.
 */
export function PosterArt(
  props: ParentProps<{
    name: string
    toneKey: string
    poster: ImageSource | null
    /** Dimmed inside a dashed frame so an item not in the library stands apart from local titles. */
    absent?: boolean
  }>,
) {
  return (
    <span
      class={cn(
        "relative isolate grid aspect-[2/3] place-items-center overflow-hidden rounded-md border p-3 text-center shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-[border-color] motion-reduce:transition-none",
        props.absent
          ? "border-dashed border-foreground/45 group-hover/card:border-foreground/65"
          : "group-hover/card:border-foreground/25",
        tone(props.toneKey),
      )}
    >
      <Picture
        sources={present(props.poster)}
        class={props.absent ? "opacity-35 grayscale-[35%]" : undefined}
        fallback={
          <span
            aria-hidden="true"
            class="text-foreground/70 line-clamp-4 text-sm leading-5 font-medium text-balance"
          >
            {props.name}
          </span>
        }
      />
      <span
        aria-hidden="true"
        class="bg-foreground pointer-events-none absolute inset-0 opacity-0 transition-opacity group-hover/card:opacity-[0.06] group-active/card:opacity-[0.1] motion-reduce:transition-none"
      />
      {props.children}
    </span>
  )
}

/**
 * "Show, S1, E4: Name" for an episode, a movie's name otherwise, naming the
 * file for screen readers and its menu.
 */
export function spokenName(item: MediaItem): string {
  const label = itemLabel(item)
  const code = episodeCode(item)
  return code
    ? tr("media.showCodeTitle", {
        show: label.showName,
        code,
        title: label.title,
      })
    : label.title
}

/** Selected file version state shared by episode cards and rows. */
export function createVersionSelection(
  item: Accessor<MediaItem>,
  versions: Accessor<MediaItem[] | undefined>,
) {
  const [pickedId, setPickedId] = createSignal<string>()
  const list = () => {
    const all = versions()
    return all && all.length > 1 ? all : null
  }
  const active = () =>
    list()?.find((entry) => entry.id === pickedId()) ?? item()
  return {
    list,
    active,
    pick: (file: MediaItem) => setPickedId(file.id),
  }
}
