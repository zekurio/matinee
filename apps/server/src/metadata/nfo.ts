import { readdir, realpath } from "node:fs/promises"
import { basename, dirname, extname, join, resolve } from "node:path"

import {
  type EpisodeLockableField,
  type TitleKind,
  type TitleLockableField,
  type TitleStatus,
} from "@matinee/contracts"
import type { ExternalIds } from "@matinee/db"

import {
  type LocalMediaFile,
  safeReadLocalFile,
  safeRealPath,
} from "../library/local-artwork"
import { videoContainer } from "../media/mime"
import { isoDate, text, uniqueNames, yearOf } from "./types"

/** Cap NFO reads at 2 MB to guard against corrupt or unrelated files. */
const MAX_NFO_BYTES = 2 * 1024 * 1024

/** Parsed movie or TV show `.nfo` metadata. */
export type NfoTitle = {
  title: string | null
  sortTitle: string | null
  originalTitle: string | null
  overview: string | null
  tagline: string | null
  year: number | null
  releaseDate: string | null
  rating: number | null
  contentRating: string | null
  runtimeMinutes: number | null
  status: TitleStatus | null
  genres: string[]
  studios: string[]
  externalIds: ExternalIds
  lockData: boolean
  lockedFields: TitleLockableField[]
}

/** Parsed episode `.nfo` metadata (`<episodedetails>`). */
export type NfoEpisode = {
  title: string | null
  overview: string | null
  airDate: string | null
  rating: number | null
  runtimeMinutes: number | null
  season: number | null
  episode: number | null
  lockData: boolean
  lockedFields: EpisodeLockableField[]
}

type XmlNode = {
  tag: string
  attrs: Map<string, string>
  text: string
  children: XmlNode[]
}

const NAMED_ENTITIES = new Map<string, string>([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
])

function decodeEntities(raw: string): string {
  if (!raw.includes("&")) return raw
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (match, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const code = Number.parseInt(body.slice(2), 16)
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      if (body.startsWith("#")) {
        const code = Number.parseInt(body.slice(1), 10)
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match
      }
      return NAMED_ENTITIES.get(body.toLowerCase()) ?? match
    },
  )
}

function parseAttributes(raw: string): Map<string, string> {
  const attrs = new Map<string, string>()
  const pattern = /([a-zA-Z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  for (const match of raw.matchAll(pattern)) {
    const name = match[1]?.toLowerCase()
    const value = match[2] ?? match[3] ?? ""
    if (name) attrs.set(name, decodeEntities(value))
  }
  return attrs
}

/**
 * Small, fault-tolerant, zero-dependency XML tree parser for Kodi/Jellyfin
 * `.nfo` files. Handles UTF-8 BOM, XML declarations, comments, CDATA blocks,
 * attributes, self-closing tags, and multiple root `<episodedetails>` blocks.
 */
function parseXmlRoots(input: string): XmlNode[] {
  const src = input.startsWith("\uFEFF") ? input.slice(1) : input
  const roots: XmlNode[] = []
  const stack: XmlNode[] = []
  let pos = 0

  const appendText = (chunk: string) => {
    const top = stack.at(-1)
    if (top) top.text += chunk
  }

  while (pos < src.length) {
    const lt = src.indexOf("<", pos)
    if (lt === -1) {
      appendText(decodeEntities(src.slice(pos)))
      break
    }
    if (lt > pos) {
      appendText(decodeEntities(src.slice(pos, lt)))
    }
    // Comment: <!-- ... -->
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4)
      pos = end === -1 ? src.length : end + 3
      continue
    }
    // CDATA: <![CDATA[ ... ]]>
    if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt + 9)
      if (end === -1) {
        appendText(src.slice(lt + 9))
        break
      }
      appendText(src.slice(lt + 9, end))
      pos = end + 3
      continue
    }
    // Processing instruction: <? ... ?>
    if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt + 2)
      pos = end === -1 ? src.length : end + 2
      continue
    }
    // Doctype / declaration: <! ... >
    if (src.startsWith("<!", lt)) {
      const end = src.indexOf(">", lt + 2)
      pos = end === -1 ? src.length : end + 1
      continue
    }
    // Closing tag: </tag>
    if (src.startsWith("</", lt)) {
      const end = src.indexOf(">", lt + 2)
      if (end === -1) break
      const closing = src
        .slice(lt + 2, end)
        .trim()
        .toLowerCase()
      // Unwind to the matching open tag if present so unclosed inner tags don't break outer ones.
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]?.tag === closing) {
          stack.length = i
          break
        }
      }
      pos = end + 1
      continue
    }
    // Opening or self-closing tag: <tag ...>
    // Respect quoted attribute values that may contain `>`.
    let end = lt + 1
    let quote: string | null = null
    while (end < src.length) {
      const ch = src[end]
      if (quote) {
        if (ch === quote) quote = null
      } else if (ch === '"' || ch === "'") {
        quote = ch
      } else if (ch === ">") {
        break
      }
      end++
    }
    if (end >= src.length) break
    const inner = src.slice(lt + 1, end).trim()
    pos = end + 1
    if (!inner) continue
    const selfClosing = inner.endsWith("/")
    const body = selfClosing ? inner.slice(0, -1).trim() : inner
    const nameMatch = /^([a-zA-Z_][\w:.-]*)/.exec(body)
    if (!nameMatch?.[1]) continue
    const tag = nameMatch[1].toLowerCase()
    const attrSrc = body.slice(nameMatch[1].length)
    const node: XmlNode = {
      tag,
      attrs: attrSrc.includes("=") ? parseAttributes(attrSrc) : new Map(),
      text: "",
      children: [],
    }
    const parent = stack.at(-1)
    if (parent) parent.children.push(node)
    else roots.push(node)
    if (!selfClosing) stack.push(node)
  }

  return roots
}

