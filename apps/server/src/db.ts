import { createDb } from "@matinee/db"
import {
  and,
  or,
  type Placeholder,
  type SQL,
  sql,
  type SQLWrapper,
} from "drizzle-orm"
import type { PgColumn } from "drizzle-orm/pg-core"

import { env } from "./env"

export const { db, pool } = createDb(env.DATABASE_URL)

/** A Drizzle transaction handle from `db.transaction`. */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/**
 * `column = any($1)`, with the whole list as one array parameter, or a
 * placeholder for one in a prepared query. Drizzle builds each query from
 * its pieces on every call, and `inArray` adds a piece and a parameter per
 * value: for the hundred ids behind a row on Home, building the SQL cost
 * more CPU than running it.
 */
export function anyOf(
  column: PgColumn | SQL,
  values: readonly (string | number)[] | Placeholder,
  type: "uuid" | "text" | "int",
): SQL {
  const list = Array.isArray(values) ? sql.param(values) : values
  return sql`${column} = any(${list}::${sql.raw(type)}[])`
}

/** A named placeholder for a prepared query's parameter. */
export const arg = (name: string) => sql.placeholder(name)

/** `and(...)` with a required first predicate, returning `SQL` instead of `SQL | undefined`. */
export function all(
  first: SQLWrapper,
  ...rest: (SQLWrapper | undefined)[]
): SQL {
  return and(first, ...rest) ?? sql`true`
}

/** `or(...)` with a required first predicate, returning `SQL` instead of `SQL | undefined`. */
export function either(
  first: SQLWrapper,
  ...rest: (SQLWrapper | undefined)[]
): SQL {
  return or(first, ...rest) ?? sql`false`
}

/** `count(*) filter (where condition)`: the rows of a group that pass. */
export function countWhere(condition: SQLWrapper): SQL<number> {
  return sql<number>`count(*) filter (where ${condition})`.mapWith(Number)
}

/** `count(distinct value) filter (where condition)`, as `countWhere`. */
export function countDistinctWhere(
  value: SQLWrapper,
  condition: SQLWrapper,
): SQL<number> {
  return sql<number>`count(distinct ${value}) filter (where ${condition})`.mapWith(
    Number,
  )
}

/** `lower(value)` for case-insensitive comparisons and ordering. */
export function lower(value: PgColumn | string): SQL<string> {
  return sql<string>`lower(${value})`
}

/** `column is distinct from value`, typed against the column's data type. */
export function isDistinctFrom<T extends PgColumn>(
  column: T,
  value: T["_"]["data"] | null,
): SQL {
  return sql`${column} is distinct from ${value}`
}

/** `column @> value::jsonb`, for GIN-indexed jsonb containment checks. */
export function jsonbContains<T extends PgColumn>(
  column: T,
  value: T["_"]["data"],
): SQL {
  return sql`${column} @> ${JSON.stringify(value)}::jsonb`
}

/** Append `nulls last` to a Drizzle `asc(...)` or `desc(...)` ordering. */
export function nullsLast(order: SQL): SQL {
  return sql`${order} nulls last`
}

/** Append `nulls first` to a Drizzle `asc(...)` or `desc(...)` ordering. */
export function nullsFirst(order: SQL): SQL {
  return sql`${order} nulls first`
}
