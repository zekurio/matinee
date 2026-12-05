import {
  LOG_ENTRY_LEVELS,
  type LogEntryLevel,
  type StorageLocation,
} from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { keepPreviousData, useQuery } from "@tanstack/solid-query"
import { HardDrive, RefreshCw, Search, Terminal } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { Skeleton } from "@/kit/skeleton"
import { Switch } from "@/kit/switch"
import { createDebounced } from "@/lib/debounce"
import { formatBytes, formatPercent } from "@/lib/format"
import { errorMessage, orpc } from "@/lib/rpc"

import {
  RowIcon,
  SettingRows,
  SettingsSections,
  SettingsSubsection,
} from "./settings-panel"

type LevelFilter = "all" | LogEntryLevel
const LEVEL_FILTERS: readonly LevelFilter[] = ["all", ...LOG_ENTRY_LEVELS]

const LEVEL_STYLES = new Map<LogEntryLevel, string>([
  ["debug", "bg-muted text-muted-foreground"],
  ["info", "bg-sky-500/15 text-sky-400"],
  ["warn", "bg-amber-500/15 text-amber-400"],
  ["error", "bg-destructive/15 text-destructive"],
])

/** Storage overview and live ring-buffer logs under Settings → System. */
export function SystemPanel() {
  return (
    <SettingsSections>
      <StorageSection />
      <LogsSection />
    </SettingsSections>
  )
}

function StorageSection() {
  const storage = useQuery(() => orpc.admin.ops.storage.queryOptions())

  return (
    <SettingsSubsection
      id="storage"
      title={tr("system.storage.title")}
      action={
        <Button
          type="button"
          variant="outline"
          disabled={storage.isFetching}
          onClick={() => void storage.refetch()}
        >
          <Icon
            icon={RefreshCw}
            class={cn(storage.isFetching && "animate-spin")}
          />
          {tr("system.storage.refresh")}
        </Button>
      }
    >
      <Show
        when={storage.isSuccess ? storage.data : undefined}
        fallback={
          <Show
            when={storage.isError}
            fallback={<Skeleton class="h-44 rounded-xl" />}
          >
            <p class="text-muted-foreground text-sm">
              {tr("system.storage.loadFailed", {
                error: errorMessage(storage.error),
              })}
            </p>
          </Show>
        }
      >
        {(data) => (
          <SettingRows>
            <For each={data().locations} keyed={(location) => location.id}>
              {(location) => <StorageRow location={location()} />}
            </For>
          </SettingRows>
        )}
      </Show>
    </SettingsSubsection>
  )
}

