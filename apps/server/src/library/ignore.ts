import type { Dirent } from "node:fs"
import { readdir, readFile, stat } from "node:fs/promises"
import { basename, join, relative, sep } from "node:path"

import { log } from "../log"
import { isIgnored } from "./entries"
import { errorCode, isInside } from "./targets"

/** A compiled line from a `.ignore` file. */
export type IgnoreRule = {
  negated: boolean
  dirOnly: boolean
  anchored: boolean
  pattern: RegExp
}

/** Active `.ignore` rules rooted at the directory containing that file. */
export type IgnoreLayer = {
  dir: string
  rules: readonly IgnoreRule[]
}

/** What `.nomedia` or `.ignore` in one directory instructs the walk to do. */
export type DirectoryIgnore =
  | { kind: "none" }
  | { kind: "skip-all" }
  | { kind: "rules"; layer: IgnoreLayer }
  | { kind: "error" }

/** Result of loading ancestor ignore layers from library root down to `dir`. */
export type AncestorIgnores =
  | { status: "ok"; layers: IgnoreLayer[] }
  | { status: "ignored" }
  | { status: "error"; dir: string }

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Strip unescaped trailing spaces and tabs, matching `.gitignore`. A space
 * preceded by an odd number of backslashes is escaped and kept.
 */
function stripTrailingWhitespace(line: string): string {
  let end = line.length
  while (end > 0) {
    const ch = line[end - 1]
    if (ch !== " " && ch !== "\t") break
    let slashes = 0
    while (end - 2 - slashes >= 0 && line[end - 2 - slashes] === "\\") {
      slashes++
    }
    if (slashes % 2 === 1) break
    end--
  }
  return line.slice(0, end)
}

/** Compile a character class `[...]` if valid, else return null. */
function compileCharClass(
  pattern: string,
  start: number,
): {
  regex: string
  next: number
} | null {
  let end = start + 1
  if (end < pattern.length && (pattern[end] === "!" || pattern[end] === "^")) {
    end++
  }
  if (end < pattern.length && pattern[end] === "]") end++
  while (end < pattern.length && pattern[end] !== "]") {
    if (pattern[end] === "\\" && end + 1 < pattern.length) end += 2
    else end++
  }
  if (end >= pattern.length || pattern[end] !== "]") return null

  const raw = pattern.slice(start + 1, end)
  const negated = raw.startsWith("!") || raw.startsWith("^")
  const content = negated ? raw.slice(1) : raw
  if (content.length === 0) return null
  // Escape unescaped `[` and `]` inside the class body so RegExp compiles cleanly.
  let body = ""
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === "\\" && i + 1 < content.length) {
      body += `\\${content[i + 1]}`
      i++
    } else if (ch === "[" || ch === "]") {
      body += `\\${ch}`
    } else {
      body += ch
    }
  }
  const regex = `(?!/)[${negated ? "^" : ""}${body}]`
  try {
    // Validate the character class (e.g. rejects reversed ranges like `[z-a]`).
    new RegExp(regex)
  } catch {
    return null
  }
  return { regex, next: end + 1 }
}

/** Compile a gitignore glob (without leading `!`, trailing `/`, or leading `/`). */
function compileGlob(pattern: string): RegExp {
  if (pattern === "**") return /^.+$/

  let body = ""
  let i = 0
  while (i < pattern.length) {
    const atSegmentStart = i === 0 || pattern[i - 1] === "/"
    if (atSegmentStart && pattern.slice(i, i + 3) === "**/") {
      while (pattern.slice(i, i + 3) === "**/") i += 3
      body += "(?:.+/)?"
      continue
    }
    if (
      atSegmentStart &&
      i + 2 === pattern.length &&
      pattern.slice(i) === "**"
    ) {
      body += ".+"
      i += 2
      continue
    }
    const ch = pattern[i] ?? ""
    if (ch === "\\") {
      if (i + 1 < pattern.length) {
        body += escapeRegex(pattern[i + 1] ?? "")
        i += 2
      } else {
        body += "\\\\"
        i++
      }
      continue
    }
    if (ch === "*") {
      while (pattern[i] === "*") i++
      body += "[^/]*"
      continue
    }
    if (ch === "?") {
      body += "[^/]"
      i++
      continue
    }
    if (ch === "[") {
      const charClass = compileCharClass(pattern, i)
      if (charClass) {
        body += charClass.regex
        i = charClass.next
        continue
      }
      body += "\\["
      i++
      continue
    }
    body += escapeRegex(ch)
    i++
  }

  return new RegExp(`^${body}$`)
}

/**
 * Parse a `.ignore` file into `.gitignore`-style rules. Blank lines and `#`
 * comments are skipped. An empty returned array means the `.ignore` file has
 * no active patterns and skips its entire directory.
 */
export function parseIgnore(content: string): IgnoreRule[] {
  const clean = content.startsWith("\uFEFF") ? content.slice(1) : content
  const rules: IgnoreRule[] = []

  for (const rawLine of clean.split(/\r?\n/)) {
    const line = stripTrailingWhitespace(rawLine)
    if (!line || line.startsWith("#")) continue

    let negated = false
    let rest = line
    if (rest.startsWith("!")) {
      negated = true
      rest = rest.slice(1)
    }

    let dirOnly = false
    if (rest.endsWith("/")) {
      dirOnly = true
      rest = rest.replace(/\/+$/, "")
    }
    if (!rest) continue

    const anchored = rest.includes("/")
    if (rest.startsWith("/")) rest = rest.slice(1)
    if (!rest) continue

    rules.push({
      negated,
      dirOnly,
      anchored,
      pattern: compileGlob(rest),
    })
  }

  return rules
}

