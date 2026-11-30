import type { StatsRange } from "@matinee/contracts"
import { keepPreviousData, useQuery } from "@tanstack/solid-query"
import { ChevronLeft, ChevronRight } from "lucide"
import { createSignal, For, Match, Show, Switch } from "solid-js"

import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { formatCount } from "@/lib/format"
import { errorMessage, orpc } from "@/lib/rpc"
import { browserTimeZone } from "@/lib/stats"

import { HistoryListSkeleton, HistoryRow } from "./history-row"
import { SectionHeading, statsCard } from "./stat-blocks"

const TIME_ZONE = browserTimeZone()
const PAGE_SIZE = 20

/**
 * Server-wide chronological playback activity log across all users for the
 * selected date window, shown below the playback breakdown cards.
 */
export function PlaybackActivity(props: {
  range: StatsRange
  from?: string
  to?: string
}) {
  const rangeKey = () => `${props.range}:${props.from ?? ""}:${props.to ?? ""}`
  return (
    <Show when={rangeKey()} keyed>
      {(_key) => (
        <PlaybackActivityList
          range={props.range}
          from={props.from}
          to={props.to}
        />
      )}
    </Show>
  )
}

function PlaybackActivityList(props: {
  range: StatsRange
  from?: string
  to?: string
}) {
  const [page, setPage] = createSignal(1)
  const activity = useQuery(() => ({
    ...orpc.stats.activity.queryOptions({
      input: {
        range: props.range,
        from: props.from,
        to: props.to,
        timeZone: TIME_ZONE,
        limit: PAGE_SIZE,
        offset: (page() - 1) * PAGE_SIZE,
      },
    }),
    placeholderData: keepPreviousData,
  }))
  const totalPages = () =>
    Math.max(1, Math.ceil((activity.data?.total ?? 0) / PAGE_SIZE))

  return (
    <Switch>
      <Match when={activity.isPending}>
        <section aria-label={tr("stats.server.activity")}>
          <SectionHeading title={tr("stats.server.activity")} />
          <HistoryListSkeleton count={4} />
        </section>
      </Match>
      <Match when={activity.isError}>
        <p class="text-muted-foreground text-sm">
          {errorMessage(activity.error)}
        </p>
      </Match>
      <Match when={activity.isSuccess && activity.data.entries.length > 0}>
        <section aria-label={tr("stats.server.activity")}>
          <SectionHeading title={tr("stats.server.activity")}>
            <span class="text-muted-foreground text-sm">
              {tr("stats.plays", { count: activity.data?.total ?? 0 })}
            </span>
          </SectionHeading>
          <ul class={[statsCard, "divide-y"]}>
            <For
              each={activity.data?.entries ?? []}
              keyed={(entry) => entry.id}
            >
              {(entry) => <HistoryRow entry={entry()} user={entry().user} />}
            </For>
          </ul>
          <Show when={totalPages() > 1}>
            <div class="mt-4 flex items-center justify-between gap-4">
              <Button
                variant="outline"
                size="sm"
                disabled={page() <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                <Icon icon={ChevronLeft} class="size-4" />
                {tr("profile.history.previous")}
              </Button>
              <span class="text-muted-foreground text-sm">
                {tr("profile.history.pageOf", {
                  page: formatCount(page()),
                  total: formatCount(totalPages()),
                })}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page() >= totalPages()}
                onClick={() =>
                  setPage((current) => Math.min(totalPages(), current + 1))
                }
              >
                {tr("profile.history.next")}
                <Icon icon={ChevronRight} class="size-4" />
              </Button>
            </div>
          </Show>
        </section>
      </Match>
    </Switch>
  )
}
