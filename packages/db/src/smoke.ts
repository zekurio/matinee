/*
 * Migrates a throwaway database on a live Postgres and checks what the
 * migrations promise: that servers starting together migrate once, and the
 * extension, seed row, trigger, constraints, and cascades the schema leans
 * on. `pnpm db:smoke` runs it with DATABASE_URL, and CI runs it on the
 * Postgres the NixOS module ships.
 *
 * DATABASE_URL only has to let it create a database. It makes
 * `matinee_smoke_<hex>` beside the one the URL names, and drops it at the
 * end whatever happened, so the database the URL names is never touched.
 */

import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"

import { t } from "@matinee/contracts/schema"
import { eq } from "drizzle-orm"
import { Client, DatabaseError, type Pool } from "pg"

import { createDb, type Db, migrateDb } from "./index"
import { user } from "./schema"

const journal = t.object({ entries: t.array(t.object({ tag: t.string() })) })

/** The migrations drizzle-kit wrote, by their journal. */
function migrationCount(): number {
  const raw = readFileSync(
    new URL("../drizzle/meta/_journal.json", import.meta.url),
    "utf8",
  )
  return journal.parse(JSON.parse(raw)).entries.length
}

type Value = string | number | boolean | null

/** The one row a query returns. */
async function one<Row extends Record<string, Value>>(
  pool: Pool,
  text: string,
  values: readonly Value[] = [],
): Promise<Row> {
  const { rows } = await pool.query<Row>(text, [...values])
  assert.equal(rows.length, 1, `expected one row from: ${text}`)
  const [row] = rows
  assert.ok(row)
  return row
}

/** Runs a statement that Postgres must refuse with SQLSTATE `code`. */
async function refused(
  pool: Pool,
  code: string,
  text: string,
  values: readonly Value[] = [],
): Promise<void> {
  try {
    await pool.query(text, [...values])
  } catch (cause) {
    if (cause instanceof DatabaseError && cause.code === code) return
    throw cause
  }
  assert.fail(`expected SQLSTATE ${code} from: ${text}`)
}

async function check(label: string, body: () => Promise<void>): Promise<void> {
  const started = performance.now()
  await body()
  const ms = Math.round(performance.now() - started)
  process.stdout.write(`ok ${label} (${ms} ms)\n`)
}

