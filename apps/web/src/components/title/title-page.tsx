import type { CatalogRef, Title } from "@matinee/contracts"
import { Link } from "@tanstack/solid-router"
import { createEffect, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { useLiveAvailability } from "@/components/catalog/catalog-data"
import { RelatedRails, useRelated } from "@/components/catalog/related-rails"
import { CastRail } from "@/components/credits"
import { EpisodeRow } from "@/components/media-item"
import { ItemTopBar } from "@/components/phone-nav"
import { RailItem, sectionTitle } from "@/components/rail"
import { useTitleWatched } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import { Skeleton } from "@/kit/skeleton"
import { errorMessage } from "@/lib/rpc"

import { ShowEpisodes } from "./episodes"
import { ExtrasRail } from "./extras-rail"
import { RestOfSeasonCard } from "./rest-of-season"
import { onlySeason } from "./seasons"
import { SeasonsRail } from "./seasons-rail"
import { useShowGaps } from "./show-gaps"
import {
  TitleHeader,
  titleBackdrop,
  titleColumnTop,
  titlePoster,
  titleTop,
} from "./title-header"
import { useTitle } from "./title-queries"
import { UpcomingEpisodes } from "./upcoming-episodes"

export function TitlePage(props: { titleId: string }) {
  return (
    <div class={[pageGutter, "relative sm:-mt-16"]}>
      <ItemTopBar />
      <Show when={props.titleId} keyed>
        {(id) => <TitleDetail titleId={id} />}
      </Show>
    </div>
  )
}

function TitleDetail(props: { titleId: string }) {
  const title = useTitle(() => props.titleId)
  createEffect(
    () => title()?.data?.name,
    (name) => {
      if (!name) return
      document.title = `${name} · matinee`
      return () => {
        document.title = "matinee"
      }
    },
  )
  return (
    <Show
      when={title()?.data}
      fallback={
        <Show when={title()?.isLoadingError} fallback={<TitleSkeleton />}>
          <TitleLoadError message={errorMessage(title()?.error)} />
        </Show>
      }
    >
      {(current) => <TitleContent title={current()} />}
    </Show>
  )
}

function TitleContent(props: { title: Title }) {
  const watched = useTitleWatched(() => props.title)
  return (
    <div class="flex flex-col gap-6 sm:gap-8">
      <TitleHeader title={props.title} watched={watched} />
      <Show when={props.title.kind === "show"}>
        <ShowSections title={props.title} />
      </Show>
      <ExtrasRail title={props.title} />
      <CastRail credits={props.title.credits} />
      <Show when={relatedRef(props.title)} keyed>
        {(ref) => (
          <TitleRelated titleRef={ref} libraryId={props.title.libraryId} />
        )}
      </Show>
    </div>
  )
}

/**
 * The title as the catalog knows it, by the provider and id the server
 * matched it to, which `catalog.related` takes for a library title too.
 * Null for a title with no match.
 */
function relatedRef(title: Title): CatalogRef | null {
  return title.provider && title.providerId
    ? {
        kind: title.kind,
        provider: title.provider,
        providerId: title.providerId,
      }
    : null
}

/** The catalog's rows of titles related to this one, as its page has them. */
function TitleRelated(props: { titleRef: CatalogRef; libraryId: string }) {
  const related = useRelated(
    () => props.titleRef,
    () => props.libraryId,
  )
  const live = useLiveAvailability(related.followed)
  return <RelatedRails related={related} live={live()} />
}

/**
 * A show's episode up next, when it has more than one season; a show with
 * one lists that season's episodes here, starting there. Then its seasons,
 * each opening its own page, and the seasons the server lacks.
 */
function ShowSections(props: { title: Title }) {
  const gaps = useShowGaps(() => props.title)
  const only = () => onlySeason(props.title)
  return (
    <>
      <Show
        when={
          !only() &&
          props.title.next &&
          !props.title.next.progress?.completed &&
          props.title.next
        }
      >
        {(item) => (
          <section aria-labelledby="next-up-heading" class="max-w-4xl">
            <h2 id="next-up-heading" class={[sectionTitle, "mb-3"]}>
              {tr(
                item().progress ? "title.nextUp.continue" : "title.nextUp.next",
              )}
            </h2>
            <EpisodeRow item={item()} featured />
          </section>
        )}
      </Show>
      <Show when={only()}>
        {(season) => (
          <>
            <ShowEpisodes
              title={props.title}
              season={season()}
              rest={
                <Show when={gaps()}>
                  {(found) => (
                    <Show
                      when={found().partial.find(
                        (entry) => entry.number === season().number,
                      )}
                    >
                      {(partial) => (
                        <RailItem>
                          <RestOfSeasonCard
                            title={props.title}
                            gaps={found()}
                            season={partial()}
                          />
                        </RailItem>
                      )}
                    </Show>
                  )}
                </Show>
              }
            />
            <UpcomingEpisodes
              toneKey={props.title.id}
              episodes={
                season().number === null
                  ? []
                  : (gaps()?.missingEpisodes.filter(
                      (ep) => ep.season === season().number,
                    ) ?? [])
              }
            />
          </>
        )}
      </Show>
      {/* A show with one season has its card in the episodes' place. */}
      <SeasonsRail
        title={props.title}
        heading={tr("title.seasons")}
        seasons={only() ? [] : props.title.seasons}
        gaps={gaps()}
      />
    </>
  )
}

export function TitleSkeleton() {
  return (
    <div role="status" aria-label={tr("ui.loading")}>
      <Skeleton
        class={[
          "absolute inset-x-0 top-0 rounded-none [mask-image:linear-gradient(black,transparent)]",
          titleBackdrop,
        ].join(" ")}
      />
      <div class={["relative flex gap-6 lg:gap-10", titleTop]}>
        <Skeleton class={[titlePoster, "aspect-[2/3]"].join(" ")} />
        <div class={["w-full max-w-xl", titleColumnTop].join(" ")}>
          <Skeleton class="h-8 w-2/3 sm:h-12" />
          <Skeleton class="mt-3 h-5 w-1/3" />
          <div class="mt-5 flex items-center gap-2">
            <Skeleton class="h-11 flex-1 sm:h-10 sm:w-40 sm:flex-none" />
            <Skeleton class="size-11 rounded-full sm:size-10" />
            <Skeleton class="size-11 rounded-full sm:size-10" />
          </div>
          <Skeleton class="mt-6 h-[4.5rem] w-full" />
          <Skeleton class="mt-5 h-5 w-2/3" />
          <Skeleton class="mt-2 h-5 w-1/2" />
        </div>
      </div>
    </div>
  )
}

function TitleLoadError(props: { message: string }) {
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
