#!/usr/bin/env node
// Generate dev.matinee.core.GeneratedContract.kt from the server's OpenAPI
// contract document (apps/server/src/rpc/openapi-spec.ts), so Android shares
// the contract fingerprint, enum values, verified REST paths, and core wire
// DTOs without drift. Run `pnpm contract:android` (or `pnpm codegen`) after
// editing packages/contracts; `pnpm codegen:check` verifies it is up to date.

import { execFileSync } from "node:child_process"

import {
  parseCodegenArgs,
  syncGeneratedFiles,
} from "../../../tools/codegen/lib.mjs"
import { root } from "../../../tools/lib.mjs"

const { check } = parseCodegenArgs(process.argv.slice(2), {
  command: "pnpm contract:android",
  description:
    "Generate Android Kotlin contract constants, paths, and wire DTOs from the OpenAPI spec.",
})

/**
 * @typedef {{
 *   type?: string
 *   enum?: unknown[]
 *   properties?: Record<string, SchemaNode>
 *   required?: string[]
 *   items?: SchemaNode
 *   anyOf?: SchemaNode[]
 *   $ref?: string
 * }} SchemaNode
 *
 * @typedef {{
 *   info: { version: string }
 *   paths?: Record<string, Record<string, unknown>>
 *   components?: { schemas?: Record<string, SchemaNode> }
 * }} OpenApiDoc
 */

/** @returns {OpenApiDoc} */
function loadOpenApiSpec() {
  const snippet = [
    'import { openapiSpec } from "./src/rpc/openapi-spec.ts";',
    "openapiSpec().then((doc) => process.stdout.write(JSON.stringify(doc)));",
  ].join("\n")
  const raw = execFileSync(
    "pnpm",
    ["--filter", "@matinee/server", "exec", "tsx", "-e", snippet],
    { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  )
  // Filter any pnpm banner lines before the JSON document starts.
  const start = raw.indexOf("{")
  if (start < 0) {
    throw new Error("Failed to read OpenAPI JSON from @matinee/server.")
  }
  return JSON.parse(raw.slice(start))
}

/**
 * Convert a wire string (e.g. "title.read", "auto-skip", "dolby-vision", "30d")
 * into a valid Kotlin UPPER_SNAKE_CASE identifier.
 * @param {string} value
 */
function kotlinConstName(value) {
  const normalized = value
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replaceAll(/[^a-zA-Z0-9]+/g, "_")
    .replaceAll(/^_+|_+$/g, "")
    .toUpperCase()
  return /^\d/.test(normalized) ? `V_${normalized}` : normalized
}

/** @param {string} value */
function kotlinString(value) {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("$", "\\$")}"`
}

/** @type {readonly { schema: string; objectName: string }[]} */
const ENUM_OBJECTS = [
  { schema: "Permission", objectName: "ContractPermissions" },
  { schema: "SubtitleSelectionMode", objectName: "SubtitleSelectionModes" },
  { schema: "PlaybackMethod", objectName: "PlaybackMethods" },
  { schema: "PlaybackQuality", objectName: "PlaybackQualities" },
  { schema: "PlaybackControlKind", objectName: "PlaybackControlKinds" },
  { schema: "PlaybackNoticeKind", objectName: "PlaybackNoticeKinds" },
  { schema: "MediaSegmentKind", objectName: "MediaSegmentKinds" },
  { schema: "CreditKind", objectName: "CreditKinds" },
  { schema: "TitleKind", objectName: "TitleKinds" },
  { schema: "TitleSort", objectName: "TitleSorts" },
  { schema: "SessionScope", objectName: "ContractSessionScopes" },
  { schema: "DevicePlatform", objectName: "DevicePlatforms" },
  { schema: "DiscoverRailId", objectName: "DiscoverRailIds" },
  { schema: "RequestState", objectName: "RequestStates" },
  { schema: "RequestStatus", objectName: "RequestStatuses" },
  { schema: "DownloadScopeKind", objectName: "DownloadScopeKinds" },
  { schema: "HdrFormat", objectName: "HdrFormats" },
  { schema: "WatchFilter", objectName: "WatchFilters" },
  { schema: "StatsRange", objectName: "StatsRanges" },
]

