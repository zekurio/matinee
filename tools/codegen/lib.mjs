/*
 * Shared CLI parsing and file synchronization for Matinee's code generators.
 * Strict flag parsing prevents typos like `--chek` from silently writing files.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import { fail, root } from "../lib.mjs"

/**
 * Parse generator flags. Accepts no arguments, `--check`, or `--help`/`-h`.
 * Rejects unknown or extra arguments with exit code 2.
 *
 * @param {readonly string[]} argv
 * @param {{ command: string; description: string }} info
 * @returns {{ check: boolean }}
 */
export function parseCodegenArgs(argv, info) {
  let check = false
  for (const arg of argv) {
    if (arg === "--check") {
      check = true
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        `${info.description}\n\nUsage:\n  ${info.command} [--check]\n`,
      )
      process.exit(0)
    } else {
      fail(`Unknown argument: ${arg}\nUsage: ${info.command} [--check]`, 2)
    }
  }
  return { check }
}

/**
 * Read a UTF-8 file, returning null only when it does not exist (`ENOENT`).
 * Other I/O errors (permissions, EISDIR, etc.) propagate.
 *
 * @param {string} path
 * @returns {Promise<string | null>}
 */
export async function readOptionalFile(path) {
  try {
    return await readFile(path, "utf8")
  } catch (cause) {
    if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") {
      return null
    }
    throw cause
  }
}

/**
 * Compare or write a map of `[repoRelativePath, contents]` pairs.
 * In `--check` mode, reports all stale files and sets `process.exitCode = 1`.
 *
 * @param {Iterable<readonly [string, string]>} files
 * @param {{ check: boolean; rerun: string; baseDir?: string }} options
 * @returns {Promise<string[]>}
 */
export async function syncGeneratedFiles(files, options) {
  const base = options.baseDir ?? root
  /** @type {string[]} */
  const stale = []
  for (const [relativePath, contents] of files) {
    const absolute = join(base, relativePath)
    const current = await readOptionalFile(absolute)
    if (current === contents) continue
    if (options.check) {
      stale.push(relativePath)
    } else {
      await mkdir(dirname(absolute), { recursive: true })
      await writeFile(absolute, contents)
    }
  }
  if (stale.length > 0) {
    const noun = stale.length === 1 ? "is" : "are"
    process.stderr.write(
      `${stale.join(", ")} ${noun} out of date. Run: ${options.rerun}\n`,
    )
    process.exitCode = 1
  }
  return stale
}
