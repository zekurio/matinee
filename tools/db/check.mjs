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
    pattern:
      /CONSTRAINT\s+"?media_item_title_library_fk"?\s+FOREIGN\s+KEY\s*\(\s*"?title_id"?\s*,\s*"?library_id"?\s*\)\s+REFERENCES\s+"?public"?\."?title"?\s*\(\s*"?id"?\s*,\s*"?library_id"?\s*\)\s+ON\s+DELETE\s+SET\s+NULL\s*\(\s*"?title_id"?\s*\)/i,
    what: "the Postgres 17 column-targeted `media_item_title_library_fk` foreign key",
  },
  {
    pattern: /INSERT\s+INTO\s+"access_group"[\s\S]*?'Everyone'/i,
    what: "the required `Everyone` access_group seed insert",
  },
]

/** Tables whose `updated_at` column is managed explicitly in application code. */
const MANUAL_UPDATED_AT_TABLES = new Set(["watch_progress", "playback_session"])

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

/**
 * Find every table in the latest Drizzle snapshot that has an `updated_at`
 * column and is not in `MANUAL_UPDATED_AT_TABLES`.
 *
 * @returns {string[]}
 */
function triggerManagedTables() {
  const metaDir = join(drizzleDir, "meta")
  const snapshots = readdirSync(metaDir)
    .filter((entry) => entry.endsWith("_snapshot.json"))
    .toSorted()
  const latest = snapshots.at(-1)
  if (!latest) fail("packages/db/drizzle/meta has no snapshot file")
  /** @type {{ tables?: Record<string, { name?: string; columns?: Record<string, unknown> }> }} */
  const snapshot = JSON.parse(readFileSync(join(metaDir, latest), "utf8"))
  const tables = Object.values(snapshot.tables ?? {})
  return tables
    .filter(
      (table) =>
        Boolean(table.name) &&
        !MANUAL_UPDATED_AT_TABLES.has(table.name ?? "") &&
        Boolean(table.columns && "updated_at" in table.columns),
    )
    .map((table) => table.name ?? "")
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

  // Every trigger-managed table with an `updated_at` column must have a
  // `set_updated_at` trigger in the migrations.
  const missingTriggers = triggerManagedTables().filter(
    (table) =>
      !new RegExp(
        `CREATE\\s+TRIGGER\\s+[^;]+\\s+ON\\s+"?${table}"?\\s+FOR\\s+EACH\\s+ROW\\s+EXECUTE\\s+FUNCTION\\s+"?set_updated_at"?\\s*\\(`,
        "i",
      ).test(allSql),
  )
  if (missingTriggers.length > 0) {
    fail(
      `Tables with updated_at missing a set_updated_at trigger: ${missingTriggers.join(", ")}`,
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
