import {
  type Collection,
  CollectionInput,
  CollectionName,
  type CollectionSummary,
  CollectionUpdateInput,
} from "@matinee/contracts"
import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { createSignal, Show, untrack } from "solid-js"

import { FormAlert } from "@/components/form-alert"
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

/** Create or edit a collection's name, sort name, and description. */
export function CollectionFormDialog(props: {
  collection?: Collection | CollectionSummary
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (collection: Collection) => void
}) {
  const key = () => (props.open ? (props.collection?.id ?? "__new__") : "")
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="sm:max-w-md">
        <Show when={key()} keyed>
          {(_key) => (
            <CollectionForm
              collection={props.collection}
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

function CollectionForm(props: {
  collection?: Collection | CollectionSummary
  onSaved: (collection: Collection) => void
}) {
  const queryClient = useQueryClient()
  const seed = untrack(() => props.collection)
  const [name, setName] = createSignal(seed?.name ?? "")
  const [sortName, setSortName] = createSignal(
    seed && seed.sortName !== seed.name ? seed.sortName : "",
  )
  const [overview, setOverview] = createSignal(seed?.overview ?? "")
  const [error, setError] = createSignal<string | null>(null)

  const save = useMutation(() => ({
    mutationFn: (payload: {
      name: string
      sortName: string | null
      overview: string | null
    }) =>
      seed
        ? client.collections.update({ id: seed.id, ...payload })
        : client.collections.create(payload),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({
        queryKey: orpc.collections.key(),
      })
      toast.success(
        seed
          ? tr("collections.saved", { name: saved.name })
          : tr("collections.created", { name: saved.name }),
      )
      props.onSaved(saved)
    },
    onError: (cause: unknown) => setError(errorMessage(cause)),
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)
    const checkedName = CollectionName.safeParse(name())
    if (!checkedName.success) {
      const msg = checkedName.error.issues[0]?.message
      setError(msg ? translateKnown(msg) : tr("collections.name"))
      return
    }
    const trimmedSort = sortName().trim()
    const payload = {
      name: checkedName.data,
      sortName: trimmedSort ? trimmedSort : null,
      overview: overview().trim() || null,
    }
    const checked = seed
      ? CollectionUpdateInput.safeParse({ id: seed.id, ...payload })
      : CollectionInput.safeParse(payload)
    if (!checked.success) {
      const msg = checked.error.issues[0]?.message
      setError(msg ? translateKnown(msg) : tr("collections.name"))
      return
    }
    save.mutate(payload)
  }

  return (
    <form class="flex flex-col gap-4" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>
          {seed
            ? tr("collections.editTitle", { name: seed.name })
            : tr("collections.newTitle")}
        </DialogTitle>
      </DialogHeader>

      <Show when={error()}>{(msg) => <FormAlert message={msg()} />}</Show>

      <Field>
        <FieldLabel for="collection-name">{tr("collections.name")}</FieldLabel>
        <Input
          id="collection-name"
          value={name()}
          placeholder={tr("collections.namePlaceholder")}
          maxlength={200}
          onValueChange={setName}
        />
      </Field>

      <Field>
        <FieldLabel for="collection-sort-name">
          {tr("collections.sortName")}
        </FieldLabel>
        <Input
          id="collection-sort-name"
          value={sortName()}
          placeholder={tr("collections.sortNamePlaceholder")}
          maxlength={200}
          onValueChange={setSortName}
        />
      </Field>

      <Field>
        <FieldLabel for="collection-overview">
          {tr("collections.overview")}
        </FieldLabel>
        <Textarea
          id="collection-overview"
          rows={3}
          value={overview()}
          placeholder={tr("collections.overviewPlaceholder")}
          onValueChange={setOverview}
        />
      </Field>

      <DialogFooter>
        <Button type="submit" disabled={!name().trim() || save.isPending}>
          {seed ? tr("collections.save") : tr("collections.createSubmit")}
        </Button>
      </DialogFooter>
    </form>
  )
}
