import { account } from "./account"
import { adminAuth } from "./admin-auth"
import { adminBranding } from "./admin-branding"
import { adminFulfilment } from "./admin-fulfilment"
import { adminGroups } from "./admin-groups"
import { adminInvites } from "./admin-invites"
import { adminJobs } from "./admin-jobs"
import { adminNetwork } from "./admin-network"
import { adminOps } from "./admin-ops"
import { adminPlaybackRules } from "./admin-playback-rules"
import { adminRequests } from "./admin-requests"
import { adminSetup } from "./admin-setup"
import { adminTranscoding } from "./admin-transcoding"
import { adminTrickplay } from "./admin-trickplay"
import { adminUsers } from "./admin-users"
import { adminWebhooks } from "./admin-webhooks"
import { auth } from "./auth"
import { pub } from "./base"
import { catalog } from "./catalog"
import { collections } from "./collections"
import { discover } from "./discover"
import { downloads } from "./downloads"
import { titleImages } from "./images"
import { adminRoutes, libraries, media } from "./libraries"
import { metadata } from "./metadata"
import { party } from "./party"
import { people } from "./people"
import { home, playback, watched } from "./playback"
import { playlists } from "./playlists"
import { favorites, profiles } from "./profiles"
import { recommendations } from "./recommendations"
import { requests } from "./requests"
import { search } from "./search"
import { stats } from "./stats"
import { titles } from "./titles"
import { watchlist } from "./watchlist"

/**
 * The implemented procedures. `router` is what the handlers serve; it tells
 * oRPC to read routes from the contract, which knows nothing of middleware.
 * The OpenAPI generator takes these instead, to see the security `authed`
 * adds.
 */
export const procedures = {
  recommendations,
  catalog,
  discover,
  requests,
  auth,
  account,
  libraries,
  metadata,
  titles: { ...titles, ...titleImages },
  people,
  search,
  media,
  downloads,
  playback,
  watched,
  party,
  home,
  favorites,
  collections,
  playlists,
  watchlist,
  profiles,
  stats,
  admin: {
    requests: adminRequests,
    fulfilment: adminFulfilment,
    playbackRules: adminPlaybackRules,
    ...adminRoutes,
    auth: adminAuth,
    branding: adminBranding,
    groups: adminGroups,
    invites: adminInvites,
    jobs: adminJobs,
    network: adminNetwork,
    ops: adminOps,
    setup: adminSetup,
    transcoding: adminTranscoding,
    trickplay: adminTrickplay,
    users: adminUsers,
    webhooks: adminWebhooks,
  },
}

export const router = pub.router(procedures)
