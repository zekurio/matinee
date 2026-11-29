import { type Availability, CatalogRef } from "@matinee/contracts"
import {
  QueryObserver,
  type QueryObserverResult,
  useQueryClient,
} from "@tanstack/solid-query"
import { getRouteApi, Link, useNavigate } from "@tanstack/solid-router"
import { ExternalLink } from "lucide"
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  from,
  Show,
} from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { CastRail } from "@/components/credits"
import { PosterArt } from "@/components/media-item"
import { useDocumentTitle } from "@/components/page-header"
import { ItemTopBar } from "@/components/phone-nav"
import { Rail, RailItem } from "@/components/rail"
import {
  AdminAnswer,
  requestedTip,
  useWaitingRequest,
} from "@/components/requests/admin-answer"
import { Score } from "@/components/title/score"
import { releasedOn, TitleDetails } from "@/components/title/title-details"
import {
  DetailHero,
  heroActions,
  heroBody,
  OverviewAndDetails,
  titlePoster,
} from "@/components/title/title-header"
import { TitleSkeleton } from "@/components/title/title-page"
import { titleOptions } from "@/components/title/title-queries"
import { TrailerButton } from "@/components/title/trailer-button"
import { tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { formatRuntime } from "@/lib/format"
import { art, present } from "@/lib/media"
import { errorMessage } from "@/lib/rpc"

import { PosterBadge } from "./catalog-card"
import {
  type CatalogDetail,
  type CatalogSeasonEntry,
  detailsOptions,
  liveEntry,
  liveSeasons,
  refKey,
  sameRef,
  useLiveAvailability,
} from "./catalog-data"
import { CatalogSeasonCard } from "./catalog-season-card"
import { hasPosterButton, PosterActionButton } from "./poster-request"
import { RelatedRails, useRelated } from "./related-rails"
import { RequestDialog } from "./request-dialog"
import { useAsk } from "./use-ask"
import { asks, posterAction } from "./words"

declare module "@tanstack/solid-router" {
  interface HistoryState {
    /** The title page took over from its catalog page as the title arrived. */
    arrived?: boolean
  }
}

const route = getRouteApi("/_authed/_shell/catalog/$kind/$provider/$providerId")

/**
 * A title's details, read through its observer so a change of library
 * keeps the page up while the new answer loads. An accessor for the
 * latest result.
 */
function useDetails(
  ref: () => CatalogRef | null,
  library: () => string | undefined,
) {
  const queryClient = useQueryClient()
  return createMemo(() => {
    const options = detailsOptions(ref(), library())
    return from<QueryObserverResult<CatalogDetail>>((next) => {
      const observer = new QueryObserver(queryClient, options)
      const unsubscribe = observer.subscribe(next)
      next(observer.getCurrentResult())
      return unsubscribe
    })
  })
}

/**
 * A title the server doesn't have, on the same DetailHero layout as a
 * library title's page so it reads as the same page without Play: the
 * backdrop, the poster with its availability pill, the name and facts,
 * the ask where Play would be, and the overview beside the details table.
 * A show lists its seasons, each with its own state. When the title
 * arrives, the page hands over to the library title's page in place.
 */
export function CatalogTitlePage() {
  const params = route.useParams()
  const search = route.useSearch()
  const ref = createMemo(
    () => {
      const parsed = CatalogRef.safeParse(params())
      return parsed.success ? parsed.data : null
    },
    {
      equals: (before, after) =>
        before === after ||
        (before !== null && after !== null && sameRef(before, after)),
    },
  )
  const details = useDetails(ref, () => search().library)
  // Picking another library keeps the page up while its answer loads,
  // but another title's page never stands in for this one.
  const detail = createMemo<CatalogDetail | undefined>((previous) => {
    const current = details()?.data
    if (current) return current
    const asked = ref()
    return previous && asked && sameRef(previous.ref, asked)
      ? previous
      : undefined
  })
  useDocumentTitle(() => detail()?.name)
  // Keyed by the address, not the answer: another library's provider
  // answers with its own reference for the same title.
  const key = () => {
    const asked = ref()
    const shown = detail()
    if (!shown) return null
    return asked ? refKey(asked) : refKey(shown.ref)
  }
  return (
    <div class={[pageGutter, "relative sm:-mt-16"]}>
      <ItemTopBar />
      <Show
        when={key()}
        keyed
        fallback={
          <Show
            when={!(ref() && (details()?.isPending ?? true))}
            fallback={<TitleSkeleton />}
          >
            <CatalogLoadError
              message={
                details()?.error
                  ? errorMessage(details()?.error)
                  : tr("catalog.page.badLink")
              }
            />
          </Show>
        }
      >
        {(_key: string) => (
          <Show when={detail()}>
            {(shown) => (
              <CatalogDetailPage detail={shown()} library={search().library} />
            )}
          </Show>
        )}
      </Show>
    </div>
  )
}

function CatalogLoadError(props: { message: string }) {
  return (
    <div class="pt-40 pb-24 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">
        {tr("title.loadError")}
      </h1>
      <p class="text-muted-foreground mt-2 text-sm">{props.message}</p>
      <Link
        to="/"
        class={buttonVariants({ variant: "outline", className: "mt-6" })}
      >
        {tr("title.backHome")}
      </Link>
    </div>
  )
}

function CatalogDetailPage(props: {
  detail: CatalogDetail
  /** The library the viewer picked, which the page reads in. */
  library: string | undefined
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const destination = () =>
    props.detail.destinations.find((entry) => entry.selected)
  const related = useRelated(
    () => props.detail.ref,
    () => props.library,
  )
  // One stream for the page: the title, then the related titles too
  // once their rows have loaded.
  const stream = useLiveAvailability(() => [
    { ref: props.detail.ref, libraryId: destination()?.id },
    ...related.followed(),
  ])
  const live = createMemo(() => liveEntry(stream(), props.detail.ref))
  const availability = () => live()?.availability ?? props.detail.availability
  // Numbered seasons in order, then the specials, in the rail and the
  // chooser alike.
  const seasons = createMemo(() =>
    liveSeasons(props.detail.seasons, live()).toSorted(
      (a, b) => (a.number || Infinity) - (b.number || Infinity),
    ),
  )
  // For an admin, someone's request that waits for them: Add and Decline
  // lead the row, and who requested it is in the badge's tooltip.
  const waiting = useWaitingRequest(availability)
  const tip = () => {
    const answer = waiting()
    return answer ? requestedTip(answer.item) : null
  }

  // Once the title is in a library the viewer can see, this page becomes
  // that title's page. Its data loads first, so the page swaps without a
  // skeleton, and the scroll stays where it is.
  const arrived = createMemo(() => {
    const current = availability()
    return current.state === "here" ? current.libraryTitleId : null
  })
  createEffect(arrived, (titleId) => {
    if (!titleId) return
    let current = true
    void queryClient.prefetchQuery(titleOptions(titleId)).finally(() => {
      if (!current) return
      void navigate({
        to: "/titles/$titleId",
        params: { titleId },
        replace: true,
        resetScroll: false,
        state: { arrived: true },
      })
    })
    return () => {
      current = false
    }
  })

  const toneKey = () => refKey(props.detail.ref)
  // Matches TitleHeader's facts row: year, runtime or season count, and show status.
  const facts = () => {
    const numbered = seasons().filter((season) => season.number > 0)
    return [
      props.detail.year === null ? null : String(props.detail.year),
      props.detail.ref.kind === "movie"
        ? formatRuntime(props.detail.runtimeMinutes)
        : numbered.length > 0
          ? tr("title.seasonCount", { count: numbered.length })
          : null,
      props.detail.ref.kind === "show" && props.detail.status
        ? tr(`metadata.status.${props.detail.status}`)
        : null,
    ]
      .filter(Boolean)
      .join(" · ")
  }
  const backdrop = createMemo(() =>
    present(art(props.detail.backdrop, "large")),
  )
  const remoteLabel = () =>
    props.detail.remoteSourceName
      ? tr("requests.openRemote", { connection: props.detail.remoteSourceName })
      : null

  return (
    <div class="flex flex-col gap-6 sm:gap-8">
      <DetailHero
        labelledBy="title-name"
        toneKey={toneKey()}
        backdrop={backdrop()}
        artClass={titlePoster}
        art={
          <div class="relative">
            <PosterArt
              name={props.detail.name}
              toneKey={toneKey()}
              poster={art(props.detail.poster)}
            />
            <PosterBadge
              availability={availability()}
              size="lg"
              tip={tip()}
              class="absolute top-2.5 right-2.5 max-w-[calc(100%-1.25rem)]"
            />
          </div>
        }
      >
        <h1
          id="title-name"
          class="max-sm:text-30px text-2xl leading-[1.1] font-semibold tracking-tight text-balance max-sm:line-clamp-3 max-sm:leading-9 max-sm:font-bold sm:text-4xl lg:text-5xl"
        >
          {props.detail.name}
        </h1>
        <Show
          when={
            props.detail.originalName &&
            props.detail.originalName !== props.detail.name
          }
        >
          <p class="text-muted-foreground mt-1 text-sm max-sm:text-base">
            {props.detail.originalName}
          </p>
        </Show>
        <div class="text-foreground/80 mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
          <Show when={facts()}>
            <span>{facts()}</span>
          </Show>
          <Show when={props.detail.contentRating}>
            <span class="border-foreground/25 rounded border px-1.5 text-xs leading-5">
              {props.detail.contentRating}
            </span>
          </Show>
          <Score score={props.detail.rating} />
        </div>
        <Show when={props.detail.stale}>
          <p class="text-muted-foreground mt-2 text-sm">
            {tr("catalog.page.stale")}
          </p>
        </Show>
        {/* DetailHero hides the poster on phones, so show the state pill inline. */}
        <PosterBadge
          availability={availability()}
          tip={tip()}
          class="mt-3 sm:hidden"
        />
        <div class={[heroActions, "empty:hidden"]}>
          <Show
            when={waiting() && !waiting()?.answered && waiting()}
            fallback={
              <RequestControl
                detail={props.detail}
                availability={availability()}
                seasons={seasons()}
                libraryId={destination()?.id}
              />
            }
          >
            {(answer) => <AdminAnswer item={answer().item} look="page" />}
          </Show>
          <TrailerButton trailers={props.detail.trailers} />
          <Show when={props.detail.remoteUrl && remoteLabel()}>
            <a
              href={props.detail.remoteUrl ?? undefined}
              target="_blank"
              rel="noreferrer"
              title={remoteLabel() ?? undefined}
              class={buttonVariants({
                variant: "secondary",
                size: "lg",
                className:
                  "border-foreground/10 bg-foreground/15 hover:bg-foreground/25 max-sm:size-11 max-sm:rounded-full max-sm:px-0",
              })}
            >
              <Icon icon={ExternalLink} class="max-sm:size-5" />
              <span class="max-sm:sr-only">{remoteLabel()}</span>
            </a>
          </Show>
        </div>
        <div class={heroBody}>
          <OverviewAndDetails
            tagline={props.detail.tagline}
            overview={props.detail.overview}
            details={
              <TitleDetails
                genres={props.detail.genres}
                studios={props.detail.studios}
                credits={props.detail.credits}
                dates={releasedOn(props.detail.releaseDate)}
                linkFacets={false}
              />
            }
          />
        </div>
      </DetailHero>
      <Show when={props.detail.ref.kind === "show" && seasons().length > 0}>
        <Rail title={tr("title.seasons")}>
          <For each={seasons()} keyed={(season) => String(season.number)}>
            {(season) => (
              <RailItem artwork="poster">
                <CatalogSeasonCard
                  show={props.detail}
                  season={season()}
                  libraryId={destination()?.id}
                  first={asks(availability())}
                />
              </RailItem>
            )}
          </For>
        </Rail>
      </Show>
      <CastRail credits={props.detail.credits} />
      <RelatedRails related={related} live={stream()} />
    </div>
  )
}

/**
 * The title's one action, leading the row of buttons as Play leads a
 * library title's, with Trailer after it: "Request", "Cancel request",
 * or a dimmed Request with why in its tooltip. A show's request opens the
 * request dialog for its seasons. Nothing while there's nothing to do.
 */
function RequestControl(props: {
  detail: CatalogDetail
  availability: Availability
  seasons: CatalogSeasonEntry[]
  libraryId?: string
}) {
  const ask = useAsk()
  const [dialog, setDialog] = createSignal(false)
  const show = () => props.detail.ref.kind === "show"
  // A show asked for already, with regular seasons still to request, offers them.
  // Specials alone don't trigger a primary "+ Request more" button.
  const more = () =>
    show() &&
    posterAction(props.availability) === null &&
    props.seasons.some(
      (season) => season.number > 0 && asks(season.availability),
    )
  const request = () => {
    if (show()) setDialog(true)
    else
      ask.mutate({
        ref: props.detail.ref,
        name: props.detail.name,
        libraryId: props.libraryId,
      })
  }
  return (
    <Show when={more() || hasPosterButton(props.availability)}>
      <PosterActionButton
        availability={props.availability}
        action={more() ? "request" : undefined}
        label={more() ? tr("ask.more") : undefined}
        name={props.detail.name}
        busy={ask.isPending}
        look="page"
        onRequest={request}
      />
      <Show when={show()}>
        <RequestDialog
          open={dialog()}
          onOpenChange={setDialog}
          titleRef={props.detail.ref}
          name={props.detail.name}
          seasons={props.seasons}
          first={asks(props.availability)}
          libraryId={props.libraryId}
        />
      </Show>
    </Show>
  )
}
