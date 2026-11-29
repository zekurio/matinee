import { fileURLToPath } from "node:url"

import { drizzle } from "drizzle-orm/node-postgres"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { Pool } from "pg"

import * as schema from "./schema"

export * from "./schema"

export function createDb(databaseUrl: string) {
  const pool = new Pool({ connectionString: databaseUrl, max: 10 })
  const db = drizzle({ client: pool, schema, casing: "snake_case" })
  return { db, pool }
}

export type Db = ReturnType<typeof createDb>["db"]

const defaultMigrationsFolder = fileURLToPath(
  new URL("../drizzle", import.meta.url),
)

/** Names the advisory lock that lets one process migrate at a time. */
const migrateLock = "matinee:migrate"

/**
 * Applies the migrations under a session advisory lock, so servers that
 * start together don't run them twice. The lock and the migrations share
 * one connection: the lock belongs to its session, and a migrator on the
 * pool could wait on a connection the lock holds.
 */
export async function migrateDb(
  db: Db,
  migrationsFolder = defaultMigrationsFolder,
): Promise<void> {
  const client = await db.$client.connect()
  try {
    await client.query("select pg_advisory_lock(hashtextextended($1, 0))", [
      migrateLock,
    ])
    const locked = drizzle({ client, schema, casing: "snake_case" })
    await migrate(locked, { migrationsFolder })
  } finally {
    await client
      .query("select pg_advisory_unlock(hashtextextended($1, 0))", [
        migrateLock,
      ])
      .catch(() => {})
    client.release()
  }
}
