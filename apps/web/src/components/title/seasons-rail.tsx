import type { Season, Title } from "@matinee/contracts"
import { Link } from "@tanstack/solid-router"
import { For, Show } from "solid-js"

import { ActionsMenu } from "@/components/actions-menu"
import { CardActions, CardScrim } from "@/components/card-actions"
import { CatalogSeasonCard } from "@/components/catalog/catalog-season-card"
import { useSeasonFavorite } from "@/components/favorite-button"
import {
  CardText,
  cardClass,
  PosterArt,
  UnwatchBadge,
} from "@/components/media-item"
import { Rail, RailItem } from "@/components/rail"
import { seasonKey, seasonParams } from "@/components/title/seasons"
import { useSeasonWatched } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { formatDay, parseDay } from "@/lib/format"
import { art, seasonName } from "@/lib/media"

import type { ShowGaps } from "./show-gaps"

/**
 * A show's seasons by their posters, each opening the season's page, then
 * the seasons the server lacks, from `gaps`, each with its state and its
 * ask. Nothing when there's no card to show.
 */
export function SeasonsRail(props: {
  title: Title
  heading: string
  seasons: Season[]
  gaps: ShowGaps | null | undefined
}) {
  const missing = () => props.gaps?.missing ?? []
  const nextAirDate = (number: number | null) => {
    if (number === null) return null
    return (
      props.gaps?.missingEpisodes
        .filter((ep) => ep.season === number && ep.upcoming && ep.airDate)
        .map((ep) => ep.airDate)
        .filter((day): day is string => day !== null)
        .sort()[0] ?? null
    )
  }
  return (
    <Show when={props.seasons.length > 0 || missing().length > 0}>
      <Rail title={props.heading}>
        <For each={props.seasons} keyed={seasonKey}>
          {(season) => (
            <RailItem artwork="poster">
              <SeasonCard
                title={props.title}
                season={season()}
                partial={props.gaps?.partial.find(
                  (entry) => entry.number === season().number,
                )}
                nextAirDate={nextAirDate(season().number)}
              />
            </RailItem>
          )}
        </For>
        <Show when={props.gaps}>
          {(gaps) => (
            <For each={missing()} keyed={(season) => String(season.number)}>
              {(season) => (
                <RailItem artwork="poster">
                  <CatalogSeasonCard
                    show={{
                      ref: gaps().ref,
                      name: props.title.name,
                      poster: props.title.images.poster,
                    }}
                    season={season()}
                    libraryId={gaps().libraryId}
                    first={gaps().first}
                  />
                </RailItem>
              )}
            </For>
          )}
        </Show>
      </Rail>
    </Show>
  )
}

/**
 * A season's poster, or the show's when it has none, with how many
 * episodes are left to watch in its corner, or a check once none are,
 * which marks it unwatched again. As on a poster, hovering or focusing it
 * shows the icons that mark it watched or a favorite and its "⋯" menu,
 * which touch screens always show.
 */
function SeasonCard(props: {
  title: Title
  season: Season
  /** What the server says of the season when only part of it is here. */
  partial?: { availability: { episodesHere: number; episodesAired: number } }
  /** Earliest upcoming episode air date for this season, YYYY-MM-DD. */
  nextAirDate?: string | null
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
  // Marked unwatched, the counts catch up once the server answers; until
  // then every episode is left.
  const left = () => {
    const counted = props.season.itemCount - props.season.watchedCount
    return counted > 0 ? counted : props.season.itemCount
  }
  const secondary = () => {
    if (props.partial) {
      return tr("title.seasons.partial", {
        here: props.partial.availability.episodesHere,
        count: props.partial.availability.episodesAired,
      })
    }
    const base = tr("title.episodeCount", { count: props.season.itemCount })
    const nextDate = props.nextAirDate ? parseDay(props.nextAirDate) : null
    return nextDate
      ? `${base} · ${tr("title.seasons.next", { date: formatDay(nextDate) })}`
      : base
  }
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
          primary={seasonName(props.season.number)}
          secondary={secondary()}
        />
      </Link>
      {/* The buttons can't sit in the link, so this box lies over the
          poster to put them on it: the count or the check at the top, the
          icons at the bottom, clear of each other. */}
      <div class="pointer-events-none absolute inset-x-0 top-0 aspect-[2/3]">
        <Show
          when={watched.on()}
          fallback={
            <span
              role="img"
              aria-label={tr("title.seasons.left", { count: left() })}
              class="bg-primary text-primary-foreground text-11px absolute top-1.5 right-1.5 grid h-5 min-w-5 place-items-center rounded-full px-1.5 leading-none font-semibold shadow-sm"
            >
              {left()}
            </span>
          }
        >
          <UnwatchBadge
            name={name()}
            watched={watched}
            touch
            class="pointer-events-auto absolute top-1.5 right-1.5"
          />
        </Show>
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
          touch
          class="pointer-events-auto absolute right-1 bottom-1"
        />
      </div>
    </div>
  )
}
