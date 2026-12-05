import {
  SEASON_LOCKABLE_FIELDS,
  type Season,
  type SeasonLockableField,
  SeasonMetadataUpdate,
  type Title,
} from "@matinee/contracts"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { createSignal, Show, untrack } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { tr, translateKnown } from "@/i18n"
import { toast } from "@/kit/toast"
import { client, errorMessage } from "@/lib/rpc"

import {
  createFieldLocks,
  EditorFooter,
  EditorHeader,
  LockAllControl,
  LockedTextarea,
  LockedTextInput,
  parseOptionalFloat,
} from "./shared"

export function SeasonMetadataForm(props: {
  title: Title
  seasonNumber: number
  name: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack<Season | undefined>(() => {
    const all = [
      ...props.title.seasons,
      ...(props.title.specials ? [props.title.specials] : []),
    ]
    return all.find((entry) => entry.number === props.seasonNumber)
  })

  const [error, setError] = createSignal<string | null>(null)
  const [overview, setOverview] = createSignal(seed?.overview ?? "")
  const [rating, setRating] = createSignal(
    seed?.rating !== null && seed?.rating !== undefined
      ? String(seed.rating)
      : "",
  )
  const locks = createFieldLocks<SeasonLockableField>(
    SEASON_LOCKABLE_FIELDS,
    seed?.lockedFields ?? [],
  )

  const save = useMutation(() => ({
    mutationFn: (payload: SeasonMetadataUpdate) =>
      client.titles.updateSeason(payload),
    onSuccess: async () => {
      await invalidateTitleData(queryClient)
      toast.success(tr("title.editor.saved", { name: props.name }))
      props.onClose()
    },
    onError: (cause: Error) => setError(errorMessage(cause)),
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)
    const parsedRating = parseOptionalFloat(rating())
    if (parsedRating !== null && Number.isNaN(parsedRating)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.editor.rating") }),
      )
      return
    }
    const checked = SeasonMetadataUpdate.safeParse({
      id: props.title.id,
      season: props.seasonNumber,
      overview: overview().trim() || null,
      rating: parsedRating,
      lockedFields: locks.fields(),
    })
    if (!checked.success) {
      const message = checked.error.issues[0]?.message
      setError(
        message ? translateKnown(message) : tr("title.editor.checkFields"),
      )
      return
    }
    save.mutate(checked.data)
  }

  return (
    <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <EditorHeader title={tr("title.editor.title")} description={props.name} />
      <div class="flex shrink-0 items-center justify-end border-b px-6 py-2">
        <LockAllControl
          allLocked={locks.allLocked()}
          lockedCount={locks.fields().length}
          onToggleAll={locks.toggleAll}
        />
      </div>

      <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div class="flex flex-col gap-4">
          <Show when={error()}>
            {(message) => <FormAlert message={message()} />}
          </Show>

          <LockedTextarea
            id="season-overview"
            label={tr("title.editor.overview")}
            rows={5}
            value={overview()}
            locked={locks.isLocked("overview")}
            onToggleLock={() => locks.toggle("overview")}
            onValueChange={(value) => {
              setOverview(value)
              locks.autoLock("overview")
            }}
          />

          <LockedTextInput
            id="season-rating"
            label={tr("title.editor.rating")}
            inputmode="decimal"
            value={rating()}
            placeholder="0 – 10"
            class="sm:max-w-xs"
            locked={locks.isLocked("rating")}
            onToggleLock={() => locks.toggle("rating")}
            onValueChange={(value) => {
              setRating(value)
              locks.autoLock("rating")
            }}
          />
        </div>
      </div>

      <EditorFooter pending={save.isPending} onClose={props.onClose} />
    </form>
  )
}
