import type { Library } from "@matinee/contracts"
import { getRouteApi } from "@tanstack/solid-router"
import { CircleAlert } from "lucide"
import { type Accessor, Errored, Loading, Show } from "solid-js"

import { chipClass } from "@/components/chips"
import type { TitleListSearch } from "@/components/library/title-filter-params"
import { tr } from "@/i18n"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { Spinner } from "@/kit/spinner"
import { can } from "@/lib/permissions"
import { errorMessage } from "@/lib/rpc"

import { PosterGridSkeleton, useLibrary } from "./library-states"
import { browseLayout, TitleGrid } from "./title-grid"
import { libraryTitlesOptions, useTitleFilters } from "./title-queries"

const authed = getRouteApi("/_authed")
const libraryRoute = getRouteApi("/_authed/_shell/libraries/$libraryId")

export function LibraryPage() {
  const params = libraryRoute.useParams()
  return (
    <Show when={params().libraryId} keyed>
      {(id) => <LibraryById id={id} />}
    </Show>
  )
}

function LibraryById(props: { id: string }) {
  const library = useLibrary(() => props.id)
  return (
    <Errored fallback={libraryError}>
      <Loading
        fallback={
          <div class={browseLayout}>
            <Skeleton class="mb-4 h-12 w-48 sm:mb-16" />
            <PosterGridSkeleton />
          </div>
        }
      >
        <Show when={library.data}>
          {(value) => <LibraryTitles library={value()} />}
        </Show>
      </Loading>
    </Errored>
  )
}

function LibraryTitles(props: { library: Library }) {
  const context = authed.useRouteContext()
  const search = libraryRoute.useSearch()
  const navigate = libraryRoute.useNavigate()
  const update = (patch: Partial<TitleListSearch>) =>
    void navigate({
      search: (previous) => ({ ...previous, ...patch }),
      replace: true,
      resetScroll: false,
    })
  const list = useTitleFilters(search, update, () => ({
    libraryId: props.library.id,
  }))
  const busy = () => props.library.scanning || props.library.refreshing
  const mayManage = () => can(context().user, "title.update")
  const unmatchedCount = () =>
    list.options()?.unmatchedCount ?? props.library.unmatchedCount
  const showUnmatchedPill = () =>
    !busy() &&
    mayManage() &&
    props.library.metadataProvider !== null &&
    (unmatchedCount() > 0 || list.filters().unmatched)
  return (
    <TitleGrid
      name={props.library.name}
      kind={props.library.kind === "movies" ? "movie" : "show"}
      scanning={props.library.scanning}
      request={libraryTitlesOptions(props.library.id, {
        filters: list.filters(),
        order: list.order(),
      })}
      poll={busy() ? 3000 : false}
      list={list}
      back
      description={
        busy() ? (
          <span class="inline-flex items-center gap-1.5">
            <Spinner class="size-3.5" />
            {props.library.scanning
              ? tr("library.scanning")
              : tr("library.fetchingMetadata")}
          </span>
        ) : showUnmatchedPill() ? (
          <button
            type="button"
            aria-pressed={list.filters().unmatched ? "true" : "false"}
            class={chipClass(list.filters().unmatched, "h-7 gap-1.5 text-xs")}
            onClick={() =>
              list.change({ unmatched: !list.filters().unmatched })
            }
          >
            <Icon icon={CircleAlert} class="size-3.5" />
            {tr("libraries.unmatched", { count: unmatchedCount() })}
          </button>
        ) : undefined
      }
    />
  )
}

function libraryError(cause: Accessor<Parameters<typeof errorMessage>[0]>) {
  return (
    <div class="py-24 text-center">
      <h1 class="text-2xl font-semibold tracking-tight">
        {tr("library.loadFailed")}
      </h1>
      <p class="text-muted-foreground mt-2 text-sm">{errorMessage(cause())}</p>
    </div>
  )
}
