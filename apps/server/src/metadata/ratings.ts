import type { ContentRatings } from "@matinee/db"

const COUNTRY_CODE = /^[A-Z]{2}$/

/**
 * Effective ISO 3166-1 alpha-2 rating country for a library: its explicit
 * `ratingCountry` when set, else the region derived from `metadataLanguage`,
 * else `US`.
 */
export function ratingCountryOf(library: {
  ratingCountry?: string | null
  metadataLanguage: string
}): string {
  const explicit = library.ratingCountry?.trim().toUpperCase()
  if (explicit && COUNTRY_CODE.test(explicit)) return explicit
  const suffix = library.metadataLanguage.split("-")[1]?.trim().toUpperCase()
  if (suffix && COUNTRY_CODE.test(suffix)) return suffix
  try {
    const region = new Intl.Locale(library.metadataLanguage)
      .maximize()
      .region?.toUpperCase()
    if (region && COUNTRY_CODE.test(region)) return region
  } catch {
    // Ignore malformed language tags and fall back to US.
  }
  return "US"
}

/** Clean a map of per-country age certifications to uppercase alpha-2 keys and trimmed values. */
export function cleanContentRatings(
  ratings: Readonly<ContentRatings>,
): ContentRatings {
  const cleaned = new Map<string, string>()
  for (const [rawKey, rawValue] of Object.entries(ratings)) {
    const country = rawKey.trim().toUpperCase()
    const rating = rawValue.trim()
    if (!COUNTRY_CODE.test(country) || !rating) continue
    cleaned.set(country, rating)
  }
  return Object.fromEntries(cleaned)
}

/**
 * Pick the displayed content rating for `country` from a per-country ratings
 * map, falling back to `US` when that country has no entry.
 */
export function pickContentRating(
  ratings: Readonly<ContentRatings>,
  country: string,
): string | null {
  const code = country.trim().toUpperCase()
  const direct = ratings[code]?.trim()
  if (direct) return direct
  const fallback = ratings.US?.trim()
  return fallback || null
}
