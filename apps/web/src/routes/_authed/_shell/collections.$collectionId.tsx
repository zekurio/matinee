import type {
  Availability,
  CatalogTitleSummary,
  Collection,
  CollectionEntry,
  CollectionItem,
} from "@matinee/contracts"
import type { t } from "@matinee/contracts/schema"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudOff,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { CatalogCard } from "@/components/catalog/catalog-card"
import {
  applyAvailability,
  liveEntry,
  refKey,
  useLiveAvailability,
} from "@/components/catalog/catalog-data"
import { CollectionFormDialog } from "@/components/collections/collection-form-dialog"
import { posterGrid } from "@/components/library/library-states"
import { PosterArt, PosterCard } from "@/components/media-item"
import { useDocumentTitle } from "@/components/page-header"
import { ItemTopBar } from "@/components/phone-nav"
import { Picture, tone } from "@/components/picture"
import { HeaderOverview } from "@/components/title/header-overview"
import { DetailHero, titlePoster } from "@/components/title/title-header"
import { TitleSkeleton } from "@/components/title/title-page"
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
import { formatRuntime } from "@/lib/format"
import { art, present } from "@/lib/media"
import { can } from "@/lib/permissions"
import { client, errorMessage, orpc } from "@/lib/rpc"

type MissingSummary = t.infer<typeof CatalogTitleSummary>
type AskableMissing = { item: MissingSummary; availability: Availability }

function entryKey(entry: CollectionEntry): string {
  if (entry.item) return `item:${entry.item.title.id}`
  if (entry.missing) return `missing:${refKey(entry.missing.ref)}`
  return "empty"
}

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
    <div class={[pageGutter, "relative sm:-mt-16"]}>
      <ItemTopBar />
      <Show when={params().collectionId} keyed>
        {(collectionId) => <CollectionLoader collectionId={collectionId} />}
      </Show>
    </div>
  )
}

