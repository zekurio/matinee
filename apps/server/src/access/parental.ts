import type { AgeLimit, ParentalPolicy, TitleKind } from "@matinee/contracts"

/*
 * Server-enforced parental controls: certification ladders, policy
 * normalization, combining group policies in `mostGenerous`, and resolving a
 * `ParentalPolicy` into exact allowed rating lists for SQL filtering and pure
 * unit-tested checks.
 *
 * Kept pure (no DB or catalog imports) so unit tests and `visible.ts` stay
 * cycle-free. `parental-tmdb.ts` populates live TMDB certification tables when
 * TMDB is configured.
 */

/** Rating codes that represent "not rated" rather than an age tier. */
export const UNRATED_CODES = new Set(["NR", "UR", "NOT RATED", "UNRATED"])

type LadderEntry = { rating: string; order: number; tier: number }
type CountryLadders = {
  movie: readonly LadderEntry[]
  show: readonly LadderEntry[]
}

/**
 * Built-in certification ladders ordered mildest to strictest, paired with an
 * approximate maturity age (`tier`) so a single `maxContentRating` like
 * `US / PG-13` maps cleanly across movies and shows and across countries.
 */
const BUILTIN_LADDERS: ReadonlyMap<string, CountryLadders> = new Map([
  [
    "US",
    {
      movie: [
        { rating: "G", order: 1, tier: 0 },
        { rating: "PG", order: 2, tier: 10 },
        { rating: "PG-13", order: 3, tier: 14 },
        { rating: "R", order: 4, tier: 17 },
        { rating: "NC-17", order: 5, tier: 18 },
      ],
      show: [
        { rating: "TV-Y", order: 1, tier: 0 },
        { rating: "TV-G", order: 2, tier: 0 },
        { rating: "TV-Y7", order: 3, tier: 7 },
        { rating: "TV-Y7-FV", order: 4, tier: 7 },
        { rating: "TV-PG", order: 5, tier: 10 },
        { rating: "TV-14", order: 6, tier: 14 },
        { rating: "TV-MA", order: 7, tier: 17 },
      ],
    },
  ],
  [
    "DE",
    {
      movie: [
        { rating: "0", order: 1, tier: 0 },
        { rating: "6", order: 2, tier: 6 },
        { rating: "12", order: 3, tier: 12 },
        { rating: "16", order: 4, tier: 16 },
        { rating: "18", order: 5, tier: 18 },
      ],
      show: [
        { rating: "0", order: 1, tier: 0 },
        { rating: "6", order: 2, tier: 6 },
        { rating: "12", order: 3, tier: 12 },
        { rating: "16", order: 4, tier: 16 },
        { rating: "18", order: 5, tier: 18 },
      ],
    },
  ],
  [
    "GB",
    {
      movie: [
        { rating: "U", order: 1, tier: 0 },
        { rating: "PG", order: 2, tier: 10 },
        { rating: "12A", order: 3, tier: 12 },
        { rating: "12", order: 4, tier: 12 },
        { rating: "15", order: 5, tier: 15 },
        { rating: "18", order: 6, tier: 18 },
        { rating: "R18", order: 7, tier: 19 },
      ],
      show: [
        { rating: "U", order: 1, tier: 0 },
        { rating: "PG", order: 2, tier: 10 },
        { rating: "12", order: 3, tier: 12 },
        { rating: "15", order: 4, tier: 15 },
        { rating: "18", order: 5, tier: 18 },
      ],
    },
  ],
  [
    "CA",
    {
      movie: [
        { rating: "G", order: 1, tier: 0 },
        { rating: "PG", order: 2, tier: 10 },
        { rating: "14A", order: 3, tier: 14 },
        { rating: "18A", order: 4, tier: 18 },
        { rating: "R", order: 5, tier: 18 },
        { rating: "A", order: 6, tier: 19 },
      ],
      show: [
        { rating: "C", order: 1, tier: 0 },
        { rating: "G", order: 2, tier: 0 },
        { rating: "C8", order: 3, tier: 8 },
        { rating: "PG", order: 4, tier: 10 },
        { rating: "14+", order: 5, tier: 14 },
        { rating: "18+", order: 6, tier: 18 },
      ],
    },
  ],
  [
    "AU",
    {
      movie: [
        { rating: "E", order: 1, tier: 0 },
        { rating: "G", order: 2, tier: 0 },
        { rating: "PG", order: 3, tier: 10 },
        { rating: "M", order: 4, tier: 14 },
        { rating: "MA15+", order: 5, tier: 15 },
        { rating: "R18+", order: 6, tier: 18 },
        { rating: "X18+", order: 7, tier: 19 },
      ],
      show: [
        { rating: "P", order: 1, tier: 0 },
        { rating: "C", order: 2, tier: 6 },
        { rating: "G", order: 3, tier: 0 },
        { rating: "PG", order: 4, tier: 10 },
        { rating: "M", order: 5, tier: 14 },
        { rating: "MA15+", order: 6, tier: 15 },
        { rating: "AV15+", order: 7, tier: 16 },
        { rating: "R18+", order: 8, tier: 18 },
      ],
    },
  ],
  [
    "FR",
    {
      movie: [
        { rating: "U", order: 1, tier: 0 },
        { rating: "TP", order: 1, tier: 0 },
        { rating: "10", order: 2, tier: 10 },
        { rating: "12", order: 3, tier: 12 },
        { rating: "16", order: 4, tier: 16 },
        { rating: "18", order: 5, tier: 18 },
      ],
      show: [
        { rating: "TP", order: 1, tier: 0 },
        { rating: "10", order: 2, tier: 10 },
        { rating: "12", order: 3, tier: 12 },
        { rating: "16", order: 4, tier: 16 },
        { rating: "18", order: 5, tier: 18 },
      ],
    },
  ],
  [
    "JP",
    {
      movie: [
        { rating: "G", order: 1, tier: 0 },
        { rating: "PG12", order: 2, tier: 12 },
        { rating: "R15+", order: 3, tier: 15 },
        { rating: "R18+", order: 4, tier: 18 },
      ],
      show: [
        { rating: "G", order: 1, tier: 0 },
        { rating: "PG12", order: 2, tier: 12 },
        { rating: "R15+", order: 3, tier: 15 },
        { rating: "R18+", order: 4, tier: 18 },
      ],
    },
  ],
])

