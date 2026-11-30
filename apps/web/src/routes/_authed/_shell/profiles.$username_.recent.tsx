import { t } from "@matinee/contracts/schema"
import { keepPreviousData, useQuery } from "@tanstack/solid-query"
import { createFileRoute } from "@tanstack/solid-router"
import { ChevronLeft, ChevronRight, History, Lock } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { HistoryPortabilityActions } from "@/components/settings/watch-history-portability"
import {
  DeleteHistoryDialog,
  type EditableHistoryTarget,
  EditHistoryDateDialog,
} from "@/components/stats/history-dialogs"
import {
  historyEntryName,
  HistoryListSkeleton,
  HistoryRow,
} from "@/components/stats/history-row"
import { StatsEmpty, statsCard } from "@/components/stats/stat-blocks"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Switch as ToggleSwitch } from "@/kit/switch"
import { formatCount } from "@/lib/format"
import { can } from "@/lib/permissions"
import { profileDisplayName, profileOptions } from "@/lib/profile"
import { reloadOnEnter } from "@/lib/route-loading"
import { errorMessage, orpc } from "@/lib/rpc"

const PAGE_SIZE = 30

const HistorySearch = t.object({
  marked: t.boolean().optional().catch(undefined),
  page: t.number().int().min(1).optional().catch(undefined),
})

// Beside the profile's route rather than inside it, so it gets its own page.
export const Route = createFileRoute(
  "/_authed/_shell/profiles/$username_/recent",
)({
  validateSearch: HistorySearch,
  loaderDeps: ({ search }) => ({
    marked: search.marked,
    page: search.page,
  }),
  // Starts the list and the profile, for the name, while the page's code
  // loads, and on hover.
  shouldReload: reloadOnEnter,
  loader: ({ context: { queryClient }, params: { username }, deps }) => {
    void queryClient.prefetchQuery(profileOptions(username))
    const page = deps.page ?? 1
    void queryClient.prefetchQuery(
      historyOptions(username, page, deps.marked ?? true),
    )
  },
  component: WatchHistoryPage,
})

function historyOptions(
  username: string,
  page: number,
  includeMarked: boolean,
) {
  return orpc.profiles.history.queryOptions({
    input: {
      username,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      includeMarked,
    },
  })
}

/**
 * Full chronological watch history (every playback session, with date editing,
 * deletion, and export/import for the owner).
 */
function WatchHistoryPage() {
  const params = Route.useParams()
  const search = Route.useSearch()
  const context = Route.useRouteContext()
  const navigate = Route.useNavigate()

  const includeMarked = () => search().marked ?? true
  const page = () => search().page ?? 1

  const profile = useQuery(() => profileOptions(params().username))
  const name = () =>
    profile.isSuccess ? profileDisplayName(profile.data) : null
  const own = () => profile.isSuccess && profile.data.self
  const canExport = () => can(context().user, "watchState.read")
  const canEdit = () => can(context().user, "watchState.update")

  useDocumentTitle(() => {
    const shown = name()
    const heading = tr("profile.history.title")
    return shown ? `${heading} · ${shown}` : heading
  })

  const setIncludeMarked = (next: boolean) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        marked: next ? undefined : false,
        page: undefined,
      }),
      replace: true,
      resetScroll: false,
    })

  const setPage = (next: number) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        page: next <= 1 ? undefined : next,
      }),
      resetScroll: true,
    })

  return (
    <div class={[pageGutter, "sm:pt-8"]}>
      <div class="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <PageHeader title={tr("profile.history.title")} class="mb-0 md:mb-0" />
        <Show when={own() && (canExport() || canEdit())}>
          <HistoryPortabilityActions
            compact
            canExport={canExport()}
            canImport={canEdit()}
          />
        </Show>
      </div>

      <HistoryViewSection
        username={params().username}
        name={name()}
        canEdit={own() && canEdit()}
        page={page()}
        includeMarked={includeMarked()}
        onIncludeMarked={setIncludeMarked}
        onPage={setPage}
      />
    </div>
  )
}

