import {
  type Playlist,
  PlaylistInput,
  PlaylistName,
  type PlaylistSummary,
  PlaylistUpdateInput,
} from "@matinee/contracts"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { createSignal, Show, untrack } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { SwitchRow } from "@/components/settings/setting-controls"
import { tr, translateKnown } from "@/i18n"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Field, FieldLabel } from "@/kit/field"
import { Input } from "@/kit/input"
import { Textarea } from "@/kit/textarea"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

/** Create or edit a playlist's name, description, and visibility. */
export function PlaylistFormDialog(props: {
  playlist?: PlaylistSummary
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (playlist: Playlist) => void
}) {
  const key = () => (props.open ? (props.playlist?.id ?? "__new__") : "")
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="sm:max-w-md">
        <Show when={key()} keyed>
          {(_key) => (
            <PlaylistForm
              playlist={props.playlist}
              onSaved={(saved) => {
                props.onSaved?.(saved)
                props.onOpenChange(false)
              }}
            />
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function PlaylistForm(props: {
  playlist?: PlaylistSummary
  onSaved: (playlist: Playlist) => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack(() => props.playlist)
  const [name, setName] = createSignal(seed?.name ?? "")
  const [description, setDescription] = createSignal(seed?.description ?? "")
  const [isPublic, setIsPublic] = createSignal(seed?.isPublic ?? false)
  const [error, setError] = createSignal<string | null>(null)

  const save = useMutation(() => ({
    mutationFn: (payload: {
      name: string
      description: string | null
      isPublic: boolean
    }) =>
      seed
        ? client.playlists.update({ id: seed.id, ...payload })
        : client.playlists.create(payload),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({
        queryKey: orpc.playlists.key(),
      })
      toast.success(
        seed
          ? tr("playlists.saved", { name: saved.name })
          : tr("playlists.created", { name: saved.name }),
      )
      props.onSaved(saved)
    },
    onError: (cause: unknown) => setError(errorMessage(cause)),
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)
    const checkedName = PlaylistName.safeParse(name())
    if (!checkedName.success) {
      const msg = checkedName.error.issues[0]?.message
      setError(msg ? translateKnown(msg) : tr("playlists.name"))
      return
    }
    const payload = {
      name: checkedName.data,
      description: description().trim() || null,
      isPublic: isPublic(),
    }
    const checked = seed
      ? PlaylistUpdateInput.safeParse({ id: seed.id, ...payload })
      : PlaylistInput.safeParse(payload)
    if (!checked.success) {
      const msg = checked.error.issues[0]?.message
      setError(msg ? translateKnown(msg) : tr("playlists.name"))
      return
    }
    save.mutate(payload)
  }

  return (
    <form class="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>
          {seed
            ? tr("playlists.editTitle", { name: seed.name })
            : tr("playlists.newTitle")}
        </DialogTitle>
      </DialogHeader>

      <Show when={error()}>{(msg) => <FormAlert message={msg()} />}</Show>

      <Field>
        <FieldLabel for="playlist-name">{tr("playlists.name")}</FieldLabel>
        <Input
          id="playlist-name"
          value={name()}
          placeholder={tr("playlists.namePlaceholder")}
          maxlength={200}
          onValueChange={setName}
        />
      </Field>

      <Field>
        <FieldLabel for="playlist-description">
          {tr("playlists.description")}
        </FieldLabel>
        <Textarea
          id="playlist-description"
          rows={3}
          value={description()}
          placeholder={tr("playlists.descriptionPlaceholder")}
          onValueChange={setDescription}
        />
      </Field>

      <SwitchRow
        title={tr("playlists.isPublic")}
        hint={tr("playlists.isPublicHint")}
        checked={isPublic()}
        onChange={setIsPublic}
      />

      <DialogFooter>
        <Button type="submit" disabled={!name().trim() || save.isPending}>
          {seed ? tr("playlists.save") : tr("playlists.createSubmit")}
        </Button>
      </DialogFooter>
    </form>
  )
}
