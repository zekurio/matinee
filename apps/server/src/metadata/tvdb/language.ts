import {
  cleanContentRatings,
  pickContentRating,
  ratingCountryOf,
} from "../ratings"
import { text } from "../types"
import type { BaseRecord, Translations } from "./payloads"

// TVDB speaks ISO 639-2. The rest of Matinee uses two-letter codes.
const LANGUAGES = new Map([
  ["ar", "ara"],
  ["cs", "ces"],
  ["da", "dan"],
  ["de", "deu"],
  ["el", "ell"],
  ["en", "eng"],
  ["es", "spa"],
  ["fi", "fin"],
  ["fr", "fra"],
  ["he", "heb"],
  ["hu", "hun"],
  ["it", "ita"],
  ["ja", "jpn"],
  ["ko", "kor"],
  ["nl", "nld"],
  ["no", "nor"],
  ["pl", "pol"],
  ["pt", "por"],
  ["ru", "rus"],
  ["sv", "swe"],
  ["tr", "tur"],
  ["uk", "ukr"],
  ["zh", "zho"],
])
/** TVDB uses ISO 3166-1 alpha-3 country codes; map them to alpha-2. */
const ALPHA3_TO_ALPHA2 = new Map([
  ["arg", "AR"],
  ["aus", "AU"],
  ["aut", "AT"],
  ["bel", "BE"],
  ["bra", "BR"],
  ["can", "CA"],
  ["che", "CH"],
  ["chl", "CL"],
  ["chn", "CN"],
  ["col", "CO"],
  ["cze", "CZ"],
  ["deu", "DE"],
  ["dnk", "DK"],
  ["esp", "ES"],
  ["fin", "FI"],
  ["fra", "FR"],
  ["gbr", "GB"],
  ["grc", "GR"],
  ["hkg", "HK"],
  ["hun", "HU"],
  ["idn", "ID"],
  ["ind", "IN"],
  ["irl", "IE"],
  ["isr", "IL"],
  ["ita", "IT"],
  ["jpn", "JP"],
  ["kor", "KR"],
  ["mex", "MX"],
  ["mys", "MY"],
  ["nld", "NL"],
  ["nor", "NO"],
  ["nzl", "NZ"],
  ["phl", "PH"],
  ["pol", "PL"],
  ["prt", "PT"],
  ["rou", "RO"],
  ["rus", "RU"],
  ["sgp", "SG"],
  ["svk", "SK"],
  ["swe", "SE"],
  ["tha", "TH"],
  ["tur", "TR"],
  ["twn", "TW"],
  ["ukr", "UA"],
  ["usa", "US"],
  ["zaf", "ZA"],
])

export function tvdbLanguage(language: string): string {
  // TVDB files Brazilian Portuguese under "pt" and Portugal's under "por".
  if (language === "pt-BR") return "pt"
  return LANGUAGES.get(language.split("-")[0] ?? "en") ?? "eng"
}

export function translated(
  translations: Translations | undefined,
  lang: string,
) {
  const name = translations?.nameTranslations?.find(
    (t) => t.language === lang,
  )?.name
  const overview =
    translations?.overviewTranslations?.find((t) => t.language === lang)
      ?.overview ??
    translations?.overviewTranslations?.find((t) => t.language === "eng")
      ?.overview
  return { name: text(name), overview: text(overview) }
}

/** TVDB lists a record's languages as comma-joined strings, like "eng,jpn". */
export function hasLanguage(list: string[] | null | undefined, lang: string) {
  return (list ?? []).some((entry) => entry.split(",").includes(lang))
}

/** Extract all per-country certifications from a TVDB record, keyed by ISO 3166-1 alpha-2. */
export function contentRatingsMap(
  ratings: BaseRecord["contentRatings"],
): Record<string, string> {
  const raw: Record<string, string> = {}
  for (const entry of ratings ?? []) {
    const code = ALPHA3_TO_ALPHA2.get(entry.country.trim().toLowerCase())
    const name = text(entry.name)
    if (code && name && !(code in raw)) {
      raw[code] = name
    }
  }
  return cleanContentRatings(raw)
}

export function contentRating(
  ratings: BaseRecord["contentRatings"],
  language: string,
): string | null {
  return pickContentRating(
    contentRatingsMap(ratings),
    ratingCountryOf({ metadataLanguage: language }),
  )
}