export type TmdbCertificationTable = {
  movie: ReadonlyMap<string, ReadonlyMap<string, number>>
  show: ReadonlyMap<string, ReadonlyMap<string, number>>
}

let cachedTmdb: TmdbCertificationTable | null = null

/** Store a freshly loaded TMDB certification table for synchronous lookups. */
export function setTmdbCertifications(
  table: TmdbCertificationTable | null,
): void {
  cachedTmdb = table
}

/** Return the in-memory TMDB certification table if already warmed. */
export function currentTmdbCertifications(): TmdbCertificationTable | null {
  return cachedTmdb
}

/** Deduplicate trimmed tags case-insensitively while preserving first spelling. */
export function cleanParentalTags(tags: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const raw of tags) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

/**
 * Normalize a `ParentalPolicy` and collapse a no-op policy back to `null`
 * so unrestricted users pay zero filtering overhead.
 */
export function normalizeParental(
  policy: ParentalPolicy | null | undefined,
): ParentalPolicy | null {
  if (!policy) return null
  const blockedTags = cleanParentalTags(policy.blockedTags)
  const allowedTags = cleanParentalTags(policy.allowedTags)
  const maxContentRating = policy.maxContentRating
    ? {
        country: policy.maxContentRating.country.trim().toUpperCase(),
        rating: policy.maxContentRating.rating.trim(),
      }
    : null
  if (
    maxContentRating === null &&
    !policy.blockUnratedMovies &&
    !policy.blockUnratedShows &&
    blockedTags.length === 0 &&
    allowedTags.length === 0
  ) {
    return null
  }
  return {
    maxContentRating,
    blockUnratedMovies: policy.blockUnratedMovies,
    blockUnratedShows: policy.blockUnratedShows,
    blockedTags,
    allowedTags,
  }
}

