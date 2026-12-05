import type {
  MediaItem,
  Season,
  ShelfEntry,
  TitleSummary,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useQueryClient } from "@tanstack/solid-query"
import {
  Link,
  type RegisteredRouter,
  useNavigate,
  useRouter,
} from "@tanstack/solid-router"
import {
  type ComponentProps,
  createMemo,
  type ParentProps,
  Show,
} from "solid-js"

import { ActionsMenu } from "@/components/actions-menu"
import { CardActions, CardScrim } from "@/components/card-actions"
import {
  useSeasonFavorite,
  useTitleFavorite,
} from "@/components/favorite-button"
import { seasonParams } from "@/components/title/seasons"
import { useSeasonWatched, useTitleWatched } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { toast } from "@/kit/toast"
import {
  art,
  episodeCode,
  type ImageSource,
  itemLabel,
  seasonName,
} from "@/lib/media"
import { pointerIntent } from "@/lib/pointer-intent"
import { errorMessage, orpc } from "@/lib/rpc"

import {
  cardClass,
  CardText,
  playControl,
  PlayGlyph,
  PosterArt,
  ThumbPlayButton,
  UnwatchBadge,
} from "./primitives"

/** How long the pointer rests on a play button before its title loads, in ms. */
const PLAY_AHEAD_MS = 50

/**
 * Play in the middle of a poster, for whatever the title's page would
 * play. The card doesn't know which file that is, so the button asks for
 * the title once the pointer reaches it, and the click usually finds it
 * loaded.
 */
function TitlePlayButton(props: { title: TitleSummary; class?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const options = () =>
    orpc.titles.get.queryOptions({ input: { id: props.title.id } })
  const prefetch = () => void queryClient.prefetchQuery(options())
  const pointed = pointerIntent(prefetch, () => PLAY_AHEAD_MS)
  const play = async () => {
    const name = props.title.name
    try {
      const { next } = await queryClient.fetchQuery(options())
      if (!next) {
        toast.error(tr("media.noFiles", { name }))
        return
      }
      await navigate({ to: "/watch/$itemId", params: { itemId: next.id } })
    } catch (cause) {
      toast.error(tr("media.playFailed", { name }), {
        description: errorMessage(cause),
      })
    }
  }
  return (
    <button
      type="button"
      aria-label={tr("media.play", { name: props.title.name })}
      onPointerEnter={pointed.enter}
      onPointerLeave={pointed.cancel}
      onFocus={prefetch}
      onClick={() => void play()}
      class={cn(playControl, props.class)}
    >
      <PlayGlyph />
    </button>
  )
}

/** A page a {@link PosterCard} opens in place of the title's. */
type PosterTarget =
  | { kind: "episode"; item: MediaItem }
  | { kind: "season"; season: Season }

/** The address of the page a {@link PosterCard} opens. */
function posterHref(title: TitleSummary, to: PosterTarget | undefined) {
  const path = encodeURIComponent
  if (to?.kind === "season") {
    const { titleId, season } = seasonParams(title, to.season)
    return `/titles/${path(titleId)}/seasons/${path(season)}`
  }
  if (to?.kind === "episode") {
    const { item } = to
    return item.title?.kind === "movie"
      ? `/titles/${path(item.title.id)}`
      : `/episodes/${path(item.id)}`
  }
  return `/titles/${path(title.id)}`
}

/**
 * A plain anchor that does a card's part of TanStack's `Link`, which cost
 * a grid of cards more than the rest of each card did. A plain left click
 * goes through the router and any other is the browser's. Hover, focus or
 * a touch loads the page ahead, as the router's `intent` preloading does.
 * It never marks itself current: no card links to the page it's on.
 */
function CardLink(
  props: ParentProps<{ href: string; title?: string; class?: string }>,
) {
  const router = useRouter()
  const preload = () => {
    if (router.options.defaultPreload !== "intent") return
    router
      .preloadRoute<string, string>({ href: props.href })
      .catch(() => undefined)
  }
  const pointed = pointerIntent(
    preload,
    () => router.options.defaultPreloadDelay ?? 0,
  )
  return (
    <a
      href={props.href}
      title={props.title}
      class={props.class}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.altKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.defaultPrevented
        ) {
          return
        }
        event.preventDefault()
        pointed.cancel()
        void router.navigate<RegisteredRouter, string>({ href: props.href })
      }}
      onMouseOver={pointed.enter}
      onMouseOut={(event) => {
        const to = event.relatedTarget
        if (!(to instanceof Node && event.currentTarget.contains(to))) {
          pointed.cancel()
        }
      }}
      onFocus={pointed.enter}
      onBlur={pointed.cancel}
      onTouchStart={() => {
        pointed.cancel()
        preload()
      }}
    >
      {props.children}
    </a>
  )
}

/**
 * A movie or show by its poster: the 2:3 poster, name, and year, or
 * `detail` in its place. A check marks it watched. On the poster, Play
 * starts `play`, or what the title's page would, and its corner holds the
 * watched, favorite, and "⋯" controls. `poster` and `to` swap in another
 * picture and page, like a season's.
 */
