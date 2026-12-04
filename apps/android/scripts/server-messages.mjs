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
import { readCatalog } from "../../../tools/codegen/web-catalog.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm strings:android",
  description:
    "Sync the web app's server-message translations into apps/android's raw resources.",
})

const res = "apps/android/core/src/main/res"
const areas = ["server", "validation"]

/**
 * Each English message the server can send, mapped to its translation.
 * Plural messages are left out: the server words those itself.
 *
 * @param {"de"} lang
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

await syncGeneratedFiles(
  [
    // English needs no translating; the file is there so the lookup always finds one.
    [`${res}/raw/server_messages.json`, json(new Map())],
    [`${res}/raw-de/server_messages.json`, json(messages("de"))],
  ],
  { check, rerun: "pnpm strings:android" },
)