async function runChecks(db: Db, pool: Pool): Promise<void> {
  await check(
    "concurrent migrations take turns, and a rerun applies nothing",
    async () => {
      await Promise.all([migrateDb(db), migrateDb(db)])
      await migrateDb(db)
      const applied = await one<{ count: number }>(
        pool,
        "select count(*)::int as count from drizzle.__drizzle_migrations",
      )
      assert.equal(applied.count, migrationCount())
      const locks = await one<{ count: number }>(
        pool,
        `select count(*)::int as count from pg_locks
       where locktype = 'advisory'
         and database = (select oid from pg_database where datname = current_database())`,
      )
      assert.equal(locks.count, 0, "migrateDb left an advisory lock held")
    },
  )

  await check("pg_trgm is installed", async () => {
    await one(
      pool,
      "select 1 as found from pg_extension where extname = 'pg_trgm'",
    )
  })

  await check("the Everyone group is seeded once", async () => {
    const group = await one<{
      name: string
      allLibraries: boolean
      downloads: boolean
      apiTokens: boolean
    }>(
      pool,
      `select name, all_libraries as "allLibraries", downloads,
              api_tokens as "apiTokens"
       from access_group where everyone`,
    )
    assert.deepEqual(group, {
      name: "Everyone",
      allLibraries: true,
      downloads: true,
      apiTokens: true,
    })
  })

  const longAgo = new Date("2000-01-01T00:00:00Z")
  const [account] = await db
    .insert(user)
    .values({ username: "smoke", updatedAt: longAgo })
    .returning({ id: user.id })
  assert.ok(account)

  await check(
    "set_updated_at moves updated_at unless an update sets it",
    async () => {
      const [moved] = await db
        .update(user)
        .set({ displayName: "Smoke" })
        .where(eq(user.id, account.id))
        .returning({ updatedAt: user.updatedAt })
      assert.ok(moved && moved.updatedAt > longAgo, "updated_at didn't move")

      const explicit = new Date("2001-02-03T04:05:06Z")
      const [kept] = await db
        .update(user)
        .set({ displayName: "Smoke again", updatedAt: explicit })
        .where(eq(user.id, account.id))
        .returning({ updatedAt: user.updatedAt })
      assert.equal(kept?.updatedAt.getTime(), explicit.getTime())
    },
  )

  const library = await one<{ id: string }>(
    pool,
    "insert into library (name, kind) values ('Smoke', 'movies') returning id",
  )
  const folder = await one<{ id: string }>(
    pool,
    "insert into library_folder (library_id, path) values ($1, '/media/movies') returning id",
    [library.id],
  )
  const title = await one<{ id: string }>(
    pool,
    `insert into title (library_id, kind, path, name, sort_name)
     values ($1, 'movie', '/media/movies/Smoke (2000)', 'Smoke', 'smoke')
     returning id`,
    [library.id],
  )
  const item = await one<{ id: string }>(
    pool,
    `insert into media_item
       (library_id, folder_id, title_id, path, relative_path, title,
        container, size_bytes, modified_at)
     values ($1, $2, $3, '/media/movies/Smoke (2000)/Smoke.mkv',
             'Smoke (2000)/Smoke.mkv', 'Smoke', 'mkv', 1, now())
     returning id`,
    [library.id, folder.id, title.id],
  )
  await pool.query(
    "insert into watch_progress (user_id, media_item_id, position_seconds) values ($1, $2, 60)",
    [account.id, item.id],
  )

  await check("check constraints refuse bad rows", async () => {
    await refused(
      pool,
      "23514",
      "insert into library (name, kind) values ('Bad', 'music')",
    )
    await refused(
      pool,
      "23514",
      "update watch_progress set position_seconds = -1 where user_id = $1",
      [account.id],
    )
    await refused(
      pool,
      "23514",
      "insert into person (provider, provider_id, name) values ('tmdb', null, 'Half')",
    )
  })

  await check(
    "unmatched people are unique by name, ignoring case",
    async () => {
      await pool.query("insert into person (name) values ('Jane Doe')")
      await refused(
        pool,
        "23505",
        "insert into person (name) values ('jane doe')",
      )
    },
  )

  await check(
    "deleting a library cascades to its titles, files, and progress",
    async () => {
      await pool.query("delete from library where id = $1", [library.id])
      const left = await one<{
        titles: number
        items: number
        progress: number
      }>(
        pool,
        `select (select count(*)::int from title where id = $1) as titles,
              (select count(*)::int from media_item where id = $2) as items,
              (select count(*)::int from watch_progress where media_item_id = $2) as progress`,
        [title.id, item.id],
      )
      assert.deepEqual(left, { titles: 0, items: 0, progress: 0 })
      await one(pool, `select 1 as found from "user" where id = $1`, [
        account.id,
      ])
    },
  )
}

async function main(databaseUrl: string): Promise<void> {
  const name = `matinee_smoke_${randomBytes(4).toString("hex")}`
  const target = new URL(databaseUrl)
  target.pathname = `/${name}`

  const admin = new Client({ connectionString: databaseUrl })
  await admin.connect()
  let created = false
  try {
    await admin.query(`create database "${name}"`)
    created = true
    const { db, pool } = createDb(target.toString())
    try {
      await runChecks(db, pool)
    } finally {
      await pool.end()
    }
  } finally {
    if (created) {
      await admin.query(`drop database if exists "${name}" with (force)`)
    }
    await admin.end()
  }
}

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  process.stderr.write("DATABASE_URL isn't set\n")
  process.exitCode = 2
} else {
  try {
    const started = performance.now()
    await main(databaseUrl)
    const ms = Math.round(performance.now() - started)
    process.stdout.write(`database smoke test passed (${ms} ms)\n`)
  } catch (cause) {
    process.stderr.write(
      `database smoke test failed: ${cause instanceof Error ? (cause.stack ?? cause.message) : String(cause)}\n`,
    )
    process.exitCode = 1
  }
}
