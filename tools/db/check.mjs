#!/usr/bin/env node
/*
 * Verifies packages/db/drizzle is consistent with packages/db/src/schema:
 * 1. Runs `drizzle-kit check` to validate migration journal/snapshot integrity.
 * 2. Runs `drizzle-kit generate` against a temporary copy of the migrations
 *    folder to confirm the TypeScript schema has zero unmigrated drift.
 * 3. Verifies the hand-written parts drizzle-kit can't generate are still in
 *    the migrations: the `pg_trgm` extension, the `set_updated_at` trigger
 *    function, and the required `Everyone` group.
 */

import { execFileSync } from "node:child_process"
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { fail, isMain, root } from "../lib.mjs"

const dbDir = join(root, "packages/db")
const drizzleDir = join(dbDir, "drizzle")

/** What the migrations must hold that the schema can't say. */
const requiredSql = [
  {
    pattern: /CREATE\s+EXTENSION\s+(IF\s+NOT\s+EXISTS\s+)?"?pg_trgm"?/i,
    what: "the `pg_trgm` extension the trigram indexes use",
  },
  {
    pattern: /CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+"?set_updated_at"?\s*\(/i,
    what: "the `set_updated_at` trigger function",
  },
  {
    pattern: /EXECUTE\s+FUNCTION\s+"?set_updated_at"?\s*\(/i,
    what: "the triggers that call `set_updated_at`",
  },
  {
    pattern: /INSERT\s+INTO\s+"access_group"[\s\S]*?'Everyone'/i,
    what: "the required `Everyone` access_group seed insert",
  },
]

/**
 * List `.sql` filenames in `dir`, sorted.
 *
 * @param {string} dir
 * @returns {string[]}
 */
function sqlFiles(dir) {
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".sql"))
    .toSorted()
}

if (isMain(import.meta.url)) {
  if (process.argv.length > 2) {
    fail("Usage: pnpm db:check", 2)
  }

  // 1. Snapshot and journal integrity.
  execFileSync("pnpm", ["exec", "drizzle-kit", "check"], {
    cwd: dbDir,
    stdio: "inherit",
  })

  // 2. Hand-written SQL: the extension, the trigger, and the seed.
  const allSql = sqlFiles(drizzleDir)
    .map((file) => readFileSync(join(drizzleDir, file), "utf8"))
    .join("\n")
  const missing = requiredSql.filter(({ pattern }) => !pattern.test(allSql))
  if (missing.length > 0) {
    fail(
      `packages/db/drizzle is missing ${missing.map(({ what }) => what).join(", ")}`,
    )
  }

  // 3. Schema drift check against a temp copy so packages/db/drizzle stays untouched.
  const temp = mkdtempSync(join(tmpdir(), "matinee-db-check-"))
  try {
    const out = join(temp, "drizzle")
    cpSync(drizzleDir, out, { recursive: true })
    const before = new Set(sqlFiles(out))

    execFileSync(
      "pnpm",
      [
        "exec",
        "drizzle-kit",
        "generate",
        "--dialect",
        "postgresql",
        "--casing",
        "snake_case",
        "--schema",
        "./src/schema/index.ts",
        "--out",
        out,
      ],
      { cwd: dbDir, stdio: "pipe" },
    )

    const added = sqlFiles(out).filter((file) => !before.has(file))
    if (added.length > 0) {
      fail(
        `Database schema in packages/db/src/schema has unmigrated changes (${added.join(", ")}). Run: pnpm db:generate --name <what>`,
      )
    }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