function child(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((entry) => entry.tag === tag)
}

function children(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((entry) => entry.tag === tag)
}

function childText(node: XmlNode, tag: string): string | null {
  const entry = child(node, tag)
  return entry ? text(entry.text) : null
}

function parseIntInRange(
  raw: string | null,
  min: number,
  max: number,
): number | null {
  if (!raw) return null
  const match = /^(\d+)/.exec(raw.trim())
  if (!match?.[1]) return null
  const value = Number.parseInt(match[1], 10)
  return Number.isInteger(value) && value >= min && value <= max ? value : null
}

function parseRatingNumber(raw: string | null, maxScale = 10): number | null {
  if (!raw) return null
  const parsed = Number.parseFloat(raw.trim())
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  const scaled =
    Number.isFinite(maxScale) && maxScale > 0 && maxScale !== 10
      ? (parsed / maxScale) * 10
      : parsed
  const rounded = Math.round(scaled * 100) / 100
  return rounded >= 0 && rounded <= 10 ? rounded : null
}

/** Read rating from `<ratings><rating default="true"><value>` or legacy `<rating>`. */
function parseRating(root: XmlNode): number | null {
  const ratingsBlock = child(root, "ratings")
  if (ratingsBlock) {
    const entries = children(ratingsBlock, "rating")
    const ordered = [
      ...entries.filter(
        (r) => r.attrs.get("default")?.toLowerCase() === "true",
      ),
      ...entries.filter(
        (r) => r.attrs.get("default")?.toLowerCase() !== "true",
      ),
    ]
    for (const entry of ordered) {
      const maxAttr = entry.attrs.get("max")
      const maxScale = maxAttr ? Number.parseFloat(maxAttr) : 10
      const value =
        parseRatingNumber(childText(entry, "value"), maxScale) ??
        parseRatingNumber(text(entry.text), maxScale)
      if (value !== null) return value
    }
  }
  return parseRatingNumber(childText(root, "rating"))
}

function parseStatus(raw: string | null): TitleStatus | null {
  if (!raw) return null
  switch (raw.trim().toLowerCase()) {
    case "continuing":
    case "returning series":
    case "in production":
    case "airing":
    case "ongoing":
      return "continuing"
    case "ended":
    case "canceled":
    case "cancelled":
    case "finished":
      return "ended"
    case "upcoming":
    case "planned":
    case "announced":
    case "unreleased":
      return "unreleased"
    default:
      return null
  }
}

function parseBool(raw: string | null): boolean {
  if (!raw) return false
  const lower = raw.trim().toLowerCase()
  return lower === "true" || lower === "1"
}

