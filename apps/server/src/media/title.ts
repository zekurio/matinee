import type { ItemLabel, ItemLabelFolder, MediaItem } from "@matinee/contracts"
import type { ExternalIds } from "@matinee/db"

const YEAR = /^(.*?)[\s._([-]+((?:19|20)\d{2})(?:[\s._)\]-]|$)/
const EPISODE =
  /^(.*?)[\s._-]*\b[Ss](\d{1,3})[Ee](\d{1,4})((?:(?:[\s._-]?[Ee]\d{1,4}|-[Ss]\d{1,3}[Ee]\d{1,4})+)|-\d{1,4}(?![0-9pPkK]))?\b/

/** Upper bound on how many episodes one multi-episode file can span. */
const MAX_MULTI_EPISODE_SPAN = 10

function validEpisodeEnd(start: number, end: number): number | null {
  return Number.isInteger(end) &&
    end > start &&
    end - start <= MAX_MULTI_EPISODE_SPAN
    ? end
    : null
}

/**
 * Extract the ending episode number from a multi-episode suffix such as
 * `-E02`, `E02E03`, `-02`, or `-S01E02` (requiring the same season when
 * repeated). Returns null if invalid or past the sanity cap.
 */
function parseRangeTail(
  start: number,
  tail: string | undefined,
  season?: number,
): number | null {
  if (!tail) return null
  if (season !== undefined) {
    const repeatedSeason = /-[Ss](\d{1,3})[Ee](\d{1,4})/g
    let match = repeatedSeason.exec(tail)
    let matchedSeason = false
    let last = -1
    while (match) {
      matchedSeason = true
      if (Number(match[1]) !== season) return null
      last = Number(match[2])
      match = repeatedSeason.exec(tail)
    }
    if (matchedSeason) return validEpisodeEnd(start, last)

    const repeatedX = /-(\d{1,2})x(\d{1,3})/gi
    let xMatch = repeatedX.exec(tail)
    let matchedX = false
    while (xMatch) {
      matchedX = true
      if (Number(xMatch[1]) !== season) return null
      last = Number(xMatch[2])
      xMatch = repeatedX.exec(tail)
    }
    if (matchedX) return validEpisodeEnd(start, last)
  }
  const numbers = tail.match(/\d{1,4}/g)
  const last = numbers?.at(-1)
  return last ? validEpisodeEnd(start, Number(last)) : null
}

function tidy(value: string): string {
  return value
    .replace(/[._]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[\s-]+$/, "")
    .trim()
}

/**
 * A readable title from a file name, without looking anything up.
 * `The.Matrix.1999.1080p.BluRay.mkv` becomes `The Matrix (1999)` and
 * `Show.Name.S01E02.720p.mkv` becomes `Show Name S01E02`.
 */
export function titleFromFilename(filename: string): string {
  const dot = filename.lastIndexOf(".")
  const stem = dot > 0 ? filename.slice(0, dot) : filename

  const episode = EPISODE.exec(stem)
  if (episode) {
    const show = tidy(episode[1] ?? "")
    const season = Number(episode[2])
    const start = Number(episode[3])
    const end = parseRangeTail(start, episode[4], season)
    const startCode = `S${episode[2]?.padStart(2, "0")}E${episode[3]?.padStart(2, "0")}`
    const code =
      end !== null ? `${startCode}-E${String(end).padStart(2, "0")}` : startCode
    return show ? `${show} ${code}` : code
  }

  const year = YEAR.exec(stem)
  if (year && tidy(year[1] ?? "")) {
    return `${tidy(year[1] ?? "")} (${year[2]})`
  }

  return tidy(stem) || stem
}

/** The file name without its extension. */
export function stem(filename: string): string {
  const dot = filename.lastIndexOf(".")
  return dot > 0 ? filename.slice(0, dot) : filename
}

