/*
 * Shared Node-only helpers for repository scripts under tools/.
 * Zero third-party dependencies so CI and release jobs can run them before
 * `pnpm install`.
 */

import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const root = dirname(dirname(fileURLToPath(import.meta.url)))
export const packageJson = join(root, "package.json")

/**
 * True when `metaUrl` is the module Node executed directly, so scripts can
 * export functions for unit tests without running their CLI body on import.
 *
 * @param {string} metaUrl
 * @returns {boolean}
 */
export function isMain(metaUrl) {
  const entry = process.argv[1]
  return entry !== undefined && resolve(entry) === fileURLToPath(metaUrl)
}

/**
 * Prints why and exits, as an error annotation on a workflow run.
 *
 * @param {string} message
 * @param {number} [code]
 * @returns {never}
 */
export function fail(message, code = 1) {
  process.stderr.write(
    `${process.env.GITHUB_ACTIONS ? `::error::${message}` : message}\n`,
  )
  process.exit(code)
}

/**
 * Runs a command from the repository root, or `cwd`, showing its output.
 *
 * @param {string} command
 * @param {readonly string[]} args
 * @param {string} [cwd]
 */
export function run(command, args, cwd = root) {
  execFileSync(command, args, { cwd, stdio: "inherit" })
}

/**
 * Runs a command from the repository root and returns its trimmed stdout.
 *
 * @param {string} command
 * @param {readonly string[]} args
 * @param {string} [cwd]
 * @returns {string}
 */
export function read(command, args, cwd = root) {
  return execFileSync(command, args, { cwd, encoding: "utf8" }).trim()
}

/**
 * A required environment variable; fails cleanly when missing or empty.
 *
 * @param {string} name
 * @returns {string}
 */
export function env(name) {
  const value = process.env[name]
  if (!value) fail(`${name} isn't set`)
  return value
}

/**
 * Appends a `name=value` entry to a GitHub Actions runner file (GITHUB_OUTPUT,
 * GITHUB_ENV). Fails if `value` contains a newline.
 *
 * @param {string} file
 * @param {string} name
 * @param {string} value
 */
export function setForWorkflow(file, name, value) {
  if (/[\r\n]/.test(value)) {
    fail(`Workflow variable ${name} cannot contain a newline`)
  }
  appendFileSync(env(file), `${name}=${value}\n`)
}
