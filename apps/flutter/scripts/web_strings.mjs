#!/usr/bin/env node
// Generate the shared Flutter strings and the English server-message lookup.
// Run `pnpm strings:dart` after changing a web catalog.

import { globSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import {
  parseCodegenArgs,
  syncGeneratedFiles,
} from "../../../tools/codegen/lib.mjs"
import { root } from "../../../tools/lib.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm strings:dart",
  description:
    "Sync shared web i18n catalogs into apps/flutter/lib/l10n ARB files and server_messages.g.dart.",
})

const flutter = join(root, "apps/flutter")
const locales = join(root, "apps/web/src/i18n/locales")
const l10n = join(flutter, "lib/l10n")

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
  "collections",
  "downloads",
  "format",
  "library",
  "link",
  "media",
  "party",
  "playback",
  "playbackRules",
  "player",
  "playlists",
  "profile",
  "search",
  "shell",
  "system",
  "ui",
  "watchlist",
  "webhooks",
])

const sharedAreas = new Set(areas)
const localeFiles = readdirSync(join(locales, "en"))
  .filter((file) => file.endsWith(".ts") && file !== "index.ts")
  .map((file) => file.slice(0, -3))
for (const area of localeFiles) {
  if (!sharedAreas.has(area) && !webOnlyAreas.has(area)) {
    throw new Error(
      `Locale area "${area}" in apps/web/src/i18n/locales/en/${area}.ts is neither in areas nor webOnlyAreas in apps/flutter/scripts/web_strings.mjs`,
    )
  }
}

const forms = ["zero", "one", "two", "few", "many", "other"]
const placeholder = /\{(\w+)\}/g

/** @typedef {string | Map<string, string>} Message */

/**
 * Read the object literal after the export. Values are strings or plural({...}).
 * Reject unfamiliar syntax so a catalog edit can't silently drop later entries.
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
function dartKey(key) {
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
 * Flutter draws the score's star with a kit icon. Red Hat Text also lacks
 * the navigation arrow, so spell out these settings paths in both languages.
 * Fails loudly if a configured rewrite no longer matches the source copy.
 *
 * @param {string} key
 * @param {"en" | "de"} lang
 * @param {string} text
 * @returns {string}
 */
