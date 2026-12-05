import {
  EPISODE_LOCKABLE_FIELDS,
  type EpisodeInfo,
  type EpisodeLockableField,
  EpisodeMetadataUpdate,
  type Title,
} from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { createSignal, Match, Show, Switch, untrack } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { tr, translateKnown } from "@/i18n"
import { Button } from "@/kit/button"
import { DialogFooter } from "@/kit/dialog"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

import {
  createFieldLocks,
  EditorFooter,
  EditorHeader,
  LockAllControl,
  LockedTextarea,
  LockedTextInput,
  parseOptionalFloat,
  parseOptionalInt,
} from "./shared"

export function EpisodeMetadataLoader(props: {
  title: Title
  seasonNumber: number
  episodeNumber: number
  itemId: string
  name: string
  onClose: () => void
}) {
  const item = useQuery(() =>
    orpc.media.get.queryOptions({ input: { id: props.itemId } }),
  )
  return (
    <Switch>
      <Match when={item.isPending}>
        <div class="flex min-h-0 flex-1 flex-col">
          <EditorHeader
            title={tr("title.editor.title")}
            description={props.name}
          />
          <div class="grid flex-1 place-items-center p-6">
            <Spinner class="size-5" />
          </div>
          <DialogFooter class="mx-0 mb-0 shrink-0 border-t px-6 py-4 sm:justify-end">
            <Button type="button" variant="ghost" onClick={props.onClose}>
              {tr("common.cancel")}
            </Button>
          </DialogFooter>
        </div>
      </Match>
      <Match when={item.isError}>
        <div class="flex min-h-0 flex-1 flex-col">
          <EditorHeader
            title={tr("title.editor.title")}
            description={props.name}
          />
          <div class="flex-1 p-6">
            <FormAlert message={errorMessage(item.error)} />
          </div>
          <DialogFooter class="mx-0 mb-0 shrink-0 border-t px-6 py-4 sm:justify-end">
            <Button type="button" variant="ghost" onClick={props.onClose}>
              {tr("common.cancel")}
            </Button>
          </DialogFooter>
        </div>
      </Match>
      <Match when={item.isSuccess}>
        <EpisodeMetadataForm
          titleId={props.title.id}
          seasonNumber={props.seasonNumber}
          episodeNumber={props.episodeNumber}
          episode={item.data?.episode ?? null}
          name={props.name}
          onClose={props.onClose}
        />
      </Match>
    </Switch>
  )
}

function EpisodeMetadataForm(props: {
  titleId: string
  seasonNumber: number
  episodeNumber: number
  episode: EpisodeInfo | null
  name: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack(() => props.episode)

  const [error, setError] = createSignal<string | null>(null)
  const [episodeName, setEpisodeName] = createSignal(seed?.name ?? "")
  const [overview, setOverview] = createSignal(seed?.overview ?? "")
  const [airDate, setAirDate] = createSignal(seed?.airDate ?? "")
  const [runtimeMinutes, setRuntimeMinutes] = createSignal(
    seed?.runtimeMinutes !== null && seed?.runtimeMinutes !== undefined
      ? String(seed.runtimeMinutes)
      : "",
  )
  const [rating, setRating] = createSignal(
    seed?.rating !== null && seed?.rating !== undefined
      ? String(seed.rating)
      : "",
  )
  const locks = createFieldLocks<EpisodeLockableField>(
    EPISODE_LOCKABLE_FIELDS,
    seed?.lockedFields ?? [],
  )

  const save = useMutation(() => ({
    mutationFn: (payload: EpisodeMetadataUpdate) =>
      client.titles.updateEpisode(payload),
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

    const parsedRuntime = parseOptionalInt(runtimeMinutes())
    if (parsedRuntime !== null && Number.isNaN(parsedRuntime)) {
      setError(
        tr("title.editor.invalidNumber", {
          field: tr("title.editor.runtime"),
        }),
      )
      return
    }
    const parsedRating = parseOptionalFloat(rating())
    if (parsedRating !== null && Number.isNaN(parsedRating)) {
      setError(
        tr("title.editor.invalidNumber", { field: tr("title.editor.rating") }),
      )
      return
    }

    const checked = EpisodeMetadataUpdate.safeParse({
      id: props.titleId,
      season: props.seasonNumber,
      episode: props.episodeNumber,
      name: episodeName().trim() || null,
      overview: overview().trim() || null,
      airDate: airDate().trim() || null,
      runtimeMinutes: parsedRuntime,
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

          <LockedTextInput
            id="ep-name"
            label={tr("title.editor.name")}
            value={episodeName()}
            locked={locks.isLocked("name")}
            onToggleLock={() => locks.toggle("name")}
            onValueChange={(value) => {
              setEpisodeName(value)
              locks.autoLock("name")
            }}
          />

          <LockedTextarea
            id="ep-overview"
            label={tr("title.editor.overview")}
            rows={4}
            value={overview()}
            locked={locks.isLocked("overview")}
            onToggleLock={() => locks.toggle("overview")}
            onValueChange={(value) => {
              setOverview(value)
              locks.autoLock("overview")
            }}
          />

          <div class="grid gap-4 sm:grid-cols-3">
            <LockedTextInput
              id="ep-air-date"
              label={tr("title.editor.airDate")}
              value={airDate()}
              placeholder="YYYY-MM-DD"
              locked={locks.isLocked("airDate")}
              onToggleLock={() => locks.toggle("airDate")}
              onValueChange={(value) => {
                setAirDate(value)
                locks.autoLock("airDate")
              }}
            />
            <LockedTextInput
              id="ep-runtime"
              label={tr("title.editor.runtime")}
              inputmode="numeric"
              value={runtimeMinutes()}
              placeholder="45"
              locked={locks.isLocked("runtimeMinutes")}
              onToggleLock={() => locks.toggle("runtimeMinutes")}
              onValueChange={(value) => {
                setRuntimeMinutes(value)
                locks.autoLock("runtimeMinutes")
              }}
            />
            <LockedTextInput
              id="ep-rating"
              label={tr("title.editor.rating")}
              inputmode="decimal"
              value={rating()}
              placeholder="0 – 10"
              locked={locks.isLocked("rating")}
              onToggleLock={() => locks.toggle("rating")}
              onValueChange={(value) => {
                setRating(value)
                locks.autoLock("rating")
              }}
            />
          </div>
        </div>
      </div>

      <EditorFooter pending={save.isPending} onClose={props.onClose} />
    </form>
  )
}
