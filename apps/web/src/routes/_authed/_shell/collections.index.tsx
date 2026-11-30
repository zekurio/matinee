import type { CollectionSummary } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { useQuery } from "@tanstack/solid-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router"
import { Layers, Plus } from "lucide"
import { createSignal, For, Show } from "solid-js"

import { pageGutter } from "@/components/app-shell"
import { CollectionFormDialog } from "@/components/collections/collection-form-dialog"
import { posterGrid } from "@/components/library/library-states"
import { cardClass, CardText, PosterArt } from "@/components/media-item"
import { PageHeader, useDocumentTitle } from "@/components/page-header"
import { phoneBarButton } from "@/components/phone-nav"
import { Picture, tone } from "@/components/picture"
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
import { art, present } from "@/lib/media"
import { can } from "@/lib/permissions"
import { errorMessage, orpc } from "@/lib/rpc"

export const Route = createFileRoute("/_authed/_shell/collections/")({
  loader: ({ context: { queryClient } }) =>
    void queryClient.prefetchQuery(
      orpc.collections.list.queryOptions({ input: {} }),
    ),
  component: CollectionsPage,
})

function CollectionsPage() {
  const context = Route.useRouteContext()
  const navigate = useNavigate()
  const [creating, setCreating] = createSignal(false)

  useDocumentTitle(() => tr("collections.title"))

  const mayManage = () => can(context().user, "title.update")
  const collections = useQuery(() =>
    orpc.collections.list.queryOptions({ input: {} }),
  )

  return (
    <div class={cn(pageGutter, "flex flex-col pt-2 sm:pt-5")}>
      <PageHeader
        title={tr("collections.title")}
        actions={
          <Show when={mayManage()}>
            <Button onClick={() => setCreating(true)}>
              <Icon icon={Plus} />
              {tr("collections.create")}
            </Button>
          </Show>
        }
        phoneActions={
          <Show when={mayManage()}>
            <button
              type="button"
              aria-label={tr("collections.create")}
              class={phoneBarButton}
              onClick={() => setCreating(true)}
            >
              <Icon icon={Plus} class="size-6" />
            </button>
          </Show>
        }
      />

      <Show
        when={!collections.isPending}
        fallback={
          <div class={posterGrid}>
            <For each={[1, 2, 3, 4, 5, 6]}>
              {() => (
                <div>
                  <Skeleton class="aspect-[2/3] rounded-md" />
                  <Skeleton class="mt-2 h-4 w-3/4" />
                  <Skeleton class="mt-1 h-3 w-1/2" />
                </div>
              )}
            </For>
          </div>
        }
      >
        <Show
          when={!collections.isError}
          fallback={
            <Empty class="py-16">
              <EmptyHeader>
                <EmptyTitle>{tr("collections.loadFailed")}</EmptyTitle>
                <EmptyDescription>
                  {errorMessage(collections.error)}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          }
        >
          <Show
            when={collections.isSuccess && collections.data.length > 0}
            fallback={
              <Empty class="border border-dashed py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Icon icon={Layers} />
                  </EmptyMedia>
                  <EmptyTitle>{tr("collections.empty")}</EmptyTitle>
                  <EmptyDescription>
                    {tr("collections.emptyHint")}
                  </EmptyDescription>
                </EmptyHeader>
                <Show when={mayManage()}>
                  <EmptyContent>
                    <Button onClick={() => setCreating(true)}>
                      <Icon icon={Plus} />
                      {tr("collections.create")}
                    </Button>
                  </EmptyContent>
                </Show>
              </Empty>
            }
          >
            <div class={posterGrid}>
              <For
                each={collections.isSuccess ? collections.data : []}
                keyed={(collection) => collection.id}
              >
                {(collection) => <CollectionCard collection={collection()} />}
              </For>
            </div>
          </Show>
        </Show>
      </Show>

      <CollectionFormDialog
        open={creating()}
        onOpenChange={setCreating}
        onSaved={(created) =>
          void navigate({
            to: "/collections/$collectionId",
            params: { collectionId: created.id },
          })
        }
      />
    </div>
  )
}

function CollectionCard(props: { collection: CollectionSummary }) {
  const poster = () => art(props.collection.poster)
  const collage = () =>
    !poster() && props.collection.previewPosters.length >= 2
      ? props.collection.previewPosters.slice(0, 4)
      : null
  const singlePoster = () =>
    poster() ?? art(props.collection.previewPosters[0] ?? null)

  return (
    <Link
      to="/collections/$collectionId"
      params={{ collectionId: props.collection.id }}
      class={cardClass}
    >
      <div class="relative">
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
                "group-hover/card:border-foreground/25 relative isolate grid aspect-[2/3] grid-cols-2 grid-rows-2 gap-px overflow-hidden rounded-md border shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] transition-[border-color] motion-reduce:transition-none",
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
        <Show when={props.collection.autoGenerated}>
          <Badge
            variant="secondary"
            class="bg-background/85 absolute top-2 left-2 text-xs backdrop-blur-xs"
          >
            {tr("collections.autoBadge")}
          </Badge>
        </Show>
      </div>
      <CardText
        primary={props.collection.name}
        secondary={tr("collections.count", {
          count: props.collection.itemCount,
        })}
      />
    </Link>
  )
}
