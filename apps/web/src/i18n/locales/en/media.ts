import { defineMessages, plural } from "../../catalog"

export default defineMessages("media", {
  // Names and details of files and episodes, in lib/media.ts and cards.
  "media.season": "Season {number}",
  "media.specials": "Specials",
  "media.otherFiles": "Other files",
  "media.episode": "Episode {number}",
  "media.episodeRange": "Episodes {start}–{end}",
  "media.special": "Special {number}",
  "media.specialRange": "Specials {start}–{end}",
  // An episode's code in running text, like "S2, E5".
  "media.episodeCode": "S{season}, E{episode}",
  "media.episodeCodeRange": "S{season}, E{start}–{end}",
  "media.codeTitle": "{code}: {title}",
  "media.showCodeTitle": "{show}, {code}: {title}",
  "media.timeLeft": "{minutes} min left",
  // An episode's menu: its own page, and its show's.
  "media.episodeDetails": "Episode details",
  "media.goToShow": "Go to {show}",
  "media.channels": plural({
    one: "{count} channel",
    other: "{count} channels",
  }),
  "media.info.video": "Video",
  "media.info.audio": "Audio",
  "media.info.subtitles": "Subtitles",
  "media.audioTracks": plural({
    one: "{count} audio track",
    other: "{count} audio tracks",
  }),
  "media.subtitles": plural({
    one: "{count} subtitle",
    other: "{count} subtitles",
  }),
  "media.episodeCount": plural({
    one: "{count} episode",
    other: "{count} episodes",
  }),
  "media.newEpisodes": plural({
    one: "{count} new episode",
    other: "{count} new episodes",
  }),
  // Cards and their play buttons.
  "media.watched": "Watched",
  "media.play": "Play {name}",
  "media.resume": "Resume {name}",
  "media.noFiles": "{name} has no files to play",
  "media.playFailed": "Couldn't play {name}",
  "media.loadFailed": "Couldn't load {name}",
  // The banner on Home.
  "media.hero.label": "Featured",
  "media.hero.position": "{index} of {count}",
  "media.hero.slides": "Slides",
  "media.hero.carousel": "carousel",
  "media.hero.slide": "slide",
  "media.hero.showSlide": "Show slide {index}",
  "media.hero.previous": "Previous slide",
  "media.hero.next": "Next slide",
  "media.hero.genres": "Genres",
  "media.hero.play": "Play",
  "media.hero.details": "Details",
  // A rail's arrow buttons.
  "media.rail.back": "Scroll {title} back",
  "media.rail.forward": "Scroll {title} forward",
  // Watched and favorite icons on cards, and their menus.
  "media.markWatched": "Mark watched",
  "media.markUnwatched": "Mark unwatched",
  "media.markNamedWatched": "Mark {name} watched",
  "media.markNamedUnwatched": "Mark {name} unwatched",
  "media.addFavorite": "Add to favorites",
  "media.removeFavorite": "Remove from favorites",
  "media.addNamedFavorite": "Add {name} to favorites",
  "media.removeNamedFavorite": "Remove {name} from favorites",
  "media.favoriteFailed": "Couldn't change your favorites",
  "media.markWatchedFailed": "Couldn't mark as watched",
  "media.markUnwatchedFailed": "Couldn't mark as unwatched",
  "media.watchedAt.now": "Just now",
  "media.watchedAt.released": "Release date",
  "media.watchedAt.other": "Other date",
  "media.watchedAt.unknown": "Don't remember",
  "media.moreActions": "More actions for {name}",
  "media.playFromStart": "Play from the start",
  // The dialog that asks when the user watched.
  "media.watchedDate.title": "When did you watch it?",
  "media.watchedDate.date": "Date",
})
