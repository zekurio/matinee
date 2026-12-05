/*
 * Reads the web app's translation catalogs (apps/web/src/i18n/locales) for
 * the generators that copy them into other clients. Today that's the
 * Android app's server messages.
 */

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { root } from "../lib.mjs"

const locales = join(root, "apps/web/src/i18n/locales")

/** The plural categories a catalog's `plural({...})` may use. */
export const PLURAL_FORMS = ["zero", "one", "two", "few", "many", "other"]

/** @typedef {string | Map<string, string>} Message */

/**
 * Return every non-English locale folder under `apps/web/src/i18n/locales`
 * in sorted order so generators never hardcode the language list.
 *
 * @returns {string[]}
 */
export function listTranslatedLocales() {
  return readdirSync(locales, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "en")
    .map((entry) => entry.name)
    .toSorted()
}

/**
 * Read the object literal after the export. Values are strings or plural({...}).
 * Reject unfamiliar syntax so a catalog edit can't silently drop later entries.
 *
 * @param {string} lang
 * @param {string} area
 * @returns {Map<string, Message>}
 */
export function readCatalog(lang, area) {
  const file = join(locales, lang, `${area}.ts`)
  const source = readFileSync(file, "utf8")
  const header =
    lang === "en"
      ? new RegExp(`^export default defineMessages\\("${area}",\\s*`, "m")
      : /^export default\s+/m
  const start = header.exec(source)
  if (!start) throw new Error(`Missing catalog export in ${file}`)
  let at = start.index + start[0].length
  /** @param {RegExp} pattern */
  function take(pattern) {
    const trivia = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y
    trivia.lastIndex = at
    trivia.exec(source)
    at = trivia.lastIndex
    pattern.lastIndex = at
    const match = pattern.exec(source)
    if (match) at = pattern.lastIndex
    return match?.[0]
  }
  /** @param {RegExp} pattern */
  function need(pattern) {
    const value = take(pattern)
    if (value === undefined)
      throw new Error(
        `${file}:${source.slice(0, at).split("\n").length}: expected ${pattern}`,
      )
    return value
  }
  const quoted = /"(?:[^"\\]|\\.)*"/y
  /** @returns {string} */
  const string = () => String(JSON.parse(need(quoted).replaceAll("\\'", "'")))
  /**
   * @template T
   * @param {() => string} key
   * @param {() => T} value
   * @returns {Map<string, T>}
   */
  function object(key, value) {
    need(/\{/y)
    /** @type {Map<string, T>} */
    const entries = new Map()
    while (!take(/\}/y)) {
      const name = key()
      if (entries.has(name)) throw new Error(`${file}: duplicate ${name}`)
      need(/:/y)
      entries.set(name, value())
      if (!take(/,/y)) {
        need(/\}/y)
        break
      }
    }
    return entries
  }
  /** @type {Map<string, Message>} */
  const entries = object(string, () => {
    if (!take(/plural\s*\(/y)) return string()
    const plural = object(() => need(/\w+/y), string)
    need(/\)/y)
    if (
      !plural.has("other") ||
      [...plural.keys()].some((key) => !PLURAL_FORMS.includes(key))
    ) {
      throw new Error(`${file}: invalid plural forms`)
    }
    return plural
  })
  if (lang === "en") need(/\)/y)
  else take(/satisfies\s+TranslationOf<typeof source>/y)
  need(/;?$/y)
  return entries
}
