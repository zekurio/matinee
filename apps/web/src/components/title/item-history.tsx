import type { ItemHistoryEntry, MediaItem, WatchedAt } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { CalendarDays, History, Pencil, RotateCcw, Trash2 } from "lucide"
import { createSignal, For, Show } from "solid-js"

import {
  DeleteHistoryDialog,
  type EditableHistoryTarget,
  EditHistoryDateDialog,
} from "@/components/stats/history-dialogs"
import { WatchedDateDialog } from "@/components/watched-date-dialog"
import { WatchedAtItems } from "@/components/watched-menu"
import { tr } from "@/i18n"
import { Button, buttonVariants } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import { Icon } from "@/kit/icon"
import { toast } from "@/kit/toast"
import {
  formatDate,
  formatDateTime,
  formatSpan,
  formatWatchTime,
} from "@/lib/format"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"
import { methodName, qualityName } from "@/lib/stats"
import { invalidateViewerState } from "@/lib/viewer-state"

function formatEntryDate(entry: ItemHistoryEntry): string {
  if (entry.precision === "none") return tr("profile.history.unknownDate")
  const at = entry.endedAt ?? entry.startedAt
  return entry.precision === "day" ? formatDate(at) : formatDateTime(at)
}

function formatDuration(seconds: number): string {
  if (seconds <= 0) return formatWatchTime(0)
  return seconds < 60 ? formatSpan(seconds) : formatWatchTime(seconds)
}

/**
 * Play count pill, play-history dialog, and Log Rewatch control for a movie
 * or episode page.
 */
export function ItemHistoryBar(props: { item: MediaItem; label: string }) {
  const queryClient = useQueryClient()
  const session = useQuery(() => orpc.auth.session.queryOptions())
  const canRead = () =>
    Boolean(session.data?.user && can(session.data.user, "watchState.read"))
  const canWrite = () =>
    Boolean(session.data?.user && can(session.data.user, "watchState.update"))

  const history = useQuery(() => ({
    ...orpc.profiles.itemHistory.queryOptions({
      input: { mediaItemId: props.item.id },
    }),
    enabled: canRead(),
  }))

  const [historyOpen, setHistoryOpen] = createSignal(false)
  const [pickingRewatchDate, setPickingRewatchDate] = createSignal<
    boolean | null
  >(null)
  const [editing, setEditing] = createSignal<EditableHistoryTarget | null>(null)
  const [deletingId, setDeletingId] = createSignal<string | null>(null)

  const rewatch = useMutation(() => ({
    mutationFn: (at?: WatchedAt) =>
      client.watched.logRewatch({ mediaItemId: props.item.id, at }),
    onSuccess: async () => {
      await invalidateViewerState(queryClient)
      toast.success(tr("title.history.rewatchLogged"))
    },
    onError: (error) => {
      toast.error(tr("title.history.rewatchFailed"), {
        description: errorMessage(error),
      })
    },
  }))

  const playCount = () => history.data?.playCount ?? 0
  const showBar = () =>
    playCount() > 0 || Boolean(props.item.progress?.completed)

  return (
    <Show when={showBar()}>
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <Show when={playCount() > 0}>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            class="bg-foreground/[0.06] hover:bg-foreground/[0.1] focus-visible:ring-ring inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2"
          >
            <Icon icon={History} class="text-muted-foreground size-3.5" />
            <span>{tr("title.history.playCount", { count: playCount() })}</span>
            <Show when={history.data?.lastPlayedAt}>
              {(last) => (
                <span class="text-muted-foreground">
                  {` · ${formatDate(last())}`}
                </span>
              )}
            </Show>
          </button>
        </Show>

        <Show when={canWrite()}>
          <DropdownMenu>
            <DropdownMenuTrigger
              class={buttonVariants({
                variant: "ghost",
                size: "sm",
                className: "h-7 rounded-full px-2.5 text-xs",
              })}
              disabled={rewatch.isPending}
            >
              <Icon icon={RotateCcw} class="size-3.5" />
              {tr("title.history.logRewatch")}
            </DropdownMenuTrigger>
            <DropdownMenuContent sideOffset={6} class="min-w-44">
              <DropdownMenuGroup aria-label={tr("title.history.logRewatch")}>
                <WatchedAtItems
                  onSelect={(at) => rewatch.mutate(at)}
                  onPickDate={() => setPickingRewatchDate(true)}
                />
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </Show>
      </div>

      <Show when={pickingRewatchDate() !== null}>
        <WatchedDateDialog
          open={pickingRewatchDate() ?? false}
          onOpenChange={setPickingRewatchDate}
          onPick={(at) => rewatch.mutate(at)}
        />
      </Show>

      <Show when={historyOpen() && history.data}>
        {(data) => (
          <Dialog open onOpenChange={(open) => !open && setHistoryOpen(false)}>
            <DialogContent class="max-h-[calc(100dvh-4rem)] grid-rows-[auto_minmax(0,1fr)] gap-4 p-6 sm:max-w-lg">
              <DialogHeader class="pr-8">
                <DialogTitle class="text-lg leading-7 font-semibold">
                  {tr("title.history.dialogTitle")}
                </DialogTitle>
                <DialogDescription>
                  {`${props.label} · ${tr("title.history.playCount", { count: data().playCount })}`}
                </DialogDescription>
              </DialogHeader>
              <div class="-mx-6 min-h-0 overflow-y-auto px-6">
                <ul class="divide-y">
                  <For each={data().entries} keyed={(entry) => entry.id}>
                    {(entry) => (
                      <li class="flex items-center justify-between gap-3 py-3">
                        <div class="min-w-0 flex-1">
                          <div class="flex flex-wrap items-center gap-2 text-sm font-medium">
                            <Icon
                              icon={CalendarDays}
                              class="text-muted-foreground size-3.5 shrink-0"
                            />
                            <span>{formatEntryDate(entry())}</span>
                            <Show when={entry().marked}>
                              <span class="bg-foreground/[0.08] text-muted-foreground rounded px-1.5 py-0.5 text-xs font-normal">
                                {tr("profile.history.marked")}
                              </span>
                            </Show>
                          </div>
                          <p class="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <span>
                              {formatDuration(entry().watchedSeconds)}
                            </span>
                            <Show when={entry().client}>
                              {(clientName) => (
                                <span>{`· ${clientName()}`}</span>
                              )}
                            </Show>
                            <Show when={!entry().marked}>
                              <span>{`· ${methodName(entry().method)}`}</span>
                            </Show>
                            <Show when={entry().quality}>
                              {(quality) => (
                                <span>{`· ${qualityName(quality())}`}</span>
                              )}
                            </Show>
                          </p>
                        </div>
                        <Show when={canWrite()}>
                          <div class="flex shrink-0 items-center gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={tr("profile.history.editDate")}
                              title={tr("profile.history.editDate")}
                              onClick={() =>
                                setEditing({
                                  id: entry().id,
                                  startedAt: entry().startedAt,
                                  precision: entry().precision,
                                })
                              }
                            >
                              <Icon icon={Pencil} class="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={tr("profile.history.delete")}
                              title={tr("profile.history.delete")}
                              onClick={() => setDeletingId(entry().id)}
                            >
                              <Icon icon={Trash2} class="size-4" />
                            </Button>
                          </div>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </Show>

      <EditHistoryDateDialog
        entry={editing()}
        onClose={() => setEditing(null)}
      />
      <DeleteHistoryDialog
        entryId={deletingId()}
        label={props.label}
        onClose={() => setDeletingId(null)}
      />
    </Show>
  )
}
