import type { JSX } from "@solidjs/web"

import type {
  SubtitleBackground,
  SubtitleColor,
  SubtitleEdge,
} from "@/stores/player-preferences"

/** How subtitles look, from Settings, Playback. */
export type SubtitleLook = {
  scale: number
  color: SubtitleColor
  background: SubtitleBackground
  edge: SubtitleEdge
}

// The phone app's colors, from its player_preferences.dart.
const COLORS = new Map<SubtitleColor, string>([
  ["white", "#ffffff"],
  ["yellow", "#ffe14d"],
  ["cyan", "#6ce5ff"],
  ["green", "#7cf29a"],
])

const BACKGROUNDS = new Map<SubtitleBackground, string>([
  ["none", "transparent"],
  ["shaded", "rgb(0 0 0 / 0.45)"],
  ["black", "#000000"],
])

// `::cue` doesn't take -webkit-text-stroke, so the outline is stacked
// shadows, with the soft one under it.
const EDGES = new Map<SubtitleEdge, string>([
  ["shadow", "0 2px 6px rgb(0 0 0 / 0.8)"],
  [
    "outline",
    "-1px -1px 0 rgb(0 0 0 / 0.85), 1px -1px 0 rgb(0 0 0 / 0.85), -1px 1px 0 rgb(0 0 0 / 0.85), 1px 1px 0 rgb(0 0 0 / 0.85), 0 2px 6px rgb(0 0 0 / 0.8)",
  ],
  ["none", "none"],
])

/**
 * The variables the `video::cue` rule in globals.css reads. The PGS layer
 * takes the scale too; ASS keeps the file's own styles.
 */
export function cueStyle(look: SubtitleLook): JSX.CSSProperties {
  return {
    "--cue-scale": String(look.scale),
    "--cue-color": COLORS.get(look.color) ?? "#ffffff",
    "--cue-background": BACKGROUNDS.get(look.background) ?? "transparent",
    "--cue-shadow": EDGES.get(look.edge) ?? "none",
  }
}
