import { defineMessages, plural } from "../../catalog"

export default defineMessages("profile", {
  // The profile page.
  "profile.loadFailed": "Couldn't load this profile",
  "profile.backHome": "Back to Home",
  "profile.private": "{name} keeps their profile private",
  "profile.recent": "Recently watched",

  // The recent page behind that row.
  "profile.recent.loadFailed": "Couldn't load what you watched",
  "profile.recent.otherLoadFailed": "Couldn't load what they watched",
  "profile.recent.empty": "Nothing watched yet",

  // The header: name, role, and the ways to share or change it.
  "profile.admin": "Admin",
  "profile.joined": "Joined {date}",
  "profile.edit": "Edit profile",
  "profile.shareTitle": "{name} on Matinee",
  "profile.shareFailed": "Couldn't share this profile",
  "profile.share": "Share",
  "profile.copyLink": "Copy link",
  "profile.copied": "Copied link",
  "profile.tryAgain": "Try again",

  // Favorites.
  "profile.favorites": "Favorites",
  "profile.noFavorites": "No favorites yet",
  "profile.noFavoritesHint": "Tap the heart on a title to save it here.",

  // The favorites page, a row for each kind.
  "profile.favorites.shows": "Shows",
  "profile.favorites.seasons": "Seasons",
  "profile.favorites.episodes": "Episodes",
  "profile.favorites.movies": "Movies",
  "profile.favorites.loadFailed": "Couldn't load these favorites",
  "profile.favorites.hidden": "{name} doesn't share their favorites",
  "profile.favorites.otherEmpty": "{name} has no favorites yet",

  // Statistics.
  "profile.statistics": "Statistics",
  "profile.stoppedSharing": "{name} stopped sharing their statistics",
  "profile.selfEmpty": "Nothing watched yet",
  "profile.selfEmptyHint":
    "Your watch time and most watched titles show up here.",
  "profile.findSomething": "Find something to watch",
  "profile.otherEmpty": "{name} hasn't watched anything yet",
  "profile.otherEmptyHint":
    "Their statistics show up here after their first play.",
  "profile.nothingWatched": "Nothing watched {period}",
  "profile.showAllTime": "Show all time",
  "profile.adminView": "Admin view",
  "profile.adminViewHint":
    "Visible to you because your account can read server statistics.",
  "profile.playbackBreakdown": "Playback and transcoding",

  // Chronological watch history.
  "profile.history.title": "Watch history",
  "profile.history.viewAll": "Full history",
  "profile.history.viewLabel": "History view",
  "profile.history.loadFailed": "Couldn't load watch history",
  "profile.history.empty": "No watch history yet",
  "profile.history.count": plural({
    one: "{formatted} play",
    other: "{formatted} plays",
  }),
  "profile.history.includeMarked": "Include marked plays",
  "profile.history.unknownDate": "Date unknown",
  "profile.history.unknownDateOption": "Unknown watch date",
  "profile.history.deletedItem": "Removed item",
  "profile.history.completed": "Completed",
  "profile.history.marked": "Marked",
  "profile.history.editDate": "Edit watch date",
  "profile.history.editDateTitle": "Edit watch date",
  "profile.history.saveDate": "Save date",
  "profile.history.updated": "Updated watch date",
  "profile.history.updateFailed": "Couldn't update watch date",
  "profile.history.delete": "Delete from history",
  "profile.history.deleteTitle": "Delete history entry?",
  "profile.history.deleteDescription":
    "This removes this play from your watch history and statistics.",
  "profile.history.deleteNamedDescription":
    "This removes this play of {name} from your watch history and statistics.",
  "profile.history.deleteConfirm": "Delete",
  "profile.history.deleted": "Removed from watch history",
  "profile.history.deleteFailed": "Couldn't delete history entry",
  "profile.history.previous": "Previous",
  "profile.history.next": "Next",
  "profile.history.pageOf": "Page {page} of {total}",
})
