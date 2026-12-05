/*
 * A scratch Postgres database for tests that run real queries.
 *
 * Typechecking can't tell that a query compares a `date` to text or
 * groups by an expression Postgres doesn't accept, so tests of SQL run
 * it. Each test file gets its own migrated database beside the one
 * `DATABASE_URL` names, which the `nix develop` shell and CI both
 * provide, and drops it afterwards. The named database itself is never
 * written to.
 *
 * The server's `db` connects to whatever `DATABASE_URL` holds when
 * `../db` is first imported, so a test asks for its database before
 * importing anything that reaches `../db`:
 *
 *   const scratch = await scratchDatabase()
 *   after(scratch.drop)
 *   const { db } = await import("../db")
 */
import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"

import { createDb, migrateDb } from "@matinee/db"

import { loadDotenv } from "../dotenv"

const PREFIX = "matinee_test_"

/** A scratch database this old was left by a run that died. */
const STALE_MS = 60 * 60 * 1000

/** How long closed connections get to leave a database before it's dropped. */
const LEAVE_MS = 2000

const NO_DATABASE =
  "Tests that run SQL need Postgres. Run them inside `nix develop`, or point DATABASE_URL at a Postgres whose role may create databases."

/** The names this file gives: the prefix, when it was made, and a random tail. */
const SCRATCH_NAME = /^matinee_test_(\d+)_[0-9a-f]{8}$/

/**
 * Whether `name` is a scratch database an earlier run left behind. Only
 * a name of this file's own shape counts, so nothing else is dropped.
 */
function isLeftover(name: string, now: number): boolean {
  const made = SCRATCH_NAME.exec(name)?.[1]
  return made !== undefined && now - Number(made) >= STALE_MS
}

export async function scratchDatabase(): Promise<{
  drop: () => Promise<void>
}> {
  loadDotenv()
  const base = process.env.DATABASE_URL
  if (!base) throw new Error(NO_DATABASE)
  const admin = createDb(base)
  const name = `${PREFIX}${Date.now()}_${randomUUID().slice(0, 8)}`
  try {
    const leftovers = await admin.pool.query<{ datname: string }>(
      "select datname from pg_database where datname like $1",
      [`${PREFIX.replaceAll("_", "\\_")}%`],
    )
    for (const { datname } of leftovers.rows) {
      if (!isLeftover(datname, Date.now())) continue
      // Another run may be dropping the same one.
      await admin.pool
        .query(`drop database if exists "${datname}" with (force)`)
        .catch(() => {})
    }
    await admin.pool.query(`create database "${name}"`)
  } catch (cause) {
    await admin.pool.end()
    throw new Error(NO_DATABASE, { cause })
  }

  const url = new URL(base)
  url.pathname = `/${name}`
  const dropScratch = async () => {
    // A pool reports it has ended before its connections have closed.
    // Dropping the database under one that hasn't ends it with an error
    // nobody is left to catch, which fails the test file, so wait for
    // them to go. `force` is for one that never does.
    for (let waited = 0; waited < LEAVE_MS; waited += 20) {
      const connected = await admin.pool.query(
        "select 1 from pg_stat_activity where datname = $1 limit 1",
        [name],
      )
      if (connected.rows.length === 0) break
      await sleep(20)
    }
    await admin.pool.query(`drop database if exists "${name}" with (force)`)
    await admin.pool.end()
  }
  const scratch = createDb(url.href)
  try {
    await migrateDb(scratch.db)
  } catch (cause) {
    await scratch.pool.end()
    await dropScratch()
    throw cause
  }
  await scratch.pool.end()
  process.env.DATABASE_URL = url.href

  return {
    async drop() {
      const { pool } = await import("../db")
      await pool.end()
      await dropScratch()
    },
  }
}