/** Whether a content rating text is treated as unrated. */
export function isUnratedContentRating(
  contentRating: string | null | undefined,
): boolean {
  if (!contentRating) return true
  const trimmed = contentRating.trim()
  if (!trimmed) return true
  return UNRATED_CODES.has(trimmed.toUpperCase())
}

function findBuiltinEntry(
  country: string,
  rating: string,
  kind?: TitleKind,
): LadderEntry | undefined {
  const ladders = BUILTIN_LADDERS.get(country.toUpperCase())
  if (!ladders) return undefined
  const key = rating.trim().toUpperCase()
  const search = (list: readonly LadderEntry[]) =>
    list.find((entry) => entry.rating.toUpperCase() === key)
  if (kind) return search(ladders[kind])
  return search(ladders.movie) ?? search(ladders.show)
}

/**
 * Numeric maturity rank for comparing two `AgeLimit`s. Higher means more
 * permissive. Uses exact order within a country when both share a country,
 * and normalized maturity tier across countries.
 */
export function ratingMaturityTier(
  limit: AgeLimit,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
): number {
  const country = limit.country.toUpperCase()
  const builtin = findBuiltinEntry(country, limit.rating)
  if (builtin) return builtin.tier
  const movieSystem = tmdb?.movie.get(country)
  const showSystem = tmdb?.show.get(country)
  const numeric = Number.parseInt(limit.rating.replace(/\D+/g, ""), 10)
  if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 21) return numeric
  const fromSystem = (system: ReadonlyMap<string, number> | undefined) => {
    if (!system || system.size === 0) return null
    const place = system.get(limit.rating)
    if (place === undefined) return null
    const orders = [...system.values()]
    const maxOrder = Math.max(...orders, 1)
    return (place / maxOrder) * 18
  }
  return fromSystem(movieSystem) ?? fromSystem(showSystem) ?? 18
}

/** Pick the more permissive of two content rating ceilings. */
export function mostPermissiveRating(
  a: AgeLimit | null,
  b: AgeLimit | null,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
): AgeLimit | null {
  if (a === null || b === null) return null
  const countryA = a.country.toUpperCase()
  const countryB = b.country.toUpperCase()
  if (countryA === countryB) {
    for (const kind of ["movie", "show"] as const) {
      const live = tmdb?.[kind].get(countryA)
      const orderA = live?.get(a.rating)
      const orderB = live?.get(b.rating)
      if (orderA !== undefined && orderB !== undefined) {
        return orderA >= orderB ? a : b
      }
      const entryA = findBuiltinEntry(countryA, a.rating, kind)
      const entryB = findBuiltinEntry(countryB, b.rating, kind)
      if (entryA && entryB) {
        return entryA.order >= entryB.order ? a : b
      }
    }
  }
  return ratingMaturityTier(a, tmdb) >= ratingMaturityTier(b, tmdb) ? a : b
}

/**
 * Combine two parental policies under `mostGenerous`:
 * - Either unrestricted (`null`) => unrestricted (`null`).
 * - `maxContentRating` => more permissive ceiling (null wins).
 * - `blockUnratedMovies` / `blockUnratedShows` => allowed if either allows it (`&&`).
 * - `blockedTags` => intersection (case-insensitive): blocked only if both block it.
 * - `allowedTags` => empty if either has no allowlist, else case-insensitive union.
 */
