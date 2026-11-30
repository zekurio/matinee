import { t } from "./schema"

/** Personal watchlist statuses a user can assign to a title. */
export const WATCHLIST_STATUSES = [
  "planned",
  "watching",
  "rewatching",
  "completed",
  "dropped",
] as const
export const WatchlistStatus = t.enum(WATCHLIST_STATUSES)
export type WatchlistStatus = t.infer<typeof WatchlistStatus>

/** Explicit user score on a 1 to 10 scale. */
export const WatchlistScore = t
  .number()
  .int()
  .min(1, "Pick a rating from 1 to 10.")
  .max(10, "Pick a rating from 1 to 10.")
export type WatchlistScore = t.infer<typeof WatchlistScore>

/** The signed-in user's watchlist status, explicit rating, and home dismissal state. */
export const WatchlistState = t.object({
  status: WatchlistStatus.nullable(),
  score: WatchlistScore.nullable(),
  dismissedFromHomeAt: t.date().nullable(),
  updatedAt: t.date(),
})
export type WatchlistState = t.infer<typeof WatchlistState>
