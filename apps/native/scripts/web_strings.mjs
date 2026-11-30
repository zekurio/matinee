#!/usr/bin/env node
// Generate the native app's localized strings catalog (AppStrings.g.kt) and
// English server-message lookup (ServerMessages.g.kt) from
// apps/native/shared/i18n/{en,de}.json and apps/web/src/i18n/locales/{en,de}.
// Run `pnpm strings:kotlin` after changing a web or native catalog.

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import {
  parseCodegenArgs,
  syncGeneratedFiles,
} from "../../../tools/codegen/lib.mjs"
import { root } from "../../../tools/lib.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm strings:kotlin",
  description:
    "Generate AppStrings.g.kt and ServerMessages.g.kt from native i18n JSON and shared web i18n catalogs.",
})

const nativeDir = join(root, "apps/native")
const locales = join(root, "apps/web/src/i18n/locales")
const i18nDir = join(nativeDir, "shared/i18n")

const areas = [
  "access",
  "appearance",
  "ask",
  "branding",
  "catalog",
  "common",
  "connections",
  "discover",
  "filters",
  "jobs",
  "libraries",
  "metadata",
  "network",
  "oidc",
  "people",
  "requests",
  "server",
  "settings",
  "stats",
  "title",
  "transcoding",
  "trickplay",
  "users",
  "validation",
]

// Areas owned exclusively by the web app. Listing them explicitly ensures a
// newly added locale file is consciously classified as shared or web-only.
const webOnlyAreas = new Set([
  "account",
  "auth",
  "browse",
  "downloads",
  "format",
  "library",
  "link",
  "media",
  "party",
  "playback",
  "player",
  "profile",
  "search",
  "shell",
  "ui",
])

const sharedAreas = new Set(areas)
const localeFiles = readdirSync(join(locales, "en"))
  .filter((file) => file.endsWith(".ts") && file !== "index.ts")
  .map((file) => file.slice(0, -3))
for (const area of localeFiles) {
  if (!sharedAreas.has(area) && !webOnlyAreas.has(area)) {
    throw new Error(
      `Locale area "${area}" in apps/web/src/i18n/locales/en/${area}.ts is neither in areas nor webOnlyAreas in apps/native/scripts/web_strings.mjs`,
    )
  }
}

const forms = ["zero", "one", "two", "few", "many", "other"]
const placeholder = /\{(\w+)\}/g

/** @typedef {string | Map<string, string>} Message */

/**
 * Read the object literal after the export. Values are strings or plural({...}).
 *
 * @param {"en" | "de"} lang
 * @param {string} area
 * @returns {Map<string, Message>}
 */
function readCatalog(lang, area) {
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
    if (value === undefined) {
      throw new Error(
        `${file}:${source.slice(0, at).split("\n").length}: expected ${pattern}`,
      )
    }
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
      [...plural.keys()].some((key) => !forms.includes(key))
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

/** @param {string} key */
function webKey(key) {
  return (
    "web" +
    ("." + key).replace(/[^a-zA-Z0-9]([a-zA-Z0-9])/g, (_, c) => c.toUpperCase())
  )
}

/** @param {string} text */
function names(text) {
  return Array.from(text.matchAll(placeholder), (m) => m[1] ?? "")
}

/**
 * The native kit draws the score's star with a vector icon, and Red Hat Text
 * lacks the navigation arrow, so spell out these settings paths in both
 * languages.
 *
 * @param {string} key
 * @param {"en" | "de"} lang
 * @param {string} text
 * @returns {string}
 */
function nativeText(key, lang, text) {
  /** @param {string} from @param {string} to */
  function replaceExact(from, to) {
    if (!text.includes(from)) {
      throw new Error(
        `web_strings.mjs rewrite for ${key} (${lang}) expected "${from}" in "${text}"`,
      )
    }
    return text.replaceAll(from, to)
  }

  switch (key) {
    case "filters.card.score":
    case "filters.card.scoreOnly":
      if (!text.startsWith("★ ")) {
        throw new Error(
          `web_strings.mjs rewrite for ${key} (${lang}) expected leading "★ " in "${text}"`,
        )
      }
      return text.slice(2)
    case "oidc.passkeys.unlinked":
    case "stats.private.hint":
    case "server.adminAuth.passkeysOffLink":
    case "server.adminAuth.passkeysOffSaveFirst":
      return lang === "en"
        ? replaceExact("Settings → Account", "Account in Settings")
        : replaceExact("Einstellungen → Konto", "Konto in den Einstellungen")
    case "access.group.providerGroupHintNoClaim":
    case "users.invites.passkeysOff":
      return lang === "en"
        ? replaceExact(
            "Settings → Authentication",
            "Authentication in Settings",
          )
        : replaceExact(
            "Einstellungen → Authentifizierung",
            "Authentifizierung in den Einstellungen",
          )
    case "oidc.passkeys.allowSignUpHint":
      return lang === "en"
        ? replaceExact("Settings → Users", "Users in Settings")
        : replaceExact(
            "Einstellungen → Benutzer",
            "Benutzer in den Einstellungen",
          )
    default:
      return text
  }
}

/** @param {string} value */
function ktString(value) {
  return JSON.stringify(value).replaceAll("$", "\\$")
}

/**
 * Parse a simple ICU plural string `{var, plural, =0{...} one{...} other{...}}`.
 * Returns null if the message is not a plural block.
 *
 * @param {string} raw
 * @returns {{ variable: string; forms: Map<string, string> } | null}
 */
function parseIcuPlural(raw) {
  const m = /^\{(\w+),\s*plural,\s*([\s\S]+)\}$/.exec(raw.trim())
  if (!m || !m[1] || !m[2]) return null
  const variable = m[1]
  const body = m[2]
  /** @type {Map<string, string>} */
  const out = new Map()
  let i = 0
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i] ?? "")) i++
    if (i >= body.length) break
    const keyStart = i
    while (i < body.length && body[i] !== "{" && !/\s/.test(body[i] ?? "")) i++
    const rawForm = body.slice(keyStart, i)
    while (i < body.length && /\s/.test(body[i] ?? "")) i++
    if (body[i] !== "{") {
      throw new Error(`Malformed ICU plural near "${body.slice(keyStart)}"`)
    }
    i++
    let depth = 1
    const valStart = i
    while (i < body.length && depth > 0) {
      if (body[i] === "{") depth++
      else if (body[i] === "}") depth--
      i++
    }
    if (depth !== 0) {
      throw new Error(`Unclosed ICU plural branch in "${raw}"`)
    }
    const formName =
      rawForm === "=0" ? "zero" : rawForm === "=1" ? "one" : rawForm
    out.set(formName, body.slice(valStart, i - 1))
  }
  return { variable, forms: out }
}