export function looserParental(
  a: ParentalPolicy | null,
  b: ParentalPolicy | null,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
): ParentalPolicy | null {
  const normA = normalizeParental(a)
  const normB = normalizeParental(b)
  if (normA === null || normB === null) return null

  const blockedSetB = new Set(normB.blockedTags.map((tag) => tag.toLowerCase()))
  const blockedTags = normA.blockedTags.filter((tag) =>
    blockedSetB.has(tag.toLowerCase()),
  )

  // Empty allowedTags means "all tags allowed" (no allowlist restriction).
  const allowedTags =
    normA.allowedTags.length === 0 || normB.allowedTags.length === 0
      ? []
      : cleanParentalTags([...normA.allowedTags, ...normB.allowedTags])

  return normalizeParental({
    maxContentRating: mostPermissiveRating(
      normA.maxContentRating,
      normB.maxContentRating,
      tmdb,
    ),
    blockUnratedMovies: normA.blockUnratedMovies && normB.blockUnratedMovies,
    blockUnratedShows: normA.blockUnratedShows && normB.blockUnratedShows,
    blockedTags,
    allowedTags,
  })
}

/** Pick the stricter of two content rating ceilings, where null is none. */
export function strictestRating(
  a: AgeLimit | null,
  b: AgeLimit | null,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
): AgeLimit | null {
  if (a === null) return b
  if (b === null) return a
  // The more permissive of the two is the other one's ceiling lifted, so
  // the stricter is whichever that isn't.
  return mostPermissiveRating(a, b, tmdb) === a ? b : a
}

/**
 * Parental controls that narrow `base` with `extra`, as a viewing profile
 * narrows its account's: every rule of either holds. `matchesNothing` is
 * set when both have an allowlist and no tag is on both, so no title
 * passes; the policy alone can't say that, since an empty allowlist
 * means no allowlist.
 */
export type StricterParental = {
  policy: ParentalPolicy | null
  matchesNothing: boolean
}

/**
 * Combine two parental policies so both restrict, the opposite of
 * `looserParental`:
 * - `maxContentRating` => the stricter ceiling (any beats none).
 * - `blockUnratedMovies` / `blockUnratedShows` => blocked if either blocks.
 * - `blockedTags` => union (case-insensitive).
 * - `allowedTags` => the other if one has none, else the case-insensitive
 *   intersection, and nothing at all when that is empty.
 */
export function stricterParental(
  a: ParentalPolicy | null | undefined,
  b: ParentalPolicy | null | undefined,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
): StricterParental {
  const normA = normalizeParental(a)
  const normB = normalizeParental(b)
  if (normA === null) return { policy: normB, matchesNothing: false }
  if (normB === null) return { policy: normA, matchesNothing: false }

  let allowedTags: string[]
  let matchesNothing = false
  if (normA.allowedTags.length === 0) allowedTags = normB.allowedTags
  else if (normB.allowedTags.length === 0) allowedTags = normA.allowedTags
  else {
    const inB = new Set(normB.allowedTags.map((tag) => tag.toLowerCase()))
    allowedTags = normA.allowedTags.filter((tag) => inB.has(tag.toLowerCase()))
    matchesNothing = allowedTags.length === 0
  }

  const policy = normalizeParental({
    maxContentRating: strictestRating(
      normA.maxContentRating,
      normB.maxContentRating,
      tmdb,
    ),
    blockUnratedMovies: normA.blockUnratedMovies || normB.blockUnratedMovies,
    blockUnratedShows: normA.blockUnratedShows || normB.blockUnratedShows,
    blockedTags: cleanParentalTags([
      ...normA.blockedTags,
      ...normB.blockedTags,
    ]),
    allowedTags,
  })
  return { policy, matchesNothing }
}

/**
 * Resolved parental constraints attached to `Access` so SQL filters in
 * `visible.ts` run synchronously on every request without extra queries.
 */
export type ResolvedParental = {
  policy: ParentalPolicy
  /** Uppercase ISO 3166-1 alpha-2 country of `policy.maxContentRating`, or null. */
  ratingCountry: string | null
  /** Allowed movie content ratings within `ratingCountry` when `maxContentRating` is set; null if no ceiling. */
  allowedMovieRatings: readonly string[] | null
  /** Allowed show content ratings within `ratingCountry` when `maxContentRating` is set; null if no ceiling. */
  allowedShowRatings: readonly string[] | null
  /** Cross-country fallback allowed ratings when a title lacks an entry in `ratingCountry`. */
  fallbackMovieRatings: readonly string[] | null
  fallbackShowRatings: readonly string[] | null
  /** Lowercased blocked tags for case-insensitive matching. */
  blockedTagsLower: readonly string[]
  /** Lowercased allowed tags for case-insensitive matching. */
  allowedTagsLower: readonly string[]
  /** No title passes, as when two allowlists share no tag. */
  matchesNothing: boolean
}

