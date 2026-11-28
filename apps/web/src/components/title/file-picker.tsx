import type { MediaItem } from "@matinee/contracts"
import { ChevronDown, Film } from "lucide"
import { For } from "solid-js"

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

/**
 * One file in a line: its picture, main audio, and size, as the server
 * words its probe; the server's name for it when it wasn't probed.
 */
function fileLine(item: MediaItem): string {
  const video = item.probe?.video
  const audio = item.probe?.audio
  const main = audio?.find((stream) => stream.default) ?? audio?.[0]
  const picture = [video?.resolution, video?.format, video?.dynamicRange]
    .filter(Boolean)
    .join(" · ")
  return [
    picture || itemLabel(item).title,
    main ? channelLayout(main.layout, main.channels) : null,
    formatBytes(item.sizeBytes),
  ]
    .filter(Boolean)
    .join(" · ")
}

/**
 * Which of a movie's files plays, for a movie with more than one: the one
 * picked in a line, opening a menu of them all, best first as the server
 * orders them.
 */
export function FilePicker(props: {
  files: MediaItem[]
  selected: MediaItem
  onSelect: (file: MediaItem) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`${tr("title.filePick")}, ${fileLine(props.selected)}`}
        class={buttonVariants({
          variant: "outline",
          size: "sm",
          className: "max-w-full self-start",
        })}
      >
        <Icon icon={Film} />
        <span class="min-w-0 truncate">{fileLine(props.selected)}</span>
        <Icon icon={ChevronDown} />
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
                <span class="flex min-w-0 flex-col">
                  <span class="truncate">{fileLine(file())}</span>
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
