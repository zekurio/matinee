import type { CollectionSummary, TitleSummary } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Check, Layers, Plus } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { client, errorMessage, orpc } from "@/lib/rpc"

/** Dialog to add or remove a title from collections, or create a new collection. */
export function AddToCollectionDialog(props: {
  title: TitleSummary
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [newName, setNewName] = createSignal("")

  const collections = useQuery(() => ({
    ...orpc.collections.list.queryOptions({
      input: { titleId: props.title.id },
    }),
    enabled: props.open,
  }))

  const toggle = useMutation(() => ({
    mutationFn: async (collection: CollectionSummary) => {
      if (collection.hasTitle) {
        await client.collections.removeItem({
          id: collection.id,
          titleId: props.title.id,
        })
        return { added: false, name: collection.name }
      }
      await client.collections.addItems({
        id: collection.id,
        titleIds: [props.title.id],
      })
      return { added: true, name: collection.name }
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({
        queryKey: orpc.collections.key(),
      })
      toast.success(
        result.added
          ? tr("collections.added", { name: result.name })
          : tr("collections.removed", { name: result.name }),
      )
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const createAndAdd = useMutation(() => ({
    mutationFn: (name: string) =>
      client.collections.create({
        name,
        titleIds: [props.title.id],
      }),
    onSuccess: async (created) => {
      setNewName("")
      await queryClient.invalidateQueries({
        queryKey: orpc.collections.key(),
      })
      toast.success(tr("collections.added", { name: created.name }))
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const submitNew = (event: SubmitEvent) => {
    event.preventDefault()
    const trimmed = newName().trim()
    if (!trimmed) return
    createAndAdd.mutate(trimmed)
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("collections.addToTitle")}</DialogTitle>
          <DialogDescription>
            {tr("collections.addToDescription", { name: props.title.name })}
          </DialogDescription>
        </DialogHeader>

        <div class="flex max-h-72 flex-col gap-1 overflow-y-auto">
          <Show
            when={!collections.isPending}
            fallback={<Spinner class="mx-auto my-8 size-5 opacity-60" />}
          >
            <Show
              when={collections.isSuccess && collections.data.length > 0}
              fallback={
                <p class="text-muted-foreground py-6 text-center text-sm">
                  {tr("collections.empty")}
                </p>
              }
            >
              <For
                each={collections.isSuccess ? collections.data : []}
                keyed={(entry) => entry.id}
              >
                {(entry) => (
                  <button
                    type="button"
                    disabled={toggle.isPending}
                    onClick={() => toggle.mutate(entry())}
                    class={cn(
                      "hover:bg-foreground/[0.06] focus-visible:ring-ring flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-2",
                      entry().hasTitle && "bg-primary/10",
                    )}
                  >
                    <span
                      class={cn(
                        "grid size-5 shrink-0 place-items-center rounded border transition-colors",
                        entry().hasTitle
                          ? "bg-primary border-primary text-primary-foreground"
                          : "border-foreground/25",
                      )}
                    >
                      <Show when={entry().hasTitle}>
                        <Icon icon={Check} class="size-3.5" />
                      </Show>
                    </span>
                    <Icon
                      icon={Layers}
                      class="text-muted-foreground size-4 shrink-0"
                    />
                    <span class="min-w-0 flex-1 truncate font-medium">
                      {entry().name}
                    </span>
                    <span class="text-muted-foreground shrink-0 text-xs">
                      {tr("collections.count", { count: entry().itemCount })}
                    </span>
                  </button>
                )}
              </For>
            </Show>
          </Show>
        </div>

        <form onSubmit={submitNew} class="flex gap-2 border-t pt-3">
          <Input
            value={newName()}
            placeholder={tr("collections.quickCreate")}
            maxlength={200}
            onValueChange={setNewName}
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={!newName().trim() || createAndAdd.isPending}
          >
            <Icon icon={Plus} />
            {tr("collections.quickCreateSubmit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
