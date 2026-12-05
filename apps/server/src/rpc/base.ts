import {
  contract,
  holdsPermission,
  type Permission,
  ProcedureMeta,
  sortPermissions,
} from "@matinee/contracts"
import { oo } from "@orpc/openapi"
import { implement, ORPCError, os } from "@orpc/server"
import type { Context } from "hono"

import {
  actsForWholeAccount,
  can,
  PROFILE_LOCKED,
  ProfileRefused,
  readCallerViewer,
  type Viewer,
  WHOLE_ACCOUNT_ONLY,
} from "../access/viewer"
import { passkeysEnabled } from "../auth/passkey-settings"
import { passwordsEnabled } from "../auth/password-settings"
import { accountInactiveMessage, accountInactiveReason } from "../auth/status"
import { type RateLimit, takeTry, TOO_MANY_TRIES } from "../rate-limit"

export type RpcContext = {
  /** The Hono request, for cookies and headers. */
  hono: Context
}

export const pub = implement(contract).$context<RpcContext>()

/**
 * What a request may still call while the profile it acts as waits for
 * its PIN: enough to list the profiles, enter the PIN or pick another,
 * and name the client.
 */
const OPEN_WHILE_LOCKED = new Set([
  "account.profiles.list",
  "account.profiles.unlock",
  "account.profiles.lock",
  "account.sessions.identify",
])

const requireSession = os
  .$context<RpcContext>()
  .middleware(async ({ context, next, procedure, path }) => {
    // The user with what they may open; see `access/visible.ts`.
    const user = await readCallerViewer(context.hono).catch(
      (cause: unknown) => {
        if (cause instanceof ProfileRefused) {
          throw new ORPCError("FORBIDDEN", { message: cause.message })
        }
        throw cause
      },
    )
    if (!user) {
      throw new ORPCError("UNAUTHORIZED", { message: "Sign in first." })
    }
    if (!user.profileUnlocked && !OPEN_WHILE_LOCKED.has(path.join("."))) {
      throw new ORPCError("PROFILE_LOCKED", {
        status: 403,
        message: PROFILE_LOCKED,
      })
    }
    // The contract says which permission covers a procedure. The account
    // needs it, from its groups or as an admin, and so does the API token
    // the request came with, which only ever narrows its account. One
    // that names none takes `all`, so a new procedure is an admin's alone
    // until someone names its permission.
    const permission =
      ProcedureMeta.safeParse(procedure["~orpc"].meta).data?.permission ?? "all"
    if (permission !== false && !can(user, permission)) {
      throw refusal(user, permission)
    }
    return next({ context: { user } })
  })

// The OpenAPI document marks every procedure behind this as needing a
// session or an API token, sent either way. The schemes are defined in
// `openapi.ts`, and each operation says which permission it takes. What
// only admins did before permissions is behind this too: its permission
// is one only an admin or a group that grants it holds.
export const authed = pub.use(
  oo.spec(requireSession, { security: [{ bearer: [] }, { cookie: [] }] }),
)

/**
 * Hold each client to `limit` for a procedure, with TOO_MANY_REQUESTS past
 * it. Use one of `LIMITS` from `rate-limit.ts`.
 */
export function limited(limit: RateLimit) {
  return os.$context<RpcContext>().middleware(async ({ context, next }) => {
    const wait = await takeTry(context.hono, limit)
    if (wait > 0) throw tooManyRequests(TOO_MANY_TRIES, wait)
    return next()
  })
}

export function tooManyRequests(
  message: string,
  retryAfter: number,
): ORPCError<"TOO_MANY_REQUESTS", { retryAfter: number }> {
  return new ORPCError("TOO_MANY_REQUESTS", {
    message,
    data: { retryAfter },
  })
}

/** Why `user` may not use `permission`: its credential, its profile, or its account. */
function refusal(
  user: Viewer,
  permission: Permission,
): ORPCError<"FORBIDDEN", unknown> {
  const held =
    holdsPermission(user.access.permissions, permission) &&
    !user.access.withheld.includes(permission)
  if (held) {
    return new ORPCError("FORBIDDEN", {
      message:
        user.credential.kind === "apiToken"
          ? `This API token doesn't have the ${permission} permission.`
          : "This device can't do that. Use a full sign-in.",
    })
  }
  if (
    !user.profile.isPrimary &&
    holdsPermission(user.accountAccess.permissions, permission)
  ) {
    return new ORPCError("FORBIDDEN", {
      message: "This profile can't do that. Switch to the main profile.",
    })
  }
  return forbidden(permission)
}

/** What an account gets for something it lacks the permission for. */
export function forbidden(
  permission: Permission,
): ORPCError<"FORBIDDEN", unknown> {
  return new ORPCError("FORBIDDEN", {
    message:
      permission === "all"
        ? "Only admins can do this."
        : `Your account doesn't have the ${permission} permission.`,
  })
}

/**
 * Refuse a change to who holds `permissions` unless the caller holds
 * every one of them: nobody grants, or takes away, what they don't have
 * themselves. It covers a group's permissions, putting an account in a
 * group that grants them, and an account's own allow and deny.
 */
export function requireOwn(
  viewer: Viewer,
  permissions: readonly Permission[],
): void {
  const missing = sortPermissions(
    permissions.filter((permission) => !can(viewer, permission)),
  )
  if (missing.length === 0) return
  throw new ORPCError("FORBIDDEN", {
    message: `You can only grant or take away permissions you have yourself. You don't have ${missing.join(", ")}.`,
  })
}

/**
 * Refuse a request that doesn't act for the whole account: one that
 * would add a way to sign in as it, approve a device, or manage its
 * profiles. A session, a passkey, or a linked sign-in does everything
 * the account may, so only a full session as the primary profile, or a
 * token that already does everything, hands one on, as a token grants
 * another only what it holds.
 */
export function requireWholeAccount(viewer: Viewer): void {
  if (actsForWholeAccount(viewer)) return
  throw new ORPCError("FORBIDDEN", {
    message:
      viewer.credential.kind === "apiToken"
        ? "This takes a session, or an API token with all permissions."
        : WHOLE_ACCOUNT_ONLY,
  })
}

export function badRequest(message: string): ORPCError<"BAD_REQUEST", unknown> {
  return new ORPCError("BAD_REQUEST", { message })
}

export function notFound(message: string): ORPCError<"NOT_FOUND", unknown> {
  return new ORPCError("NOT_FOUND", { message })
}

const PASSKEYS_OFF = "Passkeys are turned off on this server."
const PASSWORDS_OFF = "Passwords are turned off on this server."
const LOCAL_AUTH_OFF = "Local sign-in is turned off on this server."

/** Refuse a passkey procedure while an admin has passkeys off. */
export async function requirePasskeys(): Promise<void> {
  if (!(await passkeysEnabled())) throw badRequest(PASSKEYS_OFF)
}

/** Refuse a password procedure while an admin has passwords off. */
export async function requirePasswords(): Promise<void> {
  if (!(await passwordsEnabled())) throw badRequest(PASSWORDS_OFF)
}

/** Refuse when neither passwords nor passkeys are enabled. */
export async function requireLocalAuth(): Promise<void> {
  if (!(await passwordsEnabled()) && !(await passkeysEnabled())) {
    throw badRequest(LOCAL_AUTH_OFF)
  }
}

/** Refuse login or recovery for a disabled or expired account. */
export function requireActiveAccount(account: {
  disabledAt: Date | null
  expiresAt: Date | null
}): void {
  const reason = accountInactiveReason(account)
  if (reason) {
    throw new ORPCError("FORBIDDEN", {
      message: accountInactiveMessage(reason),
    })
  }
}
