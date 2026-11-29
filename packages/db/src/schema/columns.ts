import { sql, type SQL } from "drizzle-orm"
import { type AnyPgColumn, timestamp } from "drizzle-orm/pg-core"

export const instant = () => timestamp({ withTimezone: true })

export const createdAt = () => instant().notNull().defaultNow()

/** A string as a SQL literal, its quotes doubled. */
function literal(value: string) {
  return `'${value.replaceAll("'", "''")}'`
}

/**
 * `column in ('a', 'b')`, for a check that holds a text column to a list
 * from the contracts. The values are written out rather than bound, since
 * a constraint has no parameters, and drizzle-kit compares the text.
 */
export function inValues(column: AnyPgColumn, values: readonly string[]): SQL {
  return sql`${column} in (${sql.raw(values.map(literal).join(", "))})`
}

/** As `inValues`, letting the column be null too. */
export function nullableInValues(
  column: AnyPgColumn,
  values: readonly string[],
): SQL {
  return sql`${column} is null or ${inValues(column, values)}`
}
