#!/usr/bin/env node
/*
 * Sets pnpmDepsHash in nix/package.nix to the hash of the pnpm store the
 * lockfile resolves to, after pnpm-lock.yaml changes. It builds the package,
 * takes the hash Nix reports on a mismatch, writes it, and builds again.
 *
 *     nix run .#update-pnpm-hash
 */

import { spawnSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { fail, isMain, root } from "../lib.mjs"

const packageNix = join(root, "nix/package.nix")
const HASH_LINE = /pnpmDepsHash \? "sha256-[A-Za-z0-9+/=]+"/g
const GOT_HASH = /got:\s+(sha256-[A-Za-z0-9+/=]+)/

/**
 * Builds the package without a result link.
 *
 * @returns {{ ok: boolean, stderr: string }}
 */
function buildPackage() {
  const result = spawnSync("nix", ["build", ".#matinee", "--no-link"], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "inherit", "pipe"],
  })
  if (result.error) fail(`Couldn't run nix: ${result.error.message}`)
  return { ok: result.status === 0, stderr: result.stderr }
}

/**
 * The hash Nix got for a fixed-output derivation whose declared hash was
 * wrong, or undefined when the build failed some other way.
 *
 * @param {string} stderr
 * @returns {string | undefined}
 */
export function mismatchedHash(stderr) {
  return GOT_HASH.exec(stderr)?.[1]
}

/**
 * `source` with its one pnpmDepsHash default set to `hash`.
 *
 * @param {string} source
 * @param {string} hash
 * @returns {string}
 */
export function withHash(source, hash) {
  const matches = source.match(HASH_LINE)?.length ?? 0
  if (matches !== 1)
    fail(
      `Expected one pnpmDepsHash default in nix/package.nix, found ${matches}`,
    )
  return source.replace(HASH_LINE, `pnpmDepsHash ? "${hash}"`)
}

if (isMain(import.meta.url)) {
  if (process.argv.length !== 2) fail("Usage: nix run .#update-pnpm-hash", 2)

  const first = buildPackage()
  if (first.ok) {
    process.stdout.write(
      "pnpmDepsHash in nix/package.nix is already up to date.\n",
    )
    process.exit(0)
  }

  const hash = mismatchedHash(first.stderr)
  if (hash === undefined) {
    process.stderr.write(first.stderr)
    fail("nix build failed without a pnpmDepsHash mismatch")
  }

  writeFileSync(packageNix, withHash(readFileSync(packageNix, "utf8"), hash))

  const second = buildPackage()
  if (!second.ok) {
    process.stderr.write(second.stderr)
    fail(`nix build still fails with pnpmDepsHash ${hash}`)
  }
  process.stdout.write(`Updated pnpmDepsHash in nix/package.nix to ${hash}.\n`)
}
