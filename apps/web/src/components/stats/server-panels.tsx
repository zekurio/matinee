import {
  audioFormatName,
  type EncoderCount,
  type MethodStat,
  type NamedCount,
  type PlaybackMethod,
  type ServerStats,
  type TranscodingStats,
  videoCodecName,
} from "@matinee/contracts"
import { Link } from "@tanstack/solid-router"
import { AudioLines, Clock, Film, Sun } from "lucide"
import { For, Show } from "solid-js"

import { UserAvatar } from "@/components/user-avatar"
import { tr } from "@/i18n"
import { formatCount, formatSpan, formatWatchTime } from "@/lib/format"
import { methodName, qualityBreakdownName } from "@/lib/stats"

import {
  percent,
  RankedBars,
  type StatFigure,
  StatFigures,
  StatsSection,
} from "./stat-blocks"

const METHOD_TONES = new Map<PlaybackMethod, string>([
  ["direct", "bg-primary"],
  ["remux", "bg-primary/55"],
  ["transcode", "bg-primary/25"],
])

/** Each method's share of the watch time, as one bar and a legend. */
export function Methods(props: { methods: MethodStat[] }) {
  return (
    <StatsSection title={tr("stats.server.methods")}>
      <div
        aria-hidden="true"
        class="bg-foreground/[0.07] flex h-1.5 gap-0.5 overflow-hidden rounded-full"
      >
        <For
          each={props.methods.filter((entry) => entry.watchSeconds > 0)}
          keyed={(entry) => entry.method}
        >
          {(entry) => (
            <span
              style={{ width: `${entry().share * 100}%` }}
              class={METHOD_TONES.get(entry().method)}
            />
          )}
        </For>
      </div>
      <ul class="flex flex-col gap-2">
        <For each={props.methods} keyed={(entry) => entry.method}>
          {(entry) => (
            <li class="text-13px flex items-center gap-2.5 leading-5">
              <span
                aria-hidden="true"
                class={[
                  "size-2 shrink-0 rounded-[2px]",
                  METHOD_TONES.get(entry().method),
                ]}
              />
              <span class="min-w-0 flex-1 truncate">
                {methodName(entry().method)}
              </span>
              <span class="text-muted-foreground shrink-0">
                {`${formatWatchTime(entry().watchSeconds)} · `}
                <span class="text-foreground font-medium">
                  {percent(entry().share)}
                </span>
              </span>
            </li>
          )}
        </For>
      </ul>
    </StatsSection>
  )
}

/** Transcoded plays per name. */
function CodecSection<Row extends NamedCount>(props: {
  title: string
  rows: Row[]
  name: (row: Row) => string
}) {
  return (
    <Show when={props.rows.length > 0}>
      <StatsSection title={props.title}>
        <RankedBars
          rows={props.rows.map((row) => ({
            key: row.name,
            label: props.name(row),
            value: row.plays,
            detail: tr("stats.plays", { count: row.plays }),
          }))}
        />
      </StatsSection>
    </Show>
  )
}

/** The server's name for an encoder, saying when it runs on the CPU. */
function encoderLabel(encoder: EncoderCount): string {
  return encoder.cpu
    ? tr("stats.encoder.onCpu", { name: encoder.label })
    : encoder.label
}

/** Format total ffmpeg encode time without collapsing short runs to "0m". */
function formatEncodeTime(seconds: number): string {
  if (seconds <= 0) return formatWatchTime(0)
  return seconds < 60 ? formatSpan(seconds) : formatWatchTime(seconds)
}

/** Headline transcoding figures: video/GPU share, audio, tone mapping, time. */
function TranscodingSummary(props: { transcoding: TranscodingStats }) {
  const figures = (): StatFigure[] => {
    const t = props.transcoding
    const gpuShare =
      t.videoTranscodes > 0
        ? tr("stats.server.hardwareShare", {
            count: formatCount(t.hardwareEncodes),
            share: percent(t.hardwareEncodes / t.videoTranscodes),
          })
        : undefined
    return [
      {
        label: tr("stats.server.videoTranscodes"),
        value: formatCount(t.videoTranscodes),
        icon: Film,
        detail: gpuShare,
      },
      {
        label: tr("stats.server.audioConversions"),
        value: formatCount(t.audioConversions),
        icon: AudioLines,
      },
      {
        label: tr("stats.server.toneMapped"),
        value: formatCount(t.toneMapped),
        icon: Sun,
      },
      {
        label: tr("stats.server.encodeTime"),
        value: formatEncodeTime(t.encodeSeconds),
        icon: Clock,
      },
    ]
  }
  return (
    <StatFigures title={tr("stats.server.transcoding")} figures={figures()} />
  )
}

/** What transcoding needed: summary counts, encoders, and converted codecs. */
export function TranscodingSections(props: {
  stats: Pick<ServerStats, "transcoding">
}) {
  return (
    <>
      <TranscodingSummary transcoding={props.stats.transcoding} />
      <CodecSection
        title={tr("stats.server.encoders")}
        rows={props.stats.transcoding.encoders}
        name={encoderLabel}
      />
      <CodecSection
        title={tr("stats.server.videoFrom")}
        rows={props.stats.transcoding.videoCodecs}
        name={(row) => videoCodecName(row.name)}
      />
      <CodecSection
        title={tr("stats.server.audioFrom")}
        rows={props.stats.transcoding.audioCodecs}
        name={(row) => audioFormatName(row.name)}
      />
    </>
  )
}

export function Qualities(props: { qualities: NamedCount[] }) {
  return (
    <Show when={props.qualities.length > 0}>
      <StatsSection title={tr("stats.server.qualities")}>
        <RankedBars
          rows={props.qualities.map((entry) => ({
            key: entry.name,
            label: qualityBreakdownName(entry.name),
            value: entry.plays,
            detail: tr("stats.plays", { count: entry.plays }),
          }))}
        />
      </StatsSection>
    </Show>
  )
}

export function Viewers(props: { stats: ServerStats }) {
  return (
    <Show when={props.stats.users.length > 0}>
      <StatsSection title={tr("stats.server.viewers")}>
        <RankedBars
          rows={props.stats.users.map((entry) => ({
            key: entry.user.id,
            label: (
              <Link
                to="/profiles/$username"
                params={{ username: entry.user.username }}
                class="flex w-fit max-w-full items-center gap-2 underline-offset-2 hover:underline"
              >
                <UserAvatar
                  user={entry.user}
                  class="text-10px size-5 shrink-0"
                />
                <span class="truncate">
                  {entry.user.displayName ?? entry.user.username}
                </span>
              </Link>
            ),
            value: entry.watchSeconds,
            detail: formatWatchTime(entry.watchSeconds),
          }))}
        />
      </StatsSection>
    </Show>
  )
}

export function Clients(props: { stats: Pick<ServerStats, "clients"> }) {
  return (
    <Show when={props.stats.clients.length > 0}>
      <StatsSection title={tr("stats.server.clients")}>
        <RankedBars
          rows={props.stats.clients.map((client) => ({
            key: client.name,
            label: client.name,
            value: client.plays,
            detail: tr("stats.plays", { count: client.plays }),
          }))}
        />
      </StatsSection>
    </Show>
  )
}
