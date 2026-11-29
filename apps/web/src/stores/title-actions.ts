import type { MediaItem } from "@matinee/contracts"
import { createSignal } from "solid-js"

/** One menu's dialogs, with accessors retained while they animate closed. */
export function createTitleActionsStore() {
  const [file, setFile] = createSignal<MediaItem | null>(null)
  const [downloading, setDownloading] = createSignal<boolean | null>(null)
  const [titleId, setTitleId] = createSignal<string | null>(null)
  const [identifying, setIdentifying] = createSignal(false)
  const [refreshing, setRefreshing] = createSignal(false)
  const [editingMetadata, setEditingMetadata] = createSignal(false)
  const [editingImages, setEditingImages] = createSignal(false)
  const [segmentsFile, setSegmentsFile] = createSignal<MediaItem | null>(null)
  const [editingSegments, setEditingSegments] = createSignal(false)

  return {
    file,
    downloading,
    titleId,
    identifying,
    refreshing,
    editingMetadata,
    editingImages,
    segmentsFile,
    editingSegments,
    setFile,
    setDownloading,
    setTitleId,
    setIdentifying,
    setRefreshing,
    setEditingMetadata,
    setEditingImages,
    setSegmentsFile,
    setEditingSegments,
  }
}