// Sonarr, Radarr, and Jellyfin put ids in folder names:
// `Show (2008) {tvdb-81189}`, `Movie [tmdbid-603]`, `[imdbid-tt0133093]`.
const ID_TAG = /[[{](tmdb|tvdb|imdb)(?:id)?[-=]([a-z0-9]+)[\]}]/gi
// Release groups, quality, and edition tags in brackets.
const BRACKETED = /\[[^\]]*\]|\{[^}]*\}/g
const PAREN_YEAR = /^(.*\S)\s*\(((?:19|20)\d{2})\)/
// The last year-like token, so `Blade.Runner.2049.2017` keeps its 2049.
const BARE_YEAR = /^(.*\S)[\s._-]+((?:19|20)\d{2})(?=[\s._)-]|$)/
// Where scene names stop being the title.
const RELEASE_TAG =
  /[\s._-](?:2160p|1080p|720p|576p|480p|4k|uhd|blu-?ray|bdrip|brrip|web-?dl|webrip|hdtv|dvdrip|remux|x26[45]|h\.?26[45]|hevc)(?=[\s._-]|$)/i

export type ParsedName = {
  name: string
  year: number | null
  ids: ExternalIds
}

/**
 * Name, year, and provider ids from a folder name or file stem.
 * `The.Matrix.1999.1080p.BluRay` reads as The Matrix (1999), and
 * `Breaking Bad (2008) {tvdb-81189}` also yields the TVDB id.
 */
export function parseName(raw: string): ParsedName {
  const ids: ExternalIds = {}
  let rest = raw.replace(ID_TAG, (_, site: string, id: string) => {
    ids[site.toLowerCase()] = id
    return " "
  })
  rest = rest.replace(BRACKETED, " ")

  const tag = RELEASE_TAG.exec(rest)
  if (tag) rest = rest.slice(0, tag.index)

  let year: number | null = null
  const match = PAREN_YEAR.exec(rest) ?? BARE_YEAR.exec(rest)
  if (match?.[1] && match[2]) {
    rest = match[1]
    year = Number(match[2])
  }

  // Scene names use dots for spaces. Names with real spaces keep theirs,
  // so "Mr. Robot" stays as it is.
  const spaced = rest.includes(" ") ? rest.replace(/_+/g, " ") : tidy(rest)
  const name = spaced
    .replace(/\s+/g, " ")
    .replace(/[\s(-]+$/, "")
    .trim()
  return { name: name || raw.trim(), year, ids }
}

const ARTICLE = /^(the|a|an)\s+/

/** Sort key: lowercase, no leading article or punctuation. */
export function sortName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(ARTICLE, "")
}

export type EpisodeNumbers = {
  season: number
  episode: number
  episodeEnd: number | null
  /** True when neither the file name nor a parent folder named a season. */
  absolute: boolean
}

export type SeasonEpisodeRef = { season: number; episode: number }

const SXXEYY =
  /(?:^|[^a-z0-9])s(\d{1,3})[\s._-]?e(\d{1,4})((?:(?:[\s._-]?e\d{1,4}|-s\d{1,3}e\d{1,4})+)|-\d{1,4}(?![0-9pPkK]))?(?![0-9])/i
const NXNN =
  /(?:^|[^0-9a-z])(\d{1,2})x(\d{2,3})((?:(?:[\s._-]?x\d{1,3}|-\d{1,2}x\d{1,3})+)|-\d{1,3}(?![0-9pPkK]))?(?![0-9])/i
const SEASON_FOLDER = /^(?:season|staffel|saison|temporada)[\s._-]*(\d{1,3})$/i
const ORDINAL_SEASON_FOLDER =
  /(?:^|[\s._-])(\d{1,2})(?:st|nd|rd|th)[\s._-]+season$/i
const SHORT_SEASON_FOLDER = /^s(\d{1,3})$/i
const SPECIALS_FOLDER = /^(?:specials?|ovas?)$/i
const EPISODE_WORD =
  /(?:^|[^a-z])(?:e|ep|episode)[\s._-]?(\d{1,4})((?:(?:[\s._-]?(?:e|ep)[\s._-]?\d{1,4})+)|-\d{1,4}(?![0-9pPkK]))?(?![0-9])/i