function allowedRatingsForKind(
  limit: AgeLimit,
  kind: TitleKind,
  tmdb: TmdbCertificationTable | null,
): string[] {
  const country = limit.country.toUpperCase()
  const allowed = new Set<string>()
  const live = tmdb?.[kind].get(country)
  const builtin = BUILTIN_LADDERS.get(country)?.[kind]

  // 1. Direct match in TMDB live certifications for this country & kind.
  const livePlace = live?.get(limit.rating)
  if (live && livePlace !== undefined) {
    for (const [rating, order] of live) {
      if (order <= livePlace) allowed.add(rating)
    }
  }

  // 2. Direct match in built-in ladder for this country & kind.
  const builtinEntry = findBuiltinEntry(country, limit.rating, kind)
  if (builtin && builtinEntry) {
    for (const entry of builtin) {
      if (entry.order <= builtinEntry.order) allowed.add(entry.rating)
    }
  }

  // 3. Cross-kind match within the same country (e.g. US movie `PG-13` -> US show `TV-14`).
  if (allowed.size === 0) {
    const tier = ratingMaturityTier(limit, tmdb)
    if (builtin) {
      for (const entry of builtin) {
        if (entry.tier <= tier) allowed.add(entry.rating)
      }
    }
    if (live && live.size > 0) {
      const otherKind: TitleKind = kind === "movie" ? "show" : "movie"
      const otherLive = tmdb?.[otherKind].get(country)
      const otherPlace = otherLive?.get(limit.rating)
      if (otherLive && otherPlace !== undefined) {
        const otherMax = Math.max(...otherLive.values(), 1)
        const targetRatio = otherPlace / otherMax
        const thisMax = Math.max(...live.values(), 1)
        for (const [rating, order] of live) {
          if (order / thisMax <= targetRatio + 0.0001) allowed.add(rating)
        }
      }
    }
  }

  // Fallback: always allow an exact match of the configured rating itself.
  if (allowed.size === 0 && limit.rating.trim()) {
    allowed.add(limit.rating.trim())
  }
  return [...allowed]
}

/**
 * Cross-country fallback ratings allowed when a title has no certification in
 * `limit.country`: includes `countryAllowed` plus tier-equivalent ratings from
 * other built-in ladders without ever weakening `limit.country`'s own ladder.
 */
function fallbackRatingsForKind(
  limit: AgeLimit,
  kind: TitleKind,
  countryAllowed: readonly string[],
  tmdb: TmdbCertificationTable | null,
): string[] {
  const country = limit.country.toUpperCase()
  const allowedUpper = new Set(
    countryAllowed.map((rating) => rating.trim().toUpperCase()),
  )
  const forbiddenInCountry = new Set<string>()
  const live = tmdb?.[kind].get(country)
  if (live) {
    for (const rating of live.keys()) {
      const upper = rating.trim().toUpperCase()
      if (!allowedUpper.has(upper)) forbiddenInCountry.add(upper)
    }
  }
  const builtinOwn = BUILTIN_LADDERS.get(country)?.[kind]
  if (builtinOwn) {
    for (const entry of builtinOwn) {
      const upper = entry.rating.trim().toUpperCase()
      if (!allowedUpper.has(upper)) forbiddenInCountry.add(upper)
    }
  }

  const tier = ratingMaturityTier(limit, tmdb)
  const fallback = new Set<string>(countryAllowed)
  for (const [otherCountry, ladders] of BUILTIN_LADDERS) {
    if (otherCountry === country) continue
    for (const entry of ladders[kind]) {
      const upper = entry.rating.trim().toUpperCase()
      if (entry.tier <= tier && !forbiddenInCountry.has(upper)) {
        fallback.add(entry.rating)
      }
    }
  }
  return [...fallback]
}

