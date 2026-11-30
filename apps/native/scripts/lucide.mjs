#!/usr/bin/env node
// Generate Compose vector path data for the kit using the web app's installed
// lucide package. Run with Node 24 after pnpm install; with --check, fail
// instead of writing when Lucide.g.kt is stale.

import { existsSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import {
  parseCodegenArgs,
  syncGeneratedFiles,
} from "../../../tools/codegen/lib.mjs"
import { fail, root } from "../../../tools/lib.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm icons:kotlin",
  description:
    "Generate apps/native/ui-compose/.../kit/Lucide.g.kt from the web app's installed lucide package.",
})

const lucidePath = join(
  root,
  "apps/web/node_modules/lucide/dist/esm/lucide.mjs",
)
if (!existsSync(lucidePath)) {
  fail(
    `lucide not found at ${lucidePath}. Run \`pnpm install\` from the repository root first.`,
  )
}

// The kit's icons, two of them Sonner's status icons.
const resources = {
  activity: "activity",
  arrowLeft: "arrow-left",
  arrowUpDown: "arrow-up-down",
  audioLines: "audio-lines",
  calendar: "calendar",
  calendarClock: "calendar-clock",
  calendarOff: "calendar-off",
  cameraOff: "camera-off",
  captions: "captions",
  check: "check",
  chevronDown: "chevron-down",
  chevronLeft: "chevron-left",
  chevronRight: "chevron-right",
  circleAlert: "circle-alert",
  circleCheck: "circle-check",
  circleSlash: "circle-slash",
  clapperboard: "clapperboard",
  clock: "clock",
  cloudOff: "cloud-off",
  compass: "compass",
  copy: "copy",
  download: "download",
  ellipsis: "ellipsis",
  externalLink: "external-link",
  eyeOff: "eye-off",
  fastForward: "fast-forward:filled",
  film: "film",
  folderPlus: "folder-plus",
  galleryHorizontalEnd: "gallery-horizontal-end",
  gauge: "gauge",
  globe: "globe",
  heart: "heart",
  heartFilled: "heart:filled",
  house: "house",
  image: "image",
  imageUp: "image-up",
  inbox: "inbox",
  info: "info",
  keyRound: "key-round",
  keySquare: "key-square",
  link: "link",
  list: "list",
  listChecks: "list-checks",
  listFilter: "list-filter",
  loaderCircle: "loader-circle",
  libraryBig: "library-big",
  lock: "lock",
  lockOpen: "lock-open",
  logIn: "log-in",
  logOut: "log-out",
  minus: "minus",
  monitor: "monitor",
  network: "network",
  pause: "pause:filled",
  paintbrush: "paintbrush",
  palette: "palette",
  pencil: "pencil",
  pictureInPicture: "picture-in-picture-2",
  play: "play:filled",
  playOutline: "play",
  plus: "plus",
  popcorn: "popcorn",
  refreshCw: "refresh-cw",
  rotateCcw: "rotate-ccw",
  rotateCw: "rotate-cw",
  scale: "scale",
  scanQrCode: "scan-qr-code",
  search: "search",
  searchX: "search-x",
  server: "server",
  settings: "settings",
  share: "share-2",
  shield: "shield",
  shieldCheck: "shield-check",
  skipBack: "skip-back:filled",
  skipForward: "skip-forward:filled",
  smartphone: "smartphone",
  star: "star:filled",
  sun: "sun",
  trash: "trash-2",
  tv: "tv",
  tvPlay: "tv-minimal-play",
  userRound: "user-round",
  users: "users",
  volume: "volume-2",
  volumeX: "volume-x",
  x: "x",
  octagonX: "octagon-x",
  triangleAlert: "triangle-alert",
}

const icons = await import(pathToFileURL(lucidePath).href)

/** @param {string} name */
function iconNodes(name) {
  const exported = name.replace(/(?:^|-)([a-z0-9])/g, (_, c) => c.toUpperCase())
  /** @type {readonly [string, { [attr: string]: string | number }][] | undefined} */
  const nodes = icons[exported]
  if (!nodes) throw new Error(`lucide has no icon ${name}`)
  return nodes
}

/** @param {number} value */
function fmt(value) {
  const rounded = Number(value.toFixed(4))
  return String(Object.is(rounded, -0) ? 0 : rounded)
}

/**
 * Convert a Lucide SVG shape node into an SVG path `d` string that Compose's
 * PathParser understands directly.
 *
 * @param {string} tag
 * @param {{ [attr: string]: string | number }} attrs
 * @returns {string}
 */
