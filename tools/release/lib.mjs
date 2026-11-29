/*
 * Release-specific helpers layered over tools/lib.mjs. Uses Node's own
 * modules only, so .github/workflows/release.yml runs them before any install.
 */

import { readFileSync } from "node:fs"

import { fail, packageJson } from "../lib.mjs"

export {
  env,
  fail,
  isMain,
  packageJson,
  read,
  root,
  run,
  setForWorkflow,
} from "../lib.mjs"

/**
 * A version `just tag` takes. Minor and patch stay under 100, to fit the
 * Android version code, see versionCode.
 */
export const VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d?)\.(?:0|[1-9]\d?)$/
export const VERSION_FIELD = /"version": "[^"]*"/

/**
 * The version in the root package.json, the one every part has.
 *
 * @param {string} [file]
 * @returns {string}
 */
export function readVersion(file = packageJson) {
  const match = /"version": "([^"]*)"/.exec(readFileSync(file, "utf8"))
  if (!match || !match[1]) fail("The root package.json has no version")
  return match[1]
}

/**
 * The Android version code of `version`: major, minor, patch, two digits
 * for each of the last two. apps/flutter/android/app/build.gradle.kts
 * and apps/flutter/ios/version.sh pack it the same way.
 *
 * @param {string} version
 * @returns {number}
 */
export function versionCode(version) {
  if (!VERSION.test(version)) {
    throw new Error(
      `Version '${version}' must be major.minor.patch with minor and patch under 100`,
    )
  }
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number)
  return major * 10000 + minor * 100 + patch
}

/**
 * Escape a value for Java `java.util.Properties.load()`.
 * Escapes backslashes, control characters, and leading spaces so passwords
 * with special characters are never mangled or split across lines.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapePropertiesValue(value) {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replaceAll("\f", "\\f")
    .replace(/^ +/, (spaces) => spaces.replaceAll(" ", "\\ "))
}

/**
 * Compare dotted numeric version strings (e.g. Android build-tools "36.0.0")
 * in ascending numeric order.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function compareDottedVersion(a, b) {
  const left = a.split(".").map((part) => Number.parseInt(part, 10) || 0)
  const right = b.split(".").map((part) => Number.parseInt(part, 10) || 0)
  const len = Math.max(left.length, right.length)
  for (let i = 0; i < len; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff !== 0) return diff
  }
  return a.localeCompare(b)
}
