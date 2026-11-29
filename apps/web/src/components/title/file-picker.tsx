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

/** The picture, as the server words the file's probe. */
function picture(item: MediaItem): string {
  const video = item.probe?.video
  return [video?.resolution, video?.format, video?.dynamicRange]
    .filter(Boolean)
    .join(" · ")
}

/**
 * What the version is called, as the server names it from the file name,
 * like "1080p" or "Director's Cut". The file named like the movie's
 * folder has no name, so its picture stands in, as in Jellyfin, or the
 * movie's name when it wasn't probed.
 */
function fileName(item: MediaItem): string {
  return item.label.version ?? (picture(item) || itemLabel(item).title)
}

/**
 * The rest of a file: its picture when a name came first, main audio, and
 * size.
 */
function fileDetails(item: MediaItem): string {
  const audio = item.probe?.audio
  const main = audio?.find((stream) => stream.default) ?? audio?.[0]
  return [
    item.label.version ? picture(item) : null,
    main ? channelLayout(main.layout, main.channels) : null,
    formatBytes(item.sizeBytes),
  ]
    .filter(Boolean)
    .join(" · ")
}

/** One file in a line. */
function fileLine(item: MediaItem): string {
  return [fileName(item), fileDetails(item)].filter(Boolean).join(" · ")
}

/**
 * Which of a movie's versions plays, for a movie with more than one: the
 * one picked in a line, opening a menu of them all, best first as the
 * server orders them, each by its name and then its details.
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
                  <span class="truncate">{fileName(file())}</span>
                  <span class="text-muted-foreground text-xs empty:hidden">
                    {[fileDetails(file()), timeLeft(file())]
                      .filter(Boolean)
                      .join(" · ")}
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
