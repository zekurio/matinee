import { log } from "../log"
import { resumeSettings, saveResume } from "../media/resume-settings"
import { authed } from "./base"

export const adminResume = {
  get: authed.admin.resume.get.handler(() => resumeSettings()),

  update: authed.admin.resume.update.handler(async ({ context, input }) => {
    const settings = await saveResume(input)
    log.info(`Resume settings saved by ${context.user.username}`)
    return settings
  }),
}