function toPosixRelative(from: string, to: string): string {
  const rel = relative(from, to)
  return sep === "/" ? rel : rel.split(sep).join("/")
}

function ruleMatches(
  rule: IgnoreRule,
  relPath: string,
  isDir: boolean,
): boolean {
  if (rule.dirOnly && !isDir) return false
  if (rule.anchored) return rule.pattern.test(relPath)
  const slash = relPath.lastIndexOf("/")
  const name = slash >= 0 ? relPath.slice(slash + 1) : relPath
  return rule.pattern.test(name)
}

/**
 * True when `absPath` (whose parent directories were already checked) is
 * ignored by the active `layers`, evaluated outermost to innermost.
 */
export function isEntryIgnored(
  layers: readonly IgnoreLayer[],
  absPath: string,
  isDir: boolean,
): boolean {
  let ignored = false
  for (const layer of layers) {
    const rel = toPosixRelative(layer.dir, absPath)
    if (!rel || rel === ".." || rel.startsWith("../")) continue
    for (const rule of layer.rules) {
      if (ruleMatches(rule, rel, isDir)) ignored = !rule.negated
    }
  }
  return ignored
}

/**
 * True when `absPath` or any ancestor directory strictly below `root` is
 * ignored by `layers`. Mirrors gitignore's rule that files inside an ignored
 * directory stay ignored even if a later `!` rule names them.
 */
export function isPathIgnored(
  layers: readonly IgnoreLayer[],
  root: string,
  absPath: string,
  isDir: boolean,
): boolean {
  if (layers.length === 0) return false
  const rel = toPosixRelative(root, absPath)
  if (!rel || rel === ".." || rel.startsWith("../")) return false
  const parts = rel.split("/")
  let current = root
  for (let i = 0; i < parts.length; i++) {
    current = join(current, parts[i] ?? "")
    const entryIsDir = i < parts.length - 1 ? true : isDir
    if (isEntryIgnored(layers, current, entryIsDir)) return true
  }
  return false
}

async function isRegularFile(dir: string, entry: Dirent): Promise<boolean> {
  if (entry.isFile()) return true
  if (!entry.isSymbolicLink()) return false
  const target = await stat(join(dir, entry.name)).catch(() => null)
  return target?.isFile() ?? false
}

function findEntry(
  entries: readonly Dirent[],
  exactLower: string,
): Dirent | undefined {
  return (
    entries.find((entry) => entry.name === exactLower) ??
    entries.find((entry) => entry.name.toLowerCase() === exactLower)
  )
}

/**
 * Read `.nomedia` or `.ignore` in `dir`. When `entries` is supplied from an
 * existing `readdir`, no extra directory read happens. A `.nomedia` file or
 * an empty/comment-only `.ignore` file returns `"skip-all"`.
 */
export async function readDirectoryIgnore(
  dir: string,
  entries?: readonly Dirent[],
): Promise<DirectoryIgnore> {
  let list = entries
  if (!list) {
    try {
      list = await readdir(dir, { withFileTypes: true })
    } catch (cause) {
      log.warn(
        `Couldn't read ${dir} for ignore files (${errorCode(cause) ?? "unknown error"})`,
      )
      return { kind: "error" }
    }
  }

  const nomedia = findEntry(list, ".nomedia")
  if (nomedia && (await isRegularFile(dir, nomedia))) {
    return { kind: "skip-all" }
  }

  const ignoreEntry = findEntry(list, ".ignore")
  if (!ignoreEntry || !(await isRegularFile(dir, ignoreEntry))) {
    return { kind: "none" }
  }

  const ignorePath = join(dir, ignoreEntry.name)
  let content: string
  try {
    content = await readFile(ignorePath, "utf8")
  } catch (cause) {
    if (errorCode(cause) === "ENOENT") return { kind: "none" }
    log.warn(
      `Couldn't read ${ignorePath} (${errorCode(cause) ?? "unknown error"}), keeping its folder's files`,
    )
    return { kind: "error" }
  }

  const rules = parseIgnore(content)
  if (rules.length === 0) return { kind: "skip-all" }
  return { kind: "rules", layer: { dir, rules } }
}

/**
 * Load active `.ignore` rules from `root` down to `dirname(dir)`, never
 * walking above `root`. Returns `"ignored"` if any ancestor has `.nomedia` /
 * an empty `.ignore` or ignores a directory along the path to `dir`
 * (including `dir` itself).
 */
export async function loadAncestorIgnores(
  root: string,
  dir: string,
): Promise<AncestorIgnores> {
  if (!isInside(dir, root)) return { status: "ok", layers: [] }
  const rel = toPosixRelative(root, dir)
  if (!rel) return { status: "ok", layers: [] }

  const segments = rel.split("/")
  const layers: IgnoreLayer[] = []
  let current = root

  for (const segment of segments) {
    const here = await readDirectoryIgnore(current)
    if (here.kind === "error") return { status: "error", dir: current }
    if (here.kind === "skip-all") return { status: "ignored" }
    if (here.kind === "rules") layers.push(here.layer)

    const next = join(current, segment)
    if (isIgnored(basename(next)) || isEntryIgnored(layers, next, true)) {
      return { status: "ignored" }
    }
    current = next
  }

  return { status: "ok", layers }
}
