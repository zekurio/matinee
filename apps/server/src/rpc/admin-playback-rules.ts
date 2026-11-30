import { log } from "../log"
import { playbackRules, savePlaybackRules } from "../media/playback-rules"
import { authed } from "./base"

export const adminPlaybackRules = {
  get: authed.admin.playbackRules.get.handler(() => playbackRules()),

  update: authed.admin.playbackRules.update.handler(
    async ({ context, input }) => {
      const saved = await savePlaybackRules(input)
      log.info(`Playback rules saved by ${context.user.username}`)
      return saved
    },
  ),
}
