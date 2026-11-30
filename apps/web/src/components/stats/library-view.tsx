import type { LibraryStats, QualityStat, StatsRange } from "@matinee/contracts"
import { keepPreviousData, useQuery } from "@tanstack/solid-query"
import { Link } from "@tanstack/solid-router"
import {
  Clock,
  Eye,
  Film,
  FolderPlus,
  HardDrive,
  TvMinimal,
  TvMinimalPlay,
} from "lucide"
import { Match, Show, Switch } from "solid-js"

import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import {
  formatBytes,
  formatCount,
  formatPercent,
  formatWatchTime,
} from "@/lib/format"
import { errorMessage, orpc } from "@/lib/rpc"
import { useOpenSettings } from "@/lib/settings"
import { browserTimeZone, customRangeLabel, hasCustomRange } from "@/lib/stats"

import { GrowthChart } from "./growth-chart"
import {
  RankedBars,
  StatFigures,
  StatsEmpty,
  StatsSection,
  statsAside,
  StatsGrid,
  statsOverview,
  statsWide,
} from "./stat-blocks"
import { WatchStatsSkeleton } from "./watch-stats"

const TIME_ZONE = browserTimeZone()

/**
 * A trait's files, as bars: its size at the end, how many files under its
 * name. The rows come in the server's order, under its names.
 */
function QualitySection(props: { title: string; rows: QualityStat[] }) {
  return (
    <Show when={props.rows.length > 0}>
      <StatsSection title={props.title}>
        <RankedBars
          rows={props.rows.map((row) => ({
            key: row.name,
            label: row.label ?? tr("stats.notRead"),
            value: row.files,
            detail: formatBytes(row.sizeBytes),
            note: tr("stats.files", { count: row.files }),
          }))}
        />
      </StatsSection>
    </Show>
  )
}

/** What the libraries hold, how they grew, and in what quality. */
export function LibraryView(props: {
  range: StatsRange
  from?: string
  to?: string
  admin: boolean
}) {
  const openSettings = useOpenSettings()
  const stats = useQuery(() => ({
    ...orpc.stats.library.queryOptions({
      input: {
        range: props.range,
        from: props.from,
        to: props.to,
        timeZone: TIME_ZONE,
      },
    }),
    placeholderData: keepPreviousData,
  }))
  return (
    <Switch
      fallback={
        <p class="text-muted-foreground text-sm">{errorMessage(stats.error)}</p>
      }
    >
      <Match when={stats.isPending}>
        <WatchStatsSkeleton />
      </Match>
      <Match when={stats.isSuccess && stats.data}>
        {(data) => (
          <Show
            when={data().totals.files > 0}
            fallback={
              <StatsEmpty
                icon={FolderPlus}
                title={tr("stats.library.empty")}
                description={
                  props.admin
                    ? tr("stats.library.emptyAdmin")
                    : tr("stats.library.emptyUser")
                }
                action={
                  props.admin ? (
                    <Button onClick={() => openSettings("libraries")}>
                      {tr("stats.library.add")}
                    </Button>
                  ) : undefined
                }
              />
            }
          >
            <LibrarySections stats={data()} from={props.from} to={props.to} />
          </Show>
        )}
      </Match>
    </Switch>
  )
}

/** The growth chart's heading; the range only applies to it. */
function addedTitle(range: StatsRange, from?: string, to?: string): string {
  if (hasCustomRange(from, to)) {
    return tr("stats.library.added.custom", {
      range: customRangeLabel(from, to),
    })
  }
  return tr(`stats.library.added.${range}`)
}

function LibrarySections(props: {
  stats: LibraryStats
  from?: string
  to?: string
}) {
  const totalTitles = () => props.stats.totals.movies + props.stats.totals.shows
  return (
    <div class="flex flex-col gap-4">
      {/* The growth chart beside the figures, as the activity view has
          its watch time beside its figures. Under a title as the chart
          is, the figures come out as tall as it, so no gap is left under
          them. */}
      <div class={statsOverview}>
        <StatsSection
          title={addedTitle(props.stats.range, props.from, props.to)}
          class={statsWide}
        >
          <GrowthChart
            buckets={props.stats.growth}
            unit={props.stats.unit}
            scale={props.stats.growthScale}
            arrived={props.stats.arrived}
            class="flex-1"
          />
        </StatsSection>
        <StatFigures
          title={tr("stats.library.totals")}
          class={statsAside}
          figures={[
            {
              label: tr("stats.library.movies"),
              value: formatCount(props.stats.totals.movies),
              icon: Film,
            },
            {
              label: tr("stats.library.shows"),
              value: formatCount(props.stats.totals.shows),
              icon: TvMinimal,
            },
            {
              label: tr("stats.library.episodes"),
              value: formatCount(props.stats.totals.episodes),
              icon: TvMinimalPlay,
            },
            {
              label: tr("stats.library.watched"),
              value: formatPercent(props.stats.watchedPercent / 100),
              detail: tr("stats.library.watchedOf", {
                watched: formatCount(props.stats.watchedTitles),
                total: formatCount(totalTitles()),
              }),
              icon: Eye,
            },
            {
              label: tr("stats.library.size"),
              value: formatBytes(props.stats.totals.sizeBytes),
              icon: HardDrive,
            },
            {
              label: tr("stats.library.runningTime"),
              value: formatWatchTime(props.stats.totals.durationSeconds),
              icon: Clock,
            },
          ]}
        />
      </div>
      <StatsGrid>
        <StatsSection title={tr("stats.library.libraries")}>
          <RankedBars
            rows={props.stats.libraries.map((library) => ({
              key: library.id,
              label: (
                <Link
                  to="/libraries/$libraryId"
                  params={{ libraryId: library.id }}
                  class="flex w-fit max-w-full items-center gap-1.5 underline-offset-2 hover:underline"
                >
                  <Icon
                    icon={library.kind === "movies" ? Film : TvMinimal}
                    class="text-muted-foreground size-3.5 shrink-0"
                  />
                  <span class="truncate">{library.name}</span>
                </Link>
              ),
              value: library.sizeBytes,
              detail: formatBytes(library.sizeBytes),
              note: tr(`stats.${library.kind}`, { count: library.titles }),
            }))}
          />
        </StatsSection>
        <QualitySection
          title={tr("stats.library.resolution")}
          rows={props.stats.resolutions}
        />
        <QualitySection
          title={tr("stats.library.dynamicRange")}
          rows={props.stats.dynamicRange}
        />
        <QualitySection
          title={tr("stats.library.videoCodecs")}
          rows={props.stats.videoCodecs}
        />
        <QualitySection
          title={tr("stats.library.audioCodecs")}
          rows={props.stats.audioCodecs}
        />
      </StatsGrid>
    </div>
  )
}
