import type { WatchHistoryEntry } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { cn } from "@matinee/ui/lib/utils"
import { keepPreviousData, useQuery } from "@tanstack/solid-query"
import { createFileRoute, Link } from "@tanstack/solid-router"
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  History,
  Lock,
  Pencil,
  Trash2,
} from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { chipClass } from "@/components/chips"
import { EpisodeCard, ItemLink, textLink, Thumb } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { Picture, tone } from "@/components/picture"
import { HistoryPortabilityActions } from "@/components/settings/watch-history-portability"
import {
  DeleteHistoryDialog,
  type EditableHistoryTarget,
  EditHistoryDateDialog,
} from "@/components/stats/history-dialogs"
import { StatsEmpty, statsCard } from "@/components/stats/stat-blocks"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { Switch as ToggleSwitch } from "@/kit/switch"
import {
  formatCount,
  formatDate,
  formatDateTime,
  formatSpan,
  formatWatchTime,
} from "@/lib/format"
import {
  art,
  episodeCode,
  itemLabel,
  landscapeSources,
  present,
} from "@/lib/media"
import { can } from "@/lib/permissions"
import { profileDisplayName, profileOptions } from "@/lib/profile"
import { reloadOnEnter } from "@/lib/route-loading"
import { errorMessage, orpc } from "@/lib/rpc"
import { methodName, qualityName } from "@/lib/stats"

const RECENT_VIEWS = ["recent", "history"] as const
const RecentView = t.enum(RECENT_VIEWS)
type RecentView = t.infer<typeof RecentView>

const PAGE_SIZE = 30

const RecentSearch = t.object({
  view: RecentView.exclude(["recent"]).optional().catch(undefined),
  marked: t.boolean().optional().catch(undefined),
  page: t.number().int().min(1).optional().catch(undefined),
})

// Beside the profile's route rather than inside it, so it gets its own page.
export const Route = createFileRoute(
  "/_authed/_shell/profiles/$username_/recent",
)({
  validateSearch: RecentSearch,
  loaderDeps: ({ search }) => ({
    view: search.view,
    marked: search.marked,
    page: search.page,
  }),
  // Starts the list and the profile, for the name, while the page's code
  // loads, and on hover.
  shouldReload: reloadOnEnter,
  loader: ({ context: { queryClient }, params: { username }, deps }) => {
    void queryClient.prefetchQuery(profileOptions(username))
    if (deps.view === "history") {
      const page = deps.page ?? 1
      void queryClient.prefetchQuery(
        historyOptions(username, page, deps.marked ?? true),
      )
    } else {
      void queryClient.prefetchQuery(recentOptions(username))
    }
  },
  component: RecentPage,
})

function recentOptions(username: string) {
  return orpc.profiles.recent.queryOptions({ input: { username } })
}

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

function formatEntryDate(entry: WatchHistoryEntry): string {
  if (entry.precision === "none") return tr("profile.history.unknownDate")
  const at = entry.endedAt ?? entry.startedAt
  return entry.precision === "day" ? formatDate(at) : formatDateTime(at)
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return formatWatchTime(0)
  return seconds < 60 ? formatSpan(seconds) : formatWatchTime(seconds)
}

function entryDisplayName(entry: WatchHistoryEntry): string {
  if (entry.item) {
    const label = itemLabel(entry.item)
    const code = episodeCode(entry.item)
    return code ? `${label.showName} · ${code} · ${label.title}` : label.title
  }
  return entry.title?.name ?? tr("profile.history.deletedItem")
}

/**
 * Recently watched (latest file per title) and full chronological watch
 * history (every playback session, with edit & delete for the owner).
 */
function RecentPage() {
  const params = Route.useParams()
  const search = Route.useSearch()
  const context = Route.useRouteContext()
  const navigate = Route.useNavigate()

  const view = (): RecentView => search().view ?? "recent"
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
    const heading =
      view() === "history" ? tr("profile.history.title") : tr("profile.recent")
    return shown ? `${heading} · ${shown}` : heading
  })

  const setView = (next: RecentView) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        view: next === "recent" ? undefined : next,
        page: undefined,
      }),
      replace: true,
      resetScroll: false,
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
        <PageHeader
          title={
            view() === "history"
              ? tr("profile.history.title")
              : tr("profile.recent")
          }
          class="mb-0 md:mb-0"
        />
        <div class="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label={tr("profile.history.viewLabel")}
            class="flex items-center gap-1.5"
          >
            <button
              type="button"
              aria-pressed={view() === "recent" ? "true" : "false"}
              onClick={() => setView("recent")}
              class={chipClass(view() === "recent")}
            >
              {tr("profile.recent")}
            </button>
            <button
              type="button"
              aria-pressed={view() === "history" ? "true" : "false"}
              onClick={() => setView("history")}
              class={chipClass(view() === "history")}
            >
              {tr("profile.history.title")}
            </button>
          </div>
          <Show when={own() && (canExport() || canEdit())}>
            <HistoryPortabilityActions
              compact
              canExport={canExport()}
              canImport={canEdit()}
            />
          </Show>
        </div>
      </div>

      <Switch>
        <Match when={view() === "recent"}>
          <RecentViewSection
            username={params().username}
            name={name()}
            own={own()}
          />
        </Match>
        <Match when={view() === "history"}>
          <HistoryViewSection
            username={params().username}
            name={name()}
            own={own()}
            canEdit={own() && canEdit()}
            page={page()}
            includeMarked={includeMarked()}
            onIncludeMarked={setIncludeMarked}
            onPage={setPage}
          />
        </Match>
      </Switch>
    </div>
  )
}

