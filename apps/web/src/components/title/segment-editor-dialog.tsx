import {
  MEDIA_SEGMENT_KINDS,
  type MediaItem,
  type MediaSegmentInput,
  type MediaSegmentKind,
  type SegmentSource,
} from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Plus, RotateCcw, Trash2 } from "lucide"
import { createEffect, createSignal, For, Show } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { formatTime } from "@/components/player-format"
import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/kit/select"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

type DraftRow = {
  id: number
  kind: MediaSegmentKind
  start: string
  end: string
  source: SegmentSource | null
}

/** Parse `SS`, `MM:SS`, or `HH:MM:SS` (with optional decimals) into seconds. */
function parseTimestamp(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parts = trimmed.split(":")
  if (parts.length > 3) return null
  const numbers: number[] = []
  for (const part of parts) {
    if (!/^\d+(\.\d+)?$/.test(part)) return null
    const value = Number(part)
    if (!Number.isFinite(value)) return null
    numbers.push(value)
  }
  if (numbers.length === 1) return numbers[0] ?? null
  if (numbers.length === 2) {
    const [m = 0, s = 0] = numbers
    return s < 60 ? m * 60 + s : null
  }
  const [h = 0, m = 0, s = 0] = numbers
  return m < 60 && s < 60 ? h * 3600 + m * 60 + s : null
}

function formatSeconds(seconds: number): string {
  const whole = Math.floor(seconds)
  const frac = Math.round((seconds - whole) * 10) / 10
  const base = formatTime(whole)
  return frac > 0 ? `${base}.${Math.round(frac * 10)}` : base
}

/**
 * Dialog for admins (`title.update`) to inspect, edit, add, remove, or reset
 * skip segments (`intro`, `recap`, `credits`, `preview`) on a movie or episode.
 */
