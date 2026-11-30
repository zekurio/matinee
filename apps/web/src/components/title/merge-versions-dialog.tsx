import type { Title, TitleSummary } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Check, GitMerge, Search } from "lucide"
import { createEffect, createMemo, createSignal, For, Show } from "solid-js"

import { FormAlert } from "@/components/form-alert"
import { invalidateTitleData } from "@/components/identify-dialog"
import { Picture, tone } from "@/components/picture"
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
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { art, present } from "@/lib/media"
import { client, errorMessage, orpc } from "@/lib/rpc"

/**
 * Dialog for `title.update` holders to merge one or more duplicate titles in
 * the same library into `props.title`, locking moved files and keeping watch
 * progress intact.
 */
export function MergeVersionsDialog(props: {
  title: Title
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent class="flex h-[min(38rem,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl [&_[data-slot=dialog-close]]:top-4 [&_[data-slot=dialog-close]]:right-4">
        <Show when={props.open && props.title.id} keyed>
          {(_id) => (
            <MergeVersionsForm
              title={props.title}
              onClose={() => props.onOpenChange(false)}
            />
          )}
        </Show>
      </DialogContent>
    </Dialog>
  )
}

function MergeVersionsForm(props: { title: Title; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [error, setError] = createSignal<string | null>(null)
  const [query, setQuery] = createSignal("")
  const [debouncedQuery, setDebouncedQuery] = createSignal("")
  const [selectedIds, setSelectedIds] = createSignal<string[]>([])

  createEffect(
    () => query(),
    (value) => {
      const trimmed = value.trim()
      const timer = setTimeout(() => setDebouncedQuery(trimmed), 200)
      return () => clearTimeout(timer)
    },
  )

  const titles = useQuery(() =>
    orpc.titles.list.queryOptions({
      input: {
        libraryId: props.title.libraryId,
        query: debouncedQuery() || undefined,
        sort: "name",
        limit: 40,
        offset: 0,
      },
    }),
  )
  const candidates = createMemo<TitleSummary[]>(() =>
    titles.isSuccess
      ? titles.data.items.filter((entry) => entry.id !== props.title.id)
      : [],
  )

  const toggle = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const merge = useMutation(() => ({
    mutationFn: (sourceTitleIds: string[]) =>
      client.titles.mergeVersions({ id: props.title.id, sourceTitleIds }),
    onSuccess: async (updated: Title) => {
      await Promise.all([
        invalidateTitleData(queryClient),
        queryClient.invalidateQueries({ queryKey: orpc.libraries.key() }),
      ])
      toast.success(
        tr("title.merge.done", {
          count: selectedIds().length,
          name: updated.name,
        }),
      )
      props.onClose()
    },
    onError: (cause: Error) => {
      setError(errorMessage(cause))
    },
  }))

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    setError(null)
    if (selectedIds().length === 0) return
    merge.mutate(selectedIds())
  }

  return (
    <form class="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
      <DialogHeader class="shrink-0 border-b px-6 py-4 pr-12">
        <DialogTitle class="text-lg leading-7 font-semibold">
          {tr("title.merge.title")}
        </DialogTitle>
        <DialogDescription class="mt-0.5">
          {tr("title.merge.description", { name: props.title.name })}
        </DialogDescription>
      </DialogHeader>

      <div class="flex min-h-0 flex-1 flex-col gap-3 px-6 pt-4 pb-3">
        <Show when={error()}>
          {(message) => <FormAlert message={message()} />}
        </Show>

        <div class="flex items-center gap-2">
          <div class="relative min-w-0 flex-1">
            <Icon
              icon={Search}
              class="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            />
            <Input
              type="search"
              value={query()}
              placeholder={tr("title.merge.searchPlaceholder")}
              aria-label={tr("title.merge.searchPlaceholder")}
              onValueChange={setQuery}
              class="pl-8"
            />
          </div>
          <Show when={selectedIds().length > 0}>
            <Badge variant="secondary">
              {tr("title.merge.selected", { count: selectedIds().length })}
            </Badge>
          </Show>
        </div>

        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-lg border">
          <Show
            when={!titles.isPending}
            fallback={
              <div class="grid flex-1 place-items-center">
                <Spinner class="size-5" />
              </div>
            }
          >
            <Show
              when={candidates().length > 0}
              fallback={
                <p class="text-muted-foreground grid flex-1 place-items-center px-4 text-center text-sm">
                  {tr("title.merge.empty")}
                </p>
              }
            >
              <ul class="divide-y">
                <For each={candidates()} keyed={(entry) => entry.id}>
                  {(entry) => {
                    const checked = () => selectedIds().includes(entry().id)
                    return (
                      <li>
                        <button
                          type="button"
                          disabled={merge.isPending}
                          onClick={() => toggle(entry().id)}
                          aria-pressed={checked() ? "true" : "false"}
                          class={cn(
                            "hover:bg-foreground/[0.06] flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors disabled:opacity-50",
                            checked() && "bg-primary/10",
                          )}
                        >
                          <span
                            class={cn(
                              "relative aspect-[2/3] w-9 shrink-0 overflow-hidden rounded border",
                              tone(entry().id),
                            )}
                          >
                            <Picture
                              sources={present(art(entry().images.poster))}
                            />
                          </span>
                          <span class="min-w-0 flex-1">
                            <span class="block truncate text-sm font-medium">
                              {entry().name}
                            </span>
                            <Show when={entry().year}>
                              <span class="text-muted-foreground block text-xs">
                                {entry().year}
                              </span>
                            </Show>
                          </span>
                          <span
                            class={cn(
                              "grid size-5 shrink-0 place-items-center rounded border transition-colors",
                              checked()
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-foreground/25",
                            )}
                          >
                            <Show when={checked()}>
                              <Icon icon={Check} class="size-3.5" />
                            </Show>
                          </span>
                        </button>
                      </li>
                    )
                  }}
                </For>
              </ul>
            </Show>
          </Show>
        </div>
      </div>

      <DialogFooter class="mx-0 mb-0 shrink-0 border-t px-6 py-4">
        <Button
          type="button"
          variant="ghost"
          disabled={merge.isPending}
          onClick={() => props.onClose()}
        >
          {tr("common.cancel")}
        </Button>
        <Button
          type="submit"
          disabled={selectedIds().length === 0 || merge.isPending}
        >
          <Show when={merge.isPending} fallback={<Icon icon={GitMerge} />}>
            <Spinner class="size-4" />
          </Show>
          {tr("title.merge.submit", { count: selectedIds().length })}
        </Button>
      </DialogFooter>
    </form>
  )
}