// "[Group] Show - 012 [1080p]" or "Show - 012-013 [1080p]", common for anime.
const DASH_NUMBER = /\s-\s(\d{1,4})(?:v\d)?(-(\d{1,4})(?:v\d)?)?(?=[\s._[(]|$)/
const LEADING_NUMBER = /^(\d{1,4})(-(\d{1,4}))?(?=[\s._-]|$)/

const PART_NUMERIC =
  /^(.*?)(?:^|[\s._-])(?:cd|disc|disk|dvd|pt|part)[\s._-]?(\d{1,2})$/i
const PART_ALPHA =
  /^(.*?)(?:^|[\s._-])(?:cd|disc|disk|dvd|pt|part)[\s._-]+([a-d])$/i

/**
 * Detect a trailing multi-part stacked file tag (`CD1`, `Part 2`, `pt2`,
 * `Disc 1`, `Disk2`, `Part A`..`D`) and return its 1-based part number plus
 * the remaining base stem. Ignores title words followed by a year such as
 * `The Godfather Part 2 (1974)`.
 */
export function stripPartSuffix(
  fileStem: string,
): { part: number; base: string } | null {
  let cleaned = fileStem.replace(BRACKETED, " ")
  const tag = RELEASE_TAG.exec(cleaned)
  if (tag) cleaned = cleaned.slice(0, tag.index)
  cleaned = cleaned.replace(/[\s._-]+$/, "").trim()
  if (!cleaned) return null

  const numeric = PART_NUMERIC.exec(cleaned)
  if (numeric?.[2]) {
    const part = Number(numeric[2])
    if (part >= 1 && part <= 99) {
      return {
        part,
        base: (numeric[1] ?? "").replace(/[\s._-]+$/, "").trim(),
      }
    }
  }
  const alpha = PART_ALPHA.exec(cleaned)
  if (alpha?.[2]) {
    const part = alpha[2].toLowerCase().charCodeAt(0) - 96
    if (part >= 1 && part <= 4) {
      return {
        part,
        base: (alpha[1] ?? "").replace(/[\s._-]+$/, "").trim(),
      }
    }
  }
  return null
}

/** 1-based part number for stacked files (`CD1`, `Part 2`, `Part A`..`D`), or null. */
export function parsePartNumber(fileStem: string): number | null {
  return stripPartSuffix(fileStem)?.part ?? null
}

function seasonFromFolders(folders: string[]): number | null {
  for (const folder of folders.toReversed()) {
    const name = folder.trim()
    if (SPECIALS_FOLDER.test(name)) return 0
    const match =
      SEASON_FOLDER.exec(name) ??
      ORDINAL_SEASON_FOLDER.exec(name) ??
      SHORT_SEASON_FOLDER.exec(name)
    if (match) return Number(match[1])
  }
  return null
}

function isYear(value: string): boolean {
  return value.length === 4 && /^(?:19|20)\d{2}$/.test(value)
}

/**
 * Map a 1-based absolute episode number into a show's fetched season/episode
 * list (ignoring specials in season 0). Returns null when out of range.
 */
export function mapAbsoluteEpisode(
  absoluteNumber: number,
  episodes: readonly SeasonEpisodeRef[],
): SeasonEpisodeRef | null {
  if (!Number.isInteger(absoluteNumber) || absoluteNumber < 1) return null
  const regular = episodes
    .filter((entry) => entry.season > 0)
    .toSorted((a, b) => a.season - b.season || a.episode - b.episode)
  return regular[absoluteNumber - 1] ?? null
}

/**
 * Season and episode (plus optional multi-episode end) of a file in a show.
 * `S02E05`, `S01E01-E02`, `S01E01E02`, `S01E01-02`, and `2x05-06` in the file
 * name win. Otherwise a `Season 2` / `2nd Season` folder supplies the season
 * (or season 1 is assumed, marked `absolute: true`) and `E05`, `Episode 5`,
 * ` - 05`, or a leading number supplies the episode.
 */
export function episodeNumbers(relativePath: string): EpisodeNumbers | null {
  const parts = relativePath.split("/")
  const file = stem(parts.at(-1) ?? relativePath)

  const sxx = SXXEYY.exec(file)
  if (sxx) {
    const season = Number(sxx[1])
    const episode = Number(sxx[2])
    return {
      season,
      episode,
      episodeEnd: parseRangeTail(episode, sxx[3], season),
      absolute: false,
    }
  }
  const nx = NXNN.exec(file)
  if (nx) {
    const season = Number(nx[1])
    const episode = Number(nx[2])
    return {
      season,
      episode,
      episodeEnd: parseRangeTail(episode, nx[3], season),
      absolute: false,
    }
  }

  const cleaned = file.replace(BRACKETED, " ").trim()
  let number: string | undefined
  let episodeEnd: number | null = null

  const word = EPISODE_WORD.exec(cleaned)
  if (word?.[1]) {
    number = word[1]
    episodeEnd = parseRangeTail(Number(number), word[2])
  } else {
    const dash = DASH_NUMBER.exec(cleaned)
    if (dash?.[1]) {
      number = dash[1]
      episodeEnd = dash[3]
        ? validEpisodeEnd(Number(number), Number(dash[3]))
        : null
    } else {
      const lead = LEADING_NUMBER.exec(cleaned)
      if (lead?.[1]) {
        number = lead[1]
        episodeEnd = lead[3]
          ? validEpisodeEnd(Number(number), Number(lead[3]))
          : null
      }
    }
  }

  if (!number || isYear(number)) return null
  const folderSeason = seasonFromFolders(parts.slice(1, -1))
  return {
    season: folderSeason ?? 1,
    episode: Number(number),
    episodeEnd,
    absolute: folderSeason === null,
  }
}

/** Only the naming inputs, so callers need not build a whole item. */
type LabelSource = Pick<
  MediaItem,
  | "relativePath"
  | "fileTitle"
  | "title"
  | "role"
  | "edition"
  | "seasonNumber"
  | "episodeNumber"
  | "episode"
> & {
  episodeEndNumber?: number | null
  partNumber?: number | null
}

const LABEL_EPISODE =
  /\bS(\d{1,3})E(\d{1,4})((?:(?:[\s._-]?E\d{1,4}|-S\d{1,3}E\d{1,4})+)|-\d{1,4}(?![0-9pPkK]))?\b/i
// Release tags and the extension trail the episode name.
const TRAILER = /\s*(\[.*|\.[a-z0-9]{2,4})$/i
// Inline edition tags like `{edition-Extended}` or `[edition-Extended]`.
const EDITION_TAG = /\s*(?:\{edition-[^}]*\}|\[edition-[^\]]*\])/gi
// Names that say nothing about the episode.
const PLACEHOLDER = /^(tba|tbd|tbc|untitled|episode \d+)$/i
const LABEL_SEASON_FOLDER = /^season\s*0*(\d+)$/i

/** "KILL THE SHADOW" reads as "Kill the Shadow"; mixed case is kept. */
function quietCaps(name: string): string {
  if (name.length <= 3 || name !== name.toUpperCase() || !/[A-Z]/.test(name)) {
    return name
  }
  const small = new Set([
    "a",
    "an",
    "and",
    "at",
    "by",
    "for",
    "in",
    "of",
    "on",
    "or",
    "the",
    "to",
    "vs",
  ])
  return name
    .toLowerCase()
    .split(" ")
    .map((word, i) =>
      i > 0 && small.has(word)
        ? word
        : // The first letter, not the first character: "〔ZERO" becomes "(Zero".
          // Leading punctuation is skipped, but not digits ("9days").
          word.replace(
            /^([^\p{L}\p{N}]*)(\p{L})/u,
            (_, lead: string, letter: string) => lead + letter.toUpperCase(),
          ),
    )
    .join(" ")
}

function pad(n: string | undefined): string {
  return n?.padStart(2, "0") ?? "00"
}

const TRAILING_YEAR = /^(.*\S)\s*\(((?:19|20)\d{2})\)$/

/** Split a trailing "(2024)" off a show name. */
export function splitYear(name: string): {
  showName: string
  year: string | null
} {
  const match = TRAILING_YEAR.exec(name.trim())
  return match
    ? { showName: match[1] ?? name, year: match[2] ?? null }
    : { showName: name, year: null }
}

/** A folder name or a season number for the client to word. */
function folderLabel(name: string): ItemLabelFolder {
  const season = LABEL_SEASON_FOLDER.exec(name.trim())
  if (season) return { name: null, seasonNumber: Number(season[1]) }
  if (/^specials?$/i.test(name.trim())) return { name: null, seasonNumber: 0 }
  return { name, seasonNumber: null }
}

/**
 * Split a file into readable parts from its path alone. Episode files named
 * `Show - S02E01 - Into the Shadow [tags].mkv` read as "Into the Shadow".
 */
function labelFromPath(item: LabelSource): ItemLabel {
  const parts = item.relativePath.split("/")
  const file = parts.at(-1) ?? item.relativePath
  const folders = parts.slice(0, -1)
  const group = folders.join(" / ")
  const groupLabel = folders.map(folderLabel)
  const match = LABEL_EPISODE.exec(file)

  if (!match) {
    const show = folders[0] ?? item.fileTitle
    return {
      show,
      ...splitYear(show),
      showKey: folders[0] ?? item.fileTitle,
      title: item.fileTitle,
      episodeNumber: null,
      untitled: false,
      code: null,
      shortCode: null,
      group,
      groupLabel,
    }
  }

  const season = Number(match[1])
  const episode = Number(match[2])
  const episodeEnd = parseRangeTail(episode, match[3], season)
  const name = file
    .slice((match.index ?? 0) + match[0].length)
    // The extension goes first: after `S01E02.mkv` only `.mkv` is left,
    // which the next line would turn into a name.
    .replace(TRAILER, "")
    .replace(EDITION_TAG, "")
    .replace(/^[\s._-]+/, "")
    .replace(/[._]+/g, " ")
    // Full-width and CJK brackets become parentheses; many UI fonts lack
    // them. Not "[", which TRAILER treats as the start of release tags.
    .replace(/[〔【［（]/g, "(")
    .replace(/[〕】］）]/g, ")")
    .trim()
  const untitled = !name || PLACEHOLDER.test(name)
  const show = folders[0] ?? item.fileTitle.replace(LABEL_EPISODE, "").trim()
  const endSuffix = episodeEnd !== null ? `-E${pad(String(episodeEnd))}` : ""
  return {
    show,
    ...splitYear(show),
    showKey: show,
    title: untitled ? null : quietCaps(name),
    episodeNumber: episode,
    untitled,
    code: `S${pad(match[1])}E${pad(match[2])}${endSuffix}`,
    shortCode: `E${pad(match[2])}${endSuffix}`,
    group,
    groupLabel,
  }
}

/**
 * Readable parts of a file: names from the library's metadata provider
 * where it has them, and from the file and folder names otherwise.
 */
export function itemLabel(item: LabelSource): ItemLabel {
  const parsed = labelFromPath(item)
  const owner = item.title
  if (!owner) return parsed
  const year = owner.year ? String(owner.year) : parsed.year
  const base = {
    ...parsed,
    show: year ? `${owner.name} (${year})` : owner.name,
    showName: owner.name,
    year,
  }
  if (item.role !== "main") {
    return {
      ...base,
      title: item.fileTitle,
      untitled: false,
      episodeNumber: null,
      code: null,
      shortCode: null,
    }
  }
  const withEdition = (name: string) =>
    item.edition ? `${name} · ${item.edition}` : name
  if (owner.kind === "movie") {
    return {
      ...base,
      title: withEdition(owner.name),
      untitled: false,
      code: null,
    }
  }
  const { seasonNumber: season, episodeNumber: number } = item
  if (season === null || number === null) return base
  const name = item.episode?.name?.trim()
  const named = name && !PLACEHOLDER.test(name) ? name : null
  const episodeTitle = named ?? parsed.title
  const episodeEnd =
    item.episodeEndNumber !== undefined &&
    item.episodeEndNumber !== null &&
    item.episodeEndNumber > number
      ? item.episodeEndNumber
      : null
  const endSuffix = episodeEnd !== null ? `-E${pad(String(episodeEnd))}` : ""
  return {
    ...base,
    title: episodeTitle ? withEdition(episodeTitle) : null,
    untitled: !named && parsed.untitled,
    code: `S${pad(String(season))}E${pad(String(number))}${endSuffix}`,
    shortCode: `E${pad(String(number))}${endSuffix}`,
  }
}
