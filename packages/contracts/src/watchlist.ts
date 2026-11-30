import { oc } from "@orpc/contract"

import { del, get, post, put } from "./contract-routes"
import { t } from "./schema"
import { TitleSummary } from "./titles"
import {
  WATCHLIST_STATUSES,
  WatchlistScore,
  WatchlistState,
  WatchlistStatus,
} from "./watchlist-state"

export { WATCHLIST_STATUSES, WatchlistScore, WatchlistState, WatchlistStatus }

/** One title on the signed-in user's watchlist or with an explicit rating. */
export const WatchlistEntry = t.object({
  title: TitleSummary,
  status: WatchlistStatus.nullable(),
  score: WatchlistScore.nullable(),
  updatedAt: t.date(),
})
export type WatchlistEntry = t.infer<typeof WatchlistEntry>

export const WatchlistListInput = t.object({
  status: WatchlistStatus.optional(),
})
export type WatchlistListInput = t.infer<typeof WatchlistListInput>

export const WatchlistSetInput = t.object({
  titleId: t.uuid(),
  /** Omit to keep current status; pass null to clear it. */
  status: WatchlistStatus.nullable().optional(),
  /** Omit to keep current rating; pass 1..10 or null to clear it. */
  score: WatchlistScore.nullable().optional(),
})
export type WatchlistSetInput = t.infer<typeof WatchlistSetInput>

export const watchlistContract = oc.tag("Watchlist").router({
  /** Visible titles on the signed-in user's watchlist, optionally narrowed to one status. */
  list: get("/watchlist", "title.read")
    .input(WatchlistListInput)
    .output(t.array(WatchlistEntry)),
  /** Set or clear the signed-in user's watchlist status and/or 1-10 rating for a title. */
  set: put("/watchlist/{titleId}", "watchState.update")
    .input(WatchlistSetInput)
    .output(WatchlistState.nullable()),
  /** Hide a title from Continue Watching and Next Up until unhidden or played again. */
  dismissFromHome: post("/home/dismiss/{titleId}", "watchState.update")
    .input(t.object({ titleId: t.uuid() }))
    .output(t.void()),
  /** Restore a previously hidden title to Continue Watching and Next Up. */
  undismissFromHome: del("/home/dismiss/{titleId}", "watchState.update")
    .input(t.object({ titleId: t.uuid() }))
    .output(t.void()),
})
