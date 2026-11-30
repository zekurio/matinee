import { defineMessages, plural } from "../../catalog"

export default defineMessages("title", {
  // Shared by the title, season, and episode pages.
  "title.backHome": "Back to Home",
  "title.play": "Play",
  "title.resume": "Resume",
  "title.playName": "Play {name}",
  "title.resumeName": "Resume {name}",
  "title.more": "More",
  "title.less": "Less",
  // A season's name after its show's, like "Severance: Season 2".
  "title.seasonOf": "{show}: {season}",
  "title.seasonCount": plural({
    one: "{count} season",
    other: "{count} seasons",
  }),
  "title.episodeCount": plural({
    one: "{count} episode",
    other: "{count} episodes",
  }),

  // title-page.tsx
  "title.loadError": "Couldn't load this title",

  // score.tsx: what a screen reader says for a score's star and number,
  // like "Rated 7.8", wherever a title, season, or episode shows one.
  "title.rating": "Rated {rating}",
  // title-details.tsx: the labels in the table of details. Aired heads a
  // season's first to last air date.
  "title.details.genres": plural({ one: "Genre", other: "Genres" }),
  "title.details.tags": plural({ one: "Tag", other: "Tags" }),
  "title.details.released": "Released",
  "title.details.releases": "Releases",
  "title.details.aired": "Aired",
  "title.details.nextEpisode": "Next episode",
  "title.details.downloading": "Downloading",
  // title-header.tsx: the button beside Play, which opens YouTube.
  "title.trailer": "Trailer",
  "title.trailerHint": "Watch the trailer on YouTube",
  // A movie or episode with several files: the button and menu that pick the one Play starts.
  "title.filePick": "Choose a file",
  "title.part": "Part {number}",
  "title.versions": plural({
    one: "{count} version",
    other: "{count} versions",
  }),

  // Extras / bonus material on movie and show pages.
  "title.extras": "Extras",
  "title.extra.trailer": "Trailer",
  "title.extra.featurette": "Featurette",
  "title.extra.behind_the_scenes": "Behind the scenes",
  "title.extra.deleted_scene": "Deleted scene",
  "title.extra.interview": "Interview",
  "title.extra.scene": "Scene",
  "title.extra.short": "Short",
  "title.extra.sample": "Sample",
  "title.extra.other": "Extra",

  // title-menu.tsx
  "title.menu.fixMatch": "Fix match",
  "title.menu.refresh": "Refresh metadata",
  "title.menu.editMetadata": "Edit metadata",
  // Also in the season's and the episode's menus.
  "title.menu.editImages": "Edit images",
  "title.menu.editSegments": "Edit segments",
  "title.menu.editFileLink": "Edit file link",
  "title.menu.mergeVersions": "Merge versions",
  "title.menu.addToCollection": "Add to collection",
  "title.menu.addToPlaylist": "Add to playlist",
  "title.menu.hideFromHome": "Hide from Home",
  "title.home.hidden": "Hidden {name} from Home",
  "title.home.undoHide": "Undo",
  "title.home.restored": "Restored {name} to Home",
  // segment-editor-dialog.tsx
  "title.segments.title": "Edit segments",
  "title.segments.description":
    "Set intro, recap, credits, and preview times for {name}. Manual edits stay when the server scans again.",
  "title.segments.empty": "No segments set for this file yet.",
  "title.segments.kind": "Type",
  "title.segments.kind.intro": "Intro",
  "title.segments.kind.recap": "Recap",
  "title.segments.kind.credits": "Credits",
  "title.segments.kind.preview": "Preview",
  "title.segments.start": "Start",
  "title.segments.end": "End",
  "title.segments.source.chapters": "Chapters",
  "title.segments.source.audio": "Audio",
  "title.segments.source.manual": "Manual",
  "title.segments.add": "Add segment",
  "title.segments.remove": "Remove segment",
  "title.segments.save": "Save",
  "title.segments.reset": "Reset to auto-detect",
  "title.segments.saved": "Saved segments",
  "title.segments.resetDone":
    "Cleared manual segments and queued auto-detection",
  "title.segments.invalidTime": "Enter times like 1:30 or 0:01:30.",
  "title.segments.loadError": "Couldn't load segments.",
  "title.segments.saveError": "Couldn't save segments",
  "title.segments.duration": "Duration: {duration}",
  "title.refresh.done": "Updated {name}",
  "title.refresh.doneDescription": "Fetched again from {provider}.",
  "title.refresh.error": "Couldn't fetch metadata",
  "title.refresh.dialogTitle": "Refresh metadata",
  "title.refresh.dialogDescription":
    "Choose what to update for {name} from {provider}.",
  "title.refresh.modeLabel": "Refresh mode",
  "title.refresh.submit": "Refresh",
  "title.refresh.mode.unlocked.label": "Replace unlocked fields",
  "title.refresh.mode.unlocked.description":
    "Updates unlocked fields and images from {provider}, keeping locked fields and chosen images.",
  "title.refresh.mode.missing.label": "Search for missing metadata",
  "title.refresh.mode.missing.description":
    "Fills only empty fields and missing images without overwriting anything already saved.",
  "title.refresh.mode.images.label": "Replace images only",
  "title.refresh.mode.images.description":
    "Refreshes unlocked artwork without changing any text metadata.",
  "title.refresh.mode.all.label": "Replace all metadata",
  "title.refresh.mode.all.description":
    "Unlocks text fields and provider images, replacing everything from {provider}. Uploaded images stay.",
  "title.match.none":
    "{provider} had no match for “{path}”, so the name comes from the folder.",
  "title.match.unmatched":
    "This title is unmatched. Use Fix match to link it to a provider again.",
  "title.match.waiting":
    "Waiting for {provider}. The name comes from the folder for now.",

  // identify-dialog.tsx
  "title.identify.title": "Fix match",
  "title.identify.description":
    "Search {provider} and pick the entry for {path}.",
  "title.identify.name": "Name",
  "title.identify.nameOrId": "Name or provider ID",
  "title.identify.idPlaceholder": "Title, tmdb:603, tvdb:81189, or tt0133093",
  "title.identify.idHint":
    "Search by name, or enter an ID or link from TMDB, TheTVDB, or IMDb.",
  "title.identify.year": "Year",
  "title.identify.anyYear": "Any",
  "title.identify.search": "Search",
  "title.identify.empty":
    "{provider} found nothing for “{query}”. Try the original title, or leave the year empty.",
  "title.identify.current": "Current match",
  "title.identify.matched": "Matched to {name}",
  "title.identify.matchedId": "Matched to {provider} #{id}",
  "title.identify.unmatch": "Unmatch",
  "title.identify.unmatchTitle": "Unmatch {name}?",
  "title.identify.unmatchDescription":
    "Clears the provider match and unlocked metadata, keeping any locked fields and uploaded images. Matinee won't auto-match this title until you run Fix match.",
  "title.identify.unmatched": "Unmatched {name}",

  // metadata-editor-dialog.tsx
  "title.editor.title": "Edit metadata",
  "title.editor.save": "Save",
  "title.editor.saved": "Saved metadata for {name}",
  "title.editor.tabs": "Metadata sections",
  "title.editor.tab.general": "General",
  "title.editor.tab.tags": "Tags & Links",
  "title.editor.tab.credits": "Cast & Crew",
  "title.editor.lockAll": "Lock all",
  "title.editor.lockedCount": plural({
    one: "{count} locked",
    other: "{count} locked",
  }),
  "title.editor.lockField": "Lock {field}",
  "title.editor.unlockField": "Unlock {field}",
  "title.editor.fieldLockedHint":
    "Locked — metadata refreshes leave this field alone.",
  "title.editor.fieldUnlockedHint":
    "Unlocked — metadata refreshes may update this field.",
  "title.editor.invalidNumber": "Enter a valid number for {field}.",
  "title.editor.checkFields": "Check the fields and try again.",
  "title.editor.name": "Title",
  "title.editor.sortName": "Sort title",
  "title.editor.sortNamePlaceholder": "Leave empty to derive from title",
  "title.editor.originalName": "Original title",
  "title.editor.tagline": "Tagline",
  "title.editor.overview": "Overview",
  "title.editor.year": "Year",
  "title.editor.releaseDate": "Release date",
  "title.editor.airDate": "Air date",
  "title.editor.runtime": "Runtime (min)",
  "title.editor.contentRating": "Content rating",
  "title.editor.rating": "Rating",
  "title.editor.originalLanguage": "Original language",
  "title.editor.status": "Status",
  "title.editor.statusNone": "None",
  "title.editor.episodeOrder": "Episode order",
  "title.editor.episodeOrderHint":
    "Changes how episodes are numbered when metadata is refreshed.",
  "title.editor.episodeOrder.aired": "Aired",
  "title.editor.episodeOrder.dvd": "DVD",
  "title.editor.episodeOrder.absolute": "Absolute",
  "title.editor.genres": "Genres",
  "title.editor.genresPlaceholder": "Add a genre, comma-separated",
  "title.editor.studios": "Studios",
  "title.editor.studiosPlaceholder": "Add a studio, comma-separated",
  "title.editor.tags": "Custom tags",
  "title.editor.tagsPlaceholder": "Add a tag, comma-separated",
  "title.editor.externalIds": "External IDs",
  "title.editor.externalIdSite": "Provider",
  "title.editor.externalIdValue": "External ID",
  "title.editor.addExternalId": "Add external ID",
  "title.editor.trailers": "Trailers",
  "title.editor.trailerUrl": "YouTube URL or video ID",
  "title.editor.trailerName": "Label (optional)",
  "title.editor.addTrailer": "Add trailer",
  "title.editor.credits": "Cast & Crew",
  "title.editor.creditsHint":
    "Order sets how cast and crew appear on the title page.",
  "title.editor.creditKind.actor": "Actor",
  "title.editor.creditKind.creator": "Creator",
  "title.editor.creditKind.director": "Director",
  "title.editor.creditKind.writer": "Writer",
  "title.editor.personName": "Person name",
  "title.editor.personRole": "Role or character",
  "title.editor.addCredit": "Add credit",
  "title.editor.add": "Add",
  "title.editor.remove": "Remove",
  "title.editor.removeItem": "Remove {name}",
  "title.editor.moveUp": "Move up",
  "title.editor.moveDown": "Move down",

  // image-editor.tsx
  "title.images.title": "Edit images",
  "title.images.description":
    "Pick images for {name} from {provider}, or upload your own. What you pick stays when the metadata is fetched again.",
  "title.images.descriptionLocal": "Upload images for {name}.",
  // Names the row of image kinds for screen readers.
  "title.images.slots": "Image",
  "title.images.slot.poster": "Poster",
  "title.images.slot.backdrop": "Backdrop",
  "title.images.slot.logo": "Logo",
  // An episode's picture, a frame the provider picked.
  "title.images.slot.still": "Still",
  "title.images.state.none": "None",
  "title.images.state.noneFrame": "None, so a frame from the file shows",
  "title.images.state.removed": "Removed",
  "title.images.state.uploaded": "Uploaded",
  "title.images.state.picked": "Picked by hand",
  "title.images.state.pickedFrom": "Picked from {provider}",
  "title.images.state.from": "From {provider}",
  "title.images.upload": "Upload",
  "title.images.remove": "Remove",
  "title.images.reset": "Use {provider}'s",
  "title.images.allLanguages": "All languages",
  "title.images.filter.provider": "Provider",
  "title.images.filter.allProviders": "All",
  "title.images.filter.language": "Language",
  "title.images.filter.defaultLanguages": "Default languages",
  "title.images.filter.resolution": "Resolution",
  "title.images.filter.allResolutions": "All sizes",
  "title.images.filter.hd720": "720p+",
  "title.images.filter.hd1080": "1080p+",
  "title.images.filter.showSeriesPosters": "Show series posters",
  "title.images.filter.clear": "Clear filters",
  "title.images.emptyFiltered": "No images match these filters.",
  "title.images.votes": "{score} ({count})",
  "title.images.languageSearch": "Search languages",
  "title.images.languageEmpty": "No matching language",
  "title.images.provider.tmdb": "TMDB",
  "title.images.provider.tvdb": "TheTVDB",
  // An image's size in pixels.
  "title.images.size": "{width} × {height}",
  "title.images.noText": "No text",
  "title.images.use": "Use this image",
  "title.images.inUse": "In use",
  "title.images.empty": "{provider} has none to pick from.",
  "title.images.emptyLanguage":
    "{provider} has none in the library's language, in English, or without text. Turn on All languages for the rest.",
  "title.images.unmatched":
    "{provider} has no match for this title, so there's nothing to pick from. Fix the match, or upload an image.",
  "title.images.noProvider":
    "This library has no metadata provider, so there's nothing to pick from. Upload an image instead.",
  "title.images.error": "Couldn't change the image",
  "title.images.loadError": "Couldn't load the images. {error}",

  // next-up.tsx
  "title.nextUp.continue": "Continue watching",
  "title.nextUp.next": "Next up",
  // A season someone asked for, on its show's card in the requests rail
  // (asked.tsx).
  "title.nextUp.notHere": "{season} isn't here yet",
  "title.nextUp.seasonState": "{season} · {state}",

  // The end of a season's episodes when only some of them are here.
  "title.rest.more": plural({
    one: "{count} more episode",
    other: "{count} more episodes",
  }),
  "title.rest.ask": "Request the rest",
  // Its name in the request's toast, like "Requested the rest of
  // Firefly: Season 1".
  "title.rest.name": "the rest of {name}",

  // episodes.tsx
  "title.episodes": "Episodes",
  "title.episodes.error": "Couldn't load the episodes. {error}",
  // An episode's number before its name, like "S1E2: Pilot".

  // seasons-rail.tsx
  "title.seasons": "Seasons",
  "title.seasons.more": "More seasons",
  // A season only partly on the server.
  "title.seasons.partial": plural({
    one: "{here} of {count} episode here",
    other: "{here} of {count} episodes here",
  }),
  "title.seasons.left": plural({
    one: "{count} episode left to watch",
    other: "{count} episodes left to watch",
  }),
  // Next unaired episode on a season card, {date} like "25 Dec".
  "title.seasons.next": "Next {date}",

  // upcoming-episodes.tsx
  "title.upcoming.heading": "Upcoming episodes",
  "title.upcoming.moreHeading": "Missing & upcoming",
  "title.upcoming.tba": "TBA",
  "title.upcoming.monitored": "Monitored",
  "title.upcoming.downloading": "Downloading",
  "title.upcoming.downloadingPercent": "Downloading · {percent}",
  "title.upcoming.showMore": plural({
    one: "Show {count} more",
    other: "Show {count} more",
  }),
  "title.upcoming.showLess": "Show fewer",

  // season-page.tsx
  "title.season.showError": "Couldn't load this show",
  "title.season.missing": "{name} has no such season",
  "title.season.all": "See all seasons",
  "title.season.watched": "Watched",
  "title.season.watchedCount": plural({
    one: "{count} watched",
    other: "{count} watched",
  }),

  // The episode's page.
  "title.episode.loadError": "Couldn't load this episode",
  "title.episode.moreFrom": "More from {season}",
  "title.episode.moreFromSeason": "More from this season",
  "title.episode.specials": "Specials",
  "title.episode.season": "Season {number}",
  "title.episode.number": "Episode {number}",
  "title.episode.numberRange": "Episodes {start}–{end}",

  // file-link-dialog.tsx
  "title.fileLink.title": "Edit file link",
  "title.fileLink.lockedBadge": "Locked",
  "title.fileLink.targetTitle": "Title",
  "title.fileLink.searchTitles": "Search titles in this library",
  "title.fileLink.noTitles": "No matching titles in this library.",
  "title.fileLink.current": "Current",
  "title.fileLink.role": "Role",
  "title.fileLink.roleMain": "Main feature",
  "title.fileLink.edition": "Edition",
  "title.fileLink.editionPlaceholder": "e.g. Director's Cut, Extended",
  "title.fileLink.season": "Season",
  "title.fileLink.episode": "Episode",
  "title.fileLink.episodeEnd": "Through episode",
  "title.fileLink.optional": "Optional",
  "title.fileLink.part": "Part",
  "title.fileLink.partPlaceholder": "e.g. 1, 2",
  "title.fileLink.lockLabel": "Lock link on scans",
  "title.fileLink.lockHint":
    "Keeps this assignment when the library scans again. Turn off to re-assign from the file path.",
  "title.fileLink.split": "Split into title",
  "title.fileLink.splitConfirmTitle": "Split file into its own title?",
  "title.fileLink.splitConfirmDescription":
    "Moves this file into a separate title entry and locks its link so scans don't merge it back.",
  "title.fileLink.splitDone": "Split into {name}",
  "title.fileLink.save": "Save",
  "title.fileLink.unlockAndReassign": "Unlock and re-assign",
  "title.fileLink.saved": "Saved file link",
  "title.fileLink.unlocked": "Unlocked and re-assigned file",

  // merge-versions-dialog.tsx
  "title.merge.title": "Merge versions",
  "title.merge.description":
    "Pick other titles in this library to combine into {name}. Their files move here and stay locked.",
  "title.merge.searchPlaceholder": "Search titles in this library",
  "title.merge.selected": plural({
    one: "{count} selected",
    other: "{count} selected",
  }),
  "title.merge.empty": "No other titles in this library match.",
  "title.merge.submit": plural({
    one: "Merge {count} title",
    other: "Merge {count} titles",
  }),
  "title.merge.done": plural({
    one: "Merged {count} title into {name}",
    other: "Merged {count} titles into {name}",
  }),

  // Per-item watch history and rewatches.
  "title.history.playCount": plural({
    one: "Watched {count} time",
    other: "Watched {count} times",
  }),
  "title.history.logRewatch": "Log rewatch",
  "title.history.rewatchLogged": "Logged rewatch",
  "title.history.rewatchFailed": "Couldn't log rewatch",
  "title.history.dialogTitle": "Play history",
})