/**
 * @typedef {{
 *   id: string
 *   plural: boolean
 *   params: readonly { name: string; type: "Int" | "String" }[]
 *   en: string | Map<string, string>
 *   de: string | Map<string, string>
 * }} Entry
 */

/** @type {Map<string, Entry>} */
const entries = new Map()

// 1. Load native-owned strings from apps/native/shared/i18n/{en,de}.json.
/** @type {Record<string, any>} */
const nativeEn = JSON.parse(readFileSync(join(i18nDir, "en.json"), "utf8"))
/** @type {Record<string, any>} */
const nativeDe = JSON.parse(readFileSync(join(i18nDir, "de.json"), "utf8"))

for (const [id, rawEnVal] of Object.entries(nativeEn)) {
  if (id.startsWith("@")) continue
  if (rawEnVal !== String(rawEnVal)) {
    throw new Error(`en.json ${id}: expected string`)
  }
  const rawEn = String(rawEnVal)
  const rawDeVal = nativeDe[id]
  if (rawDeVal !== String(rawDeVal)) {
    throw new Error(`de.json missing key ${id}`)
  }
  const rawDe = String(rawDeVal)
  const meta = nativeEn[`@${id}`]
  /** @type {Record<string, { type?: string }>} */
  const placeholderMeta = meta?.placeholders ?? {}
  const pluralEn = parseIcuPlural(rawEn)
  const pluralDe = parseIcuPlural(rawDe)
  if ((pluralEn === null) !== (pluralDe === null)) {
    throw new Error(`Plural mismatch in native i18n for ${id}`)
  }
  if (pluralEn && pluralDe) {
    /** @type {Set<string>} */
    const found = new Set([pluralEn.variable])
    for (const v of [...pluralEn.forms.values(), ...pluralDe.forms.values()]) {
      for (const n of names(v)) found.add(n)
    }
    const params = [...found].map((name) => ({
      name,
      type: /** @type {"Int" | "String"} */ (
        name === pluralEn.variable || placeholderMeta[name]?.type === "int"
          ? "Int"
          : "String"
      ),
    }))
    entries.set(id, {
      id,
      plural: true,
      params,
      en: pluralEn.forms,
      de: pluralDe.forms,
    })
  } else {
    /** @type {Set<string>} */
    const found = new Set([...names(rawEn), ...names(rawDe)])
    const params = [...found].map((name) => ({
      name,
      type: /** @type {"Int" | "String"} */ (
        placeholderMeta[name]?.type === "int" ? "Int" : "String"
      ),
    }))
    entries.set(id, {
      id,
      plural: false,
      params,
      en: rawEn,
      de: rawDe,
    })
  }
}

// 2. Load shared web catalogs + build ServerMessages lookup table.
/** @type {string[]} */
const serverTable = []