export function PosterCard(props: {
  title: TitleSummary
  detail?: string | null
  /** A tooltip for the card. */
  label?: string
  poster?: ImageSource | null
  to?: PosterTarget
  /** The file Play starts, when the card knows it. */
  play?: MediaItem
  /** "Not interested", for a title the viewer was recommended. */
  dismiss?: () => void
}) {
  const poster = () =>
    props.poster === undefined ? art(props.title.images.poster) : props.poster
  const name = () => props.label ?? props.title.name
  const watched = useTitleWatched(() => props.title)
  const favorite = useTitleFavorite(() => props.title)
  return (
    <div class="group/card relative">
      <CardLink
        href={posterHref(props.title, props.to)}
        title={props.label}
        class={cardClass}
      >
        <PosterArt
          name={props.title.name}
          toneKey={props.title.id}
          poster={poster()}
        >
          <CardScrim />
        </PosterArt>
        <CardText
          primary={props.title.name}
          secondary={
            props.detail ??
            (props.title.year ? String(props.title.year) : undefined)
          }
        />
      </CardLink>
      {/* The controls can't sit in the link, so this box lies over the
          poster to put them on it. It clips the hovered art and scrim to
          the poster's rounded edge; the menu and focus rings stay theirs. */}
      <div class="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3] overflow-hidden rounded-md">
        <Show
          when={props.play}
          fallback={
            <TitlePlayButton title={props.title} class="pointer-events-auto" />
          }
        >
          {(item) => (
            <ThumbPlayButton
              item={item()}
              label={name()}
              class="pointer-events-auto"
            />
          )}
        </Show>
        <UnwatchBadge
          name={name()}
          watched={watched}
          class="pointer-events-auto absolute top-1.5 right-1.5"
        />
        <CardActions
          name={name()}
          watched={watched}
          favorite={favorite}
          menu={
            <ActionsMenu
              target={{ kind: "title", title: props.title, file: props.play }}
              look="card"
              dismiss={props.dismiss}
            />
          }
          touch
          class="pointer-events-auto absolute right-1 bottom-1"
        />
      </div>
    </div>
  )
}

/** What a shelf's entry shows as a {@link PosterCard}. */
function shelfCard(entry: ShelfEntry): ComponentProps<typeof PosterCard> {
  const { title, item, count, added } = entry
  const label = itemLabel(item)
  if (title.kind === "movie") {
    return { title, detail: label.year, label: label.show, play: item }
  }
  if (!added) {
    return {
      title,
      detail: tr("media.episodeCount", { count }),
      label: label.show,
    }
  }
  const { season } = added
  const poster = art(season?.poster ?? title.images.poster)
  if (added.count === 1) {
    const code = episodeCode(added.item)
    const name = itemLabel(added.item).title
    const detail = code ? tr("media.codeTitle", { code, title: name }) : name
    return {
      title,
      detail,
      label: `${label.show} · ${detail}`,
      poster,
      to: { kind: "episode", item: added.item },
      play: added.item,
    }
  }
  const fresh = tr("media.newEpisodes", { count: added.count })
  const detail = season ? `${seasonName(season.number)} · ${fresh}` : fresh
  return {
    title,
    detail,
    label: `${label.show} · ${detail}`,
    poster,
    to: season ? { kind: "season", season } : undefined,
  }
}

/**
 * A movie or show for "recently added", shown by its poster. A show that
 * got some files after the rest says which: one episode opens that
 * episode, and several in one season show the season's poster and open
 * its page.
 */
export function TitleCard(props: { entry: ShelfEntry }) {
  const card = createMemo(() => shelfCard(props.entry))
  return <PosterCard {...card()} />
}

/**
 * A season of a show in a row of posters: the season's poster, or the
 * show's, the show's name over the season's, opening the season's page.
 * Its icons mark the season watched or a favorite.
 */
export function SeasonPosterCard(props: {
  title: TitleSummary
  season: Season
}) {
  const watched = useSeasonWatched(
    () => props.title,
    () => props.season,
    () => undefined,
  )
  const favorite = useSeasonFavorite(
    () => props.title,
    () => props.season,
  )
  const name = () =>
    tr("title.seasonOf", {
      show: props.title.name,
      season: seasonName(props.season.number),
    })
  return (
    <div class="group/card relative">
      <Link
        to="/titles/$titleId/seasons/$season"
        params={seasonParams(props.title, props.season)}
        title={name()}
        class={cardClass}
      >
        <PosterArt
          name={name()}
          toneKey={props.title.id}
          poster={art(props.season.poster ?? props.title.images.poster)}
        >
          <CardScrim />
        </PosterArt>
        <CardText
          primary={props.title.name}
          secondary={seasonName(props.season.number)}
        />
      </Link>
      <div class="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
        <UnwatchBadge
          name={name()}
          watched={watched}
          class="pointer-events-auto absolute top-1.5 right-1.5"
        />
        <CardActions
          name={name()}
          watched={watched}
          favorite={props.season.number === null ? null : favorite}
          menu={
            <ActionsMenu
              target={{
                kind: "season",
                title: props.title,
                season: props.season,
              }}
              look="card"
            />
          }
          class="pointer-events-auto absolute right-1 bottom-1"
        />
      </div>
    </div>
  )
}