const TITLE_LOCK_MAP = new Map<string, TitleLockableField>([
  ["name", "name"],
  ["title", "name"],
  ["sortname", "sortName"],
  ["sorttitle", "sortName"],
  ["originalname", "originalName"],
  ["originaltitle", "originalName"],
  ["originallanguage", "originalLanguage"],
  ["year", "year"],
  ["productionyear", "year"],
  ["overview", "overview"],
  ["plot", "overview"],
  ["tagline", "tagline"],
  ["genres", "genres"],
  ["genre", "genres"],
  ["rating", "rating"],
  ["communityrating", "rating"],
  ["contentrating", "contentRating"],
  ["officialrating", "contentRating"],
  ["mpaa", "contentRating"],
  ["releasedate", "releaseDate"],
  ["premieredate", "releaseDate"],
  ["premiered", "releaseDate"],
  ["aired", "releaseDate"],
  ["status", "status"],
  ["runtime", "runtimeMinutes"],
  ["runtimeminutes", "runtimeMinutes"],
  ["studios", "studios"],
  ["studio", "studios"],
  ["trailers", "trailers"],
  ["externalids", "externalIds"],
  ["providerids", "externalIds"],
  ["credits", "credits"],
  ["cast", "credits"],
  ["people", "credits"],
  ["poster", "poster"],
  ["backdrop", "backdrop"],
  ["fanart", "backdrop"],
  ["logo", "logo"],
  ["clearlogo", "logo"],
])

const EPISODE_LOCK_MAP = new Map<string, EpisodeLockableField>([
  ["name", "name"],
  ["title", "name"],
  ["overview", "overview"],
  ["plot", "overview"],
  ["airdate", "airDate"],
  ["aired", "airDate"],
  ["premieredate", "airDate"],
  ["premiered", "airDate"],
  ["runtime", "runtimeMinutes"],
  ["runtimeminutes", "runtimeMinutes"],
  ["rating", "rating"],
  ["communityrating", "rating"],
  ["still", "still"],
  ["thumb", "still"],
])

function parseLockedFields<Field extends string>(
  raw: string | null,
  mapping: ReadonlyMap<string, Field>,
): Field[] {
  if (!raw) return []
  const seen = new Set<Field>()
  for (const part of raw.split(/[|,]/)) {
    const mapped = mapping.get(part.trim().toLowerCase())
    if (mapped) seen.add(mapped)
  }
  return [...seen]
}

function normalizeUniqueIdSite(raw: string | undefined): string | null {
  if (!raw) return null
  switch (raw.trim().toLowerCase()) {
    case "tmdb":
    case "themoviedb":
      return "tmdb"
    case "tvdb":
    case "thetvdb":
      return "tvdb"
    case "imdb":
      return "imdb"
    default:
      return null
  }
}

function parseUrlIds(raw: string): ExternalIds {
  const ids: ExternalIds = {}
  const imdb = /imdb\.com\/title\/(tt\d+)/i.exec(raw)
  if (imdb?.[1]) ids.imdb = imdb[1].toLowerCase()
  const tmdb = /themoviedb\.org\/(?:movie|tv)\/(\d+)/i.exec(raw)
  if (tmdb?.[1]) ids.tmdb = tmdb[1]
  const tvdb =
    /thetvdb\.com\/(?:series|movies)\/.*-(\d+)|thetvdb\.com\/\?[^ \r\n]*\bid=(\d+)/i.exec(
      raw,
    )
  const tvdbId = tvdb?.[1] ?? tvdb?.[2]
  if (tvdbId) ids.tvdb = tvdbId
  return ids
}

function extractExternalIds(root: XmlNode, raw: string): ExternalIds {
  const ids: ExternalIds = {}
  const uniqueIds = children(root, "uniqueid")
  // Prefer default="true" entries first when duplicate types appear.
  const ordered = [
    ...uniqueIds.filter(
      (n) => n.attrs.get("default")?.toLowerCase() === "true",
    ),
    ...uniqueIds.filter(
      (n) => n.attrs.get("default")?.toLowerCase() !== "true",
    ),
  ]
  for (const entry of ordered) {
    const site = normalizeUniqueIdSite(entry.attrs.get("type"))
    const value = text(entry.text)
    if (site && value && !ids[site]) ids[site] = value
  }
  const tmdbTag = childText(root, "tmdbid")
  if (tmdbTag && !ids.tmdb) ids.tmdb = tmdbTag
  const tvdbTag = childText(root, "tvdbid")
  if (tvdbTag && !ids.tvdb) ids.tvdb = tvdbTag
  const imdbTag = childText(root, "imdbid")
  if (imdbTag && !ids.imdb) ids.imdb = imdbTag
  const legacyId = childText(root, "id")
  if (legacyId && /^tt\d+$/i.test(legacyId) && !ids.imdb) {
    ids.imdb = legacyId.toLowerCase()
  }
  // Combination NFOs can also append a provider URL after the XML block.
  const fromUrls = parseUrlIds(raw)
  for (const [site, value] of Object.entries(fromUrls)) {
    if (!ids[site]) ids[site] = value
  }
  return ids
}

