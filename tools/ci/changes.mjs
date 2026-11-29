/*
 * The first job of .github/workflows/ci.yml: says which of its checks a
 * change needs. A workflow skipped by a `paths` filter never reports its
 * checks, so a required one stays pending; a job skipped by `if:` passes.
 * So ci.yml always runs, and its jobs read the outputs this sets.
 *
 * Each argument names a check, and `PATHS_<NAME>` holds its patterns, one
 * per line, with GitHub's `paths` syntax: `*` stays within a directory,
 * `**` crosses them, and a later `!pattern` takes files back out. The
 * check runs when a changed file is left in. Without a base to compare to,
 * as on a manual run, every check runs.
 */

import { execFileSync } from "node:child_process"

import { fail, isMain, root, setForWorkflow } from "../lib.mjs"

/**
 * Compile a GitHub `paths` glob pattern into a regex over a whole repo path.
 *
 * @param {string} pattern
 * @returns {RegExp}
 */
export function globToRegex(pattern) {
  let source = ""
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i]
    if (char === undefined) continue
    if (char === "*" && pattern[i + 1] === "*") {
      i++
      if (pattern[i + 1] === "/") {
        i++
        source += "(?:.*/)?"
      } else {
        source += ".*"
      }
    } else if (char === "*") {
      source += "[^/]*"
    } else if (char === "?") {
      source += "[^/]"
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    }
  }
  return new RegExp(`^${source}$`)
}

/**
 * Whether any file in `changed` matches the ordered include/exclude `patterns`.
 * When `changed` is null (no base commit), always returns true.
 *
 * @param {readonly string[] | null} changed
 * @param {readonly string[]} patterns
 * @returns {boolean}
 */
export function matchChanges(changed, patterns) {
  if (changed === null) return true
  const rules = patterns.map((pattern) => {
    const exclude = pattern.startsWith("!")
    return {
      exclude,
      regex: globToRegex(exclude ? pattern.slice(1) : pattern),
    }
  })
  return changed.some((file) => {
    let included = false
    for (const rule of rules) {
      if (rule.regex.test(file)) included = !rule.exclude
    }
    return included
  })
}

/**
 * Parse multiline `PATHS_<NAME>` environment text into trimmed non-empty patterns.
 *
 * @param {string} raw
 * @returns {string[]}
 */
export function parsePatterns(raw) {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
}

/**
 * The files changed since `base`, or null when every check should run.
 *
 * @param {string} base
 * @returns {string[] | null}
 */
function changedFiles(base) {
  if (!base || /^0+$/.test(base)) return null
  /** @param {readonly string[]} args */
  const git = (args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
  try {
    git(["fetch", "--quiet", "--depth=1", "origin", base])
    const files = git(["diff", "--name-only", base, "HEAD"])
    process.stdout.write(
      files ? `Changed since ${base}:\n${files}\n` : "Nothing changed\n",
    )
    return files ? files.split("\n") : []
  } catch (cause) {
    // A force push can leave `before` unreachable. Check everything then.
    const detail = cause instanceof Error ? ` (${cause.message})` : ""
    process.stdout.write(
      `Can't compare to ${base}${detail}, running every check\n`,
    )
    return null
  }
}

if (isMain(import.meta.url)) {
  const names = process.argv.slice(2)
  if (names.length === 0) fail("Name the checks to decide on", 2)

  const changed = changedFiles(process.env.BASE ?? "")

  for (const name of names) {
    const variable = `PATHS_${name.toUpperCase()}`
    const patterns = parsePatterns(process.env[variable] ?? "")
    if (patterns.length === 0) fail(`${variable} isn't set`)

    const runs = matchChanges(changed, patterns)
    process.stdout.write(`${name}: ${runs ? "runs" : "skipped"}\n`)
    setForWorkflow("GITHUB_OUTPUT", name, String(runs))
  }
}
