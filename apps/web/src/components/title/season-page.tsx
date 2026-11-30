import type { MediaItem, Season, Title } from "@matinee/contracts"
import { skipToken, useQuery } from "@tanstack/solid-query"
import { getRouteApi, Link, Navigate } from "@tanstack/solid-router"
import { createMemo, For, Match, Repeat, Show, Switch } from "solid-js"

import { ActionsMenu } from "@/components/actions-menu"
import { pageGutter } from "@/components/app-shell"
import { SeasonFavoriteButton } from "@/components/favorite-button"
import { EpisodeRow, PosterArt } from "@/components/media-item"
import { useDocumentTitle } from "@/components/page-header"
import { ItemTopBar, parentLink } from "@/components/phone-nav"
import { Picture } from "@/components/picture"
import {
  parseSeasonParam,
  seasonKey,
  seasonNext,
} from "@/components/title/seasons"
import { useSeasonWatched, WatchedButton } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import { Skeleton } from "@/kit/skeleton"
import { art, type ImageSource, present, seasonName } from "@/lib/media"
import { errorMessage, orpc } from "@/lib/rpc"
import { isPhone } from "@/lib/viewport"

import { groupEpisodes } from "./episode-groups"
import { RestOfSeasonCard } from "./rest-of-season"
import { Score } from "./score"
import { SeasonsRail } from "./seasons-rail"
import { useShowGaps } from "./show-gaps"
import { airedBetween, TitleDetails } from "./title-details"
import {
  DetailHero,
  heroActions,
  heroBody,
  OverviewAndDetails,
  PlayButton,
  titlePoster,
} from "./title-header"
import { TitleSkeleton } from "./title-page"
import { useTitle } from "./title-queries"
import { UpcomingEpisodes } from "./upcoming-episodes"

const route = getRouteApi("/_authed/_shell/titles/$titleId_/seasons/$season")

/** One season of a show: its poster and description, then its episodes. */
export function SeasonPage() {
  const params = route.useParams()
  return (
    <div class={[pageGutter, "relative sm:-mt-16"]}>
      <Show when={params().titleId} keyed>
        {(titleId) => (
          <SeasonDetail titleId={titleId} param={params().season} />
        )}
      </Show>
    </div>
  )
}

function SeasonDetail(props: { titleId: string; param: string }) {
  const number = createMemo(() => parseSeasonParam(props.param))
  const title = useTitle(() => props.titleId)
  const data = () => title()?.data
  // Asked for alongside the title rather than after it.
  const items = useQuery(() => {
    const season = number()
    return orpc.titles.items.queryOptions({
      input: season === undefined ? skipToken : { id: props.titleId, season },
    })
  })
  const files = () => (items.isSuccess ? items.data : undefined)
  // Hidden specials still open from a link.
  const season = createMemo(() => {
    const wanted = number()
    const show = data()
    if (wanted === undefined || !show) return undefined
    return (
      show.seasons.find((entry) => entry.number === wanted) ??
      (show.specials?.number === wanted ? show.specials : undefined)
    )
  })

  useDocumentTitle(() => {
    const show = data()
    const current = season()
    return show && current
      ? `${seasonName(current.number)} · ${show.name}`
      : null
  })

  return (
    <Switch>
      <Match when={!data() && !title()?.isLoadingError}>
        <ItemTopBar />
        <TitleSkeleton />
      </Match>
      <Match when={!data()}>
        <SeasonMissing title={undefined} error={title()?.error} />
      </Match>
      <Match when={data()}>
        {(show) => (
          <Show
            when={season()}
            fallback={<SeasonMissing title={show()} error={null} />}
          >
            {(current) => (
              // A show with one season lists its episodes on its own
              // page; hidden specials aren't that season.
              <Show
                when={
                  show().seasons.length !== 1 || current() === show().specials
                }
                fallback={
                  <Navigate
                    to="/titles/$titleId"
                    params={{ titleId: show().id }}
                    replace
                  />
                }
              >
                <SeasonContent
                  title={show()}
                  season={current()}
                  items={files()}
                  error={items.isError ? errorMessage(items.error) : null}
                />
              </Show>
            )}
          </Show>
        )}
      </Match>
    </Switch>
  )
}

