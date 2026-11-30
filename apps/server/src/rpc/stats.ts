import { user } from "@matinee/db"
import { sql } from "drizzle-orm"

import { db } from "../db"
import { log } from "../log"
import { follow } from "../realtime/follow"
import { serverPlaybackActivity } from "../stats/history"
import { leaderboard } from "../stats/leaderboard"
import { libraryStats } from "../stats/library"
import { sendStreamMessage, stopLiveStream } from "../stats/live"
import { liveActivity, serverStats } from "../stats/queries"
import { userPlaybackStats } from "../stats/server"
import { authed, notFound } from "./base"

// Sessions drop out of "watching now" when they stop reporting, which no
// event announces, so the stream looks again this often.
const LIVE_REFRESH_MS = 15_000

export const stats = {
  server: authed.stats.server.handler(({ context, input }) =>
    serverStats(input, context.user),
  ),
  activity: authed.stats.activity.handler(({ context, input }) =>
    serverPlaybackActivity(input, context.user),
  ),
  userPlayback: authed.stats.userPlayback.handler(async ({ input }) => {
    const [row] = await db
      .select()
      .from(user)
      .where(sql`lower(${user.username}) = lower(${input.username})`)
    if (!row) throw notFound("Nobody on this server has that username.")
    return userPlaybackStats(input, row)
  }),
  live: authed.stats.live.handler(({ context, signal }) =>
    follow({
      topics: ["playback"],
      load: () => liveActivity(context.user),
      signal,
      refreshMs: LIVE_REFRESH_MS,
    }),
  ),
  library: authed.stats.library.handler(({ context, input }) =>
    libraryStats(context.user, input),
  ),
  leaderboard: authed.stats.leaderboard.handler(({ context, input }) =>
    leaderboard(input, {
      id: context.user.id,
      shareStats: context.user.shareStats,
    }),
  ),
  stopStream: authed.stats.stopStream.handler(async ({ context, input }) => {
    await stopLiveStream(input.sessionId, input.reason, context.user.username)
    log.info(
      `Playback session ${input.sessionId} stopped by ${context.user.username}`,
    )
  }),
  messageStream: authed.stats.messageStream.handler(
    async ({ context, input }) => {
      await sendStreamMessage(input.sessionId, {
        header: input.header,
        text: input.text,
      })
      log.info(
        `Admin message sent to playback session ${input.sessionId} by ${context.user.username}`,
      )
    },
  ),
}
