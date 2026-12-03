#!/usr/bin/env node
/*
 * Runs all code generators in order, or checks that every generated file is
 * up to date with `--check`. Today that's the Android app's server
 * messages, from the web app's catalogs.
 *
 *   pnpm codegen
 *   pnpm codegen:check
 */

import { isMain, run } from "../lib.mjs"
import { parseCodegenArgs } from "./lib.mjs"

/** @type {readonly { name: string; script: string }[]} */
export const GENERATORS = [
  { name: "android strings", script: "strings:android" },
]

if (isMain(import.meta.url)) {
  const { check } = parseCodegenArgs(process.argv.slice(2), {
    command: "pnpm codegen",
    description:
      "Regenerate (or verify with --check) all generated files: the Android app's server messages.",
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
