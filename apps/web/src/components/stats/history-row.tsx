import type { ProfileUser, WatchHistoryEntry } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { Link } from "@tanstack/solid-router"
import { CalendarDays, Check, Film, Pencil, Trash2 } from "lucide"
import { For, Show } from "solid-js"

import { ItemLink, textLink, Thumb } from "@/components/media-item"
import { Picture, tone } from "@/components/picture"
import { UserAvatar } from "@/components/user-avatar"
import { tr } from "@/i18n"
import { Button } from "@/kit/button"
import { Icon } from "@/kit/icon"
import { Skeleton } from "@/kit/skeleton"
import {
  formatDate,
  formatDateTime,
  formatSpan,
  formatWatchTime,
} from "@/lib/format"
import {
  art,
  episodeCode,
  itemLabel,
  landscapeSources,
  present,
} from "@/lib/media"
import { methodName, qualityName } from "@/lib/stats"

import { statsCard } from "./stat-blocks"

export function formatHistoryDate(entry: WatchHistoryEntry): string {
  if (entry.precision === "none") return tr("profile.history.unknownDate")
  const at = entry.endedAt ?? entry.startedAt
  return entry.precision === "day" ? formatDate(at) : formatDateTime(at)
}

export function formatHistoryDuration(seconds: number): string {
  if (seconds <= 0) return formatWatchTime(0)
  return seconds < 60 ? formatSpan(seconds) : formatWatchTime(seconds)
}

export function historyEntryName(entry: WatchHistoryEntry): string {
  if (entry.item) {
    const label = itemLabel(entry.item)
    const code = episodeCode(entry.item)
    return code ? `${label.showName} · ${code} · ${label.title}` : label.title
  }
  return entry.title?.name ?? tr("profile.history.deletedItem")
}

/**
 * One playback session row shared between a user's watch history page and
 * the server-wide admin playback activity log.
 */