function nodeToPath(tag, attrs) {
  /** @param {string} key @param {number} [fallback] */
  const num = (key, fallback = 0) => {
    const raw = attrs[key]
    return raw === undefined ? fallback : Number(raw)
  }
  switch (tag) {
    case "path": {
      const d = String(attrs["d"] ?? "")
      if (!d) throw new Error("lucide path missing d attribute")
      return d
    }
    case "line":
      return `M${fmt(num("x1"))} ${fmt(num("y1"))}L${fmt(num("x2"))} ${fmt(num("y2"))}`
    case "polyline":
    case "polygon": {
      const raw = String(attrs["points"] ?? "").trim()
      const coords = raw
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number)
      if (coords.length < 4 || coords.length % 2 !== 0) {
        throw new Error(`Invalid ${tag} points: ${raw}`)
      }
      const parts = [`M${fmt(coords[0] ?? 0)} ${fmt(coords[1] ?? 0)}`]
      for (let i = 2; i < coords.length; i += 2) {
        parts.push(`L${fmt(coords[i] ?? 0)} ${fmt(coords[i + 1] ?? 0)}`)
      }
      if (tag === "polygon") parts.push("Z")
      return parts.join("")
    }
    case "circle": {
      const cx = num("cx")
      const cy = num("cy")
      const r = num("r")
      return `M${fmt(cx - r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx + r)} ${fmt(cy)}A${fmt(r)} ${fmt(r)} 0 1 0 ${fmt(cx - r)} ${fmt(cy)}Z`
    }
    case "ellipse": {
      const cx = num("cx")
      const cy = num("cy")
      const rx = num("rx")
      const ry = num("ry")
      return `M${fmt(cx - rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx + rx)} ${fmt(cy)}A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(cx - rx)} ${fmt(cy)}Z`
    }
    case "rect": {
      const x = num("x")
      const y = num("y")
      const w = num("width")
      const h = num("height")
      const rawRx = attrs["rx"] !== undefined ? num("rx") : num("ry")
      const rawRy = attrs["ry"] !== undefined ? num("ry") : rawRx
      const rx = Math.min(rawRx, w / 2)
      const ry = Math.min(rawRy, h / 2)
      if (rx <= 0 && ry <= 0) {
        return `M${fmt(x)} ${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`
      }
      return [
        `M${fmt(x + rx)} ${fmt(y)}`,
        `H${fmt(x + w - rx)}`,
        `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w)} ${fmt(y + ry)}`,
        `V${fmt(y + h - ry)}`,
        `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w - rx)} ${fmt(y + h)}`,
        `H${fmt(x + rx)}`,
        `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(y + h - ry)}`,
        `V${fmt(y + ry)}`,
        `A${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + rx)} ${fmt(y)}`,
        "Z",
      ].join("")
    }
    default:
      throw new Error(`Unsupported lucide SVG tag: ${tag}`)
  }
}

/** @param {string} value */
function quote(value) {
  return JSON.stringify(value).replaceAll("$", "\\$")
}

/** @param {readonly [string, string]} pair */
function entry([field, resource]) {
  const parts = resource.split(":")
  const [name = "", variant] = parts
  if (parts.length > 2 || (variant !== undefined && variant !== "filled")) {
    throw new Error(`Invalid icon variant in ${field}: "${resource}"`)
  }
  const filled = variant === "filled"
  const paths = iconNodes(name).map(([tag, attrs]) => nodeToPath(tag, attrs))
  const pathList = paths.map(quote).join(", ")
  const fillArg = filled ? ", filled = true" : ""
  return `    val ${field}: LucideIcon = LucideIcon(${quote(field)}, listOf(${pathList})${fillArg})`
}

const entries = Object.entries(resources).map(entry)
const source = `// Generated by apps/native/scripts/lucide.mjs from lucide (ISC license).
// Run: pnpm icons:kotlin
@file:Suppress("unused", "MaxLineLength")

package io.github.zekurio.matinee.ui.kit

data class LucideIcon(
    val name: String,
    val paths: List<String>,
    val filled: Boolean = false,
)

object Lucide {
${entries.join("\n")}
}
`

await syncGeneratedFiles(
  [
    [
      "apps/native/ui-compose/src/commonMain/kotlin/io/github/zekurio/matinee/ui/kit/Lucide.g.kt",
      source,
    ],
  ],
  { check, rerun: "pnpm icons:kotlin" },
)