function CollectionLoader(props: { collectionId: string }) {
  const collection = useQuery(() =>
    orpc.collections.get.queryOptions({
      input: { id: props.collectionId },
    }),
  )
  const data = () => (collection.isSuccess ? collection.data : undefined)

  useDocumentTitle(() => data()?.name ?? tr("collections.title"))

  return (
    <Show when={!collection.isPending} fallback={<TitleSkeleton />}>
      <Show
        when={data()}
        fallback={
          <Empty class="pt-28 pb-16">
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
        {(current) => <CollectionContent collection={current()} />}
      </Show>
    </Show>
  )
}

function CollectionContent(props: { collection: Collection }) {
  const context = Route.useRouteContext()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const mayManage = () => can(context().user, "title.update")

  const [editMode, setEditMode] = createSignal(false)
  const [editing, setEditing] = createSignal(false)
  const [adding, setAdding] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [draggedTitleId, setDraggedTitleId] = createSignal<string | null>(null)
  const itemsEditable = () => mayManage() && editMode()

  const missingEntries = createMemo(() =>
    props.collection.entries.flatMap((entry) =>
      entry.missing ? [entry.missing] : [],
    ),
  )

  const live = useLiveAvailability(() =>
    missingEntries().map((item) => ({ ref: item.ref })),
  )

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.collections.key() })
  }

  const removeCollection = useMutation(() => ({
    mutationFn: (id: string) => client.collections.remove({ id }),
    onSuccess: async () => {
      const name = props.collection.name
      await refresh()
      toast.success(tr("collections.deleted", { name }))
      void navigate({ to: "/collections" })
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const removeItem = useMutation(() => ({
    mutationFn: (titleId: string) =>
      client.collections.removeItem({ id: props.collection.id, titleId }),
    onSuccess: async () => {
      await refresh()
      toast.success(tr("collections.removed", { name: props.collection.name }))
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const reorder = useMutation(() => ({
    mutationFn: (titleIds: string[]) =>
      client.collections.reorder({ id: props.collection.id, titleIds }),
    onSuccess: async () => {
      await refresh()
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const askableMissing = createMemo<AskableMissing[]>(() =>
    missingEntries().flatMap((item) => {
      const availability =
        liveEntry(live(), item.ref)?.availability ?? item.availability
      return availability.action === "ask" || availability.action === "add"
        ? [{ item, availability }]
        : []
    }),
  )

  const directAdd = createMemo(() =>
    askableMissing().some((entry) => entry.availability.action === "add"),
  )

  const requestAll = useMutation(() => ({
    mutationFn: async (targets: AskableMissing[]) => {
      let succeeded = 0
      let direct = false
      let failureMessage: string | null = null
      for (const target of targets) {
        try {
          const asked = await client.requests.ask({ ref: target.item.ref })
          applyAvailability(queryClient, asked.title.ref, asked.availability)
          succeeded++
          if (target.availability.action === "add") direct = true
        } catch (cause) {
          failureMessage = errorMessage(cause)
          break
        }
      }
      void queryClient.invalidateQueries({ queryKey: orpc.catalog.key() })
      void queryClient.invalidateQueries({ queryKey: orpc.requests.mine.key() })
      void queryClient.invalidateQueries({
        queryKey: orpc.collections.get.key(),
      })
      return { succeeded, direct, failureMessage }
    },
    onSuccess: ({ succeeded, direct, failureMessage }) => {
      if (failureMessage !== null) {
        if (succeeded > 0) {
          toast.error(tr("collections.partialMissing", { count: succeeded }), {
            description: failureMessage,
          })
        } else {
          toast.error(failureMessage)
        }
        return
      }
      if (succeeded > 0) {
        toast.success(
          tr(direct ? "collections.addedMissing" : "collections.askedMissing", {
            count: succeeded,
          }),
        )
      }
    },
    onError: (cause) => toast.error(errorMessage(cause)),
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
    () => new Set(props.collection.items.map((entry) => entry.title.id)),
  )

  const backdrop = createMemo(() =>
    present(
      art(props.collection.backdrop, "large"),
      ...props.collection.items.map((entry) =>
        art(entry.title.images.backdrop, "large"),
      ),
    ),
  )

  const poster = () => art(props.collection.poster)
  const collage = () =>
    !poster() && props.collection.previewPosters.length >= 2
      ? props.collection.previewPosters.slice(0, 4)
      : null
  const singlePoster = () =>
    poster() ?? art(props.collection.previewPosters[0] ?? null)

  const facts = createMemo(() => {
    const items = props.collection.items
    const missing = missingEntries()
    const years = [
      ...items.map((entry) => entry.title.year),
      ...missing.map((entry) => entry.year),
    ].filter((year): year is number => year !== null)
    const yearSpan =
      years.length > 0
        ? (() => {
            const min = Math.min(...years)
            const max = Math.max(...years)
            return min === max ? String(min) : `${min}–${max}`
          })()
        : null

    const totalParts = items.length + missing.length
    const countText =
      missing.length > 0
        ? tr("collections.progress", {
            have: items.length,
            total: totalParts,
          })
        : tr("collections.count", { count: items.length })

    const watchedCount = items.filter((entry) => entry.title.watched).length
    const watchedText =
      items.length > 0 && watchedCount > 0
        ? watchedCount === items.length
          ? tr("collections.allWatched")
          : tr("collections.watched", {
              watched: watchedCount,
              total: items.length,
            })
        : null

    const runtimes = items
      .filter((entry) => entry.title.kind === "movie")
      .map((entry) => entry.title.runtimeMinutes)
      .filter((minutes): minutes is number => minutes !== null && minutes > 0)
    const runtimeText =
      items.length > 0 && runtimes.length === items.length
        ? formatRuntime(runtimes.reduce((sum, minutes) => sum + minutes, 0))
        : null

    return [yearSpan, countText, watchedText, runtimeText]
      .filter(Boolean)
      .join(" · ")
  })

  return (
    <>
      <DetailHero
        labelledBy="collection-name"
        toneKey={props.collection.id}
        backdrop={backdrop()}
        artClass={titlePoster}
        art={
          <Show
            when={collage()}
            fallback={
              <PosterArt
                name={props.collection.name}
                toneKey={props.collection.id}
                poster={singlePoster()}
              />
            }
          >
            {(posters) => (
              <span
                class={cn(
                  "relative isolate grid aspect-[2/3] grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-md border shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]",
                  tone(props.collection.id),
                )}
              >
                <For each={posters()}>
                  {(item) => (
                    <span class="relative overflow-hidden">
                      <Picture sources={present(art(item))} />
                    </span>
                  )}
                </For>
              </span>
            )}
          </Show>
        }
      >
        <h1
          id="collection-name"
          class="max-sm:text-30px text-2xl leading-[1.1] font-semibold tracking-tight text-balance max-sm:line-clamp-3 max-sm:leading-9 max-sm:font-bold sm:text-4xl lg:text-5xl"
        >
          {props.collection.name}
        </h1>

        <p class="text-foreground/80 mt-2 text-sm">{facts()}</p>

        <Show when={askableMissing().length > 0}>
          <div class="mt-5 flex flex-wrap items-center gap-2">
            <Button
              size="lg"
              disabled={requestAll.isPending}
              onClick={() => requestAll.mutate(askableMissing())}
            >
              <Show when={requestAll.isPending} fallback={<Icon icon={Plus} />}>
                <Spinner class="size-4" />
              </Show>
              {requestAll.isPending
                ? tr(
                    directAdd()
                      ? "collections.addingMissing"
                      : "collections.requestingMissing",
                  )
                : tr(
                    directAdd()
                      ? "collections.addMissing"
                      : "collections.askMissing",
                    { count: askableMissing().length },
                  )}
            </Button>
          </div>
        </Show>

        <Show when={props.collection.overview}>
          <div class="mt-6 max-w-3xl">
            <HeaderOverview
              tagline={null}
              overview={props.collection.overview}
              lines={5}
            />
          </div>
        </Show>
      </DetailHero>

      <div class="mt-8 flex flex-col gap-4 pb-12">
        <Show
          when={mayManage() || (props.collection.stale && !itemsEditable())}
        >
          <div class="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <Show when={props.collection.stale && !itemsEditable()}>
              <p class="text-muted-foreground flex items-center gap-2 text-sm">
                <Icon
                  icon={CloudOff}
                  aria-hidden="true"
                  class="size-4 shrink-0"
                />
                {tr("discover.stale")}
              </p>
            </Show>
            <Show when={mayManage()}>
              <div class="ml-auto flex flex-wrap items-center gap-2">
                <Show
                  when={editMode()}
                  fallback={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setEditMode(true)}
                    >
                      <Icon icon={Pencil} />
                      {tr("collections.edit")}
                    </Button>
                  }
                >
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setAdding(true)}
                  >
                    <Icon icon={Plus} />
                    {tr("collections.addTitles")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(true)}
                  >
                    <Icon icon={Pencil} />
                    {tr("collections.editDetails")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    class="text-destructive hover:text-destructive"
                    onClick={() => setDeleting(true)}
                  >
                    <Icon icon={Trash2} />
                    {tr("collections.delete")}
                  </Button>
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setEditMode(false)
                      setDraggedTitleId(null)
                    }}
                  >
                    <Icon icon={Check} />
                    {tr("collections.done")}
                  </Button>
                </Show>
              </div>
            </Show>
          </div>
        </Show>

        <Show
          when={itemsEditable()}
          fallback={
            <Show
              when={props.collection.entries.length > 0}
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
                <For each={props.collection.entries} keyed={entryKey}>
                  {(entry) => (
                    <Show
                      when={entry().item}
                      fallback={
                        <Show when={entry().missing}>
                          {(missing) => (
                            <CatalogCard
                              title={missing()}
                              absent
                              availability={
                                liveEntry(live(), missing().ref)?.availability
                              }
                            />
                          )}
                        </Show>
                      }
                    >
                      {(item) => <PosterCard title={item().title} />}
                    </Show>
                  )}
                </For>
              </div>
            </Show>
          }
        >
          <Show
            when={props.collection.items.length > 0}
            fallback={
              <Empty class="border border-dashed py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Icon icon={Layers} />
                  </EmptyMedia>
                  <EmptyTitle>{tr("collections.emptyItems")}</EmptyTitle>
                </EmptyHeader>
                <EmptyContent>
                  <Button onClick={() => setAdding(true)}>
                    <Icon icon={Plus} />
                    {tr("collections.addTitles")}
                  </Button>
                </EmptyContent>
              </Empty>
            }
          >
            <div class={posterGrid}>
              <For
                each={props.collection.items}
                keyed={(entry) => entry.title.id}
              >
                {(entry, index) => (
                  <div
                    draggable="true"
                    onDragStart={() => setDraggedTitleId(entry().title.id)}
                    onDragEnd={() => setDraggedTitleId(null)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      dropOn(props.collection.items, entry().title.id)
                    }}
                    class={cn(
                      "flex cursor-grab flex-col gap-1.5 active:cursor-grabbing",
                      draggedTitleId() === entry().title.id && "opacity-50",
                    )}
                  >
                    <PosterCard title={entry().title} />
                    <div class="flex items-center justify-between gap-1">
                      <div class="flex items-center gap-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={tr("collections.moveLeft")}
                          disabled={index() === 0 || reorder.isPending}
                          onClick={() =>
                            moveItem(props.collection.items, index(), -1)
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
                            index() === props.collection.items.length - 1 ||
                            reorder.isPending
                          }
                          onClick={() =>
                            moveItem(props.collection.items, index(), 1)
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
                        onClick={() => removeItem.mutate(entry().title.id)}
                      >
                        <Icon icon={X} class="size-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </Show>
      </div>

      <CollectionFormDialog
        collection={props.collection}
        open={editing()}
        onOpenChange={setEditing}
      />

      <AddTitlesToCollectionDialog
        collectionId={props.collection.id}
        collectionName={props.collection.name}
        existingIds={existingIds()}
        open={adding()}
        onOpenChange={setAdding}
      />

      <AlertDialog open={deleting()} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {tr("collections.deleteTitle", { name: props.collection.name })}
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
              onClick={() => removeCollection.mutate(props.collection.id)}
            >
              {tr("collections.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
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
