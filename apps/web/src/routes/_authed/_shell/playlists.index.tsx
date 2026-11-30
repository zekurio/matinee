import type { PlaylistSummary } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useQuery } from "@tanstack/solid-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router"
import { Globe, ListVideo, Lock, Plus } from "lucide"
import { createMemo, createSignal, For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { cardClass, CardText } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { phoneBarButton } from "@/components/phone-nav"
import { Picture, tone } from "@/components/picture"
import { PlaylistFormDialog } from "@/components/playlists/playlist-form-dialog"
import { tr } from "@/i18n"
import { Badge } from "@/kit/badge"
import { Button } from "@/kit/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/kit/empty"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import { formatRuntime } from "@/lib/format"
import { art, present } from "@/lib/media"
import { errorMessage, orpc } from "@/lib/rpc"

export const Route = createFileRoute("/_authed/_shell/playlists/")({
  loader: ({ context: { queryClient } }) =>
    void queryClient.prefetchQuery(orpc.playlists.list.queryOptions()),
  component: PlaylistsPage,
})

const playlistGrid =
  "grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"

function PlaylistsPage() {
  const navigate = useNavigate()
  const [creating, setCreating] = createSignal(false)

  useDocumentTitle(() => tr("playlists.title"))

  const playlists = useQuery(() => orpc.playlists.list.queryOptions())
  const mine = createMemo(() =>
    playlists.isSuccess ? playlists.data.filter((entry) => entry.isOwner) : [],
  )
  const shared = createMemo(() =>
    playlists.isSuccess ? playlists.data.filter((entry) => !entry.isOwner) : [],
  )

  return (
    <div class={cn(pageGutter, "flex flex-col pt-2 sm:pt-5")}>
      <PageHeader
        title={tr("playlists.title")}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Icon icon={Plus} />
            {tr("playlists.create")}
          </Button>
        }
        phoneActions={
          <button
            type="button"
            aria-label={tr("playlists.create")}
            class={phoneBarButton}
            onClick={() => setCreating(true)}
          >
            <Icon icon={Plus} class="size-6" />
          </button>
        }
      />

      <Show
        when={!playlists.isPending}
        fallback={
          <div class={playlistGrid}>
            <For each={[1, 2, 3, 4]}>
              {() => (
                <div>
                  <Skeleton class="aspect-video rounded-md" />
                  <Skeleton class="mt-2 h-4 w-3/4" />
                  <Skeleton class="mt-1 h-3 w-1/2" />
                </div>
              )}
            </For>
          </div>
        }
      >
        <Show
          when={!playlists.isError}
          fallback={
            <Empty class="py-16">
              <EmptyHeader>
                <EmptyTitle>{tr("playlists.loadFailed")}</EmptyTitle>
                <EmptyDescription>
                  {errorMessage(playlists.error)}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
        >
          <Show
            when={playlists.isSuccess && playlists.data.length > 0}
            fallback={
              <Empty class="border border-dashed py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Icon icon={ListVideo} />
                  </EmptyMedia>
                  <EmptyTitle>{tr("playlists.empty")}</EmptyTitle>
                  <EmptyDescription>
                    {tr("playlists.emptyHint")}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button onClick={() => setCreating(true)}>
                    <Icon icon={Plus} />
                    {tr("playlists.create")}
                  </Button>
                </EmptyContent>
              </Empty>
            }
          >
            <div class="flex flex-col gap-8">
              <Show when={mine().length > 0}>
                <section class="flex flex-col gap-3">
                  <Show when={shared().length > 0}>
                    <h2 class="text-lg font-semibold tracking-tight">
                      {tr("playlists.mine")}
                    </h2>
                  </Show>
                  <div class={playlistGrid}>
                    <For each={mine()} keyed={(entry) => entry.id}>
                      {(entry) => <PlaylistCard playlist={entry()} />}
                    </For>
                  </div>
                </section>
              </Show>

              <Show when={shared().length > 0}>
                <section class="flex flex-col gap-3">
                  <h2 class="text-lg font-semibold tracking-tight">
                    {tr("playlists.publicSection")}
                  </h2>
                  <div class={playlistGrid}>
                    <For each={shared()} keyed={(entry) => entry.id}>
                      {(entry) => <PlaylistCard playlist={entry()} />}
                    </For>
                  </div>
                </section>
              </Show>
            </div>
          </Show>
        </Show>
      </Show>

      <PlaylistFormDialog
        open={creating()}
        onOpenChange={setCreating}
        onSaved={(created) =>
          void navigate({
            to: "/playlists/$playlistId",
            params: { playlistId: created.id },
          })
        }
      />
    </div>
  )
}

function PlaylistCard(props: { playlist: PlaylistSummary }) {
  const collage = () =>
    props.playlist.previewArt.length >= 2
      ? props.playlist.previewArt.slice(0, 4)
      : null
  const single = () => art(props.playlist.previewArt[0] ?? null)
  const duration = () => {
    const minutes = Math.round(props.playlist.totalDurationSeconds / 60)
    return minutes > 0 ? formatRuntime(minutes) : null
  }
  const ownerName = () =>
    props.playlist.owner.displayName ?? props.playlist.owner.username
  const secondary = () =>
    [
      tr("playlists.count", { count: props.playlist.itemCount }),
      duration(),
      !props.playlist.isOwner
        ? tr("playlists.by", { name: ownerName() })
        : null,
    ]
      .filter(Boolean)
      .join(" · ")

  return (
    <Link
      to="/playlists/$playlistId"
      params={{ playlistId: props.playlist.id }}
      class={cardClass}
    >
      <div class="relative">
        <Show
          when={collage()}
          fallback={
            <span
              class={cn(
                "group-hover/card:border-foreground/25 relative isolate grid aspect-video place-items-center overflow-hidden rounded-md border shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-[border-color] motion-reduce:transition-none",
                tone(props.playlist.id),
              )}
            >
              <Picture
                sources={present(single())}
                fallback={
                  <Icon
                    icon={ListVideo}
                    class="text-muted-foreground/40 size-8"
                  />
                }
              />
            </span>
          }
        >
          {(artworks) => (
            <span
              class={cn(
                "group-hover/card:border-foreground/25 relative isolate grid aspect-video grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-md border shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-[border-color] motion-reduce:transition-none",
                tone(props.playlist.id),
              )}
            >
              <For each={artworks()}>
                {(item) => (
                  <span class="relative overflow-hidden">
                    <Picture sources={present(art(item))} />
                  </span>
                )}
              </For>
            </span>
          )}
        </Show>
        <Badge
          variant="secondary"
          class="bg-background/85 absolute top-2 left-2 gap-1 text-xs backdrop-blur-xs"
        >
          <Icon icon={props.playlist.isPublic ? Globe : Lock} class="size-3" />
          {props.playlist.isPublic
            ? tr("playlists.publicBadge")
            : tr("playlists.privateBadge")}
        </Badge>
      </div>
      <CardText primary={props.playlist.name} secondary={secondary()} />
    </Link>
  )
}
