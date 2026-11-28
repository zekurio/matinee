import type { AudioTrackDetail } from "@matinee/contracts"

// Other ways a track title may say a layout.
const LAYOUT_ALIASES = new Map([
  ["Mono", ["1.0"]],
  ["Stereo", ["2.0"]],
])

/**
 * `E-AC-3 · 5.1`, `AAC · Stereo`, without what the track's title already
 * says. Jellyfin does the same.
 */
export function audioDetail(stream: {
  title: string | null
  codec: string
  format: string
  channels: number | null
  layout: string | null
}): AudioTrackDetail {
  const title = stream.title?.toLowerCase() ?? ""
  const says = (names: string[]) =>
    names.some((name) => title.includes(name.toLowerCase()))
  const layout = stream.layout
  return {
    format: says([stream.format, stream.codec]) ? null : stream.format,
    layout:
      layout && !says([layout, ...(LAYOUT_ALIASES.get(layout) ?? [])])
        ? layout
        : null,
    channels: layout === null && stream.channels ? stream.channels : null,
  }
}
