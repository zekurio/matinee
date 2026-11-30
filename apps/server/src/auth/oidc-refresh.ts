import { oidcAccount, user } from "@matinee/db"
import { and, eq, isNotNull } from "drizzle-orm"
import * as client from "openid-client"

import { db } from "../db"
import { log } from "../log"
import { revokeUserApiTokens } from "./api-tokens"
import {
  OidcError,
  syncAccess,
  syncProfile,
  syncRole,
  takePicture,
} from "./oidc-accounts"
import { checkAllowedGroups, readOidcIdentity } from "./oidc-claims"
import { oidcConfig } from "./oidc-client"
import { activeOidc, type OidcState, sameIssuer } from "./oidc-settings"
import { deleteUserSessions } from "./session"
import { lockUsers, otherAdminCanSignIn } from "./users"

/**
 * The provider refused this account's token for good: `invalid_grant`, as
 * RFC 6749 names a refresh token that expired, was revoked, or belongs to
 * someone the provider disabled. Anything else waits for the next run. A
 * rejected client (`invalid_client`) is the server's own setup failing,
 * for every account at once, and must not sign anyone out.
 */
export function refreshRefused(cause: unknown): boolean {
  return (
    cause instanceof client.ResponseBodyError &&
    cause.status >= 400 &&
    cause.status < 500 &&
    cause.error === "invalid_grant"
  )
}

type AccountRow = typeof oidcAccount.$inferSelect

async function syncAccount(
  account: AccountRow,
  username: string,
  state: OidcState,
  config: client.Configuration,
): Promise<"synced" | "refused" | "skipped" | "mismatch"> {
  const refreshToken = account.refreshToken
  if (!refreshToken) return "skipped"
  const unchanged = and(
    eq(oidcAccount.id, account.id),
    eq(oidcAccount.refreshToken, refreshToken),
  )
  let tokens: Awaited<ReturnType<typeof client.refreshTokenGrant>>
  try {
    tokens = await client.refreshTokenGrant(config, refreshToken)
  } catch (cause) {
    if (!refreshRefused(cause)) throw cause
    const dropped = await db.transaction(async (tx) => {
      const removed = await tx
        .update(oidcAccount)
        .set({ refreshToken: null })
        .where(unchanged)
        .returning({ id: oidcAccount.id })
      if (removed.length === 0) return false
      if (state.settings.signOutRefused) {
        await deleteUserSessions(account.userId, undefined, tx)
        await revokeUserApiTokens(account.userId, tx)
      }
      return true
    })
    if (dropped) {
      log.info(
        state.settings.signOutRefused
          ? `The OIDC provider refused to refresh ${username}; ended all of the account's sessions and revoked its API tokens`
          : `The OIDC provider refused to refresh ${username}; kept the account's sessions and last claims`,
      )
    }
    return "refused"
  }
  // Save rotation before userinfo, which can fail after the old token was spent.
  const updated = await db
    .update(oidcAccount)
    .set({ refreshToken: tokens.refresh_token ?? refreshToken })
    .where(unchanged)
    .returning({ id: oidcAccount.id })
  if (updated.length === 0) return "skipped"
  const claims = tokens.claims()
  if (
    claims &&
    (!sameIssuer(claims.iss, account.issuer) || claims.sub !== account.subject)
  ) {
    log.warn(
      `The OIDC refresh for ${username} returned a different identity; ignored its claims`,
    )
    return "mismatch"
  }
  const { identity } = await readOidcIdentity(
    config,
    state.settings,
    tokens,
    claims ?? { iss: account.issuer, sub: account.subject },
    false,
  )
  // Rotation was already saved with a compare-and-swap above.
  identity.refreshToken = undefined

  // If the account left allowedGroups (and isn't an admin or the last admin),
  // revoke sessions and API tokens when signOutRefused is enabled. If UserInfo
  // failed and left groups undefined ("unknown"), fail safe and keep sessions.
  const allowed = checkAllowedGroups(identity, state.settings)
  if (allowed === "denied" && state.settings.signOutRefused) {
    const outcome = await db.transaction(async (tx) => {
      await lockUsers(tx)
      const [current] = await tx
        .select({ role: user.role })
        .from(user)
        .where(eq(user.id, account.userId))
      if (!current) return "gone" as const
      if (
        current.role === "admin" &&
        !(await otherAdminCanSignIn(tx, account.userId))
      ) {
        return "last-admin" as const
      }
      await deleteUserSessions(account.userId, undefined, tx)
      await revokeUserApiTokens(account.userId, tx)
      return "signed-out" as const
    })
    if (outcome === "signed-out") {
      log.info(
        `The OIDC provider removed ${username} from the allowed groups; ended all of the account's sessions and revoked its API tokens`,
      )
    } else if (outcome === "last-admin") {
      log.warn(
        `The OIDC provider removed ${username} from the allowed groups, but kept the only admin who can sign in`,
      )
    }
  }

  await syncRole(account.userId, identity)
  await syncAccess(account.userId, identity)
  if (state.settings.syncProfile) {
    await syncProfile(account.userId, identity)
  }
  await takePicture(account.userId, identity)
  return "synced"
}

