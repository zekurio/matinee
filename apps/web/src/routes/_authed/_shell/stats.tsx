import { StatsDay, StatsRange } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { createFileRoute } from "@tanstack/solid-router"
import { Lock } from "lucide"
import { createMemo, createSignal, For, Match, Show, Switch } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { LeaderboardView } from "@/components/stats/leaderboard-view"
import { LibraryView } from "@/components/stats/library-view"
import { RangePicker } from "@/components/stats/range-picker"
import { ActivityView, PlaybackView } from "@/components/stats/server-views"
import { StatsEmpty } from "@/components/stats/stat-blocks"
import { tr } from "@/i18n"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { can } from "@/lib/permissions"

const STATS_VIEWS = ["activity", "playback", "library", "leaderboard"] as const
const StatsView = t.enum(STATS_VIEWS)
type StatsView = t.infer<typeof StatsView>

/** The views only admins see. */
const ADMIN_VIEWS = new Set<StatsView>(["activity", "playback"])

/** 30 days is the default period, so the URL leaves it out. */
const StatsSearch = t.object({
  view: StatsView.optional().catch(undefined),
  range: StatsRange.exclude(["30d"]).optional().catch(undefined),
  from: StatsDay.optional().catch(undefined),
  to: StatsDay.optional().catch(undefined),
})

export const Route = createFileRoute("/_authed/_shell/stats")({
  validateSearch: StatsSearch,
  component: StatsPage,
})

function StatsPage() {
  const context = Route.useRouteContext()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const mayAdmin = () => can(context().user, "serverStats.read")
  const mayStats = () => can(context().user, "stats.read")
  // Each view takes the permission its procedure names, as the app's
  // statistics screen does.
  const views = createMemo(() =>
    STATS_VIEWS.filter((view) =>
      ADMIN_VIEWS.has(view) ? mayAdmin() : mayStats(),
    ),
  )
  const range = (): StatsRange => search().range ?? "30d"
  const from = () => search().from
  const to = () => search().to
  const options = createMemo(() =>
    views().map((view) => ({ value: view, label: tr(`stats.view.${view}`) })),
  )
  // Admins start on what's happening; everyone else on the leaderboard.
  const view = (): StatsView => {
    const wanted = search().view
    if (wanted && views().includes(wanted)) {
      return wanted
    }
    return views().includes("activity")
      ? "activity"
      : (views().at(-1) ?? "leaderboard")
  }
  // The select shows a pick at once, before the navigation lands it in the
  // address, and follows the address on Back and Forward.
  const [picked, setPicked] = createSignal(() => view())
  const label = () =>
    options().find((option) => option.value === picked())?.label ?? ""

  useDocumentTitle(() => tr("stats.title"))

  const setRange = (next: StatsRange) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        range: next === "30d" ? undefined : next,
        from: undefined,
        to: undefined,
      }),
      replace: true,
      resetScroll: false,
    })

  const setCustomRange = (
    nextFrom: string | undefined,
    nextTo: string | undefined,
  ) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        from: nextFrom,
        to: nextTo,
      }),
      replace: true,
      resetScroll: false,
    })

  return (
    <div class={[pageGutter, "sm:pt-8"]}>
      {/* Phones keep the header as the page's bar, which stays put while
          the page scrolls, so it can't sit in a row of its own. */}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 max-sm:contents">
        <PageHeader title={tr("stats.title")} class="mb-0 md:mb-0" />
        <div class="flex flex-wrap items-center gap-x-4 gap-y-3 max-sm:mb-6">
          <Show when={options().length > 1}>
            <Select
              value={picked()}
              onValueChange={(next) => {
                if (!next) return
                setPicked(next)
                void navigate({
                  search: (prev) => ({ ...prev, view: next }),
                  resetScroll: false,
                })
              }}
            >
              <SelectTrigger
                aria-label={tr("stats.title")}
                class="min-w-44 shrink-0 justify-between gap-1"
              >
                <SelectValue>{label()}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <For each={options()} keyed={(option) => option.value}>
                  {(option) => (
                    <SelectItem value={option().value} label={option().label}>
                      {option().label}
                    </SelectItem>
                  )}
                </For>
              </SelectContent>
            </Select>
          </Show>
          <Show when={views().length > 0}>
            <RangePicker
              value={range()}
              onChange={setRange}
              from={from()}
              to={to()}
              onCustomRange={setCustomRange}
            />
          </Show>
        </div>
      </div>
      <Show
        when={views().length > 0}
        fallback={
          <StatsEmpty
            icon={Lock}
            title={tr("stats.notAllowed")}
            class="py-24"
          />
        }
      >
        <Switch>
          <Match when={view() === "activity"}>
            <ActivityView
              range={range()}
              from={from()}
              to={to()}
              onRange={setRange}
            />
          </Match>
          <Match when={view() === "playback"}>
            <PlaybackView
              range={range()}
              from={from()}
              to={to()}
              onRange={setRange}
            />
          </Match>
          <Match when={view() === "library"}>
            <LibraryView
              range={range()}
              from={from()}
              to={to()}
              admin={mayAdmin()}
            />
          </Match>
          <Match when={view() === "leaderboard"}>
            <LeaderboardView
              range={range()}
              from={from()}
              to={to()}
              onRange={setRange}
            />
          </Match>
        </Switch>
      </Show>
    </div>
  )
}
