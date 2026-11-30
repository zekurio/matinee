import assert from "node:assert/strict"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"

import { isIgnoreFile } from "./entries"
import { type IgnoreLayer, isPathIgnored, parseIgnore } from "./ignore"
import type { WalkState } from "./plan"
import { walk } from "./walk"

function emptyWalkState(): WalkState {
  return {
    visited: new Set(),
    unreadable: new Set(),
    notEntered: new Set(),
    listed: new Map(),
    ignoreLayers: new Map(),
  }
}

async function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "matinee-ignore-"))
  try {
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function createFiles(
  root: string,
  files: Record<string, string>,
): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content, "utf8")
  }
}

async function collectWalk(
  root: string,
  dir = root,
  deep = true,
  state = emptyWalkState(),
): Promise<{ files: string[]; state: WalkState }> {
  const found: string[] = []
  const controller = new AbortController()
  for await (const file of walk(root, dir, deep, state, controller.signal)) {
    found.push(file.relativePath)
  }
  found.sort()
  return { files: found, state }
}

function matcher(content: string, root = "/library") {
  const rules = parseIgnore(content)
  const layers: IgnoreLayer[] = [{ dir: root, rules }]
  return (relPath: string, isDir = false) =>
    isPathIgnored(layers, root, join(root, relPath), isDir)
}

test("isIgnoreFile matches .ignore and .nomedia only", () => {
  assert.equal(isIgnoreFile(".ignore"), true)
  assert.equal(isIgnoreFile(".nomedia"), true)
  assert.equal(isIgnoreFile(".IGNORE"), true)
  assert.equal(isIgnoreFile(".NoMedia"), true)
  assert.equal(isIgnoreFile(".gitignore"), false)
  assert.equal(isIgnoreFile(".DS_Store"), false)
  assert.equal(isIgnoreFile("movie.mkv"), false)
})

test("empty, whitespace-only, and comment-only .ignore parse to no rules", () => {
  assert.equal(parseIgnore("").length, 0)
  assert.equal(parseIgnore("   \n\t\r\n  ").length, 0)
  assert.equal(parseIgnore("# skip everything\n\n# second comment\n").length, 0)
  assert.equal(parseIgnore("\uFEFF# bom comment\r\n").length, 0)
})

test("gitignore wildcards, anchored paths, and directory rules", () => {
  const ignores = matcher(`
# comments are ignored
*.sample.mkv
ep?.mkv
ep[1-3].mp4
/root-only.mkv
Season 0/promo.mkv
Bonus/
/TopOnly/
`)

  // Basename wildcards match at any depth.
  assert.equal(ignores("movie.sample.mkv"), true)
  assert.equal(ignores("Dune/movie.sample.mkv"), true)
  assert.equal(ignores("Dune/movie.mkv"), false)

  // Single-character ? and character classes.
  assert.equal(ignores("Show/ep1.mkv"), true)
  assert.equal(ignores("Show/ep10.mkv"), false)
  assert.equal(ignores("Show/ep2.mp4"), true)
  assert.equal(ignores("Show/ep9.mp4"), false)

  // Anchored patterns (leading or middle slash) are relative to the .ignore dir.
  assert.equal(ignores("root-only.mkv"), true)
  assert.equal(ignores("Sub/root-only.mkv"), false)
  assert.equal(ignores("Season 0/promo.mkv"), true)
  assert.equal(ignores("Show/Season 0/promo.mkv"), false)

  // Trailing slash matches directories (and paths below them), not files.
  assert.equal(ignores("Bonus", true), true)
  assert.equal(ignores("Bonus", false), false)
  assert.equal(ignores("Movie/Bonus", true), true)
  assert.equal(ignores("Movie/Bonus/clip.mkv", false), true)

  // Anchored directory rule matches only at the root of the .ignore dir.
  assert.equal(ignores("TopOnly", true), true)
  assert.equal(ignores("TopOnly/clip.mkv", false), true)
  assert.equal(ignores("Nested/TopOnly", true), false)
  assert.equal(ignores("Nested/TopOnly/clip.mkv", false), false)
})

test("double-star patterns and escaped leading characters", () => {
  const ignores = matcher(`
**/samples/**
a/**/clip.mkv
\\#kept-hash.mkv
\\!bang.mkv
trailing\\  
`)

  assert.equal(ignores("samples/one.mkv"), true)
  assert.equal(ignores("Movie/samples/deep/one.mkv"), true)
  assert.equal(ignores("samples", true), false)

  assert.equal(ignores("a/clip.mkv"), true)
  assert.equal(ignores("a/b/c/clip.mkv"), true)
  assert.equal(ignores("x/a/clip.mkv"), false)

  assert.equal(ignores("#kept-hash.mkv"), true)
  assert.equal(ignores("!bang.mkv"), true)
  assert.equal(ignores("trailing "), true)
  assert.equal(ignores("trailing"), false)
})

test("negation re-includes files unless an ancestor directory is ignored", () => {
  const ignores = matcher(`
*.mkv
!keep.mkv
Blocked/
!Blocked/trying.mkv
*
!Allowed/
!Allowed/**
`)

  assert.equal(ignores("drop.mkv"), true)
  assert.equal(ignores("keep.mkv"), true) // overridden by trailing `*`
  assert.equal(ignores("Blocked", true), true)
  assert.equal(ignores("Blocked/trying.mkv"), true)
  assert.equal(ignores("Allowed", true), false)
  assert.equal(ignores("Allowed/film.mkv"), false)
  assert.equal(ignores("Allowed/Sub/film.mkv"), false)

  const simple = matcher(`
*.mkv
!keep.mkv
`)
  assert.equal(simple("drop.mkv"), true)
  assert.equal(simple("keep.mkv"), false)
  assert.equal(simple("Sub/keep.mkv"), false)
})