/** @type {readonly { name: string; path: string; method: string }[]} */
const VERIFIED_PATHS = [
  { name: "SYSTEM_INFO", path: "/system/info", method: "get" },
  { name: "AUTH_CONFIG", path: "/auth/config", method: "get" },
  { name: "AUTH_SESSION", path: "/auth/session", method: "get" },
  { name: "AUTH_SIGN_OUT", path: "/auth/sign-out", method: "post" },
  { name: "AUTH_APP_PASSWORD", path: "/auth/app/password", method: "post" },
  { name: "AUTH_APP_TOKEN", path: "/auth/app/token", method: "post" },
  { name: "AUTH_DEVICE", path: "/auth/device", method: "post" },
  { name: "AUTH_DEVICE_TOKEN", path: "/auth/device/token", method: "post" },
  { name: "AUTH_LOGIN_BACKDROP", path: "/auth/login-backdrop", method: "get" },
  {
    name: "ACCOUNT_SESSION_CLIENT",
    path: "/account/sessions/current/client",
    method: "put",
  },
  { name: "ACCOUNT_PLAYBACK", path: "/account/playback", method: "put" },
  { name: "ACCOUNT_LIBRARY", path: "/account/library", method: "patch" },
  { name: "ACCOUNT_PROFILES", path: "/account/profiles", method: "get" },
  {
    name: "ACCOUNT_PROFILES_LOCK",
    path: "/account/profiles/lock",
    method: "post",
  },
  { name: "HOME_FEATURED", path: "/home/featured", method: "get" },
  {
    name: "HOME_CONTINUE_WATCHING",
    path: "/home/continue-watching",
    method: "get",
  },
  { name: "HOME_NEXT_UP", path: "/home/next-up", method: "get" },
  { name: "LIBRARIES", path: "/libraries", method: "get" },
  { name: "TITLES_BROWSE", path: "/titles/browse", method: "post" },
  { name: "COLLECTIONS", path: "/collections", method: "get" },
  { name: "SEARCH", path: "/search", method: "get" },
  { name: "PLAYBACK_OPTIONS", path: "/playback/options", method: "get" },
  { name: "PLAYBACK_START", path: "/playback/start", method: "post" },
  { name: "PLAYBACK_SEEK", path: "/playback/seek", method: "post" },
  { name: "PLAYBACK_OFFLINE", path: "/playback/offline", method: "post" },
  { name: "DOWNLOADS_RESOLVE", path: "/downloads/resolve", method: "post" },
  { name: "DISCOVER_RAILS", path: "/discover/rails", method: "get" },
  { name: "DISCOVER_ROW", path: "/discover/row", method: "post" },
  { name: "CATALOG_DETAILS", path: "/catalog/details", method: "post" },
  { name: "CATALOG_SEARCH", path: "/catalog/search", method: "get" },
  { name: "REQUESTS", path: "/requests", method: "post" },
  { name: "REQUESTS_MINE", path: "/requests/mine", method: "post" },
]

/**
 * Schemas emitted directly as Kotlin `@Serializable` data classes from OpenAPI.
 * @type {readonly string[]}
 */
const GENERATED_DTO_SCHEMAS = [
  "ServerFeatures",
  "ServerInfo",
  "PlaybackNoticeVideo",
  "PlaybackNoticeAudio",
  "PlaybackNotice",
  "PlaybackControlEvent",
]

/**
 * Map an OpenAPI property schema node to a Kotlin type expression.
 * @param {SchemaNode} node
 * @param {boolean} isRequired
 * @param {ReadonlySet<string>} knownDtos
 * @returns {{ type: string; nullable: boolean }}
 */
function kotlinTypeOf(node, isRequired, knownDtos) {
  if (Array.isArray(node.anyOf)) {
    const hasNull = node.anyOf.some((branch) => branch.type === "null")
    const nonNull = node.anyOf.find((branch) => branch.type !== "null")
    if (nonNull) {
      const inner = kotlinTypeOf(nonNull, true, knownDtos)
      const nullable = hasNull || !isRequired || inner.nullable
      return {
        type: nullable ? `${inner.type.replace(/\?$/, "")}?` : inner.type,
        nullable,
      }
    }
  }
  const refPrefix = "#/components/schemas/"
  if (node.$ref && node.$ref.startsWith(refPrefix)) {
    const refName = node.$ref.slice(refPrefix.length)
    const base = knownDtos.has(refName) ? refName : "String"
    return { type: isRequired ? base : `${base}?`, nullable: !isRequired }
  }
  let base = "String"
  if (node.type === "boolean") base = "Boolean"
  else if (node.type === "integer") base = "Int"
  else if (node.type === "number") base = "Double"
  else if (node.type === "array" && node.items) {
    const item = kotlinTypeOf(node.items, true, knownDtos)
    base = `List<${item.type}>`
  }
  return { type: isRequired ? base : `${base}?`, nullable: !isRequired }
}

