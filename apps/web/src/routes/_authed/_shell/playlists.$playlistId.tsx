import type { PlaylistEntry } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router"
import {
  ArrowDown,
  ArrowUp,
  Globe,
  GripVertical,
  ListVideo,
  Lock,
  Pencil,
  Play,
  Trash2,
  X,
} from "lucide"
import { createSignal, For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { Thumb } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { PlaylistFormDialog } from "@/components/playlists/playlist-form-dialog"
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Spinner } from "@/kit/spinner"
import { toast } from "@/kit/toast"
import { formatRuntime } from "@/lib/format"
import { episodeCode, itemLabel, landscapeSources } from "@/lib/media"
import { client, errorMessage, orpc } from "@/lib/rpc"

export const Route = createFileRoute("/_authed/_shell/playlists/$playlistId")({
  loader: ({ context: { queryClient }, params: { playlistId } }) =>
    void queryClient.prefetchQuery(
      orpc.playlists.get.queryOptions({ input: { id: playlistId } }),
    ),
  component: PlaylistDetailPage,
})

function PlaylistDetailPage() {
  const params = Route.useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const playlist = useQuery(() =>
    orpc.playlists.get.queryOptions({
      input: { id: params().playlistId },
    }),
  )
  const data = () => (playlist.isSuccess ? playlist.data : undefined)

  useDocumentTitle(() => data()?.name ?? tr("playlists.title"))

  const [editing, setEditing] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)
  const [draggedEntryId, setDraggedEntryId] = createSignal<string | null>(null)

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: orpc.playlists.key() })
  }

  const removePlaylist = useMutation(() => ({
    mutationFn: (id: string) => client.playlists.remove({ id }),
    onSuccess: async () => {
      const name = data()?.name ?? ""
      await refresh()
      toast.success(tr("playlists.deleted", { name }))
      void navigate({ to: "/playlists" })
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const removeItem = useMutation(() => ({
    mutationFn: (entryId: string) =>
      client.playlists.removeItem({ id: params().playlistId, entryId }),
    onSuccess: async () => {
      await refresh()
      toast.success(tr("playlists.removed", { name: data()?.name ?? "" }))
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const reorder = useMutation(() => ({
    mutationFn: (entryIds: string[]) =>
      client.playlists.reorder({ id: params().playlistId, entryIds }),
    onSuccess: async () => {
      await refresh()
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const moveEntry = (items: PlaylistEntry[], index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = items.map((entry) => entry.id)
    const a = next[index]
    const b = next[target]
    if (!a || !b) return
    next[index] = b
    next[target] = a
    reorder.mutate(next)
  }

  const dropOn = (items: PlaylistEntry[], targetEntryId: string) => {
    const sourceEntryId = draggedEntryId()
    setDraggedEntryId(null)
    if (!sourceEntryId || sourceEntryId === targetEntryId) return
    const ids = items.map((entry) => entry.id)
    const from = ids.indexOf(sourceEntryId)
    const to = ids.indexOf(targetEntryId)
    if (from < 0 || to < 0) return
    const [moved] = ids.splice(from, 1)
    if (!moved) return
    ids.splice(to, 0, moved)
    reorder.mutate(ids)
  }

  const playAt = (playlistId: string, itemId: string, index: number) =>
    void navigate({
      to: "/watch/$itemId",
      params: { itemId },
      search: { playlist: playlistId, index },
    })

  return (
    <div class={cn(pageGutter, "flex flex-col pt-2 sm:pt-5")}>
      <Show
        when={!playlist.isPending}
        fallback={<Spinner class="mx-auto my-20 size-7 opacity-60" />}
      >
        <Show
          when={data()}
          fallback={
            <Empty class="py-16">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <Icon icon={ListVideo} />
                </EmptyMedia>
                <EmptyTitle>{tr("playlists.notFound")}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Link
                  to="/playlists"
                  class={buttonVariants({ variant: "outline" })}
                >
                  {tr("playlists.back")}
                </Link>
              </EmptyContent>
            </Empty>
          }
        >
          {(current) => {
            const firstEntry = () => current().items[0]
            const ownerName = () =>
              current().owner.displayName ?? current().owner.username
            const totalMinutes = () =>
              Math.round(current().totalDurationSeconds / 60)
            const totalDuration = () =>
              totalMinutes() > 0 ? formatRuntime(totalMinutes()) : null

            return (
              <>
                <PageHeader
                  title={current().name}
                  description={
                    <span class="inline-flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" class="gap-1 text-xs">
                        <Icon
                          icon={current().isPublic ? Globe : Lock}
                          class="size-3"
                        />
                        {current().isPublic
                          ? tr("playlists.publicBadge")
                          : tr("playlists.privateBadge")}
                      </Badge>
                      <span>
                        {[
                          tr("playlists.count", {
                            count: current().itemCount,
                          }),
                          totalDuration(),
                          !current().isOwner
                            ? tr("playlists.by", { name: ownerName() })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  }
                  actions={
                    <>
                      <Show when={firstEntry()}>
                        {(entry) => (
                          <Button
                            onClick={() =>
                              playAt(current().id, entry().item.id, 0)
                            }
                          >
                            <Icon icon={Play} fill="currentColor" />
                            {tr("playlists.playAll")}
                          </Button>
                        )}
                      </Show>
                      <Show when={current().isOwner}>
                        <Button
                          variant="outline"
                          onClick={() => setEditing(true)}
                        >
                          <Icon icon={Pencil} />
                          {tr("playlists.edit")}
                        </Button>
                        <Button
                          variant="ghost"
                          class="text-destructive hover:text-destructive"
                          onClick={() => setDeleting(true)}
                        >
                          <Icon icon={Trash2} />
                          {tr("playlists.delete")}
                        </Button>
                      </Show>
                    </>
                  }
                />

                <Show when={current().description}>
                  {(description) => (
                    <p class="text-muted-foreground mb-5 max-w-3xl text-sm leading-6">
                      {description()}
                    </p>
                  )}
                </Show>

                <Show when={firstEntry()}>
                  {(entry) => (
                    <div class="mb-4 sm:hidden">
                      <Button
                        class="w-full"
                        onClick={() => playAt(current().id, entry().item.id, 0)}
                      >
                        <Icon icon={Play} fill="currentColor" />
                        {tr("playlists.playAll")}
                      </Button>
                    </div>
                  )}
                </Show>

                <Show
                  when={current().items.length > 0}
                  fallback={
                    <Empty class="border border-dashed py-16">
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <Icon icon={ListVideo} />
                        </EmptyMedia>
                        <EmptyTitle>{tr("playlists.emptyItems")}</EmptyTitle>
                        <EmptyDescription>
                          {tr("playlists.emptyItemsHint")}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  }
                >
                  <ol class="flex max-w-4xl flex-col gap-2">
                    <For each={current().items} keyed={(entry) => entry.id}>
                      {(entry, index) => {
                        const label = () => itemLabel(entry().item)
                        const code = () => episodeCode(entry().item)
                        const duration = () => {
                          const seconds = entry().item.durationSeconds
                          if (!seconds) return null
                          const mins = Math.round(seconds / 60)
                          return mins > 0 ? formatRuntime(mins) : null
                        }
                        const subtitle = () =>
                          [
                            code()
                              ? `${label().showName} · ${code()}`
                              : label().year,
                            duration(),
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        return (
                          <li
                            draggable={current().isOwner ? "true" : undefined}
                            onDragStart={() => setDraggedEntryId(entry().id)}
                            onDragEnd={() => setDraggedEntryId(null)}
                            onDragOver={(event) => {
                              if (current().isOwner) event.preventDefault()
                            }}
                            onDrop={(event) => {
                              if (!current().isOwner) return
                              event.preventDefault()
                              dropOn(current().items, entry().id)
                            }}
                            class={cn(
                              "bg-foreground/[0.02] hover:bg-foreground/[0.04] flex items-center gap-3 rounded-xl border p-2.5 transition-colors",
                              draggedEntryId() === entry().id && "opacity-50",
                            )}
                          >
                            <Show when={current().isOwner}>
                              <Icon
                                icon={GripVertical}
                                class="text-muted-foreground/50 size-4 shrink-0 cursor-grab max-sm:hidden"
                              />
                            </Show>
                            <span class="text-muted-foreground w-6 shrink-0 text-center text-xs tabular-nums">
                              {index() + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                playAt(current().id, entry().item.id, index())
                              }
                              class="group/card flex min-w-0 flex-1 items-center gap-3 text-left outline-none"
                            >
                              <Thumb
                                sources={landscapeSources(entry().item)}
                                toneKey={label().showKey}
                                class="w-28 sm:w-36"
                              />
                              <span class="min-w-0 flex-1">
                                <span class="block truncate text-sm font-medium">
                                  {label().title}
                                </span>
                                <Show when={subtitle()}>
                                  <span class="text-muted-foreground text-13px block truncate">
                                    {subtitle()}
                                  </span>
                                </Show>
                              </span>
                            </button>
                            <div class="flex shrink-0 items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={tr("title.playName", {
                                  name: label().title,
                                })}
                                onClick={() =>
                                  playAt(current().id, entry().item.id, index())
                                }
                              >
                                <Icon icon={Play} fill="currentColor" />
                              </Button>
                              <Show when={current().isOwner}>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={tr("playlists.moveUp")}
                                  disabled={index() === 0 || reorder.isPending}
                                  onClick={() =>
                                    moveEntry(current().items, index(), -1)
                                  }
                                >
                                  <Icon icon={ArrowUp} class="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={tr("playlists.moveDown")}
                                  disabled={
                                    index() === current().items.length - 1 ||
                                    reorder.isPending
                                  }
                                  onClick={() =>
                                    moveEntry(current().items, index(), 1)
                                  }
                                >
                                  <Icon icon={ArrowDown} class="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  aria-label={tr("playlists.removeItem")}
                                  disabled={removeItem.isPending}
                                  class="text-muted-foreground hover:text-destructive"
                                  onClick={() => removeItem.mutate(entry().id)}
                                >
                                  <Icon icon={X} class="size-3.5" />
                                </Button>
                              </Show>
                            </div>
                          </li>
                        )
                      }}
                    </For>
                  </ol>
                </Show>

                <PlaylistFormDialog
                  playlist={current()}
                  open={editing()}
                  onOpenChange={setEditing}
                />

                <AlertDialog open={deleting()} onOpenChange={setDeleting}>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {tr("playlists.deleteTitle", { name: current().name })}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {tr("playlists.deleteDescription")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>
                        {tr("common.cancel")}
                      </AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        disabled={removePlaylist.isPending}
                        onClick={() => removePlaylist.mutate(current().id)}
                      >
                        {tr("playlists.delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            )
          }}
        </Show>
      </Show>
    </div>
  )
}
