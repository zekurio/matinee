import type { MediaItem } from "@matinee/contracts"
import { cn } from "@matinee/ui/lib/utils"
import { ChevronDown, Film } from "lucide"
import { For, Show } from "solid-js"

import { tr } from "@/i18n"
import { buttonVariants } from "@/kit/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/kit/dropdown-menu"
import { Icon } from "@/kit/icon"
import { formatBytes } from "@/lib/format"
import { channelLayout, itemLabel, timeLeft } from "@/lib/media"

function partLabel(item: MediaItem): string | null {
  return item.partNumber !== null
    ? tr("title.part", { number: String(item.partNumber) })
    : null
}

/**
 * Technical specs of a file: picture, main audio, and size, falling back
 * to the server's title when unprobed and without an edition or part label.
 */
function fileSpecs(item: MediaItem): string {
  const video = item.probe?.video
  const audio = item.probe?.audio
  const main = audio?.find((stream) => stream.default) ?? audio?.[0]
  const picture = [video?.resolution, video?.format, video?.dynamicRange]
    .filter(Boolean)
    .join(" · ")
  return [
    picture ||
      (item.edition || item.partNumber !== null ? null : itemLabel(item).title),
    main ? channelLayout(main.layout, main.channels) : null,
    formatBytes(item.sizeBytes),
  ]
    .filter(Boolean)
    .join(" · ")
}

/** One file in a line, including its part and edition when set. */
export function fileLine(item: MediaItem): string {
  return [partLabel(item), item.edition, fileSpecs(item)]
    .filter(Boolean)
    .join(" · ")
}

/** Short pill label for compact episode version pickers. */
function compactLabel(item: MediaItem, count: number): string {
  const video = item.probe?.video
  const lead = [
    partLabel(item),
    item.edition,
    video?.resolution,
    video?.dynamicRange,
  ]
    .filter(Boolean)
    .join(" · ")
  return lead || tr("title.versions", { count })
}

/**
 * Which file version plays, for a movie or episode with more than one:
 * shows the selected version (with its edition badge when present) and
 * opens a menu of all versions.
 */
export function FilePicker(props: {
  files: MediaItem[]
  selected: MediaItem
  onSelect: (file: MediaItem) => void
  /** `compact` fits in an episode row; `overlay` sits on a card thumbnail. */
  look?: "default" | "compact" | "overlay"
  class?: string
}) {
  const look = () => props.look ?? "default"
  const triggerClass = () => {
    switch (look()) {
      case "overlay":
        return cn(
          "focus-visible:ring-ring inline-flex max-w-[calc(100%-3rem)] items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-xs leading-4 font-medium text-white backdrop-blur-xs transition-colors outline-none hover:bg-black/85 focus-visible:ring-2",
          props.class,
        )
      case "compact":
        return cn(
          buttonVariants({
            variant: "outline",
            size: "xs",
            className: "max-w-full self-start",
          }),
          props.class,
        )
      default:
        return cn(
          buttonVariants({
            variant: "outline",
            size: "sm",
            className: "max-w-full self-start",
          }),
          props.class,
        )
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${tr("title.filePick")}, ${fileLine(props.selected)}`}
        class={triggerClass()}
      >
        <Show
          when={look() === "default"}
          fallback={
            <>
              <span class="min-w-0 truncate">
                {look() === "overlay"
                  ? compactLabel(props.selected, props.files.length)
                  : fileLine(props.selected)}
              </span>
              <Icon icon={ChevronDown} class="size-3 shrink-0 opacity-80" />
            </>
          }
        >
          <Icon icon={Film} />
          <Show when={partLabel(props.selected)}>
            {(part) => (
              <span class="bg-foreground/10 text-foreground shrink-0 rounded px-1.5 text-xs leading-5 font-medium">
                {part()}
              </span>
            )}
          </Show>
          <Show when={props.selected.edition}>
            {(edition) => (
              <span class="bg-foreground/10 text-foreground shrink-0 rounded px-1.5 text-xs leading-5 font-medium">
                {edition()}
              </span>
            )}
          </Show>
          <span class="min-w-0 truncate">{fileSpecs(props.selected)}</span>
          <Icon icon={ChevronDown} />
        </Show>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="w-max max-w-[90vw] min-w-56">
        <DropdownMenuRadioGroup
          aria-label={tr("title.filePick")}
          value={props.selected.id}
          onValueChange={(id: string) => {
            const file = props.files.find((entry) => entry.id === id)
            if (file) props.onSelect(file)
          }}
        >
          <For each={props.files} keyed={(file) => file.id}>
            {(file) => (
              <DropdownMenuRadioItem value={file().id} closeOnSelect>
                <span class="flex min-w-0 flex-col gap-0.5">
                  <span class="flex min-w-0 items-center gap-1.5">
                    <Show when={partLabel(file())}>
                      {(part) => (
                        <span class="bg-foreground/10 text-foreground shrink-0 rounded px-1.5 text-xs leading-4 font-medium">
                          {part()}
                        </span>
                      )}
                    </Show>
                    <Show when={file().edition}>
                      {(edition) => (
                        <span class="bg-foreground/10 text-foreground shrink-0 rounded px-1.5 text-xs leading-4 font-medium">
                          {edition()}
                        </span>
                      )}
                    </Show>
                    <span class="truncate">{fileSpecs(file())}</span>
                  </span>
                  <span class="text-muted-foreground text-xs empty:hidden">
                    {timeLeft(file()) ?? ""}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            )}
          </For>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