/**
 * Render one OpenAPI object schema into a Kotlin `@Serializable data class`.
 * @param {string} name
 * @param {SchemaNode} schema
 * @param {ReadonlySet<string>} knownDtos
 */
function renderDto(name, schema, knownDtos) {
  const properties = schema.properties ?? {}
  const required = new Set(schema.required ?? [])
  const lines = ["@Serializable", `data class ${name}(`]
  const entries = Object.entries(properties)
  for (const [propName, propSchema] of entries) {
    const isReq = required.has(propName)
    const { type, nullable } = kotlinTypeOf(propSchema, isReq, knownDtos)
    const defaultVal = nullable
      ? " = null"
      : type.startsWith("List<")
        ? " = emptyList()"
        : type === "Boolean"
          ? " = false"
          : ""
    lines.push(`    val ${propName}: ${type}${defaultVal},`)
  }
  lines.push(")")
  return lines.join("\n")
}

/** @param {OpenApiDoc} doc */
function generateKotlin(doc) {
  const schemas = doc.components?.schemas ?? {}
  const paths = doc.paths ?? {}

  // Verify every path Android depends on still exists in OpenAPI.
  for (const entry of VERIFIED_PATHS) {
    const item = paths[entry.path]
    if (!item || !(entry.method in item)) {
      throw new Error(
        `OpenAPI spec is missing ${entry.method.toUpperCase()} ${entry.path} (expected by ApiPaths.${entry.name}).`,
      )
    }
  }

  const out = [
    "// Generated by apps/android/scripts/api-contract.mjs from the server's OpenAPI spec.",
    "// Do not edit by hand; run `pnpm codegen` after changing packages/contracts.",
    "package dev.matinee.core",
    "",
    "import kotlinx.serialization.Serializable",
    "",
    "/** Contract identity matching `GET /api/health` and OpenAPI `info.version`. */",
    "object ContractInfo {",
    `    const val FINGERPRINT: String = ${kotlinString(doc.info.version)}`,
    "}",
    "",
    "/** REST API paths verified against the OpenAPI document at codegen time. */",
    "object ApiPaths {",
  ]
  for (const entry of VERIFIED_PATHS) {
    out.push(
      `    const val ${entry.name}: String = ${kotlinString(entry.path)}`,
    )
  }
  out.push("}", "")

  for (const { schema: schemaName, objectName } of ENUM_OBJECTS) {
    const node = schemas[schemaName]
    if (!node || !Array.isArray(node.enum)) {
      throw new Error(`OpenAPI schema ${schemaName} is not an enum.`)
    }
    const values = node.enum.map(String)
    out.push(`/** Wire values for OpenAPI \`${schemaName}\`. */`)
    out.push(`object ${objectName} {`)
    for (const value of values) {
      out.push(
        `    const val ${kotlinConstName(value)}: String = ${kotlinString(value)}`,
      )
    }
    const listRefs = values.map((value) => kotlinConstName(value)).join(", ")
    out.push(`    val VALUES: List<String> = listOf(${listRefs})`)
    out.push("}", "")
  }

  const knownDtos = new Set(GENERATED_DTO_SCHEMAS)
  for (const dtoName of GENERATED_DTO_SCHEMAS) {
    const node = schemas[dtoName]
    if (!node || node.type !== "object") {
      throw new Error(`OpenAPI schema ${dtoName} is missing or not an object.`)
    }
    out.push(renderDto(dtoName, node, knownDtos), "")
  }

  return `${out.join("\n").trimEnd()}\n`
}

const doc = loadOpenApiSpec()
const kotlin = generateKotlin(doc)

await syncGeneratedFiles(
  [
    [
      "apps/android/core/src/main/java/dev/matinee/core/GeneratedContract.kt",
      kotlin,
    ],
  ],
  { check, rerun: "pnpm contract:android" },
)
