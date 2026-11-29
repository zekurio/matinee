/*
 * Downloads the pinned prebuilt Windows x86_64 libmpv archive from
 * edde746/mpv-build, verifies its SHA-256 digest, unpacks it, and exports
 * MPV_ROOT for CMake (via GITHUB_ENV in CI).
 */

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { fail, isMain, run, setForWorkflow } from "../lib.mjs"

export const MPV_WINDOWS_URL =
  "https://github.com/edde746/mpv-build/releases/download/binaries-42bac6793cc8/libmpv-windows-2f8afcbefc37-x86_64.zip"

export const MPV_WINDOWS_SHA256 =
  "b0e807d929a1f019264d01498daccef5681164c99907e3d4afcfbefbc798cf0a"

/**
 * Verifies the SHA-256 hex digest of `bytes` against `expected`.
 *
 * @param {Uint8Array} bytes
 * @param {string} expected
 */
export function verifySha256(bytes, expected) {
  const actual = createHash("sha256").update(bytes).digest("hex")
  if (actual !== expected.toLowerCase()) {
    fail(`libmpv archive SHA-256 mismatch: expected ${expected}, got ${actual}`)
  }
}

/**
 * Downloads and unpacks libmpv into `destination`.
 *
 * @param {string} destination
 */
async function install(destination) {
  const dest = resolve(destination)
  const dll = join(dest, "libmpv-2.dll")
  const header = join(dest, "include", "mpv", "render.h")
  if (existsSync(dll) && existsSync(header)) {
    process.stdout.write(`Using cached libmpv in ${dest}\n`)
    return dest
  }

  process.stdout.write(`Downloading ${MPV_WINDOWS_URL}\n`)
  const response = await fetch(MPV_WINDOWS_URL)
  if (!response.ok) {
    fail(
      `Failed to download libmpv (${response.status} ${response.statusText})`,
    )
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  verifySha256(bytes, MPV_WINDOWS_SHA256)

  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })
  const archive = join(dest, "libmpv.zip")
  writeFileSync(archive, bytes)
  // Windows 10/11 and Actions runners ship bsdtar, which unpacks zip archives.
  run("tar", ["-xf", archive, "-C", dest], dest)
  rmSync(archive, { force: true })

  if (!existsSync(dll) || !existsSync(header)) {
    fail(
      `Unpacked libmpv archive in ${dest} is missing libmpv-2.dll or headers`,
    )
  }
  process.stdout.write(`Unpacked libmpv to ${dest}\n`)
  return dest
}

if (isMain(import.meta.url)) {
  const base = process.env.RUNNER_TEMP || tmpdir()
  const target = process.argv[2] || join(base, "matinee-libmpv")
  const installed = await install(target)
  if (process.env.GITHUB_ENV) {
    setForWorkflow("GITHUB_ENV", "MPV_ROOT", installed)
  }
}
