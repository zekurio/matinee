import {
  createInvite,
  INVITE_OPTIONS,
  listInvites,
  revokeInvite,
} from "../auth/invites"
import { activeOidc } from "../auth/oidc-settings"
import { passkeysEnabled } from "../auth/passkey-settings"
import { passwordsEnabled } from "../auth/password-settings"
import { log } from "../log"
import { authed, badRequest, forbidden, notFound, requireOwn } from "./base"

export const adminInvites = {
  list: authed.admin.invites.list.handler(() => listInvites()),

  create: authed.admin.invites.create.handler(async ({ context, input }) => {
    const [passwords, passkeys, provider] = await Promise.all([
      passwordsEnabled(),
      passkeysEnabled(),
      activeOidc(),
    ])
    if (!passwords && !passkeys && !provider) {
      throw badRequest(
        "Turn on passwords, passkeys, or single sign-on before creating an invite link.",
      )
    }
    // Judged with the maker's access as the transaction reads it, and the
    // request's credential, so a token still grants only what it holds.
    const created = await createInvite(
      context.user.id,
      input,
      (access, granted) => requireOwn({ ...context.user, access }, granted),
    )
    if (!created) throw forbidden("invite.create")
    log.info(`${context.user.username} created invite ${created.id}`)
    return created
  }),

  options: authed.admin.invites.options.handler(() => INVITE_OPTIONS),

  revoke: authed.admin.invites.revoke.handler(async ({ context, input }) => {
    if (!(await revokeInvite(input.id))) {
      throw notFound("That invite no longer exists. Reload the list.")
    }
    log.info(`${context.user.username} revoked invite ${input.id}`)
  }),
}
