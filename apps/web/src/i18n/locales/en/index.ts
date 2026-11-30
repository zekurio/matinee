import access from "./access"
import account from "./account"
import appearance from "./appearance"
import ask from "./ask"
import auth from "./auth"
import branding from "./branding"
import browse from "./browse"
import catalog from "./catalog"
import collections from "./collections"
import common from "./common"
import connections from "./connections"
import discover from "./discover"
import downloads from "./downloads"
import filters from "./filters"
import format from "./format"
import jobs from "./jobs"
import libraries from "./libraries"
import library from "./library"
import link from "./link"
import media from "./media"
import metadata from "./metadata"
import network from "./network"
import oidc from "./oidc"
import party from "./party"
import people from "./people"
import playback from "./playback"
import playbackRules from "./playbackRules"
import player from "./player"
import playlists from "./playlists"
import profile from "./profile"
import requests from "./requests"
import search from "./search"
import server from "./server"
import settings from "./settings"
import shell from "./shell"
import stats from "./stats"
import system from "./system"
import title from "./title"
import transcoding from "./transcoding"
import trickplay from "./trickplay"
import ui from "./ui"
import users from "./users"
import validation from "./validation"
import watchlist from "./watchlist"
import webhooks from "./webhooks"

/*
 * The source catalog: every message the interface shows, in English, one
 * file per area of the app. Keys are dotted and start with their area. Write
 * `{name}` for a value the code fills in, and `plural(...)` for text that
 * changes with a count. A new message goes here first; other languages
 * fall back to it until they translate it. A new area gets a file here,
 * one in each other language, and a line in each index.
 */
export default {
  ...format,
  ...shell,
  ...auth,
  ...server,
  ...settings,
  ...appearance,
  ...player,
  ...browse,
  ...library,
  ...media,
  ...downloads,
  ...title,
  ...metadata,
  ...people,
  ...search,
  ...catalog,
  ...discover,
  ...filters,
  ...ask,
  ...stats,
  ...profile,
  ...libraries,
  ...ui,
  ...users,
  ...access,
  ...validation,
  ...oidc,
  ...transcoding,
  ...trickplay,
  ...jobs,
  ...branding,
  ...account,
  ...playback,
  ...playbackRules,
  ...common,
  ...link,
  ...requests,
  ...connections,
  ...party,
  ...network,
  ...collections,
  ...playlists,
  ...watchlist,
  ...webhooks,
  ...system,
}
