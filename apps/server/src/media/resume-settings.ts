import { RESUME_DEFAULTS, ResumeSettings } from "@matinee/contracts"
import { setting } from "@matinee/db"
import { eq } from "drizzle-orm"

import { db } from "../db"
import { log } from "../log"

/*
 * When a stop leaves a resume point and when it counts as watched, as an
 * admin set it; the rules are in resume-rules.ts. Settings load once and
 * change only through `saveResume`, so every report reads them for free.
 */

const KEY = "resume"

let saved: ResumeSettings | null = null
let loading: Promise<ResumeSettings> | null = null

async function readSaved(): Promise<ResumeSettings> {
  const [row] = await db.select().from(setting).where(eq(setting.key, KEY))
  if (!row) return RESUME_DEFAULTS
  const parsed = ResumeSettings.safeParse(row.value)
  if (!parsed.success) {
    log.warn(
      "Ignoring saved resume settings that no longer validate",
      parsed.error,
    )
  }
  return parsed.success ? parsed.data : RESUME_DEFAULTS
}

/** The settings in use: the saved ones, else Jellyfin's defaults. */
export async function resumeSettings(): Promise<ResumeSettings> {
  if (saved) return saved
  loading ??= readSaved()
    .then((value) => (saved = value))
    .finally(() => {
      loading = null
    })
  return loading
}

export async function saveResume(
  input: ResumeSettings,
): Promise<ResumeSettings> {
  const next = { ...input }
  await db
    .insert(setting)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value: next, updatedAt: new Date() },
    })
  saved = next
  return next
}