/**
 * Parse a `movie.nfo`, `<videoStem>.nfo`, or `tvshow.nfo` string into
 * structured metadata. Also supports plain URL-only Kodi parsing NFOs.
 */
export function parseTitleNfo(content: string): NfoTitle | null {
  const roots = parseXmlRoots(content)
  const root =
    roots.find((node) => node.tag === "movie" || node.tag === "tvshow") ?? null

  if (!root) {
    const urlIds = parseUrlIds(content)
    if (Object.keys(urlIds).length === 0) return null
    return {
      title: null,
      sortTitle: null,
      originalTitle: null,
      overview: null,
      tagline: null,
      year: null,
      releaseDate: null,
      rating: null,
      contentRating: null,
      runtimeMinutes: null,
      status: null,
      genres: [],
      studios: [],
      externalIds: urlIds,
      lockData: false,
      lockedFields: [],
    }
  }

  const releaseDate =
    isoDate(childText(root, "premiered")) ??
    isoDate(childText(root, "releasedate")) ??
    isoDate(childText(root, "aired"))
  const year =
    parseIntInRange(childText(root, "year"), 1800, 2200) ?? yearOf(releaseDate)

  return {
    title: childText(root, "title"),
    sortTitle: childText(root, "sorttitle"),
    originalTitle: childText(root, "originaltitle"),
    overview: childText(root, "plot") ?? childText(root, "outline"),
    tagline: childText(root, "tagline"),
    year,
    releaseDate,
    rating: parseRating(root),
    contentRating: childText(root, "mpaa"),
    runtimeMinutes: parseIntInRange(childText(root, "runtime"), 0, 10000),
    status: parseStatus(childText(root, "status")),
    genres: uniqueNames(children(root, "genre").map((node) => node.text)),
    studios: uniqueNames(children(root, "studio").map((node) => node.text)),
    externalIds: extractExternalIds(root, content),
    lockData: parseBool(childText(root, "lockdata")),
    lockedFields: parseLockedFields(
      childText(root, "lockedfields"),
      TITLE_LOCK_MAP,
    ),
  }
}

/**
 * Parse an `<episodeStem>.nfo` string (`<episodedetails>`). When a file
 * contains multiple `<episodedetails>` blocks (multi-episode NFO), picks the
 * block matching `target`, else the first block.
 */
export function parseEpisodeNfo(
  content: string,
  target?: { season?: number; episode?: number },
): NfoEpisode | null {
  const roots = parseXmlRoots(content).filter(
    (node) => node.tag === "episodedetails",
  )
  if (roots.length === 0) return null

  const toEpisode = (root: XmlNode): NfoEpisode => ({
    title: childText(root, "title"),
    overview: childText(root, "plot") ?? childText(root, "outline"),
    airDate:
      isoDate(childText(root, "aired")) ??
      isoDate(childText(root, "premiered")),
    rating: parseRating(root),
    runtimeMinutes: parseIntInRange(childText(root, "runtime"), 0, 10000),
    season: parseIntInRange(childText(root, "season"), 0, 10000),
    episode: parseIntInRange(childText(root, "episode"), 0, 100000),
    lockData: parseBool(childText(root, "lockdata")),
    lockedFields: parseLockedFields(
      childText(root, "lockedfields"),
      EPISODE_LOCK_MAP,
    ),
  })

  const parsed = roots.map(toEpisode)
  if (target?.season !== undefined && target?.episode !== undefined) {
    const exact = parsed.find(
      (entry) =>
        entry.season === target.season && entry.episode === target.episode,
    )
    if (exact) return exact
  }
  return parsed[0] ?? null
}

/** Find a file in `dir` matching one of `candidates` case-insensitively and read it safely. */
async function readFirstNfo(
  dir: string,
  rootReal: string,
  candidates: readonly string[],
  dirListingCache: Map<string, Map<string, string> | null>,
): Promise<string | null> {
  const realDir = await safeRealPath(dir, rootReal)
  if (!realDir) return null
  const cacheKey = `${rootReal}\0${realDir}`
  let listing = dirListingCache.get(cacheKey)
  if (listing === undefined) {
    const entries = await readdir(realDir, { withFileTypes: true }).catch(
      () => null,
    )
    if (!entries) {
      dirListingCache.set(cacheKey, null)
      return null
    }
    listing = new Map<string, string>()
    for (const entry of entries) {
      if (entry.name.toLowerCase().endsWith(".nfo")) {
        listing.set(entry.name.toLowerCase(), join(realDir, entry.name))
      }
    }
    dirListingCache.set(cacheKey, listing)
  }
  if (!listing) return null
  for (const name of candidates) {
    const path = listing.get(name.toLowerCase())
    if (!path) continue
    const bytes = await safeReadLocalFile(path, rootReal, MAX_NFO_BYTES)
    if (bytes) return new TextDecoder("utf-8").decode(bytes)
  }
  return null
}

