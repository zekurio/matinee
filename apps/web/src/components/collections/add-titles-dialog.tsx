import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Check, Plus, Search } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/kit/dialog"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { createDebounced } from "@/lib/debounce"
import { client, errorMessage, orpc } from "@/lib/rpc"

export function AddTitlesToCollectionDialog(props: {
  collectionId: string
  collectionName: string
  existingIds: ReadonlySet<string>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [query, setQuery] = createSignal("")
  const debouncedQuery = createDebounced(query)

  const results = useQuery(() => ({
    ...orpc.titles.browse.queryOptions({
      input: { query: debouncedQuery(), limit: 25 },
    }),
    enabled: props.open && debouncedQuery().length > 0,
  }))

  const add = useMutation(() => ({
    mutationFn: (titleId: string) =>
      client.collections.addItems({
        id: props.collectionId,
        titleIds: [titleId],
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orpc.collections.key() })
      toast.success(tr("collections.added", { name: props.collectionName }))
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr("collections.addTitles")}</DialogTitle>
        </DialogHeader>

        <div class="relative">
          <Icon
            icon={Search}
            class="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            value={query()}
            placeholder={tr("collections.searchTitles")}
            class="pl-9"
            onValueChange={setQuery}
          />
        </div>

        <div class="flex max-h-80 flex-col gap-1 overflow-y-auto">
          <Show when={debouncedQuery().length > 0}>
            <Show
              when={!results.isPending}
              fallback={<Spinner class="mx-auto my-8 size-5 opacity-60" />}
            >
              <Show
                when={results.isSuccess && results.data.items.length > 0}
                fallback={
                  <p class="text-muted-foreground py-8 text-center text-sm">
                    {tr("collections.noTitleMatches")}
                  </p>
                }
              >
                <For
                  each={results.isSuccess ? results.data.items : []}
                  keyed={(title) => title.id}
                >
                  {(title) => {
                    const included = () => props.existingIds.has(title().id)
                    return (
                      <div class="hover:bg-foreground/[0.04] flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm">
                        <div class="min-w-0 flex-1">
                          <p class="truncate font-medium">{title().name}</p>
                          <p class="text-muted-foreground text-xs">
                            {[title().year, tr(`search.kind.${title().kind}`)]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <Show
                          when={!included()}
                          fallback={
                            <Badge variant="secondary" class="gap-1 text-xs">
                              <Icon icon={Check} class="size-3" />
                              {tr("collections.inCollection")}
                            </Badge>
                          }
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={add.isPending}
                            onClick={() => add.mutate(title().id)}
                          >
                            <Icon icon={Plus} />
                            {tr("collections.add")}
                          </Button>
                        </Show>
                      </div>
                    )
                  }}
                </For>
              </Show>
            </Show>
          </Show>
        </div>
      </DialogContent>
    </Dialog>
  )
}