function flutterText(key, lang, text) {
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
    case "server.adminAuth.passwordsOffLink":
    case "server.adminAuth.passkeysOffLink":
    case "server.adminAuth.passkeysOffSaveFirst":
      return lang === "en"
        ? replaceExact("Settings → Account", "Account in Settings")
        : replaceExact("Einstellungen → Konto", "Konto in den Einstellungen")
    case "access.group.providerGroupHintNoClaim":
    case "users.invites.passkeysOff":
    case "users.invites.noMethod":
      return lang === "en"
        ? replaceExact(
            "Settings → Authentication",
            "Authentication in Settings",
          )
        : replaceExact(
            "Einstellungen → Authentifizierung",
            "Authentifizierung in den Einstellungen",
          )
    case "oidc.passwords.allowSignUpHint":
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
function dartString(value) {
  const quoted = JSON.stringify(value).replaceAll("$", "\\$")
  return value.includes("'")
    ? quoted
    : "'" + quoted.slice(1, -1).replaceAll('\\"', '"') + "'"
}

/** @type {{ en: { [k: string]: any }; de: { [k: string]: any } }} */
const arbs = {
  en: JSON.parse(readFileSync(join(l10n, "app_en.arb"), "utf8")),
  de: JSON.parse(readFileSync(join(l10n, "app_de.arb"), "utf8")),
}
/** @type {string[]} */
const table = []
const shared = new Set()

// Copy a message only when the app names it. The server
// lookup needs every server and validation message, so those always come.
const named = new Set(
  [
    ...globSync(["lib/**/*.dart", "test/**/*.dart"], {
      cwd: flutter,
      exclude: [
        "lib/l10n/app_localizations*.dart",
        "lib/l10n/server_messages.g.dart",
      ],
    }),
  ].flatMap((file) =>
    Array.from(
      readFileSync(join(flutter, file), "utf8").matchAll(/\bweb[A-Z]\w*/g),
      (m) => m[0],
    ),
  ),
)

for (const area of areas) {
  const english = readCatalog("en", area)
  const german = readCatalog("de", area)
  for (const [key, en] of english) {
    const de = german.get(key)
    if (de === undefined) {
      throw new Error(`German catalog de/${area}.ts is missing key ${key}`)
    }
    const id = dartKey(key)
    if (!key.startsWith(`${area}.`) || shared.has(id))
      throw new Error(`Invalid or duplicate key: ${key}`)
    if (area !== "server" && area !== "validation" && !named.has(id)) continue
    shared.add(id)
    const plural = en instanceof Map
    if (plural !== de instanceof Map) throw new Error(`${key}: plural mismatch`)

    // Preserve Flutter's positional API. Count is the first plural argument;
    // other positions follow the first occurrence in English, then German.
    /** @type {Set<string>} */
    const found = new Set()
    for (const message of [en, de]) {
      for (const text of message instanceof Map
        ? message.values()
        : [message]) {
        for (const name of names(text)) found.add(name)
      }
    }
    // A plural can select a form without printing its count. In that case
    // count is still an ICU argument, but consumes no numbered position.
    const args = plural ? [...new Set(["count", ...found])] : [...found]
    const params = args.map((name, i) =>
      plural && name === "count"
        ? "count"
        : `p${i + (plural && !found.has("count") ? 0 : 1)}`,
    )
    const positions = new Map(args.map((name, i) => [name, params[i] ?? ""]))
    /**
     * @param {"en" | "de"} lang
     * @param {string} text
     */
    const convert = (lang, text) =>
      flutterText(key, lang, text).replace(
        placeholder,
        (_, name) => `{${positions.get(name)}}`,
      )
    /** @type {readonly (readonly ["en" | "de", Message])[]} */
    const localesForKey = [
      ["en", en],
      ["de", de],
    ]
    for (const [lang, message] of localesForKey) {
      arbs[lang][id] =
        message instanceof Map
          ? "{count, plural, " +
            forms
              .filter((form) => message.has(form))
              .map(
                (form) =>
                  `${form === "zero" ? "=0" : form}{${convert(lang, message.get(form) ?? "")}}`,
              )
              .join(" ") +
            "}"
          : convert(lang, message)
    }
    const attr = `@${id}`
    // Existing descriptions identify the original import. New ones name the web key.
    /** @type {{ description: string; placeholders?: { [k: string]: { type: string } } }} */
    const meta = { description: arbs.en[attr]?.description ?? key }
    if (params.length) {
      meta.placeholders = Object.fromEntries(
        params.map((p) => [p, { type: p === "count" ? "int" : "String" }]),
      )
    }
    arbs.en[attr] = meta

    if (area !== "server" && area !== "validation") continue
    const text =
      en instanceof Map ? (en.get("one") ?? en.get("other") ?? "") : en
    const captures = names(text)
    const values = args.map((name) => {
      if (plural && name === "count") return "count"
      if (!captures.includes(name))
        throw new Error(`${key}: no English capture for ${name}`)
      return `values[${dartString(name)}]!`
    })
    const getter = id + (values.length ? `(${values.join(", ")})` : "")
    table.push(
      `  ServerMessage(${dartString(text)}, [${captures.map(dartString).join(", ")}], (l, values, count) => l.${getter}${plural ? ", plural: true" : ""}),`,
    )
  }
  for (const key of german.keys()) {
    if (!english.has(key))
      throw new Error(`German catalog has no English source for ${key}`)
  }
}

// Flutter owns its screen-reader score label and request diagnostics text.
// Only prune formerly imported messages, and point out callers before removal.
for (const [attr, metadata] of Object.entries(arbs.en)) {
  if (!attr.startsWith("@web") || shared.has(attr.slice(1))) continue
  if (
    !areas.some(
      (area) =>
        metadata.description === `strings_web_${area}.xml` ||
        metadata.description?.startsWith(`${area}.`),
    )
  )
    continue
  const id = attr.slice(1)
  const uses = globSync(["lib/**/*.dart", "test/**/*.dart"], {
    cwd: flutter,
    exclude: [
      "lib/l10n/app_localizations*.dart",
      "lib/l10n/server_messages.g.dart",
    ],
  }).filter((file) =>
    new RegExp(`\\b${id}\\b`).test(readFileSync(join(flutter, file), "utf8")),
  )
  if (uses.length)
    throw new Error(`Removed web key ${id} is still used by ${uses.join(", ")}`)
  delete arbs.en[id]
  delete arbs.en[attr]
  delete arbs.de[id]
  delete arbs.de[attr]
}

const serverMessagesSource = `// Generated by scripts/web_strings.mjs. Don't edit.
// Run pnpm strings:dart after changing the web catalog.
import 'app_localizations.dart';

class ServerMessage {
  const ServerMessage(this.text, this.names, this.localize, {this.plural = false});

  final String text;
  final List<String> names;
  final String Function(AppLocalizations, Map<String, String>, int) localize;
  final bool plural;
}

final serverMessages = <ServerMessage>[
${table.join("\n")}
];
`

await syncGeneratedFiles(
  [
    [
      "apps/flutter/lib/l10n/app_en.arb",
      `${JSON.stringify(arbs.en, null, 2)}\n`,
    ],
    [
      "apps/flutter/lib/l10n/app_de.arb",
      `${JSON.stringify(arbs.de, null, 2)}\n`,
    ],
    ["apps/flutter/lib/l10n/server_messages.g.dart", serverMessagesSource],
  ],
  { check, rerun: "pnpm strings:dart" },
)
