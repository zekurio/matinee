import { defineMessages, plural } from "../../catalog"

export default defineMessages("watchlist", {
  "watchlist.title": "Watchlist",
  "watchlist.all": "All",
  "watchlist.status.planned": "Plan to watch",
  "watchlist.status.watching": "Watching",
  "watchlist.status.rewatching": "Rewatching",
  "watchlist.status.completed": "Completed",
  "watchlist.status.dropped": "Dropped",
  "watchlist.status.none": "Add to watchlist",
  "watchlist.status.clear": "Remove from watchlist",
  "watchlist.rate": "Rate",
  "watchlist.yourRating": "{score}/10",
  "watchlist.rateTitle": "Your rating",
  "watchlist.clearRating": "Clear rating",
  "watchlist.scoreLabel": "{score} out of 10",
  "watchlist.updated": "Updated watchlist",
  "watchlist.empty": "Your watchlist is empty.",
  "watchlist.emptyFiltered": "No titles with this status.",
  "watchlist.emptyHint":
    "Pick a watch status or rate titles on their pages to track them here.",
  "watchlist.loadFailed": "Couldn't load your watchlist.",
  "watchlist.count": plural({
    one: "{count} title",
    other: "{count} titles",
  }),
})
