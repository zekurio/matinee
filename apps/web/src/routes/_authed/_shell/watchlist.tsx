import { WATCHLIST_STATUSES, WatchlistStatus } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { cn } from "@matinee/ui/lib/utils"
import { useQuery } from "@tanstack/solid-query"
import { createFileRoute, useNavigate } from "@tanstack/solid-router"
import { Bookmark, Star } from "lucide"
import { For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { chipClass } from "@/components/chips"
import { posterGrid } from "@/components/library/library-states"
import { PosterCard } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { watchlistStatusLabel } from "@/components/title/watchlist-controls"
import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { errorMessage, orpc } from "@/lib/rpc"

const WatchlistSearch = t.object({
  status: WatchlistStatus.optional().catch(undefined),
})

export const Route = createFileRoute("/_authed/_shell/watchlist")({
  validateSearch: WatchlistSearch,
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: ({ context: { queryClient }, deps }) =>
    void queryClient.prefetchQuery(
      orpc.watchlist.list.queryOptions({
        input: deps.status ? { status: deps.status } : {},
      }),
    ),
  component: WatchlistPage,
})

function WatchlistPage() {
  const search = Route.useSearch()
  const navigate = useNavigate()

  useDocumentTitle(() => tr("watchlist.title"))

  const status = () => search().status
  const entries = useQuery(() =>
    orpc.watchlist.list.queryOptions({
      input: status() ? { status: status() } : {},
    }),
  )

  const selectStatus = (next: WatchlistStatus | undefined) => {
    void navigate({
      to: "/watchlist",
      search: next ? { status: next } : {},
      replace: true,
    })
  }

  return (
    <div class={cn(pageGutter, "flex flex-col pt-2 sm:pt-5")}>
      <PageHeader
        title={tr("watchlist.title")}
        description={
          entries.isSuccess
            ? tr("watchlist.count", { count: entries.data.length })
            : undefined
        }
      />

      <div class="mb-5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={status() === undefined ? "true" : "false"}
          class={chipClass(status() === undefined)}
          onClick={() => selectStatus(undefined)}
        >
          {tr("watchlist.all")}
        </button>
        <For each={WATCHLIST_STATUSES}>
          {(item) => (
            <button
              type="button"
              aria-pressed={status() === item ? "true" : "false"}
              class={chipClass(status() === item)}
              onClick={() => selectStatus(status() === item ? undefined : item)}
            >
              {watchlistStatusLabel(item)}
            </button>
          )}
        </For>
      </div>

      <Show
        when={!entries.isPending}
        fallback={
          <div class={posterGrid}>
            <For each={[1, 2, 3, 4, 5, 6]}>
              {() => (
                <div>
                  <Skeleton class="aspect-[2/3] rounded-md" />
                  <Skeleton class="mt-2 h-4 w-3/4" />
                  <Skeleton class="mt-1 h-3 w-1/2" />
                </div>
              )}
            </For>
          </div>
        }
      >
        <Show
          when={!entries.isError}
          fallback={
            <Empty class="py-16">
              <EmptyHeader>
                <EmptyTitle>{tr("watchlist.loadFailed")}</EmptyTitle>
                <EmptyDescription>
                  {errorMessage(entries.error)}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
        >
          <Show
            when={entries.isSuccess && entries.data.length > 0}
            fallback={
              <Empty class="border border-dashed py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Icon icon={Bookmark} />
                  </EmptyMedia>
                  <EmptyTitle>
                    {status()
                      ? tr("watchlist.emptyFiltered")
                      : tr("watchlist.empty")}
                  </EmptyTitle>
                  <EmptyDescription>
                    {tr("watchlist.emptyHint")}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            }
          >
            <div class={posterGrid}>
              <For
                each={entries.isSuccess ? entries.data : []}
                keyed={(entry) => entry.title.id}
              >
                {(entry) => {
                  const detail = () => {
                    const parts: string[] = []
                    const entryStatus = entry().status
                    if (entryStatus && !status()) {
                      parts.push(watchlistStatusLabel(entryStatus))
                    }
                    if (entry().title.year) {
                      parts.push(String(entry().title.year))
                    }
                    return parts.join(" · ") || undefined
                  }
                  return (
                    <div class="relative">
                      <PosterCard title={entry().title} detail={detail()} />
                      <Show when={entry().score !== null}>
                        <Badge
                          variant="secondary"
                          class="bg-background/85 pointer-events-none absolute top-2 left-2 gap-1 text-xs tabular-nums backdrop-blur-xs"
                        >
                          <Icon
                            icon={Star}
                            fill="currentColor"
                            class="text-primary size-3"
                          />
                          {tr("watchlist.yourRating", {
                            score: String(entry().score),
                          })}
                        </Badge>
                      </Show>
                    </div>
                  )
                }}
              </For>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  )
}
