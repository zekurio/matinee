import { log } from "../log"
import {
  createWebhook,
  listWebhooks,
  removeWebhook,
  testWebhook,
  updateWebhook,
} from "../notifications/webhooks"
import { authed } from "./base"

export const adminWebhooks = {
  list: authed.admin.webhooks.list.handler(() => listWebhooks()),

  create: authed.admin.webhooks.create.handler(async ({ context, input }) => {
    const created = await createWebhook(input)
    log.info(`Webhook "${created.name}" created by ${context.user.username}`)
    return created
  }),

  update: authed.admin.webhooks.update.handler(async ({ context, input }) => {
    const updated = await updateWebhook(input)
    log.info(`Webhook "${updated.name}" updated by ${context.user.username}`)
    return updated
  }),

  remove: authed.admin.webhooks.remove.handler(async ({ context, input }) => {
    await removeWebhook(input.id)
    log.info(`Webhook ${input.id} removed by ${context.user.username}`)
  }),

  test: authed.admin.webhooks.test.handler(async ({ context, input }) => {
    const result = await testWebhook(input.id)
    log.info(
      `Webhook ${input.id} tested by ${context.user.username}: ${result.ok ? "ok" : "failed"}`,
    )
    return result
  }),
}