function HistoryViewSection(props: {
  username: string
  name: string | null
  canEdit: boolean
  page: number
  includeMarked: boolean
  onIncludeMarked: (value: boolean) => void
  onPage: (page: number) => void
}) {
  const history = useQuery(() => ({
    ...historyOptions(props.username, props.page, props.includeMarked),
    placeholderData: keepPreviousData,
  }))
  const [editing, setEditing] = createSignal<EditableHistoryTarget | null>(null)
  const [deleting, setDeleting] = createSignal<{
    id: string
    label: string
  } | null>(null)

  const totalPages = () => {
    const total = history.data?.total ?? 0
    return Math.max(1, Math.ceil(total / PAGE_SIZE))
  }

  return (
    <Switch>
      <Match when={history.isPending}>
        <HistoryListSkeleton />
      </Match>
      <Match when={history.isError}>
        <div class="py-24 text-center">
          <h2 class="text-2xl font-semibold tracking-tight">
            {tr("profile.history.loadFailed")}
          </h2>
          <p class="text-muted-foreground mt-2 text-sm">
            {errorMessage(history.error)}
          </p>
        </div>
      </Match>
      <Match when={history.isSuccess && history.data === null}>
        <StatsEmpty
          icon={Lock}
          title={tr("profile.stoppedSharing", {
            name: props.name ?? props.username,
          })}
        />
      </Match>
      <Match when={history.isSuccess && history.data}>
        {(data) => (
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-muted-foreground text-sm">
                {tr("profile.history.count", {
                  count: data().total,
                  formatted: formatCount(data().total),
                })}
              </p>
              <label class="flex cursor-pointer items-center gap-2.5 text-sm">
                <ToggleSwitch
                  checked={props.includeMarked}
                  onCheckedChange={props.onIncludeMarked}
                />
                <span class="text-muted-foreground">
                  {tr("profile.history.includeMarked")}
                </span>
              </label>
            </div>

            <Show
              when={data().entries.length > 0}
              fallback={
                <StatsEmpty
                  icon={History}
                  title={tr("profile.history.empty")}
                />
              }
            >
              <ul class={[statsCard, "divide-y"]}>
                <For each={data().entries} keyed={(entry) => entry.id}>
                  {(entry) => (
                    <HistoryRow
                      entry={entry()}
                      canEdit={props.canEdit}
                      onEdit={() =>
                        setEditing({
                          id: entry().id,
                          startedAt: entry().startedAt,
                          precision: entry().precision,
                        })
                      }
                      onDelete={() =>
                        setDeleting({
                          id: entry().id,
                          label: historyEntryName(entry()),
                        })
                      }
                    />
                  )}
                </For>
              </ul>

              <Show when={totalPages() > 1}>
                <div class="flex items-center justify-between gap-4 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={props.page <= 1}
                    onClick={() => props.onPage(props.page - 1)}
                  >
                    <Icon icon={ChevronLeft} class="size-4" />
                    {tr("profile.history.previous")}
                  </Button>
                  <span class="text-muted-foreground text-sm">
                    {tr("profile.history.pageOf", {
                      page: formatCount(props.page),
                      total: formatCount(totalPages()),
                    })}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={props.page >= totalPages()}
                    onClick={() => props.onPage(props.page + 1)}
                  >
                    {tr("profile.history.next")}
                    <Icon icon={ChevronRight} class="size-4" />
                  </Button>
                </div>
              </Show>
            </Show>

            <EditHistoryDateDialog
              entry={editing()}
              onClose={() => setEditing(null)}
            />
            <DeleteHistoryDialog
              entryId={deleting()?.id ?? null}
              label={deleting()?.label}
              onClose={() => setDeleting(null)}
            />
          </div>
        )}
      </Match>
    </Switch>
  )
}
