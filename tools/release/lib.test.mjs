import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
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
import {
  isNewerThan,
  latestReleaseTag,
  parseTagArgs,
  TAG_USAGE,
} from "./tag.mjs"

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

test("versionCode matches the Android app's Gradle formula", () => {
  const gradle = readFileSync(
    join(root, "apps/android/app/build.gradle.kts"),
    "utf8",
  )
  assert.match(
    gradle,
    /major\.toInt\(\) \* 10000 \+ minor\.toInt\(\) \* 100 \+ patch\.toInt\(\)/,
  )
})

test("Android Gradle config keeps the shipped release application id", () => {
  assert.match(
    readFileSync(join(root, "apps/android/app/build.gradle.kts"), "utf8"),
    /applicationId = "io\.github\.zekurio\.matinee"/,
  )
})

test("Android modules have no colliding string or plurals resource names", () => {
  const modules = ["core", "tv", "app"]
  for (const locale of ["values", "values-de"]) {
    /** @type {Map<string, string>} */
    const seen = new Map()
    for (const mod of modules) {
      const dir = join(root, "apps/android", mod, "src/main/res", locale)
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".xml")) continue
        const xml = readFileSync(join(dir, file), "utf8")
        for (const match of xml.matchAll(
          /<(string|plurals)\s+name="([^"]+)"/g,
        )) {
          const key = `${match[1]}:${match[2]}`
          const prev = seen.get(key)
          assert.equal(
            prev,
            undefined,
            `${locale}/${file}: ${key} collides between :${prev} and :${mod}`,
          )
          seen.set(key, mod)
        }
      }
    }
  }
})

test("escapePropertiesValue escapes backslashes, control chars, and leading spaces", () => {
  assert.equal(escapePropertiesValue("plain-pass"), "plain-pass")
  assert.equal(
    escapePropertiesValue("  lead\\mid\n\r\t\f"),
    "\\ \\ lead\\\\mid\\n\\r\\t\\f",
  )
  assert.equal(escapePropertiesValue("a b c"), "a b c")
})

test("readVersion reads a valid version from the root package.json", () => {
  const version = readVersion()
  assert.equal(VERSION.test(version), true)
})

test("compareDottedVersion orders numeric segments instead of lexicographic strings", () => {
  const sorted = ["36.0.10", "35.0.0", "9.1.0", "36.0.2"].toSorted(
    compareDottedVersion,
  )
  assert.deepEqual(sorted, ["9.1.0", "35.0.0", "36.0.2", "36.0.10"])
})

test("parseTagArgs takes one version and the flags after it", () => {
  assert.deepEqual(parseTagArgs(["0.2.0"]), {
    version: "0.2.0",
    dryRun: false,
    allowOlder: false,
  })
  assert.deepEqual(parseTagArgs(["0.2.0", "--dry-run"]), {
    version: "0.2.0",
    dryRun: true,
    allowOlder: false,
  })
  assert.deepEqual(parseTagArgs(["--allow-older", "0.2.0"]), {
    version: "0.2.0",
    dryRun: false,
    allowOlder: true,
  })
  assert.deepEqual(parseTagArgs(["0.2.0", "--dry-run", "--allow-older"]), {
    version: "0.2.0",
    dryRun: true,
    allowOlder: true,
  })
})

test("parseTagArgs rejects a missing version, unknown flags, and two versions", () => {
  assert.throws(() => parseTagArgs([]), { message: TAG_USAGE })
  assert.throws(() => parseTagArgs(["--dry-run"]), { message: TAG_USAGE })
  assert.throws(() => parseTagArgs(["--release", "0.2.0"]), {
    message: /Unknown option --release/,
  })
  assert.throws(() => parseTagArgs(["0.1.0", "0.2.0"]), {
    message: /Give one version, not 0\.1\.0 and 0\.2\.0/,
  })
  assert.throws(() => parseTagArgs(["0.2.0", "--dry-run", "--dry-run"]), {
    message: /--dry-run is given twice/,
  })
})

test("latestReleaseTag picks the highest release tag and ignores other tags", () => {
  assert.equal(latestReleaseTag([]), null)
  assert.equal(latestReleaseTag([""]), null)
  assert.equal(latestReleaseTag(["v0.0.11", "v0.0.12"]), "0.0.12")
  assert.equal(latestReleaseTag(["v0.2.0", "v0.10.0"]), "0.10.0")
  assert.equal(
    latestReleaseTag(["nightly", "v0.0.9", "v0.0.12-rc1", "release"]),
    "0.0.9",
  )
})

test("isNewerThan refuses releases that aren't above the latest tag", () => {
  assert.equal(isNewerThan("0.0.13", "0.0.12"), true)
  assert.equal(isNewerThan("0.0.12", "0.0.11"), true)
  assert.equal(isNewerThan("0.10.0", "0.2.0"), true)
  assert.equal(isNewerThan("0.0.11", "0.0.12"), false)
  assert.equal(isNewerThan("0.2.0", "0.10.0"), false)
  assert.equal(isNewerThan("0.0.12", "0.0.12"), false)
  assert.equal(isNewerThan("0.0.1", null), true)
})
