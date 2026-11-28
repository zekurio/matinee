import type { Profile } from "@matinee/contracts"
import { useQuery } from "@tanstack/solid-query"
import { createFileRoute } from "@tanstack/solid-router"
import { Clock, Lock } from "lucide"
import { For, Match, Show, Switch } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { EpisodeCard } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { StatsEmpty } from "@/components/stats/stat-blocks"
import { tr } from "@/i18n"
import { Skeleton } from "@/kit/skeleton"
import { reloadOnEnter } from "@/lib/route-loading"
import { errorMessage, orpc } from "@/lib/rpc"

// Beside the profile's route rather than inside it, so it gets its own page.
export const Route = createFileRoute(
  "/_authed/_shell/profiles/$username_/recent",
)({
  // Starts the list and the profile, for the name, while the page's code
  // loads, and on hover.
  shouldReload: reloadOnEnter,
  loader: ({ context: { queryClient }, params: { username } }) => {
    void queryClient.prefetchQuery(profileOptions(username))
    void queryClient.prefetchQuery(recentOptions(username))
  },
  component: RecentPage,
})

function profileOptions(username: string) {
  return orpc.profiles.get.queryOptions({ input: { username } })
}

function recentOptions(username: string) {
  return orpc.profiles.recent.queryOptions({ input: { username } })
}

function displayName(profile: Profile): string {
  return profile.user.displayName ?? profile.user.username
}

/**
 * Everything the person watched last, the latest file of each title, newest
 * first: the whole list behind the profile's row, as the Flutter app has it.
 */
function RecentPage() {
  const params = Route.useParams()
  const profile = useQuery(() => profileOptions(params().username))
  const recent = useQuery(() => recentOptions(params().username))
  const name = () => (profile.isSuccess ? displayName(profile.data) : null)
  // Only the owner's own page exists without the profile: its statistics
  // are the server's to share.
  const own = () => profile.isSuccess && profile.data.self
  useDocumentTitle(() => {
    const shown = name()
    return shown ? `${tr("profile.recent")} · ${shown}` : tr("profile.recent")
  })

  return (
    <div class={[pageGutter, "sm:pt-8"]}>
      <PageHeader title={tr("profile.recent")} />
      <Switch>
        <Match when={recent.isPending}>
          <RecentSkeleton />
        </Match>
        <Match when={recent.isError}>
          <div class="py-24 text-center">
            <h2 class="text-2xl font-semibold tracking-tight">
              {own()
                ? tr("profile.recent.loadFailed")
                : tr("profile.recent.otherLoadFailed")}
            </h2>
            <p class="text-muted-foreground mt-2 text-sm">
              {errorMessage(recent.error)}
            </p>
          </div>
        </Match>
        <Match when={recent.isSuccess && recent.data === null}>
          {/* The server sends null only for someone who doesn't share. */}
          <StatsEmpty
            icon={Lock}
            title={tr("profile.stoppedSharing", {
              name: name() ?? params().username,
            })}
          />
        </Match>
        <Match when={recent.isSuccess && recent.data}>
          {(entries) => (
            <Show
              when={entries().length > 0}
              fallback={
                <StatsEmpty icon={Clock} title={tr("profile.recent.empty")} />
              }
            >
              <ul class={recentGrid}>
                <For each={entries()} keyed={(entry) => entry.item.id}>
                  {(entry) => (
                    <li>
                      <EpisodeCard item={entry().item} />
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Match>
      </Switch>
    </div>
  )
}

/** Two cards on phones, and as many wide ones as fit beside the rail. */
const recentGrid =
  "grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(19rem,1fr))]"

/** Two rows of wide cards on their way. */
function RecentSkeleton() {
  return (
    <ul class={recentGrid} aria-hidden="true">
      <For each={Array.from({ length: 8 })}>
        {() => (
          <li>
            <Skeleton class="aspect-video rounded-md" />
            <div class="mt-2 flex h-10 flex-col justify-center gap-2">
              <Skeleton class="h-3.5 w-3/4" />
              <Skeleton class="h-3 w-1/3" />
            </div>
          </li>
        )}
      </For>
    </ul>
  )
}
