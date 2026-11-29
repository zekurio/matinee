import type { MediaChapter } from "@matinee/contracts"

import { tr } from "@/i18n"

const RESTART_CHAPTER_S = 3

/** Display name for a chapter, falling back to `Chapter N` when unnamed. */
export function chapterTitle(chapter: MediaChapter, index: number): string {
  const title = chapter.title?.trim()
  return title ? title : tr("player.chapters.untitled", { number: index + 1 })
}

/** The chapter active at `seconds`, or null when outside all chapters. */
export function chapterAt(
  chapters: readonly MediaChapter[],
  seconds: number,
): { chapter: MediaChapter; index: number } | null {
  for (let i = chapters.length - 1; i >= 0; i--) {
    const chapter = chapters[i]
    if (!chapter) continue
    if (seconds >= chapter.startSeconds && seconds < chapter.endSeconds) {
      return { chapter, index: i }
    }
  }
  return null
}

/**
 * Target chapter when skipping backward: restarts the current chapter if more
 * than a few seconds into it, else jumps to the previous chapter.
 */
export function previousChapter(
  chapters: readonly MediaChapter[],
  seconds: number,
): { chapter: MediaChapter; index: number } | null {
  if (chapters.length === 0) return null
  const current = chapterAt(chapters, seconds)
  if (current) {
    if (seconds - current.chapter.startSeconds > RESTART_CHAPTER_S) {
      return current
    }
    const prev = chapters[current.index - 1]
    return prev ? { chapter: prev, index: current.index - 1 } : current
  }
  for (let i = chapters.length - 1; i >= 0; i--) {
    const chapter = chapters[i]
    if (chapter && chapter.startSeconds < seconds) {
      return { chapter, index: i }
    }
  }
  return null
}

/** Target chapter when skipping forward, or null at the final chapter. */
export function nextChapter(
  chapters: readonly MediaChapter[],
  seconds: number,
): { chapter: MediaChapter; index: number } | null {
  for (let i = 0; i < chapters.length; i++) {
    const chapter = chapters[i]
    if (chapter && chapter.startSeconds > seconds + 0.5) {
      return { chapter, index: i }
    }
  }
  return null
}