/** The season or its show didn't load, or the show has no such season. */
function SeasonMissing(props: { title: Title | undefined; error: unknown }) {
  return (
    <div class="pt-40 pb-24 text-center">
      <ItemTopBar />
      <h1 class="text-2xl font-semibold tracking-tight">
        {props.title
          ? tr("title.season.missing", { name: props.title.name })
          : tr("title.season.showError")}
      </h1>
      <Show
        when={props.title}
        fallback={
          <>
            <p class="text-muted-foreground mt-2 text-sm">
              {errorMessage(props.error)}
            </p>
            <Link
              to="/"
              class={buttonVariants({
                variant: "outline",
                className: "mt-6",
              })}
            >
              {tr("title.backHome")}
            </Link>
          </>
        }
      >
        {(show) => (
          <Link
            to="/titles/$titleId"
            params={{ titleId: show().id }}
            class={buttonVariants({ variant: "outline", className: "mt-6" })}
          >
            {tr("title.season.all")}
          </Link>
        )}
      </Show>
    </div>
  )
}

function SeasonContent(props: {
  title: Title
  season: Season
  items: MediaItem[] | undefined
  error: string | null
}) {
  return (
    <div class="flex flex-col gap-6 sm:gap-8">
      <ItemTopBar
        parent={
          <Link
            to="/titles/$titleId"
            params={{ titleId: props.title.id }}
            class={parentLink}
          >
            {props.title.name}
          </Link>
        }
      />
      {/* A new season starts the header over, collapsing its overview, and
          the row over, on its own next episode. */}
      <Show when={String(seasonKey(props.season))} keyed>
        {(_key) => (
          <SeasonHeader
            title={props.title}
            season={props.season}
            items={props.items}
          />
        )}
      </Show>
      {/* Positioned, so the rails' headings paint over the backdrop where it
          reaches down past the header. */}
      <div class="relative flex flex-col gap-6 sm:gap-8">
        <Show when={String(seasonKey(props.season))} keyed>
          {(_key) => (
            <SeasonEpisodes
              title={props.title}
              season={props.season.number}
              items={props.items}
              error={props.error}
            />
          )}
        </Show>
        {/* A phone's page ends with the list; the show's pill in the top
            bar leads to its other seasons. */}
        <Show when={!isPhone()}>
          <MoreSeasons title={props.title} current={props.season} />
        </Show>
      </div>
    </div>
  )
}

/**
 * The top of a season's page, laid out as the show's: the show's backdrop,
 * the season's poster, the show's name over the season's, Play, and the
 * overview beside the show's genres, creators, and studios, and when the
 * season aired.
 */
function SeasonHeader(props: {
  title: Title
  season: Season
  items: MediaItem[] | undefined
}) {
  const poster = () => props.season.poster ?? props.title.images.poster
  const name = () =>
    tr("title.seasonOf", {
      show: props.title.name,
      season: seasonName(props.season.number),
    })
  const facts = () => {
    // The year the season started airing.
    const year = props.season.firstAired?.slice(0, 4)
    const { watchedCount, itemCount } = props.season
    return [
      year,
      tr("title.episodeCount", { count: itemCount }),
      watchedCount === 0
        ? null
        : watchedCount >= itemCount
          ? tr("title.season.watched")
          : tr("title.season.watchedCount", { count: watchedCount }),
    ]
      .filter(Boolean)
      .join(" · ")
  }
  const next = () => (props.items ? seasonNext(props.title, props.items) : null)
  const watched = useSeasonWatched(
    () => props.title,
    () => props.season,
    () => props.items,
  )

  const aired = () =>
    airedBetween([props.season.firstAired, props.season.lastAired])

  return (
    <DetailHero
      labelledBy="season-name"
      toneKey={props.title.id}
      backdrop={present(art(props.title.images.backdrop, "large"))}
      backdropFallback={<BlurredPoster poster={art(poster())} />}
      artClass={titlePoster}
      art={
        <PosterArt
          name={name()}
          toneKey={props.title.id}
          poster={art(poster())}
        />
      }
    >
      <p class={heroParent}>
        <Link
          to="/titles/$titleId"
          params={{ titleId: props.title.id }}
          class={headingLink}
        >
          {props.title.name}
        </Link>
      </p>
      <h1
        id="season-name"
        class="mt-1 text-2xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-4xl lg:text-5xl"
      >
        {seasonName(props.season.number)}
      </h1>

      <div class="text-foreground/80 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        <span>{facts()}</span>
        <Show when={props.title.contentRating}>
          <span class="border-foreground/25 rounded border px-1.5 text-xs leading-5">
            {props.title.contentRating}
          </span>
        </Show>
        <Score score={props.season.rating} />
      </div>

      <div class={heroActions}>
        <Show when={next()}>{(item) => <PlayButton item={item()} />}</Show>
        <WatchedButton watched={watched} />
        <SeasonFavoriteButton title={props.title} season={props.season} />
        <ActionsMenu
          target={{
            kind: "season",
            title: props.title,
            season: props.season,
          }}
          look="page"
        />
      </div>

      <div class={heroBody}>
        <OverviewAndDetails
          tagline={null}
          overview={props.season.overview}
          details={
            <TitleDetails
              genres={props.title.genres}
              studios={props.title.studios}
              credits={props.title.credits}
              crew={["creator"]}
              dates={aired()}
            />
          }
        />
      </div>
    </DetailHero>
  )
}