function RecentViewSection(props: {
  username: string
  name: string | null
  own: boolean
}) {
  const recent = useQuery(() => recentOptions(props.username))
  return (
    <Switch>
      <Match when={recent.isPending}>
        <RecentSkeleton />
      </Match>
      <Match when={recent.isError}>
        <div class="py-24 text-center">
          <h2 class="text-2xl font-semibold tracking-tight">
            {props.own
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
            name: props.name ?? props.username,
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
  )
}

function HistoryViewSection(props: {
  username: string
  name: string | null
  own: boolean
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
        <HistorySkeleton />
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
                          label: entryDisplayName(entry()),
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

function HistoryRow(props: {
  entry: WatchHistoryEntry
  canEdit: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const item = () => props.entry.item
  const title = () => props.entry.title
  const label = () => {
    const current = item()
    return current ? itemLabel(current) : null
  }
  const code = () => {
    const current = item()
    return current ? episodeCode(current) : null
  }
  return (
    <li class="flex items-center gap-3 px-4 py-3 sm:gap-4">
      <div class="w-24 shrink-0 sm:w-32">
        <Show
          when={item()}
          fallback={
            <div
              class={[
                "relative grid aspect-video place-items-center overflow-hidden rounded-md border",
                tone(title()?.id ?? props.entry.id),
              ]}
            >
              <Picture
                sources={present(
                  art(title()?.images.backdrop),
                  art(title()?.images.poster),
                )}
                fallback={
                  <Icon icon={Film} class="text-muted-foreground/40 size-5" />
                }
              />
            </div>
          }
        >
          {(media) => (
            <ItemLink item={media()} hidden class="block rounded-md">
              <Thumb
                sources={landscapeSources(media())}
                toneKey={label()?.showKey ?? media().id}
                hover={false}
                class="w-full"
              />
            </ItemLink>
          )}
        </Show>
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Show
            when={item()}
            fallback={
              <Show
                when={title()}
                fallback={
                  <span class="text-muted-foreground truncate text-sm font-medium">
                    {tr("profile.history.deletedItem")}
                  </span>
                }
              >
                {(found) => (
                  <Link
                    to="/titles/$titleId"
                    params={{ titleId: found().id }}
                    class={[textLink, "truncate text-sm font-medium"]}
                  >
                    {found().name}
                  </Link>
                )}
              </Show>
            }
          >
            {(media) => (
              <Show
                when={code()}
                fallback={
                  <ItemLink
                    item={media()}
                    label={label()?.title}
                    class={cn(textLink, "truncate text-sm font-medium")}
                  >
                    {label()?.title}
                  </ItemLink>
                }
              >
                {(epCode) => (
                  <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm">
                    <Show
                      when={media().title}
                      fallback={
                        <span class="truncate font-medium">
                          {label()?.showName}
                        </span>
                      }
                    >
                      {(show) => (
                        <Link
                          to="/titles/$titleId"
                          params={{ titleId: show().id }}
                          class={cn(textLink, "truncate font-medium")}
                        >
                          {label()?.showName}
                        </Link>
                      )}
                    </Show>
                    <span class="text-muted-foreground">·</span>
                    <ItemLink
                      item={media()}
                      label={label()?.title}
                      class={cn(textLink, "text-muted-foreground truncate")}
                    >
                      {tr("media.codeTitle", {
                        code: epCode(),
                        title: label()?.title ?? "",
                      })}
                    </ItemLink>
                  </span>
                )}
              </Show>
            )}
          </Show>
        </div>

        <div class="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span class="inline-flex items-center gap-1">
            <Icon icon={CalendarDays} class="size-3.5 shrink-0" />
            {formatEntryDate(props.entry)}
          </span>
          <span>{`· ${formatDuration(props.entry.watchedSeconds)}`}</span>
          <Show when={props.entry.client}>
            {(clientName) => <span>{`· ${clientName()}`}</span>}
          </Show>
          <Show when={!props.entry.marked}>
            <span>{`· ${methodName(props.entry.method)}`}</span>
          </Show>
          <Show when={props.entry.quality}>
            {(quality) => <span>{`· ${qualityName(quality())}`}</span>}
          </Show>
          <Show when={props.entry.completed}>
            <span class="bg-primary/15 text-primary inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium">
              <Icon icon={Check} class="size-3" />
              {tr("profile.history.completed")}
            </span>
          </Show>
          <Show when={props.entry.marked}>
            <span class="bg-foreground/[0.08] text-muted-foreground rounded px-1.5 py-0.5">
              {tr("profile.history.marked")}
            </span>
          </Show>
        </div>
      </div>

      <Show when={props.canEdit}>
        <div class="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("profile.history.editDate")}
            title={tr("profile.history.editDate")}
            onClick={props.onEdit}
          >
            <Icon icon={Pencil} class="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("profile.history.delete")}
            title={tr("profile.history.delete")}
            onClick={props.onDelete}
          >
            <Icon icon={Trash2} class="size-4" />
          </Button>
        </div>
      </Show>
    </li>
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

function HistorySkeleton() {
  return (
    <ul class={[statsCard, "divide-y"]} aria-hidden="true">
      <For each={Array.from({ length: 8 })}>
        {() => (
          <li class="flex items-center gap-4 px-4 py-3">
            <Skeleton class="aspect-video w-24 shrink-0 rounded-md sm:w-32" />
            <div class="flex flex-1 flex-col gap-2">
              <Skeleton class="h-4 w-1/2" />
              <Skeleton class="h-3 w-1/3" />
            </div>
          </li>
        )}
      </For>
    </ul>
  )
}
