import assert from "node:assert/strict"
import test from "node:test"

import { globToRegex, matchChanges, parsePatterns } from "./changes.mjs"

test("globToRegex distinguishes single-segment *, recursive **, and **/", () => {
  const single = globToRegex("apps/*/package.json")
  assert.equal(single.test("apps/web/package.json"), true)
  assert.equal(single.test("apps/web/sub/package.json"), false)

  const recursive = globToRegex("apps/flutter/**")
  assert.equal(recursive.test("apps/flutter/pubspec.yaml"), true)
  assert.equal(recursive.test("apps/flutter/lib/core/session.dart"), true)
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
    !apps/flutter/**
    !**/*.md
  `)
  assert.equal(matchChanges(["apps/server/src/app.ts"], patterns), true)
  assert.equal(matchChanges(["apps/flutter/lib/app.dart"], patterns), false)
  assert.equal(matchChanges(["apps/server/README.md"], patterns), false)
  assert.equal(
    matchChanges(
      ["apps/flutter/lib/app.dart", "apps/web/src/main.tsx"],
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
  assert.equal(matchChanges(null, ["apps/flutter/**"]), true)
})