// Underlined on hover, like a link in running text.
export const headingLink =
  "focus-visible:ring-ring decoration-foreground/40 rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2"

/** The show's name over a season's or an episode's. */
export const heroParent =
  "text-foreground text-lg leading-7 font-semibold tracking-tight text-balance sm:text-2xl sm:leading-8"

/** The season's poster, blurred, where the show has no backdrop. */
function BlurredPoster(props: { poster: ImageSource | null }) {
  return (
    <Show when={props.poster}>
      {(poster) => (
        <div class="absolute inset-0 opacity-50">
          <Picture sources={[poster()]} eager class="scale-110 blur-2xl" />
        </div>
      )}
    </Show>
  )
}

/**
 * A season's episodes as a list, one row each, or skeletons while they
 * load. A still or a name opens the episode's page, and the button at the
 * end of a row plays it. When only some of the season is here, a card for
 * the rest ends the list.
 */
function SeasonEpisodes(props: {
  title: Title
  /** Its number, null for the files without one. */
  season: number | null
  items: MediaItem[] | undefined
  /** Why they didn't load. */
  error: string | null
}) {
  const gaps = useShowGaps(() => props.title)
  const partial = () =>
    gaps()?.partial.find((entry) => entry.number === props.season)
  const episodes = createMemo(() =>
    props.items ? groupEpisodes(props.items, props.title.next?.id) : undefined,
  )
  const missingEpisodes = createMemo(() =>
    props.season === null
      ? []
      : (gaps()?.missingEpisodes.filter((ep) => ep.season === props.season) ??
        []),
  )
  return (
    <div class="flex flex-col gap-6 sm:gap-8">
      <section aria-labelledby="episodes-heading">
        <h2
          id="episodes-heading"
          class="mb-3 text-xl font-semibold tracking-tight"
        >
          {tr("title.episodes")}
        </h2>
        <Switch>
          <Match when={props.error}>
            {(error) => (
              <p class="text-muted-foreground text-sm">
                {tr("title.episodes.error", { error: error() })}
              </p>
            )}
          </Match>
          <Match when={props.items === undefined}>
            <ul aria-hidden="true" class={episodeList}>
              <Repeat count={6}>
                {() => (
                  <li class="flex items-center gap-3 sm:gap-4">
                    <Skeleton class="aspect-video w-36 shrink-0 rounded-md sm:w-56" />
                    <div class="min-w-0 flex-1">
                      <Skeleton class="h-3.5 w-2/3" />
                      <Skeleton class="mt-2 h-3 w-1/3" />
                    </div>
                  </li>
                )}
              </Repeat>
            </ul>
          </Match>
          <Match when={episodes()}>
            {(groups) => (
              <ul class={episodeList}>
                <For each={groups()} keyed={(group) => group.key}>
                  {(group) => (
                    <li>
                      <EpisodeRow
                        item={group().primary}
                        versions={group().versions}
                      />
                    </li>
                  )}
                </For>
                <Show when={gaps()}>
                  {(found) => (
                    <Show when={partial()}>
                      {(season) => (
                        <li class="mt-1 xl:col-span-2">
                          <RestOfSeasonCard
                            row
                            title={props.title}
                            gaps={found()}
                            season={season()}
                          />
                        </li>
                      )}
                    </Show>
                  )}
                </Show>
              </ul>
            )}
          </Match>
        </Switch>
      </section>
      <UpcomingEpisodes toneKey={props.title.id} episodes={missingEpisodes()} />
    </div>
  )
}

// One column, two once there's room for both. A named column, since an
// implicit one is as wide as its longest line and runs off a phone.
const episodeList = "grid grid-cols-1 gap-3 xl:grid-cols-2 xl:gap-x-8"

/**
 * The show's other seasons by their posters, each opening the season's
 * page, then the seasons the server lacks.
 */
function MoreSeasons(props: { title: Title; current: Season }) {
  const gaps = useShowGaps(() => props.title)
  return (
    <SeasonsRail
      title={props.title}
      heading={tr("title.seasons.more")}
      seasons={props.title.seasons.filter(
        (season) => seasonKey(season) !== seasonKey(props.current),
      )}
      gaps={gaps()}
    />
  )
}
