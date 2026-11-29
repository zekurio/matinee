import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import {
  compareDottedVersion,
  escapePropertiesValue,
  readVersion,
  root,
  VERSION,
  versionCode,
} from "./lib.mjs"

test("VERSION enforces semver with minor and patch under 100", () => {
  for (const ok of ["0.0.1", "0.0.12", "1.2.3", "12.99.99"]) {
    assert.equal(VERSION.test(ok), true, `expected ${ok} to match`)
  }
  for (const bad of [
    "v1.0.0",
    "01.0.0",
    "0.100.0",
    "0.0.100",
    "1.2",
    "1.2.3-rc1",
  ]) {
    assert.equal(VERSION.test(bad), false, `expected ${bad} to be rejected`)
  }
})

test("versionCode packs major.minor.patch and rejects invalid versions", () => {
  assert.equal(versionCode("0.0.9"), 9)
  assert.equal(versionCode("0.0.12"), 12)
  assert.equal(versionCode("1.2.3"), 10203)
  assert.equal(versionCode("2.99.99"), 29999)
  assert.throws(() => versionCode("1.100.0"))
  assert.throws(() => versionCode("v1.0.0"))
})

test("versionCode matches Gradle and iOS version.sh formulas", () => {
  const gradle = readFileSync(
    join(root, "apps/flutter/android/app/build.gradle.kts"),
    "utf8",
  )
  assert.match(
    gradle,
    /major\.toInt\(\) \* 10000 \+ minor\.toInt\(\) \* 100 \+ patch\.toInt\(\)/,
  )

  // Exercise apps/flutter/ios/version.sh against a stub PlistBuddy so the
  // shell arithmetic is checked on Linux too.
  const dir = mkdtempSync(join(tmpdir(), "matinee-version-test-"))
  try {
    const pkg = join(dir, "package.json")
    const plist = join(dir, "Info.plist")
    const stub = join(dir, "plistbuddy")
    writeFileSync(pkg, '{"version": "1.2.3"}\n')
    writeFileSync(plist, "")
    writeFileSync(
      stub,
      `#!/usr/bin/env sh
set -eu
cmd="$2"
case "$cmd" in
  *"CFBundleShortVersionString") printf '%s\\n' "1.2.3" ;;
  *"CFBundleVersion") printf '%s\\n' "${versionCode("1.2.3")}" ;;
  *) exit 1 ;;
esac
`,
      { mode: 0o755 },
    )
    execFileSync(
      "sh",
      [join(root, "apps/flutter/ios/version.sh"), "--check", pkg, plist],
      { env: { ...process.env, PLISTBUDDY: stub } },
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("readVersion reads a valid version from the root package.json", () => {
  const version = readVersion()
  assert.equal(VERSION.test(version), true)
})

test("escapePropertiesValue escapes backslashes, control chars, and leading spaces", () => {
  assert.equal(escapePropertiesValue("plain-pass_123"), "plain-pass_123")
  assert.equal(escapePropertiesValue("a\\b\\c"), "a\\\\b\\\\c")
  assert.equal(escapePropertiesValue("line1\nline2\r\t"), "line1\\nline2\\r\\t")
  assert.equal(escapePropertiesValue("  lead space "), "\\ \\ lead space ")
})

test("compareDottedVersion orders numeric segments instead of lexicographic strings", () => {
  const sorted = ["36.0.10", "35.0.0", "9.1.0", "36.0.2"].toSorted(
    compareDottedVersion,
  )
  assert.deepEqual(sorted, ["9.1.0", "35.0.0", "36.0.2", "36.0.10"])
})
