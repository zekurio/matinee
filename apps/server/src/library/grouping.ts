import { t } from "@matinee/contracts/schema"
import { setting } from "@matinee/db"
import { eq } from "drizzle-orm"

import { db } from "../db"

/*
 * Which rules the libraries' files were last grouped into titles by. A
 * scan regroups only the folders it touched, so when the rules change,
 * as when a movie folder's versions became one title, libraries that
 * were grouped by the old ones keep their old titles until something
 * regroups them. The scan task regroups every library once, then stores
 * the rules' number here.
 */

const KEY = "title-grouping"

/**
 * The number of the rules in `assignTitles`. Raise it when files group
 * differently, and every library regroups once after the upgrade.
 * 1: a movie folder's versions are one title, by Jellyfin's rule.
 */
const RULES = 1

const Saved = t.object({ rules: t.number().int() })

/** The libraries were grouped by older rules than these. */
export async function groupingStale(): Promise<boolean> {
  const [row] = await db.select().from(setting).where(eq(setting.key, KEY))
  const saved = Saved.safeParse(row?.value ?? {})
  return !saved.success || saved.data.rules < RULES
}

/** Every library is grouped by the current rules. */
export async function groupingDone(): Promise<void> {
  const value = { rules: RULES }
  await db
    .insert(setting)
    .values({ key: KEY, value })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value, updatedAt: new Date() },
    })
}
