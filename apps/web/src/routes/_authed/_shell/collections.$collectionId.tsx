import type { CollectionItem } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { CollectionFormDialog } from "@/components/collections/collection-form-dialog"
import { posterGrid } from "@/components/library/library-states"
import { PosterCard } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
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
import { Badge } from "@/kit/badge"
import { Button, buttonVariants } from "@/kit/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/kit/dialog"
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Input } from "@/kit/input"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"

export const Route = createFileRoute(
  "/_authed/_shell/collections/$collectionId",
)({
  loader: ({ context: { queryClient }, params: { collectionId } }) =>
    void queryClient.prefetchQuery(
      orpc.collections.get.queryOptions({ input: { id: collectionId } }),
    ),
  component: CollectionDetailPage,
})

function CollectionDetailPage() {
  const params = Route.useParams()
  return (
    <Show when={params().collectionId} keyed>
      {(collectionId) => <CollectionDetail collectionId={collectionId} />}
    </Show>
  )
}

function CollectionDetail(props: { collectionId: string }) {
  const context = Route.useRouteContext()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const mayManage = () => can(context().user, "title.update")
  const collection = useQuery(() =>
    orpc.collections.get.queryOptions({
      input: { id: props.collectionId },
    }),
  )
  const data = () => (collection.isSuccess ? collection.data : undefined)

  useDocumentTitle(() => data()?.name ?? tr("collections.title"))

  const [editMode, setEditMode] = createSignal(false)
  const [editing, setEditing] = createSignal(false)
  const [adding, setAdding] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [draggedTitleId, setDraggedTitleId] = createSignal<string | null>(null)
  const itemsEditable = () => mayManage() && editMode()

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.collections.key() })
  }

  const removeCollection = useMutation(() => ({
    mutationFn: (id: string) => client.collections.remove({ id }),
    onSuccess: async () => {
      const name = data()?.name ?? ""
      await refresh()
      toast.success(tr("collections.deleted", { name }))
      void navigate({ to: "/collections" })
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const removeItem = useMutation(() => ({
    mutationFn: (titleId: string) =>
      client.collections.removeItem({ id: props.collectionId, titleId }),
    onSuccess: async () => {
      await refresh()
      toast.success(tr("collections.removed", { name: data()?.name ?? "" }))
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const reorder = useMutation(() => ({
    mutationFn: (titleIds: string[]) =>
      client.collections.reorder({ id: props.collectionId, titleIds }),
    onSuccess: async () => {
      await refresh()
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const moveItem = (items: CollectionItem[], index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = items.map((entry) => entry.title.id)
    const a = next[index]
    const b = next[target]
    if (!a || !b) return
    next[index] = b
    next[target] = a
    reorder.mutate(next)
  }

  const dropOn = (items: CollectionItem[], targetTitleId: string) => {
    const sourceTitleId = draggedTitleId()
    setDraggedTitleId(null)
    if (!sourceTitleId || sourceTitleId === targetTitleId) return
    const ids = items.map((entry) => entry.title.id)
    const from = ids.indexOf(sourceTitleId)
    const to = ids.indexOf(targetTitleId)
    if (from < 0 || to < 0) return
    const [moved] = ids.splice(from, 1)
    if (!moved) return
    ids.splice(to, 0, moved)
    reorder.mutate(ids)
  }

  const existingIds = createMemo(
    () => new Set((data()?.items ?? []).map((entry) => entry.title.id)),
  )

  return (
    <div class={cn(pageGutter, "flex flex-col pt-2 sm:pt-5")}>
      <Show
        when={!collection.isPending}
        fallback={<Spinner class="mx-auto my-20 size-7 opacity-60" />}
      >
        <Show
          when={data()}
          fallback={
            <Empty class="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon icon={Layers} />
                </EmptyMedia>
                <EmptyTitle>{tr("collections.notFound")}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Link
                  to="/collections"
                  class={buttonVariants({ variant: "outline" })}
                >
                  {tr("collections.back")}
                </Link>
              </EmptyContent>
            </Empty>
          }
        >
          {(current) => (
            <>
              <PageHeader
                title={current().name}
                description={
                  <span class="inline-flex flex-wrap items-center gap-2">
                    <span>
                      {tr("collections.count", { count: current().itemCount })}
                    </span>
                    <Show when={current().autoGenerated}>
                      <Badge variant="secondary" class="text-xs">
                        {tr("collections.autoBadge")}
                      </Badge>
                    </Show>
                  </span>
                }
                actions={
                  <Show when={mayManage()}>
                    <Show
                      when={editMode()}
                      fallback={
                        <Button
                          variant="outline"
                          onClick={() => setEditMode(true)}
                        >
                          <Icon icon={Pencil} />
                          {tr("collections.edit")}
                        </Button>
                      }
                    >
                      <Button
                        variant="secondary"
                        onClick={() => setAdding(true)}
                      >
                        <Icon icon={Plus} />
                        {tr("collections.addTitles")}
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => setEditing(true)}
                      >
                        <Icon icon={Pencil} />
                        {tr("collections.editDetails")}
                      </Button>
                      <Button
                        variant="ghost"
                        class="text-destructive hover:text-destructive"
                        onClick={() => setDeleting(true)}
                      >
                        <Icon icon={Trash2} />
                        {tr("collections.delete")}
                      </Button>
                      <Button
                        variant="default"
                        onClick={() => {
                          setEditMode(false)
                          setDraggedTitleId(null)
                        }}
                      >
                        <Icon icon={Check} />
                        {tr("collections.done")}
                      </Button>
                    </Show>
                  </Show>
                }
              />

              <Show when={current().overview}>
                {(overview) => (
                  <p class="text-muted-foreground mb-6 max-w-3xl text-sm leading-6">
                    {overview()}
                  </p>
                )}
              </Show>

              <Show
                when={current().items.length > 0}
                fallback={
                  <Empty class="border border-dashed py-16">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Icon icon={Layers} />
                      </EmptyMedia>
                      <EmptyTitle>{tr("collections.emptyItems")}</EmptyTitle>
                    </EmptyHeader>
                    <Show when={mayManage()}>
                      <EmptyContent>
                        <Button onClick={() => setAdding(true)}>
                          <Icon icon={Plus} />
                          {tr("collections.addTitles")}
                        </Button>
                      </EmptyContent>
                    </Show>
                  </Empty>
                }
              >
                <div class={posterGrid}>
                  <For each={current().items} keyed={(entry) => entry.title.id}>
                    {(entry, index) => (
                      <div
                        draggable={itemsEditable() ? "true" : undefined}
                        onDragStart={
                          itemsEditable()
                            ? () => setDraggedTitleId(entry().title.id)
                            : undefined
                        }
                        onDragEnd={
                          itemsEditable()
                            ? () => setDraggedTitleId(null)
                            : undefined
                        }
                        onDragOver={
                          itemsEditable()
                            ? (event) => event.preventDefault()
                            : undefined
                        }
                        onDrop={
                          itemsEditable()
                            ? (event) => {
                                event.preventDefault()
                                dropOn(current().items, entry().title.id)
                              }
                            : undefined
                        }
                        class={cn(
                          "flex flex-col gap-1.5",
                          itemsEditable() &&
                            "cursor-grab active:cursor-grabbing",
                          itemsEditable() &&
                            draggedTitleId() === entry().title.id &&
                            "opacity-50",
                        )}
                      >
                        <PosterCard title={entry().title} />
                        <Show when={itemsEditable()}>
                          <div class="flex items-center justify-between gap-1">
                            <div class="flex items-center gap-0.5">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={tr("collections.moveLeft")}
                                disabled={index() === 0 || reorder.isPending}
                                onClick={() =>
                                  moveItem(current().items, index(), -1)
                                }
                              >
                                <Icon icon={ArrowLeft} class="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                aria-label={tr("collections.moveRight")}
                                disabled={
                                  index() === current().items.length - 1 ||
                                  reorder.isPending
                                }
                                onClick={() =>
                                  moveItem(current().items, index(), 1)
                                }
                              >
                                <Icon icon={ArrowRight} class="size-3.5" />
                              </Button>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={tr("collections.removeItem")}
                              disabled={removeItem.isPending}
                              class="text-muted-foreground hover:text-destructive"
                              onClick={() =>
                                removeItem.mutate(entry().title.id)
                              }
                            >
                              <Icon icon={X} class="size-3.5" />
                            </Button>
                          </div>
                        </Show>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              <CollectionFormDialog
                collection={current()}
                open={editing()}
                onOpenChange={setEditing}
              />

              <AddTitlesToCollectionDialog
                collectionId={current().id}
                collectionName={current().name}
                existingIds={existingIds()}
                open={adding()}
                onOpenChange={setAdding}
              />

              <AlertDialog open={deleting()} onOpenChange={setDeleting}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {tr("collections.deleteTitle", { name: current().name })}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {tr("collections.deleteDescription")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{tr("common.cancel")}</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={removeCollection.isPending}
                      onClick={() => removeCollection.mutate(current().id)}
                    >
                      {tr("collections.delete")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          )}
        </Show>
      </Show>
    </div>
  )
}

function AddTitlesToCollectionDialog(props: {
  collectionId: string
  collectionName: string
  existingIds: ReadonlySet<string>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [query, setQuery] = createSignal("")

  const results = useQuery(() => ({
    ...orpc.titles.browse.queryOptions({
      input: { query: query().trim(), limit: 25 },
    }),
    enabled: props.open && query().trim().length > 0,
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
          <Show when={query().trim().length > 0}>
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
