#!/usr/bin/env node
/*
 * Runs all code generators in order, or checks that every generated file is
 * up to date with `--check`: Android server-message translations from the web
 * app's catalogs and Kotlin contract constants from `packages/contracts`.
 *
 *   pnpm codegen
 *   pnpm codegen:check
 */

import { isMain, run } from "../lib.mjs"
import { parseCodegenArgs } from "./lib.mjs"

/** @type {readonly { name: string; script: string }[]} */
export const GENERATORS = [
  { name: "android strings", script: "strings:android" },
  { name: "android contract", script: "contract:android" },
]

if (isMain(import.meta.url)) {
  const { check } = parseCodegenArgs(process.argv.slice(2), {
    command: "pnpm codegen",
    description:
      "Regenerate (or verify with --check) all generated files: Android server messages and Kotlin OpenAPI contract definitions.",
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
