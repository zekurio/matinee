#!/usr/bin/env node
// Copy the web app's translations of the server's English messages into
// core/src/main/res/raw-<lang>/server_messages.json, so ServerText in
// AppText.kt can show them in the app's language the way the web app does,
// in every app that builds on :core. Run
// `pnpm strings:android` after changing the web catalog's server or
// validation areas; `pnpm codegen:check` verifies the files.

import {
  parseCodegenArgs,
  syncGeneratedFiles,
} from "../../../tools/codegen/lib.mjs"
import {
  listTranslatedLocales,
  readCatalog,
} from "../../../tools/codegen/web-catalog.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm strings:android",
  description:
    "Sync the web app's server-message translations into apps/android's raw resources.",
})

const res = "apps/android/core/src/main/res"
const areas = ["server", "validation"]

/**
 * Convert a BCP 47 locale folder name (e.g. `de`, `pt-BR`, `zh-Hans`) into an
 * Android resource directory qualifier (`de`, `pt-rBR`, `b+zh+Hans`).
 *
 * @param {string} tag
 * @returns {string}
 */
function androidLocaleQualifier(tag) {
  if (/^[a-z]{2,3}$/.test(tag)) return tag
  const region = /^([a-z]{2,3})-([A-Z]{2})$/.exec(tag)
  if (region) return `${region[1]}-r${region[2]}`
  return `b+${tag.replaceAll("-", "+")}`
}

/**
 * Each English message the server can send, mapped to its translation.
 * Plural messages are left out: the server words those itself.
 *
 * @param {string} lang
 * @returns {Map<string, string>}
 */
function messages(lang) {
  /** @type {Map<string, string>} */
  const translations = new Map()
  for (const area of areas) {
    const english = readCatalog("en", area)
    const translated = readCatalog(lang, area)
    for (const [key, source] of english) {
      const translation = translated.get(key)
      if (source instanceof Map || translation === undefined) continue
      if (translation instanceof Map) continue
      translations.set(source, translation)
    }
  }
  return translations
}

/** @param {Map<string, string>} translations */
const json = (translations) =>
  `${JSON.stringify(Object.fromEntries(translations), null, 2)}\n`

/** @type {Array<[string, string]>} */
const outputs = [
  // English needs no translating; the file is there so the lookup always finds one.
  [`${res}/raw/server_messages.json`, json(new Map())],
  ...listTranslatedLocales().map(
    (lang) =>
      /** @type {[string, string]} */ ([
        `${res}/raw-${androidLocaleQualifier(lang)}/server_messages.json`,
        json(messages(lang)),
      ]),
  ),
]

await syncGeneratedFiles(outputs, { check, rerun: "pnpm strings:android" })
