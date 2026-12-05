import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"

import { root } from "../lib.mjs"
import {
  diffRange,
  globToRegex,
  matchChanges,
  parsePatterns,
} from "./changes.mjs"

test("globToRegex distinguishes single-segment *, recursive **, and **/", () => {
  const single = globToRegex("apps/*/package.json")
  assert.equal(single.test("apps/web/package.json"), true)
  assert.equal(single.test("apps/web/sub/package.json"), false)

  const recursive = globToRegex("apps/android/**")
  assert.equal(recursive.test("apps/android/settings.gradle.kts"), true)
  assert.equal(
    recursive.test("apps/android/app/src/main/java/dev/matinee/proto/App.kt"),
    true,
  )
  assert.equal(recursive.test("apps/server/src/index.ts"), false)

  const anyDepth = globToRegex("**/*.md")
  assert.equal(anyDepth.test("README.md"), true)
  assert.equal(anyDepth.test("apps/web/README.md"), true)
  assert.equal(anyDepth.test("apps/web/src/index.ts"), false)

  // Regex metacharacters in filenames stay literal.
  const literal = globToRegex("apps/web/src/routes/profiles.$username.tsx")
  assert.equal(literal.test("apps/web/src/routes/profiles.$username.tsx"), true)
  assert.equal(
    literal.test("apps/web/src/routes/profilesX$username.tsx"),
    false,
  )
})

test("matchChanges applies ordered include/exclude rules and re-inclusions", () => {
  const patterns = parsePatterns(`
    apps/**
    !apps/android/**
    !**/*.md
  `)
  assert.equal(matchChanges(["apps/server/src/app.ts"], patterns), true)
  assert.equal(
    matchChanges(["apps/android/app/build.gradle.kts"], patterns),
    false,
  )
  assert.equal(matchChanges(["apps/server/README.md"], patterns), false)
  assert.equal(
    matchChanges(
      ["apps/android/app/build.gradle.kts", "apps/web/src/main.tsx"],
      patterns,
    ),
    true,
  )
  assert.equal(matchChanges([], patterns), false)

  // A later include overrides an earlier exclude.
  const reincluded = parsePatterns(`
    **
    !docs/**
    docs/critical.txt
  `)
  assert.equal(matchChanges(["docs/readme.txt"], reincluded), false)
  assert.equal(matchChanges(["docs/critical.txt"], reincluded), true)
})

test("matchChanges fails open when changed file list is null (no base commit)", () => {
  assert.equal(matchChanges(null, ["apps/android/**"]), true)
})

test("diffRange diffs a pull request's merge commit against its first parent", () => {
  // Main may have moved past BASE; HEAD^1 is what GitHub merged into.
  assert.deepEqual(diffRange("pull_request", "abc123", true), {
    from: "HEAD^1",
    fetch: null,
  })
  // A merge commit is only trusted on pull requests: a push of a merge
  // still compares to where the push started.
  assert.deepEqual(diffRange("push", "abc123", true), {
    from: "abc123",
    fetch: "abc123",
  })
})

test("diffRange falls back to BASE, and runs everything without one", () => {
  assert.deepEqual(diffRange("pull_request", "abc123", false), {
    from: "abc123",
    fetch: "abc123",
  })
  assert.equal(diffRange("pull_request", "", false), null)
  // A new branch's push has an all-zero `before`.
  assert.equal(diffRange("push", "0".repeat(40), false), null)
  assert.equal(diffRange("workflow_dispatch", "", false), null)
})

/**
 * The `PATHS_<NAME>` block in ci.yml, so these tests check the real filters.
 *
 * @param {string} name
 * @returns {string[]}
 */
function ciPatterns(name) {
  const lines = readFileSync(
    join(root, ".github/workflows/ci.yml"),
    "utf8",
  ).split("\n")
  const start = lines.findIndex((line) => line.trim() === `${name}: |`)
  assert.notEqual(start, -1, `${name} isn't in ci.yml`)
  const indent = (lines[start + 1] ?? "").search(/\S/)
  const block = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() && line.search(/\S/) < indent) break
    block.push(line)
  }
  return parsePatterns(block.join("\n"))
}

test("ci.yml runs shellcheck for scripts and the justfile only", () => {
  const shell = ciPatterns("PATHS_SHELL")
  assert.equal(matchChanges(["nix/dev-postgres.sh"], shell), true)
  assert.equal(matchChanges(["brand/render.sh"], shell), true)
  assert.equal(matchChanges(["justfile"], shell), true)
  assert.equal(matchChanges(["apps/server/src/app.ts"], shell), false)
})

test("ci.yml runs the android build only for android sources and its toolchain", () => {
  const android = ciPatterns("PATHS_ANDROID")
  assert.equal(
    matchChanges(["apps/android/app/build.gradle.kts"], android),
    true,
  )
  assert.equal(
    matchChanges(
      ["apps/android/tv/src/main/java/dev/matinee/tv/Home.kt"],
      android,
    ),
    true,
  )
  assert.equal(
    matchChanges(["brand/android/res/mipmap-anydpi/ic_launcher.xml"], android),
    true,
  )
  assert.equal(matchChanges(["nix/android.nix"], android), true)
  assert.equal(matchChanges(["package.json"], android), true)
  assert.equal(matchChanges(["apps/android/README.md"], android), false)
  assert.equal(matchChanges(["apps/server/src/app.ts"], android), false)
})

test("ci.yml runs the nix check only for what the package's source holds", () => {
  const nix = ciPatterns("PATHS_NIX")
  assert.equal(matchChanges(["apps/server/src/app.ts"], nix), true)
  assert.equal(matchChanges(["packages/db/src/index.ts"], nix), true)
  assert.equal(matchChanges(["flake.lock"], nix), true)
  // Outside nix/source.nix, or filtered out of it.
  assert.equal(matchChanges(["apps/android/app/build.gradle.kts"], nix), false)
  assert.equal(matchChanges(["apps/server/src/app.test.ts"], nix), false)
  assert.equal(matchChanges(["tools/ci/changes.test.mjs"], nix), false)
  assert.equal(matchChanges(["apps/server/README.md"], nix), false)
})