export function HistoryRow(props: {
  entry: WatchHistoryEntry
  /** Shown on server-wide activity rows so admins see who played the item. */
  user?: ProfileUser
  canEdit?: boolean
  onEdit?: () => void
  onDelete?: () => void
}) {
  const item = () => props.entry.item
  const title = () => props.entry.title
  const label = () => {
    const current = item()
    return current ? itemLabel(current) : null
  }
  const code = () => {
    const current = item()
    return current ? episodeCode(current) : null
  }
  return (
    <li class="flex items-center gap-3 px-4 py-3 sm:gap-4">
      <div class="w-24 shrink-0 sm:w-32">
        <Show
          when={item()}
          fallback={
            <div
              class={[
                "relative grid aspect-video place-items-center overflow-hidden rounded-md border",
                tone(title()?.id ?? props.entry.id),
              ]}
            >
              <Picture
                sources={present(
                  art(title()?.images.backdrop),
                  art(title()?.images.poster),
                )}
                fallback={
                  <Icon icon={Film} class="text-muted-foreground/40 size-5" />
                }
              />
            </div>
          }
        >
          {(media) => (
            <ItemLink item={media()} hidden class="block rounded-md">
              <Thumb
                sources={landscapeSources(media())}
                toneKey={label()?.showKey ?? media().id}
                hover={false}
                class="w-full"
              />
            </ItemLink>
          )}
        </Show>
      </div>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Show
            when={item()}
            fallback={
              <Show
                when={title()}
                fallback={
                  <span class="text-muted-foreground truncate text-sm font-medium">
                    {tr("profile.history.deletedItem")}
                  </span>
                }
              >
                {(found) => (
                  <Link
                    to="/titles/$titleId"
                    params={{ titleId: found().id }}
                    class={[textLink, "truncate text-sm font-medium"]}
                  >
                    {found().name}
                  </Link>
                )}
              </Show>
            }
          >
            {(media) => (
              <Show
                when={code()}
                fallback={
                  <ItemLink
                    item={media()}
                    label={label()?.title}
                    class={cn(textLink, "truncate text-sm font-medium")}
                  >
                    {label()?.title}
                  </ItemLink>
                }
              >
                {(epCode) => (
                  <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm">
                    <Show
                      when={media().title}
                      fallback={
                        <span class="truncate font-medium">
                          {label()?.showName}
                        </span>
                      }
                    >
                      {(show) => (
                        <Link
                          to="/titles/$titleId"
                          params={{ titleId: show().id }}
                          class={cn(textLink, "truncate font-medium")}
                        >
                          {label()?.showName}
                        </Link>
                      )}
                    </Show>
                    <span class="text-muted-foreground">·</span>
                    <ItemLink
                      item={media()}
                      label={label()?.title}
                      class={cn(textLink, "text-muted-foreground truncate")}
                    >
                      {tr("media.codeTitle", {
                        code: epCode(),
                        title: label()?.title ?? "",
                      })}
                    </ItemLink>
                  </span>
                )}
              </Show>
            )}
          </Show>
        </div>

        <div class="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <Show when={props.user}>
            {(viewer) => (
              <>
                <Link
                  to="/profiles/$username"
                  params={{ username: viewer().username }}
                  class="text-foreground inline-flex items-center gap-1.5 font-medium underline-offset-2 hover:underline"
                >
                  <UserAvatar
                    user={viewer()}
                    class="text-10px size-4 shrink-0"
                  />
                  <span class="truncate">
                    {viewer().displayName ?? viewer().username}
                  </span>
                </Link>
                <span>·</span>
              </>
            )}
          </Show>
          <span class="inline-flex items-center gap-1">
            <Icon icon={CalendarDays} class="size-3.5 shrink-0" />
            {formatHistoryDate(props.entry)}
          </span>
          <span>{`· ${formatHistoryDuration(props.entry.watchedSeconds)}`}</span>
          <Show when={props.entry.client}>
            {(clientName) => <span>{`· ${clientName()}`}</span>}
          </Show>
          <Show when={!props.entry.marked}>
            <span>{`· ${methodName(props.entry.method)}`}</span>
          </Show>
          <Show when={props.entry.quality}>
            {(quality) => <span>{`· ${qualityName(quality())}`}</span>}
          </Show>
          <Show when={props.entry.completed}>
            <span class="bg-primary/15 text-primary inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-medium">
              <Icon icon={Check} class="size-3" />
              {tr("profile.history.completed")}
            </span>
          </Show>
          <Show when={props.entry.marked}>
            <span class="bg-foreground/[0.08] text-muted-foreground rounded px-1.5 py-0.5">
              {tr("profile.history.marked")}
            </span>
          </Show>
        </div>
      </div>

      <Show when={props.canEdit && (props.onEdit || props.onDelete)}>
        <div class="flex shrink-0 items-center gap-1">
          <Show when={props.onEdit}>
            {(edit) => (
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("profile.history.editDate")}
                title={tr("profile.history.editDate")}
                onClick={edit()}
              >
                <Icon icon={Pencil} class="size-4" />
              </Button>
            )}
          </Show>
          <Show when={props.onDelete}>
            {(remove) => (
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("profile.history.delete")}
                title={tr("profile.history.delete")}
                onClick={remove()}
              >
                <Icon icon={Trash2} class="size-4" />
              </Button>
            )}
          </Show>
        </div>
      </Show>
    </li>
  )
}

export function HistoryListSkeleton(props: { count?: number }) {
  return (
    <ul class={[statsCard, "divide-y"]} aria-hidden="true">
      <For each={Array.from({ length: props.count ?? 8 })}>
        {() => (
          <li class="flex items-center gap-4 px-4 py-3">
            <Skeleton class="aspect-video w-24 shrink-0 rounded-md sm:w-32" />
            <div class="flex flex-1 flex-col gap-2">
              <Skeleton class="h-4 w-1/2" />
              <Skeleton class="h-3 w-1/3" />
            </div>
          </li>
        )}
      </For>
    </ul>
  )
}