/**
 * Discover and parse a title's `.nfo` file safely inside the library root:
 * - Movies in a folder: `<videoStem>.nfo`, then `movie.nfo`.
 * - Loose movie files: `<videoStem>.nfo` only.
 * - Shows: `tvshow.nfo` inside the show folder.
 */
export async function discoverTitleNfo(options: {
  kind: TitleKind
  titlePath: string
  files: readonly LocalMediaFile[]
}): Promise<NfoTitle | null> {
  if (options.files.length === 0) return null
  const mainFiles = options.files.filter((file) => file.role === "main")
  const primaryFiles = mainFiles.length > 0 ? mainFiles : options.files
  const hasDedicatedFolder = !videoContainer(basename(options.titlePath))
  const cache = new Map<string, Map<string, string> | null>()

  const rootReals = new Map<string, string | null>()
  const rootRealOf = async (rootPath: string): Promise<string | null> => {
    if (rootReals.has(rootPath)) return rootReals.get(rootPath) ?? null
    const real = await realpath(rootPath).catch(() => null)
    rootReals.set(rootPath, real)
    return real
  }

  if (options.kind === "show") {
    if (!hasDedicatedFolder) return null
    for (const rootPath of new Set(options.files.map((f) => f.rootPath))) {
      const rootReal = await rootRealOf(rootPath)
      if (!rootReal) continue
      const titleDir = resolve(rootPath, options.titlePath)
      const xml = await readFirstNfo(titleDir, rootReal, ["tvshow.nfo"], cache)
      if (!xml) continue
      const parsed = parseTitleNfo(xml)
      if (parsed) return parsed
    }
    return null
  }

  // Movie: prefer `<videoStem>.nfo` next to the primary video file first.
  for (const file of primaryFiles) {
    const rootReal = await rootRealOf(file.rootPath)
    if (!rootReal) continue
    const fileStem = basename(file.filePath, extname(file.filePath))
    const xml = await readFirstNfo(
      dirname(file.filePath),
      rootReal,
      [`${fileStem}.nfo`],
      cache,
    )
    if (!xml) continue
    const parsed = parseTitleNfo(xml)
    if (parsed) return parsed
  }

  // Dedicated movie folder fallback: `movie.nfo`.
  if (hasDedicatedFolder) {
    for (const rootPath of new Set(options.files.map((f) => f.rootPath))) {
      const rootReal = await rootRealOf(rootPath)
      if (!rootReal) continue
      const titleDir = resolve(rootPath, options.titlePath)
      const xml = await readFirstNfo(titleDir, rootReal, ["movie.nfo"], cache)
      if (!xml) continue
      const parsed = parseTitleNfo(xml)
      if (parsed) return parsed
    }
  }

  return null
}

/**
 * Discover and parse `<episodeStem>.nfo` files beside main episode files,
 * keyed by `${season}x${episode}`.
 */
export async function discoverEpisodeNfos(
  files: readonly LocalMediaFile[],
): Promise<Map<string, NfoEpisode>> {
  const result = new Map<string, NfoEpisode>()
  const cache = new Map<string, Map<string, string> | null>()
  const rootReals = new Map<string, string | null>()
  const rootRealOf = async (rootPath: string): Promise<string | null> => {
    if (rootReals.has(rootPath)) return rootReals.get(rootPath) ?? null
    const real = await realpath(rootPath).catch(() => null)
    rootReals.set(rootPath, real)
    return real
  }

  for (const file of files) {
    if (
      file.role !== "main" ||
      file.seasonNumber === null ||
      file.episodeNumber === null
    ) {
      continue
    }
    const key = `${file.seasonNumber}x${file.episodeNumber}`
    if (result.has(key)) continue
    const rootReal = await rootRealOf(file.rootPath)
    if (!rootReal) continue
    const fileStem = basename(file.filePath, extname(file.filePath))
    const xml = await readFirstNfo(
      dirname(file.filePath),
      rootReal,
      [`${fileStem}.nfo`],
      cache,
    )
    if (!xml) continue
    const parsed = parseEpisodeNfo(xml, {
      season: file.seasonNumber,
      episode: file.episodeNumber,
    })
    if (parsed) result.set(key, parsed)
  }
  return result
}
