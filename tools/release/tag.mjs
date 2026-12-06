#!/usr/bin/env node
/*
 * Releases a version: writes it to the root package.json, commits and tags
 * that on main, and pushes both. The tag starts .github/workflows/release.yml.
 *
 *     pnpm tag 0.2.0
 *     pnpm tag 0.2.0 --dry-run
 *
 * A dry run stops after the checks and prints what it would do, without
 * writing, committing, tagging, or pushing anything.
 */

import { readFileSync, writeFileSync } from "node:fs"

import {
  compareDottedVersion,
  fail,
  isMain,
  packageJson,
  read,
  readVersion,
  run,
  VERSION,
  VERSION_FIELD,
} from "./lib.mjs"

export const TAG_USAGE =
  "Usage: pnpm tag <major.minor.patch> [--dry-run] [--allow-older]"

/** A release tag, like `v0.2.0`, and the version it holds. */
const RELEASE_TAG = /^v(\d+\.\d+\.\d+)$/

/**
 * Parse `pnpm tag`'s arguments, the ones after `node tools/release/tag.mjs`:
 * one version, then `--dry-run` and/or `--allow-older`.
 *
 * Throws with TAG_USAGE on a command line it can't use; the CLI turns that
 * into exit 2.
 *
 * @param {readonly string[]} argv
 * @returns {{ version: string, dryRun: boolean, allowOlder: boolean }}
 */
export function parseTagArgs(argv) {
  /** @type {string | undefined} */
  let version
  let dryRun = false
  let allowOlder = false
  const flags = new Set()

  for (const arg of argv) {
    if (arg === "--dry-run" || arg === "--allow-older") {
      if (flags.has(arg)) throw new Error(`${arg} is given twice\n${TAG_USAGE}`)
      flags.add(arg)
      if (arg === "--dry-run") dryRun = true
      else allowOlder = true
      continue
    }
    if (arg.startsWith("-"))
      throw new Error(`Unknown option ${arg}\n${TAG_USAGE}`)
    if (version !== undefined)
      throw new Error(
        `Give one version, not ${version} and ${arg}\n${TAG_USAGE}`,
      )
    version = arg
  }

  if (version === undefined) throw new Error(TAG_USAGE)
  return { version, dryRun, allowOlder }
}

/**
 * The highest version among git tags, without its `v`, or null when no
 * release was tagged yet. Tags that aren't releases are ignored.
 *
 * @param {readonly string[]} tags
 * @returns {string | null}
 */
export function latestReleaseTag(tags) {
  /** @type {string | null} */
  let latest = null
  for (const tag of tags) {
    const version = RELEASE_TAG.exec(tag)?.[1]
    if (version === undefined) continue
    if (latest === null || compareDottedVersion(version, latest) > 0)
      latest = version
  }
  return latest
}

/**
 * Whether `version` is above the latest release, `latest`, a version without
 * its `v`, or null when nothing was released yet. A release must be strictly
 * newer, so tagging 0.0.11 after 0.0.12 takes `--allow-older`.
 *
 * @param {string} version
 * @param {string | null} latest
 * @returns {boolean}
 */
export function isNewerThan(version, latest) {
  return latest === null || compareDottedVersion(version, latest) > 0
}

/**
 * parseTagArgs, exiting 2 with its message on a command line it can't use.
 *
 * @param {readonly string[]} argv
 * @returns {{ version: string, dryRun: boolean, allowOlder: boolean }}
 */
function parseArgs(argv) {
  try {
    return parseTagArgs(argv)
  } catch (cause) {
    // parseTagArgs throws only for a bad command line, with usage in the
    // message.
    fail(cause instanceof Error ? cause.message : TAG_USAGE, 2)
  }
}

function main() {
  const { version, dryRun, allowOlder } = parseArgs(process.argv.slice(2))
  const tag = `v${version}`

  if (!VERSION.test(version)) fail(`'${version}' isn't a version like 0.2.0`)
  if (read("git", ["branch", "--show-current"]) !== "main")
    fail("Releases are tagged on main")
  if (read("git", ["status", "--porcelain"]) !== "")
    fail("The working tree has changes")

  run("git", ["fetch", "--quiet", "--tags", "origin", "main"])
  if (
    read("git", ["rev-parse", "HEAD"]) !==
    read("git", ["rev-parse", "origin/main"])
  )
    fail("main isn't at origin/main")
  if (read("git", ["tag", "--list", tag]) !== "") fail(`${tag} exists`)

  const latest = latestReleaseTag(read("git", ["tag", "--list"]).split("\n"))
  if (!allowOlder && !isNewerThan(version, latest))
    fail(
      `${tag} isn't newer than the latest release, v${latest}. ` +
        "Pass --allow-older to release it anyway.",
    )

  // The first release tags the version package.json starts with, so there
  // is nothing to commit.
  const current = readVersion()
  const bumps = current !== version

  if (dryRun) {
    process.stdout.write(
      [
        `Dry run: ${tag} would be released, and nothing is changed.`,
        latest === null
          ? "  Compared with: no release tag yet."
          : `  Compared with: v${latest}.`,
        ...(allowOlder && !isNewerThan(version, latest)
          ? [`  ${tag} is older, as --allow-older permits.`]
          : []),
        bumps
          ? `  package.json: ${current} -> ${version}, committed as "chore: release ${tag}".`
          : `  package.json: already ${version}, so nothing is committed.`,
        `  tag: git tag --annotate --message ${tag} ${tag}`,
        `  push: git push --atomic origin main ${tag}`,
        "",
      ].join("\n"),
    )
    return
  }

  if (bumps) {
    writeFileSync(
      packageJson,
      readFileSync(packageJson, "utf8").replace(
        VERSION_FIELD,
        `"version": "${version}"`,
      ),
    )
    run("git", [
      "commit",
      "--quiet",
      "--message",
      `chore: release ${tag}`,
      packageJson,
    ])
  }

  run("git", ["tag", "--annotate", "--message", tag, tag])
  try {
    run("git", ["push", "--atomic", "origin", "main", tag])
  } catch {
    const undo = bumps
      ? `git tag -d ${tag} && git reset --hard origin/main`
      : `git tag -d ${tag}`
    fail(
      `Push failed after creating local ${tag}. To roll back locally: ${undo}`,
    )
  }
}

if (isMain(import.meta.url)) main()
