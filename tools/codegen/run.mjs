#!/usr/bin/env node
/*
 * Runs all Kotlin code generators in order, or checks that every generated file
 * is up to date with `--check`.
 *
 *   pnpm codegen
 *   pnpm codegen:check
 */

import { isMain, run } from "../lib.mjs"
import { parseCodegenArgs } from "./lib.mjs"

/** @type {readonly { name: string; script: string }[]} */
export const GENERATORS = [
  { name: "api", script: "api:kotlin" },
  { name: "themes", script: "themes:kotlin" },
  { name: "icons", script: "icons:kotlin" },
  { name: "logo", script: "logo:kotlin" },
  { name: "strings", script: "strings:kotlin" },
]

if (isMain(import.meta.url)) {
  const { check } = parseCodegenArgs(process.argv.slice(2), {
    command: "pnpm codegen",
    description:
      "Regenerate (or verify with --check) all generated native app files: API client, theme presets, icons, logo, and shared strings.",
  })

  for (const generator of GENERATORS) {
    const args = check
      ? ["run", generator.script, "--check"]
      : ["run", generator.script]
    try {
      run("pnpm", args)
    } catch (cause) {
      if (
        cause instanceof Error &&
        "status" in cause &&
        Number.isInteger(cause.status)
      ) {
        process.exit(Number(cause.status) || 1)
      }
      throw cause
    }
  }
}