for (const area of areas) {
  const english = readCatalog("en", area)
  const german = readCatalog("de", area)
  for (const [key, en] of english) {
    const de = german.get(key)
    if (de === undefined) {
      throw new Error(`German catalog de/${area}.ts is missing key ${key}`)
    }
    const id = webKey(key)
    if (!key.startsWith(`${area}.`) || entries.has(id)) {
      throw new Error(`Invalid or duplicate key: ${key} (${id})`)
    }
    const isPlural = en instanceof Map
    if (isPlural !== de instanceof Map) {
      throw new Error(`${key}: plural mismatch`)
    }
    /** @type {Set<string>} */
    const found = new Set()
    for (const message of [en, de]) {
      for (const text of message instanceof Map
        ? message.values()
        : [message]) {
        for (const name of names(text)) found.add(name)
      }
    }
    const args = isPlural ? [...new Set(["count", ...found])] : [...found]
    const paramNames = args.map((name, i) =>
      isPlural && name === "count"
        ? "count"
        : `p${i + (isPlural && !found.has("count") ? 0 : 1)}`,
    )
    const positions = new Map(
      args.map((name, i) => [name, paramNames[i] ?? ""]),
    )
    /**
     * @param {"en" | "de"} lang
     * @param {string} text
     */
    const convert = (lang, text) =>
      nativeText(key, lang, text).replace(
        placeholder,
        (_, name) => `{${positions.get(name)}}`,
      )

    /**
     * @param {"en" | "de"} lang
     * @param {Message} message
     * @returns {string | Map<string, string>}
     */
    const mapMsg = (lang, message) => {
      if (!(message instanceof Map)) return convert(lang, message)
      /** @type {Map<string, string>} */
      const out = new Map()
      for (const [form, text] of message) {
        out.set(form, convert(lang, text))
      }
      return out
    }

    entries.set(id, {
      id,
      plural: isPlural,
      params: paramNames.map((p) => ({
        name: p,
        type: p === "count" ? "Int" : "String",
      })),
      en: mapMsg("en", en),
      de: mapMsg("de", de),
    })

    if (area !== "server" && area !== "validation") continue
    const text =
      en instanceof Map ? (en.get("one") ?? en.get("other") ?? "") : en
    const captures = names(text)
    const callArgs = args.map((name) => {
      if (isPlural && name === "count") return "count"
      if (!captures.includes(name)) {
        throw new Error(`${key}: no English capture for ${name}`)
      }
      return `values.getValue(${ktString(name)})`
    })
    const call =
      callArgs.length > 0 ? `s.${id}(${callArgs.join(", ")})` : `s.${id}`
    serverTable.push(
      `    ServerMessage(${ktString(text)}, listOf(${captures.map(ktString).join(", ")}), { s, values, count -> ${call} }, plural = ${isPlural}),`,
    )
  }
  for (const key of german.keys()) {
    if (!english.has(key)) {
      throw new Error(`German catalog has no English source for ${key}`)
    }
  }
}

// 3. Emit AppStrings.g.kt using compact indexed arrays per locale + typed accessors.
const sorted = [...entries.values()].toSorted((a, b) =>
  a.id.localeCompare(b.id),
)

/** @type {string[]} */
const enPool = []
/** @type {string[]} */
const dePool = []
/** @type {string[]} */
const accessors = []

/**
 * @param {string} rawExpr
 * @param {readonly { name: string; type: "Int" | "String" }[]} params
 */
function buildFormatExpr(rawExpr, params) {
  if (params.length === 0) return rawExpr
  let expr = rawExpr
  for (const p of params) {
    const arg = p.type === "Int" ? `${p.name}.toString()` : p.name
    expr = `${expr}.replace("{${p.name}}", ${arg})`
  }
  return expr
}

for (const entry of sorted) {
  if (!entry.plural) {
    const idx = enPool.length
    enPool.push(ktString(String(entry.en)))
    dePool.push(ktString(String(entry.de)))
    if (entry.params.length === 0) {
      accessors.push(`    val ${entry.id}: String get() = raw[${idx}]`)
    } else {
      const sig = entry.params.map((p) => `${p.name}: ${p.type}`).join(", ")
      accessors.push(
        `    fun ${entry.id}(${sig}): String = ${buildFormatExpr(`raw[${idx}]`, entry.params)}`,
      )
    }
  } else {
    const enMap = /** @type {Map<string, string>} */ (entry.en)
    const deMap = /** @type {Map<string, string>} */ (entry.de)
    const hasZero = enMap.has("zero") || deMap.has("zero")
    const hasOne = enMap.has("one") || deMap.has("one")
    let zeroIdx = -1
    let oneIdx = -1
    if (hasZero) {
      zeroIdx = enPool.length
      enPool.push(ktString(enMap.get("zero") ?? enMap.get("other") ?? ""))
      dePool.push(ktString(deMap.get("zero") ?? deMap.get("other") ?? ""))
    }
    if (hasOne) {
      oneIdx = enPool.length
      enPool.push(ktString(enMap.get("one") ?? enMap.get("other") ?? ""))
      dePool.push(ktString(deMap.get("one") ?? deMap.get("other") ?? ""))
    }
    const otherIdx = enPool.length
    enPool.push(ktString(enMap.get("other") ?? ""))
    dePool.push(ktString(deMap.get("other") ?? ""))
    const countVar = entry.params[0]?.name ?? "count"
    const sig = entry.params.map((p) => `${p.name}: ${p.type}`).join(", ")
    const pick = `pickPlural(${countVar}, ${zeroIdx}, ${oneIdx}, ${otherIdx})`
    accessors.push(
      `    fun ${entry.id}(${sig}): String = ${buildFormatExpr(pick, entry.params)}`,
    )
  }
}