test("walk skips directories with .nomedia or an empty/comment-only .ignore", async () => {
  await withTempDir(async (root) => {
    await createFiles(root, {
      "Keep/Movie.mkv": "v",
      "HiddenNoMedia/.nomedia": "",
      "HiddenNoMedia/Secret.mkv": "v",
      "HiddenNoMedia/Deep/Nested.mkv": "v",
      "HiddenEmptyIgnore/.ignore": "",
      "HiddenEmptyIgnore/Secret.mkv": "v",
      "HiddenEmptyIgnore/Sub/Deep.mkv": "v",
      "HiddenCommentIgnore/.ignore": "# pause this folder\n\n  \n",
      "HiddenCommentIgnore/Secret.mkv": "v",
    })

    const { files, state } = await collectWalk(root)
    assert.deepEqual(files, ["Keep/Movie.mkv"])
    assert.equal(state.unreadable.size, 0)
  })
})

test("walk applies .ignore patterns and inherits rules into subdirectories", async () => {
  await withTempDir(async (root) => {
    await createFiles(root, {
      ".ignore": [
        "# root rules",
        "*.sample.mkv",
        "Trash/",
        "/TopSkip.mkv",
        "**/Extras/**",
      ].join("\n"),
      "TopSkip.mkv": "v",
      "Keep.mkv": "v",
      "Movie/TopSkip.mkv": "v",
      "Movie/Movie.mkv": "v",
      "Movie/Movie.sample.mkv": "v",
      "Movie/Trash/Old.mkv": "v",
      "Movie/Extras/Clip.mkv": "v",
      "Override/.ignore": "!special.sample.mkv\n*.avi\n",
      "Override/special.sample.mkv": "v",
      "Override/other.sample.mkv": "v",
      "Override/legacy.avi": "v",
      "Override/Deep/special.sample.mkv": "v",
      "Override/Deep/legacy.avi": "v",
    })

    const { files } = await collectWalk(root)
    assert.deepEqual(files, [
      "Keep.mkv",
      "Movie/Movie.mkv",
      "Movie/TopSkip.mkv",
      "Override/Deep/special.sample.mkv",
      "Override/special.sample.mkv",
    ])
  })
})

test("walk never reads .ignore or .nomedia above the library root", async () => {
  await withTempDir(async (outer) => {
    const root = join(outer, "Library")
    await createFiles(outer, {
      ".nomedia": "",
      ".ignore": "*.mkv\n",
      "Library/Dune (2021)/Dune (2021).mkv": "v",
    })

    const full = await collectWalk(root)
    assert.deepEqual(full.files, ["Dune (2021)/Dune (2021).mkv"])

    const targeted = await collectWalk(root, join(root, "Dune (2021)"))
    assert.deepEqual(targeted.files, ["Dune (2021)/Dune (2021).mkv"])
  })
})

test("targeted walk respects ancestor .ignore and .nomedia up to library root", async () => {
  await withTempDir(async (root) => {
    await createFiles(root, {
      ".ignore": "*.sample.mkv\nBlocked/\n",
      "Show/.ignore": "!keep.sample.mkv\n",
      "Show/Season 1/ep1.mkv": "v",
      "Show/Season 1/ep1.sample.mkv": "v",
      "Show/Season 1/keep.sample.mkv": "v",
      "Blocked/Deep/secret.mkv": "v",
      "NoMediaParent/.nomedia": "",
      "NoMediaParent/Child/secret.mkv": "v",
    })

    const season = await collectWalk(root, join(root, "Show/Season 1"))
    assert.deepEqual(season.files, [
      "Show/Season 1/ep1.mkv",
      "Show/Season 1/keep.sample.mkv",
    ])

    const blocked = await collectWalk(root, join(root, "Blocked/Deep"))
    assert.deepEqual(blocked.files, [])

    const nomedia = await collectWalk(root, join(root, "NoMediaParent/Child"))
    assert.deepEqual(nomedia.files, [])
  })
})

test("root .nomedia or empty .ignore skips files without marking root unreadable", async () => {
  await withTempDir(async (root) => {
    await createFiles(root, {
      ".nomedia": "",
      "Movie.mkv": "v",
    })

    const { files, state } = await collectWalk(root)
    assert.deepEqual(files, [])
    assert.equal(state.unreadable.has(root), false)
  })

  await withTempDir(async (root) => {
    await createFiles(root, {
      ".ignore": "",
    })

    const { files, state } = await collectWalk(root)
    assert.deepEqual(files, [])
    assert.equal(state.unreadable.has(root), false)
  })
})

test("listing-only walk excludes ignored subdirectories and subtitles", async () => {
  await withTempDir(async (root) => {
    await createFiles(root, {
      ".ignore": "SkipDir/\n*.ignored.srt\n",
      "Movie.mkv": "v",
      "Movie.en.srt": "sub",
      "Movie.ignored.srt": "sub",
      "KeepDir/Other.mkv": "v",
      "SkipDir/Hidden.mkv": "v",
    })

    const { files, state } = await collectWalk(root, root, false)
    assert.deepEqual(files, ["Movie.mkv"])
    assert.equal(state.notEntered.has(join(root, "KeepDir")), true)
    assert.equal(state.notEntered.has(join(root, "SkipDir")), false)
    assert.deepEqual(state.listed.get(root), {
      subtitles: ["Movie.en.srt"],
      folders: ["KeepDir"],
    })
  })
})