/**
 * Resolve a `ParentalPolicy` into exact allowed rating lists and normalized
 * tags. With `matchesNothing`, nothing passes whatever the policy says.
 */
export function resolveParental(
  policy: ParentalPolicy | null | undefined,
  tmdb: TmdbCertificationTable | null = currentTmdbCertifications(),
  matchesNothing = false,
): ResolvedParental | null {
  const normalized =
    normalizeParental(policy) ??
    (matchesNothing
      ? {
          maxContentRating: null,
          blockUnratedMovies: false,
          blockUnratedShows: false,
          blockedTags: [],
          allowedTags: [],
        }
      : null)
  if (!normalized) return null
  const limit = normalized.maxContentRating
  const allowedMovieRatings = limit
    ? allowedRatingsForKind(limit, "movie", tmdb)
    : null
  const allowedShowRatings = limit
    ? allowedRatingsForKind(limit, "show", tmdb)
    : null
  return {
    policy: normalized,
    ratingCountry: limit ? limit.country.toUpperCase() : null,
    allowedMovieRatings,
    allowedShowRatings,
    fallbackMovieRatings:
      limit && allowedMovieRatings
        ? fallbackRatingsForKind(limit, "movie", allowedMovieRatings, tmdb)
        : null,
    fallbackShowRatings:
      limit && allowedShowRatings
        ? fallbackRatingsForKind(limit, "show", allowedShowRatings, tmdb)
        : null,
    blockedTagsLower: normalized.blockedTags.map((tag) => tag.toLowerCase()),
    allowedTagsLower: normalized.allowedTags.map((tag) => tag.toLowerCase()),
    matchesNothing,
  }
}

/**
 * Pure check matching the SQL predicate in `access/visible.ts` 1-to-1.
 * Useful for unit tests and in-memory filtering of catalog/discover entries.
 */
export function allowsTitleByParental(
  resolved: ResolvedParental | null,
  item: {
    kind: TitleKind
    contentRating: string | null
    contentRatings?: Readonly<Record<string, string>> | null
    tags: readonly string[]
  },
): boolean {
  if (!resolved) return true
  if (resolved.matchesNothing) return false
  const { policy } = resolved

  // 1. Tag rules (case-insensitive).
  if (
    resolved.blockedTagsLower.length > 0 ||
    resolved.allowedTagsLower.length > 0
  ) {
    const titleTags = new Set(item.tags.map((tag) => tag.trim().toLowerCase()))
    if (resolved.blockedTagsLower.some((tag) => titleTags.has(tag))) {
      return false
    }
    if (
      resolved.allowedTagsLower.length > 0 &&
      !resolved.allowedTagsLower.some((tag) => titleTags.has(tag))
    ) {
      return false
    }
  }

  // 2. Unrated & content rating rules: exact policy country first, else fallback.
  const blockUnrated =
    item.kind === "movie" ? policy.blockUnratedMovies : policy.blockUnratedShows
  const allowedExact =
    item.kind === "movie"
      ? resolved.allowedMovieRatings
      : resolved.allowedShowRatings
  const allowedFallback =
    item.kind === "movie"
      ? resolved.fallbackMovieRatings
      : resolved.fallbackShowRatings

  const countryRating =
    resolved.ratingCountry && item.contentRatings
      ? (item.contentRatings[resolved.ratingCountry] ?? null)
      : null
  if (!isUnratedContentRating(countryRating)) {
    if (allowedExact !== null) {
      const normalized = countryRating?.trim().toUpperCase() ?? ""
      return allowedExact.some(
        (allowed) => allowed.trim().toUpperCase() === normalized,
      )
    }
    return true
  }

  const unrated = isUnratedContentRating(item.contentRating)
  if (unrated) return !blockUnrated
  if (allowedFallback !== null) {
    const normalized = item.contentRating?.trim().toUpperCase() ?? ""
    return allowedFallback.some(
      (allowed) => allowed.trim().toUpperCase() === normalized,
    )
  }
  return true
}
