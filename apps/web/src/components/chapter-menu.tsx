import type { MediaChapter } from "@matinee/contracts"
import { List } from "lucide"
import { createMemo, Show } from "solid-js"

import { formatTime } from "@/components/player-format"
import { tr } from "@/i18n"
import { selectNow, usePlayerStore, usePlayerStoreApi } from "@/stores/player"

import { chapterAt, chapterTitle } from "./chapters"
import { controlButtonClass } from "./player-controls"
import { type MenuSection, PlayerMenu } from "./player-menu"

/** Popover / drawer menu listing the file's chapters with timestamps. */
export function ChapterMenu(props: {
  chapters: readonly MediaChapter[]
  onSeek: (to: number) => void
  container: () => HTMLElement | undefined
}) {
  const actions = usePlayerStoreApi().getState()
  const openMenu = usePlayerStore((state) => state.openMenu)
  const now = usePlayerStore(selectNow)

  const currentIndex = createMemo(() => chapterAt(props.chapters, now())?.index)

  const section = createMemo<MenuSection>(() => ({
    title: tr("player.menu.chapters"),
    value: currentIndex() === undefined ? "" : String(currentIndex()),
    choices: props.chapters.map((chapter, index) => ({
      id: String(index),
      label: chapterTitle(chapter, index),
      detail: formatTime(chapter.startSeconds),
    })),
    onSelect: (id) => {
      const target = props.chapters[Number(id)]
      if (target) props.onSeek(target.startSeconds)
    },
    empty: tr("player.chapters.empty"),
  }))

  return (
    <Show when={props.chapters.length > 0}>
      <PlayerMenu
        label={tr("player.menu.chapters")}
        open={openMenu() === "chapters"}
        onOpenChange={(open) => actions.setMenuOpen("chapters", open)}
        container={props.container}
        triggerClass={controlButtonClass}
        icon={List}
        sections={[section()]}
      />
    </Show>
  )
}