function StorageRow(props: { location: StorageLocation }) {
  const ratio = () => {
    const { totalBytes, usedBytes } = props.location
    if (!totalBytes || usedBytes === null || totalBytes <= 0) return 0
    return Math.min(1, Math.max(0, usedBytes / totalBytes))
  }
  const barTone = () => {
    const share = ratio()
    if (share >= 0.9) return "bg-destructive"
    if (share >= 0.8) return "bg-amber-400"
    return "bg-primary"
  }

  return (
    <div class="flex flex-col gap-2.5 px-4 py-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex min-w-0 items-center gap-3">
          <RowIcon>
            <Icon icon={HardDrive} />
          </RowIcon>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <p class="truncate text-sm font-medium">{props.location.label}</p>
              <Badge variant="secondary">
                {tr(`system.storage.kind.${props.location.kind}`)}
              </Badge>
            </div>
            <p class="text-muted-foreground text-13px truncate font-mono">
              {props.location.path}
            </p>
          </div>
        </div>
        <Show
          when={
            props.location.available &&
            props.location.totalBytes !== null &&
            props.location.usedBytes !== null &&
            props.location.freeBytes !== null
          }
          fallback={
            <Badge variant="destructive">
              {tr("system.storage.unavailable")}
            </Badge>
          }
        >
          <span class="text-muted-foreground text-xs font-medium">
            {formatPercent(ratio())}
          </span>
        </Show>
      </div>
      <Show
        when={
          props.location.available &&
          props.location.totalBytes !== null &&
          props.location.usedBytes !== null &&
          props.location.freeBytes !== null
        }
      >
        <div class="flex flex-col gap-1.5">
          <div class="bg-foreground/10 h-1.5 w-full overflow-hidden rounded-full">
            <div
              class={cn(
                "h-full w-full origin-left rounded-full transition-transform motion-reduce:transition-none",
                barTone(),
              )}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, ratio()))})`,
              }}
            />
          </div>
          <p class="text-muted-foreground text-xs">
            {tr("system.storage.usage", {
              used: formatBytes(props.location.usedBytes ?? 0),
              total: formatBytes(props.location.totalBytes ?? 0),
              free: formatBytes(props.location.freeBytes ?? 0),
            })}
          </p>
        </div>
      </Show>
    </div>
  )
}

function LogsSection() {
  const [level, setLevel] = createSignal<LevelFilter>("all")
  const [query, setQuery] = createSignal("")
  const debouncedQuery = createDebounced(query)
  const [autoRefresh, setAutoRefresh] = createSignal(true)

  const logs = useQuery(() => {
    const selectedLevel = level()
    const needle = debouncedQuery()
    return {
      ...orpc.admin.ops.logs.queryOptions({
        input: {
          ...(selectedLevel !== "all" && { level: selectedLevel }),
          ...(needle && { query: needle }),
          limit: 200,
        },
      }),
      refetchInterval: autoRefresh() ? 5000 : false,
      placeholderData: keepPreviousData,
    }
  })

  const levelItems = () =>
    LEVEL_FILTERS.map((entry) => ({
      value: entry,
      label: tr(`system.logs.level.${entry}`),
    }))

  return (
    <SettingsSubsection
      id="logs"
      title={tr("system.logs.title")}
      action={
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <Switch checked={autoRefresh()} onCheckedChange={setAutoRefresh} />
            <span class="text-muted-foreground text-xs">
              {tr("system.logs.autoRefresh")}
            </span>
          </label>
          <Button
            type="button"
            variant="outline"
            disabled={logs.isFetching}
            onClick={() => void logs.refetch()}
          >
            <Icon
              icon={RefreshCw}
              class={cn(logs.isFetching && "animate-spin")}
            />
            {tr("system.logs.refresh")}
          </Button>
        </div>
      }
    >
      <div class="flex flex-col gap-3">
        <div class="flex flex-col gap-2 sm:flex-row">
          <div class="relative flex-1">
            <Icon
              icon={Search}
              class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
            />
            <Input
              value={query()}
              placeholder={tr("system.logs.searchPlaceholder")}
              class="pl-9"
              onValueChange={setQuery}
            />
          </div>
          <div class="sm:w-40">
            <Select<LevelFilter>
              items={levelItems()}
              value={level()}
              onValueChange={(next) => {
                if (next !== null) setLevel(next)
              }}
            >
              <SelectTrigger class="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <For each={LEVEL_FILTERS}>
                  {(entry) => (
                    <SelectItem<LevelFilter> value={entry}>
                      {tr(`system.logs.level.${entry}`)}
                    </SelectItem>
                  )}
                </For>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Show
          when={logs.isSuccess ? logs.data : undefined}
          fallback={
            <Show
              when={logs.isError}
              fallback={<Skeleton class="h-64 rounded-xl" />}
            >
              <p class="text-muted-foreground text-sm">
                {tr("system.logs.loadFailed", {
                  error: errorMessage(logs.error),
                })}
              </p>
            </Show>
          }
        >
          {(data) => (
            <div class="bg-foreground/[0.02] flex flex-col overflow-hidden rounded-xl border">
              <div class="border-b px-3 py-2">
                <span class="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <Icon icon={Terminal} class="size-3.5" />
                  {tr("system.logs.buffered", {
                    count: data().totalBuffered,
                  })}
                </span>
              </div>
              <Show
                when={data().entries.length > 0}
                fallback={
                  <p class="text-muted-foreground px-4 py-8 text-center text-sm">
                    {tr("system.logs.empty")}
                  </p>
                }
              >
                <div class="max-h-96 divide-y overflow-y-auto font-mono text-xs">
                  <For each={data().entries} keyed={(entry) => entry.id}>
                    {(entry) => (
                      <div class="flex flex-col gap-1 px-3 py-2">
                        <div class="flex flex-wrap items-baseline gap-2">
                          <span class="text-muted-foreground shrink-0">
                            {entry().ts.replace("T", " ").replace("Z", "")}
                          </span>
                          <span
                            class={cn(
                              "shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold uppercase",
                              LEVEL_STYLES.get(entry().level),
                            )}
                          >
                            {entry().level}
                          </span>
                          <span class="min-w-0 flex-1 break-words whitespace-pre-wrap">
                            {entry().message}
                          </span>
                        </div>
                        <Show when={entry().error}>
                          {(detail) => (
                            <pre class="text-destructive/90 bg-destructive/5 overflow-x-auto rounded p-2 text-xs whitespace-pre-wrap">
                              {detail()}
                            </pre>
                          )}
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </SettingsSubsection>
  )
}