export function SegmentEditorDialog(props: {
  item: MediaItem
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="flex max-h-[min(36rem,calc(100dvh-2rem))] flex-col gap-5 p-6 sm:max-w-xl [&_[data-slot=dialog-close]]:top-4 [&_[data-slot=dialog-close]]:right-4">
        <Show when={props.open && props.item.id} keyed>
          {(_id) => (
            <SegmentEditorForm
              item={props.item}
              name={props.name}
              onDone={() => props.onOpenChange(false)}
            />
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function SegmentEditorForm(props: {
  item: MediaItem
  name: string
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const query = useQuery(() => ({
    ...orpc.playback.getSegments.queryOptions({
      input: { mediaItemId: props.item.id },
    }),
    staleTime: 0,
  }))

  let nextId = 1
  const [rows, setRows] = createSignal<DraftRow[]>([])
  const [seeded, setSeeded] = createSignal(false)
  const [validationError, setValidationError] = createSignal<string | null>(
    null,
  )

  createEffect(
    () => (query.isSuccess ? query.data : null),
    (data) => {
      if (!data || seeded()) return
      setRows(
        data.segments.map((segment) => ({
          id: nextId++,
          kind: segment.kind,
          start: formatSeconds(segment.start),
          end: formatSeconds(segment.end),
          source: segment.source,
        })),
      )
      setSeeded(true)
    },
  )

  const duration = () =>
    (query.isSuccess ? query.data.durationSeconds : null) ??
    props.item.durationSeconds ??
    props.item.probe?.format.durationSeconds ??
    null

  const kindItems = () =>
    MEDIA_SEGMENT_KINDS.map((kind) => ({
      value: kind,
      label: tr(`title.segments.kind.${kind}`),
    }))

  const addRow = () => {
    setValidationError(null)
    setRows((list) => [
      ...list,
      { id: nextId++, kind: "intro", start: "0:00", end: "1:30", source: null },
    ])
  }

  const updateRow = (id: number, patch: Partial<DraftRow>) => {
    setValidationError(null)
    setRows((list) =>
      list.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    )
  }

  const removeRow = (id: number) => {
    setValidationError(null)
    setRows((list) => list.filter((row) => row.id !== id))
  }

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: orpc.playback.getSegments.queryKey({
        input: { mediaItemId: props.item.id },
      }),
    })

  const save = useMutation(() => ({
    mutationFn: (segments: MediaSegmentInput[]) =>
      client.playback.setSegments({ mediaItemId: props.item.id, segments }),
    onSuccess: async () => {
      await invalidate()
      toast.success(tr("title.segments.saved"))
      props.onDone()
    },
    onError: (error: Error) => {
      setValidationError(errorMessage(error))
      toast.error(tr("title.segments.saveError"), {
        description: errorMessage(error),
      })
    },
  }))

  const reset = useMutation(() => ({
    mutationFn: () =>
      client.playback.setSegments({ mediaItemId: props.item.id, reset: true }),
    onSuccess: async () => {
      await invalidate()
      toast.success(tr("title.segments.resetDone"))
      props.onDone()
    },
    onError: (error: Error) => {
      setValidationError(errorMessage(error))
      toast.error(tr("title.segments.saveError"), {
        description: errorMessage(error),
      })
    },
  }))

  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault()
    setValidationError(null)
    const parsed: MediaSegmentInput[] = []
    const maxDuration = duration()
    for (const row of rows()) {
      const start = parseTimestamp(row.start)
      const end = parseTimestamp(row.end)
      if (start === null || end === null) {
        setValidationError(tr("title.segments.invalidTime"))
        return
      }
      if (end <= start) {
        setValidationError(tr("server.playback.segmentOrder"))
        return
      }
      if (maxDuration !== null && maxDuration > 0 && end > maxDuration + 0.5) {
        setValidationError(tr("server.playback.segmentDuration"))
        return
      }
      parsed.push({ kind: row.kind, start, end })
    }
    save.mutate(parsed)
  }

  const busy = () => save.isPending || reset.isPending

  return (
    <form onSubmit={onSubmit} class="flex min-h-0 flex-1 flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{tr("title.segments.title")}</DialogTitle>
        <DialogDescription>
          {tr("title.segments.description", { name: props.name })}
        </DialogDescription>
        <Show when={duration()}>
          {(seconds) => (
            <p class="text-muted-foreground text-xs">
              {tr("title.segments.duration", {
                duration: formatTime(seconds()),
              })}
            </p>
          )}
        </Show>
      </DialogHeader>

      <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        <Show when={validationError()}>
          {(message) => <FormAlert message={message()} />}
        </Show>
        <Show when={query.isError}>
          <FormAlert
            message={`${tr("title.segments.loadError")} ${errorMessage(query.error)}`}
          />
        </Show>
        <Show
          when={!query.isPending}
          fallback={
            <div class="grid place-items-center py-8">
              <Spinner class="size-6" />
            </div>
          }
        >
          <Show
            when={rows().length > 0}
            fallback={
              <p class="text-muted-foreground rounded-lg border border-dashed px-4 py-6 text-center text-sm">
                {tr("title.segments.empty")}
              </p>
            }
          >
            <div class="flex flex-col gap-2">
              <For each={rows()} keyed={(row) => row.id}>
                {(row) => (
                  <div class="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 sm:flex-nowrap">
                    <Select<MediaSegmentKind>
                      items={kindItems()}
                      value={row().kind}
                      disabled={busy()}
                      onValueChange={(next) => {
                        if (next !== null) updateRow(row().id, { kind: next })
                      }}
                    >
                      <SelectTrigger
                        aria-label={tr("title.segments.kind")}
                        class="w-32 shrink-0"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <For each={kindItems()} keyed={(item) => item.value}>
                          {(item) => (
                            <SelectItem value={item().value}>
                              {item().label}
                            </SelectItem>
                          )}
                        </For>
                      </SelectContent>
                    </Select>
                    <Input
                      aria-label={tr("title.segments.start")}
                      placeholder="0:00"
                      value={row().start}
                      disabled={busy()}
                      onInput={(event) =>
                        updateRow(row().id, {
                          start: event.currentTarget.value,
                        })
                      }
                      class="w-24 font-mono text-sm"
                    />
                    <span
                      aria-hidden="true"
                      class="text-muted-foreground text-xs"
                    >
                      –
                    </span>
                    <Input
                      aria-label={tr("title.segments.end")}
                      placeholder="1:30"
                      value={row().end}
                      disabled={busy()}
                      onInput={(event) =>
                        updateRow(row().id, { end: event.currentTarget.value })
                      }
                      class="w-24 font-mono text-sm"
                    />
                    <Show when={row().source}>
                      {(source) => (
                        <Badge
                          variant={
                            source() === "manual" ? "default" : "secondary"
                          }
                          class="ml-auto shrink-0"
                        >
                          {tr(`title.segments.source.${source()}`)}
                        </Badge>
                      )}
                    </Show>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={tr("title.segments.remove")}
                      disabled={busy()}
                      onClick={() => removeRow(row().id)}
                      class={row().source ? "shrink-0" : "ml-auto shrink-0"}
                    >
                      <Icon icon={Trash2} />
                    </Button>
                  </div>
                )}
              </For>
            </div>
          </Show>
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy()}
              onClick={addRow}
            >
              <Icon icon={Plus} />
              {tr("title.segments.add")}
            </Button>
          </div>
        </Show>
      </div>

      <DialogFooter class="flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy() || query.isPending}
          onClick={() => reset.mutate()}
        >
          <Icon icon={RotateCcw} />
          {tr("title.segments.reset")}
        </Button>
        <div class="flex items-center justify-end gap-2">
          <Button type="submit" disabled={busy() || query.isPending}>
            {tr("title.segments.save")}
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