/** Read provider changes even for accounts that only use sliding app sessions. */
export async function syncOidcAccounts({
  signal,
  progress,
}: {
  signal: AbortSignal
  progress: (fraction: number) => void
}): Promise<void> {
  const provider = await activeOidc()
  if (!provider) return
  const rows = await db
    .select({ account: oidcAccount, username: user.username })
    .from(oidcAccount)
    .innerJoin(user, eq(user.id, oidcAccount.userId))
    .where(isNotNull(oidcAccount.refreshToken))
  const accounts = rows.filter(({ account }) =>
    sameIssuer(account.issuer, provider.settings.issuerUrl),
  )
  if (accounts.length === 0) return
  const { state, config } = await oidcConfig()
  // A settings change while loading accounts should wait for the next run.
  if (state.version !== provider.version) return
  let done = 0
  for (const { account, username } of accounts) {
    signal.throwIfAborted()
    try {
      await syncAccount(account, username, state, config)
    } catch (cause) {
      log.warn(
        `Couldn't refresh the OIDC account for ${username}; will try again on the next run`,
        cause,
      )
    } finally {
      progress(++done / accounts.length)
    }
  }
}

/** Trigger an immediate OIDC claim refresh for one linked user. */
export async function syncUserOidcAccount(userId: string): Promise<void> {
  const provider = await activeOidc()
  if (!provider) throw new OidcError("Single sign-on is turned off.")
  const [row] = await db
    .select({ account: oidcAccount, username: user.username })
    .from(oidcAccount)
    .innerJoin(user, eq(user.id, oidcAccount.userId))
    .where(eq(oidcAccount.userId, userId))
    .limit(1)
  if (!row) throw new OidcError("No account is linked.")
  if (!sameIssuer(row.account.issuer, provider.settings.issuerUrl)) {
    throw new OidcError(
      "This account is linked to a different sign-in provider.",
    )
  }
  if (!row.account.refreshToken) {
    throw new OidcError(
      "This account has no refresh token. Include the offline_access scope and have the user sign in again.",
    )
  }
  let result: Awaited<ReturnType<typeof syncAccount>>
  try {
    const { state, config } = await oidcConfig()
    result = await syncAccount(row.account, row.username, state, config)
  } catch (cause) {
    if (cause instanceof OidcError) throw cause
    log.warn(`Couldn't refresh the OIDC account for ${row.username}`, cause)
    throw new OidcError(
      "Couldn't refresh claims from the sign-in provider. Check the server log for details.",
    )
  }
  if (result === "refused") {
    throw new OidcError("The sign-in provider refused to refresh this account.")
  }
  if (result === "mismatch") {
    throw new OidcError(
      "Couldn't refresh claims from the sign-in provider. Check the server log for details.",
    )
  }
}