/**
 * Split large string arrays into chunks of 300 so JVM <clinit> stays well below
 * the 64 KiB method bytecode limit.
 *
 * @param {string} name
 * @param {string[]} items
 */
function chunkedPool(name, items) {
  const chunkSize = 300
  /** @type {string[]} */
  const chunks = []
  /** @type {string[]} */
  const funcs = []
  for (let i = 0; i < items.length; i += chunkSize) {
    const idx = Math.floor(i / chunkSize)
    const slice = items.slice(i, i + chunkSize)
    funcs.push(
      `private fun ${name}Chunk${idx}(): Array<String> = arrayOf(\n${slice.map((s) => `    ${s},`).join("\n")}\n)`,
    )
    chunks.push(`${name}Chunk${idx}()`)
  }
  return `${funcs.join("\n\n")}\n\nprivate fun build${name}(): Array<String> {\n    val parts = listOf(${chunks.join(", ")})\n    val out = Array(parts.sumOf { it.size }) { "" }\n    var offset = 0\n    for (part in parts) {\n        part.copyInto(out, offset)\n        offset += part.size\n    }\n    return out\n}`
}

const appStringsSource = `// Generated by apps/native/scripts/web_strings.mjs. Don't edit.
// Run pnpm strings:kotlin after changing a web or native catalog.
@file:Suppress("unused", "MaxLineLength", "LargeClass", "TooManyFunctions")

package io.github.zekurio.matinee.l10n

enum class AppLanguage(val tag: String, val nativeName: String) {
    EN("en", "English"),
    DE("de", "Deutsch"),
    ;

    companion object {
        val supported: List<AppLanguage> = entries

        fun fromTag(tag: String?): AppLanguage? {
            val base = tag?.trim()?.lowercase()?.substringBefore('-')?.substringBefore('_') ?: return null
            return entries.firstOrNull { it.tag == base }
        }
    }
}

class AppStrings private constructor(
    val language: AppLanguage,
    private val raw: Array<String>,
) {
    val localeName: String get() = language.tag

    private fun pickPlural(count: Int, zeroIdx: Int, oneIdx: Int, otherIdx: Int): String {
        if (zeroIdx >= 0 && count == 0) return raw[zeroIdx]
        if (oneIdx >= 0 && count == 1) return raw[oneIdx]
        return raw[otherIdx]
    }

${accessors.join("\n")}

    companion object {
        val en: AppStrings by lazy { AppStrings(AppLanguage.EN, buildEnStrings()) }
        val de: AppStrings by lazy { AppStrings(AppLanguage.DE, buildDeStrings()) }

        fun forLanguage(language: AppLanguage): AppStrings = when (language) {
            AppLanguage.EN -> en
            AppLanguage.DE -> de
        }
    }
}

${chunkedPool("EnStrings", enPool)}

${chunkedPool("DeStrings", dePool)}
`

const serverMessagesSource = `// Generated by apps/native/scripts/web_strings.mjs. Don't edit.
// Run pnpm strings:kotlin after changing the web catalog.
@file:Suppress("MaxLineLength")

package io.github.zekurio.matinee.l10n

class ServerMessage(
    val text: String,
    val names: List<String>,
    val localize: (AppStrings, Map<String, String>, Int) -> String,
    val plural: Boolean = false,
)

val serverMessages: List<ServerMessage> = listOf(
${serverTable.join("\n")}
)
`

await syncGeneratedFiles(
  [
    [
      "apps/native/shared/src/commonMain/kotlin/io/github/zekurio/matinee/l10n/AppStrings.g.kt",
      appStringsSource,
    ],
    [
      "apps/native/shared/src/commonMain/kotlin/io/github/zekurio/matinee/l10n/ServerMessages.g.kt",
      serverMessagesSource,
    ],
  ],
  { check, rerun: "pnpm strings:kotlin" },
)
