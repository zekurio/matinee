import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { root } from "../../lib.mjs"

const oxlintBin = join(root, "node_modules/.bin/oxlint")
const pluginPath = join(root, "tools/oxlint/matinee/index.ts")

/**
 * Run the real oxlint binary with a single `matinee/*` rule enabled against
 * `source` in an isolated temp directory.
 *
 * @param {string} rule
 * @param {string} filename
 * @param {string} source
 */
function lintWithMatineeRule(rule, filename, source) {
  const dir = mkdtempSync(join(tmpdir(), "matinee-oxlint-test-"))
  try {
    const configPath = join(dir, ".oxlintrc.json")
    const filePath = join(dir, filename)
    writeFileSync(
      configPath,
      JSON.stringify({
        categories: {
          correctness: "off",
          suspicious: "off",
          perf: "off",
          pedantic: "off",
          style: "off",
        },
        jsPlugins: [pluginPath],
        rules: { [rule]: "error" },
      }),
    )
    writeFileSync(filePath, source)
    return spawnSync(oxlintBin, ["-c", configPath, filePath], {
      cwd: root,
      encoding: "utf8",
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test("matinee/require-access-filter flags unfiltered library, title, and mediaItem reads", () => {
  const bad = lintWithMatineeRule(
    "matinee/require-access-filter",
    "bad.ts",
    `
declare const db: any
declare const title: any
export function list() {
  return db.select().from(title)
}
`,
  )
  assert.notEqual(bad.status, 0)
  assert.match(bad.stdout + bad.stderr, /require-access-filter/)
})

test("matinee/require-access-filter allows reads filtered by visibleTitles or annotated with ACCESS:", () => {
  const filtered = lintWithMatineeRule(
    "matinee/require-access-filter",
    "filtered.ts",
    `
declare const db: any
declare const title: any
declare function visibleTitles(viewer: any): any
export function list(viewer: any) {
  return db.select().from(title).where(visibleTitles(viewer))
}
`,
  )
  assert.equal(filtered.status, 0, filtered.stdout + filtered.stderr)

  const annotated = lintWithMatineeRule(
    "matinee/require-access-filter",
    "annotated.ts",
    `
declare const db: any
declare const mediaItem: any
export function list() {
  // ACCESS: derived from a visible title row checked above.
  return db.select().from(mediaItem)
}
`,
  )
  assert.equal(annotated.status, 0, annotated.stdout + annotated.stderr)
})

test("matinee/no-arbitrary-font-size rejects text-[...] and allows theme font tokens", () => {
  const bad = lintWithMatineeRule(
    "matinee/no-arbitrary-font-size",
    "bad.tsx",
    `export const cls = "font-medium text-[13px] text-foreground"\n`,
  )
  assert.notEqual(bad.status, 0)
  assert.match(bad.stdout + bad.stderr, /no-arbitrary-font-size/)

  const good = lintWithMatineeRule(
    "matinee/no-arbitrary-font-size",
    "good.tsx",
    `export const cls = "font-medium text-13px text-foreground"\n`,
  )
  assert.equal(good.status, 0, good.stdout + good.stderr)
})
