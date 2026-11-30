import type { PlayPrecision } from "@matinee/contracts"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { CalendarDays, Check, ChevronDown, Trash2 } from "lucide"
import { createSignal, createUniqueId, Show } from "solid-js"

import { tr } from "@/i18n"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/kit/alert-dialog"
import { Button, buttonVariants } from "@/kit/button"
import { Calendar } from "@/kit/calendar"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Field, FieldLabel } from "@/kit/field"
import { Icon } from "@/kit/icon"
import { Popover, PopoverContent, PopoverTrigger } from "@/kit/popover"
import { Spinner } from "@/kit/spinner"
import { Switch } from "@/kit/switch"
import { toast } from "@/kit/toast"
import { formatDate } from "@/lib/format"
import { client, errorMessage } from "@/lib/rpc"
import { invalidateViewerState } from "@/lib/viewer-state"

function isoDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

function dayDate(day: string): Date {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number)
  return new Date(year, month - 1, date)
}

function dateAtNoon(day: string): Date {
  const now = new Date()
  const noon = dayDate(day)
  noon.setHours(12)
  return noon > now ? now : noon
}

export type EditableHistoryTarget = {
  id: string
  startedAt: Date
  precision: PlayPrecision
}

/** Edit the date (or unknown-date precision) of a single watch history entry. */
export function EditHistoryDateDialog(props: {
  entry: EditableHistoryTarget | null
  onClose: () => void
}) {
  return (
    <Show when={props.entry}>
      {(entry) => (
        <Dialog open onOpenChange={(open) => !open && props.onClose()}>
          <DialogContent showCloseButton={false} class="gap-5 p-6 sm:max-w-sm">
            <EditHistoryDateForm entry={entry()} onClose={props.onClose} />
          </DialogContent>
        </Dialog>
      )}
    </Show>
  )
}

function EditHistoryDateForm(props: {
  entry: EditableHistoryTarget
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const today = isoDay(new Date())
  const [day, setDay] = createSignal(isoDay(props.entry.startedAt))
  const [unknownDate, setUnknownDate] = createSignal(
    props.entry.precision === "none",
  )
  const [calendarOpen, setCalendarOpen] = createSignal(false)
  const labelId = createUniqueId()
  const valueId = createUniqueId()

  const earliest = () => {
    const date = dayDate(today)
    date.setFullYear(date.getFullYear() - 100)
    return isoDay(date)
  }

  const update = useMutation(() => ({
    mutationFn: () =>
      client.profiles.updateHistoryEntry({
        id: props.entry.id,
        startedAt: unknownDate() ? undefined : dateAtNoon(day()),
        precision: unknownDate() ? "none" : "day",
      }),
    onSuccess: async () => {
      await invalidateViewerState(queryClient)
      toast.success(tr("profile.history.updated"))
      props.onClose()
    },
    onError: (error) => {
      toast.error(tr("profile.history.updateFailed"), {
        description: errorMessage(error),
      })
    },
  }))

  return (
    <form
      class="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        update.mutate()
      }}
    >
      <DialogHeader>
        <DialogTitle class="text-lg leading-7 font-semibold">
          {tr("profile.history.editDateTitle")}
        </DialogTitle>
      </DialogHeader>

      <div class="flex flex-col gap-4">
        <Show when={!unknownDate()}>
          <Field>
            <FieldLabel id={labelId}>{tr("media.watchedDate.date")}</FieldLabel>
            <Popover open={calendarOpen()} onOpenChange={setCalendarOpen}>
              <PopoverTrigger
                aria-labelledby={`${labelId} ${valueId}`}
                class={buttonVariants({
                  variant: "outline",
                  className: "justify-start font-normal",
                })}
              >
                <Icon icon={CalendarDays} class="text-muted-foreground" />
                <span id={valueId}>{formatDate(dayDate(day()))}</span>
                <Icon
                  icon={ChevronDown}
                  class="text-muted-foreground ml-auto"
                />
              </PopoverTrigger>
              <PopoverContent
                align="start"
                class="w-(--anchor-width) p-0"
                initialFocus='[data-slot="calendar-day"][tabindex="0"]'
              >
                <Calendar
                  class="w-full"
                  value={day()}
                  defaultMonth={day().slice(0, 7)}
                  onValueChange={(next) => {
                    if (next === null || Array.isArray(next)) return
                    setDay(next)
                    setCalendarOpen(false)
                  }}
                  captionLayout="dropdown"
                  min={earliest()}
                  max={today}
                />
              </PopoverContent>
            </Popover>
          </Field>
        </Show>

        <div class="flex items-center justify-between gap-3">
          <label for={`${labelId}-unknown`} class="text-sm font-medium">
            {tr("profile.history.unknownDateOption")}
          </label>
          <Switch
            id={`${labelId}-unknown`}
            checked={unknownDate()}
            onCheckedChange={setUnknownDate}
          />
        </div>
      </div>

      <DialogFooter showCancelButton class="-mx-6 -mb-6 px-6 py-4">
        <Button type="submit" disabled={update.isPending}>
          <Show when={update.isPending} fallback={<Icon icon={Check} />}>
            <Spinner class="size-4" />
          </Show>
          {tr("profile.history.saveDate")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Confirmation dialog to delete one playback session from watch history. */
export function DeleteHistoryDialog(props: {
  entryId: string | null
  label?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const remove = useMutation(() => ({
    mutationFn: (id: string) => client.profiles.deleteHistoryEntry({ id }),
    onSuccess: async () => {
      await invalidateViewerState(queryClient)
      toast.success(tr("profile.history.deleted"))
      props.onClose()
    },
    onError: (error) => {
      toast.error(tr("profile.history.deleteFailed"), {
        description: errorMessage(error),
      })
    },
  }))

  return (
    <AlertDialog
      open={props.entryId !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {tr("profile.history.deleteTitle")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {props.label
              ? tr("profile.history.deleteNamedDescription", {
                  name: props.label,
                })
              : tr("profile.history.deleteDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => {
              const id = props.entryId
              if (id) remove.mutate(id)
            }}
          >
            <Icon icon={Trash2} class="size-4" />
            {tr("profile.history.deleteConfirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
