import type { MediaItem, PlaylistSummary } from "@matinee/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query"
import { Globe, ListVideo, Lock, Plus } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"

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

/** Dialog to append a media file to one of the viewer's playlists or create a new one. */
export function AddToPlaylistDialog(props: {
  item: MediaItem
  name: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [newName, setNewName] = createSignal("")

  const playlists = useQuery(() => ({
    ...orpc.playlists.list.queryOptions(),
    enabled: props.open,
  }))

  const ownPlaylists = createMemo(() =>
    playlists.isSuccess ? playlists.data.filter((entry) => entry.isOwner) : [],
  )

  const addTo = useMutation(() => ({
    mutationFn: async (playlist: PlaylistSummary) => {
      await client.playlists.addItems({
        id: playlist.id,
        mediaItemIds: [props.item.id],
      })
      return playlist.name
    },
    onSuccess: async (name) => {
      await queryClient.invalidateQueries({
        queryKey: orpc.playlists.key(),
      })
      toast.success(tr("playlists.added", { name }))
      props.onOpenChange(false)
    },
    onError: (cause: unknown) => toast.error(errorMessage(cause)),
  }))

  const createAndAdd = useMutation(() => ({
    mutationFn: (name: string) =>
      client.playlists.create({
        name,
        isPublic: false,
        mediaItemIds: [props.item.id],
      }),
    onSuccess: async (created) => {
      setNewName("")
      await queryClient.invalidateQueries({
        queryKey: orpc.playlists.key(),
      })
      toast.success(tr("playlists.added", { name: created.name }))
      props.onOpenChange(false)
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
          <DialogTitle>{tr("playlists.addToTitle")}</DialogTitle>
          <DialogDescription>
            {tr("playlists.addToDescription", { name: props.name })}
          </DialogDescription>
        </DialogHeader>

        <div class="flex max-h-72 flex-col gap-1 overflow-y-auto">
          <Show
            when={!playlists.isPending}
            fallback={<Spinner class="mx-auto my-8 size-5 opacity-60" />}
          >
            <Show
              when={ownPlaylists().length > 0}
              fallback={
                <p class="text-muted-foreground py-6 text-center text-sm">
                  {tr("playlists.empty")}
                </p>
              }
            >
              <For each={ownPlaylists()} keyed={(entry) => entry.id}>
                {(entry) => (
                  <button
                    type="button"
                    disabled={addTo.isPending}
                    onClick={() => addTo.mutate(entry())}
                    class="hover:bg-foreground/[0.06] focus-visible:ring-ring flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors outline-none focus-visible:ring-2"
                  >
                    <Icon
                      icon={ListVideo}
                      class="text-muted-foreground size-4 shrink-0"
                    />
                    <span class="min-w-0 flex-1 truncate font-medium">
                      {entry().name}
                    </span>
                    <Icon
                      icon={entry().isPublic ? Globe : Lock}
                      class="text-muted-foreground size-3.5 shrink-0"
                    />
                    <span class="text-muted-foreground shrink-0 text-xs">
                      {tr("playlists.count", { count: entry().itemCount })}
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
            placeholder={tr("playlists.quickCreate")}
            maxlength={200}
            onValueChange={setNewName}
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={!newName().trim() || createAndAdd.isPending}
          >
            <Icon icon={Plus} />
            {tr("playlists.quickCreateSubmit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
