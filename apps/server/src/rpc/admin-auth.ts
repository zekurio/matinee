import {
  type AdminAuthSettings,
  OIDC_CALLBACK_PATH,
  type PasskeySettings,
  type PasswordSettings,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { oidcAccount, passkey, user } from "@matinee/db"
import {
  and,
  count,
  countDistinct,
  eq,
  exists,
  isNotNull,
  isNull,
  notExists,
} from "drizzle-orm"
import * as client from "openid-client"

import { discover, InsecureIssuerError, WrongIssuerError } from "../auth/oidc"
import { discoveredEndSessionEndpoint } from "../auth/oidc-client"
import { inspectOidcClaims } from "../auth/oidc-inspector"
import {
  environmentSecretFits,
  isActive,
  issuerKey,
  type OidcState,
  oidcDefaults,
  oidcState,
  previewOidc,
  sameIssuer,
  saveOidc,
  saveOidcMetadata,
} from "../auth/oidc-settings"
import { PLAIN_HTTP_REFUSED, plainHttpRefused } from "../auth/oidc-transport"
import { passkeySettings, savePasskeys } from "../auth/passkey-settings"
import { passwordSettings, savePasswords } from "../auth/password-settings"
import { atIssuer } from "../auth/users"
import { db } from "../db"
import { env } from "../env"
import { log } from "../log"
import { authed, badRequest } from "./base"

/** Accounts that can only sign in through the provider. */
async function ssoOnlyUsers(
  passkeysOn: boolean,
  passwordsOn: boolean,
): Promise<number> {
  const [row] = await db
    .select({ n: countDistinct(oidcAccount.userId) })
    .from(oidcAccount)
    .innerJoin(user, eq(user.id, oidcAccount.userId))
    .where(
      and(
        passkeysOn
          ? notExists(
              db
                .select({ id: passkey.id })
                .from(passkey)
                .where(eq(passkey.userId, oidcAccount.userId)),
            )
          : undefined,
        passwordsOn ? isNull(user.passwordHash) : undefined,
      ),
    )
  return row?.n ?? 0
}

/** Accounts that can only sign in with a password while current settings apply. */
async function passwordOnlyUsers(
  state: OidcState,
  passkeysOn: boolean,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(user)
    .where(
      and(
        isNotNull(user.passwordHash),
        passkeysOn
          ? notExists(
              db
                .select({ id: passkey.id })
                .from(passkey)
                .where(eq(passkey.userId, user.id)),
            )
          : undefined,
        isActive(state.settings)
          ? notExists(
              db
                .select({ id: oidcAccount.id })
                .from(oidcAccount)
                .where(
                  and(
                    eq(oidcAccount.userId, user.id),
                    atIssuer(state.settings.issuerUrl),
                  ),
                ),
            )
          : undefined,
      ),
    )
  return row?.n ?? 0
}

/** Accounts that can only sign in with a passkey while current settings apply. */
async function passkeyOnlyUsers(
  state: OidcState,
  passwordsOn: boolean,
): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(user)
    .where(
      and(
        exists(
          db
            .select({ id: passkey.id })
            .from(passkey)
            .where(eq(passkey.userId, user.id)),
        ),
        passwordsOn ? isNull(user.passwordHash) : undefined,
        isActive(state.settings)
          ? notExists(
              db
                .select({ id: oidcAccount.id })
                .from(oidcAccount)
                .where(
                  and(
                    eq(oidcAccount.userId, user.id),
                    atIssuer(state.settings.issuerUrl),
                  ),
                ),
            )
          : undefined,
      ),
    )
  return row?.n ?? 0
}

async function hasPassword(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ passwordHash: user.passwordHash })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)
  return row?.passwordHash !== null && row?.passwordHash !== undefined
}

async function hasPasskey(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: passkey.id })
    .from(passkey)
    .where(eq(passkey.userId, userId))
    .limit(1)
  return row !== undefined
}

async function linkedAt(userId: string, issuerUrl: string): Promise<boolean> {
  const [row] = await db
    .select({ id: oidcAccount.id })
    .from(oidcAccount)
    .where(and(eq(oidcAccount.userId, userId), atIssuer(issuerUrl)))
    .limit(1)
  return row !== undefined
}

/** Accounts without an active OIDC link (or password if passwords stay on). */
async function unlinkedUsers(
  state: OidcState,
  passwordsOn: boolean,
): Promise<number> {
  if (!isActive(state.settings)) return 0
  const [row] = await db
    .select({ n: count() })
    .from(user)
    .where(
      and(
        passwordsOn ? isNull(user.passwordHash) : undefined,
        notExists(
          db
            .select({ id: oidcAccount.id })
            .from(oidcAccount)
            .where(
              and(
                eq(oidcAccount.userId, user.id),
                atIssuer(state.settings.issuerUrl),
              ),
            ),
        ),
      ),
    )
  return row?.n ?? 0
}

async function describe(
  state: OidcState,
  passwords: PasswordSettings,
  passkeys: PasskeySettings,
): Promise<AdminAuthSettings> {
  const [ssoOnly, passwordOnly, passkeyOnly, unlinked] = await Promise.all([
    ssoOnlyUsers(passkeys.enabled, passwords.enabled),
    passwordOnlyUsers(state, passkeys.enabled),
    passkeyOnlyUsers(state, passwords.enabled),
    unlinkedUsers(state, passwords.enabled),
  ])
  return {
    passwords,
    passkeys,
    oidc: state.settings,
    defaults: oidcDefaults(),
    clientSecret: {
      source: state.secretSource,
      environment: environmentSecretFits(state.settings),
    },
    callbackUrl: `${env.PUBLIC_URL}${OIDC_CALLBACK_PATH}`,
    endSessionEndpoint: state.endSessionEndpoint,
    active: isActive(state.settings),
    ssoOnlyUsers: ssoOnly,
    passwordOnlyUsers: passwordOnly,
    passkeyOnlyUsers: passkeyOnly,
    unlinkedUsers: unlinked,
  }
}

/** What openid-client attaches when the discovered issuer doesn't match. */
const IssuerMismatch = t.object({ body: t.object({ issuer: t.string() }) })
/** Node's network errors carry a code such as ECONNREFUSED. */
const SystemError = t.object({ code: t.string().min(1) })
/** TLS errors from Node, for a provider whose certificate isn't trusted. */
const CERTIFICATE_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
])

/**
 * The Node error code behind a failed request. Network failures arrive as
 * "fetch failed" with the reason underneath; a host with several addresses
 * gives an AggregateError with only a code.
 */
function networkCode(cause: unknown): string | undefined {
  const inner = cause instanceof Error ? cause.cause : undefined
  return (
    SystemError.safeParse(inner).data?.code ??
    SystemError.safeParse(cause).data?.code
  )
}

/**
 * Turns a failed discovery into something the admin can act on. The cause
 * is logged in full; the message names only what the admin can fix.
 */
function discoveryError(issuerUrl: string, cause: unknown): string {
  if (cause instanceof InsecureIssuerError) return PLAIN_HTTP_REFUSED
  if (cause instanceof WrongIssuerError) {
    return `The provider calls itself ${cause.issuer}. Use exactly that as the issuer URL.`
  }
  const where = `${issuerKey(issuerUrl)}/.well-known/openid-configuration`
  const code = cause instanceof client.ClientError ? cause.code : undefined
  switch (code) {
    case "OAUTH_TIMEOUT":
      return `${where} didn't answer within 10 seconds.`
    case "OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED": {
      // The cause holds { expected, body, attribute }.
      const mismatch = IssuerMismatch.safeParse(
        cause instanceof Error ? cause.cause : undefined,
      )
      return mismatch.success
        ? `The provider calls itself ${mismatch.data.body.issuer}. Use exactly that as the issuer URL.`
        : "The provider's discovery document names a different issuer. Copy it exactly, including any trailing slash."
    }
    case "OAUTH_RESPONSE_IS_NOT_CONFORM":
    case "OAUTH_RESPONSE_IS_NOT_JSON":
      return `${where} isn't a discovery document. Check the issuer URL.`
  }
  const network = networkCode(cause)
  if (network === "ECONNREFUSED") {
    return `Couldn't load ${where}: the connection was refused.`
  }
  if (network === "ENOTFOUND" || network === "EAI_AGAIN") {
    return `Couldn't load ${where}: the host name wasn't found.`
  }
  if (
    network === "ETIMEDOUT" ||
    network === "UND_ERR_CONNECT_TIMEOUT" ||
    (cause instanceof Error &&
      (cause.name === "AbortError" || cause.name === "TimeoutError"))
  ) {
    return `Couldn't load ${where}: the connection timed out.`
  }
  if (network && CERTIFICATE_CODES.has(network)) {
    return `Couldn't load ${where}: its TLS certificate isn't trusted.`
  }
  return `Couldn't load ${where}. Check the server log for details.`
}

/**
 * Why a save would lock the admin making it out: it switches off, or moves
 * to another issuer, the only way they sign in.
 */
function lockoutMessage(change: {
  passwordsLost: boolean
  passkeysLost: boolean
  passkeysBefore: boolean
  passwordsBefore: boolean
  /** Single sign-on stays on at the issuer it uses now. */
  oidcKept: boolean
  oidcOn: boolean
}): string {
  if (change.passwordsLost && !change.passkeysLost) {
    return "Add a passkey or link single sign-on under Settings → Account before turning passwords off."
  }
  if (change.passkeysLost) {
    return change.oidcKept
      ? "Link your account to single sign-on under Settings → Account before turning passkeys off."
      : "Set a password or save single sign-on and link your account under Settings → Account before turning passkeys off."
  }
  if (change.passkeysBefore || change.passwordsBefore) {
    return change.oidcOn
      ? "You sign in only through single sign-on. Set a password or add a passkey before changing the issuer."
      : "You sign in only through single sign-on. Set a password or add a passkey before turning it off."
  }
  return change.oidcOn
    ? "You sign in only through single sign-on. Turn passwords or passkeys on and add one before changing the issuer."
    : "You sign in only through single sign-on. Turn passwords or passkeys on and add one before turning it off."
}

export const adminAuth = {
  get: authed.admin.auth.get.handler(async () =>
    describe(
      await oidcState(),
      await passwordSettings(),
      await passkeySettings(),
    ),
  ),

  update: authed.admin.auth.update.handler(async ({ context, input }) => {
    const [before, passwordsCurrent, passkeysCurrent] = await Promise.all([
      oidcState(),
      passwordSettings(),
      passkeySettings(),
    ])
    const passwordsBefore = passwordsCurrent.enabled
    const passkeysBefore = passkeysCurrent.enabled
    const next = await previewOidc(input.oidc)
    const { settings } = next
    const passwordsAfter = input.passwords.enabled
    const passkeysAfter = input.passkeys.enabled

    if (settings.enabled && !settings.issuerUrl) {
      throw badRequest("Enter an issuer URL to turn on single sign-on.")
    }
    if (settings.enabled && !settings.clientId) {
      throw badRequest("Enter a client ID to turn on single sign-on.")
    }
    if (
      settings.enabled &&
      !settings.groupsClaim &&
      (settings.adminGroups.length > 0 || settings.allowedGroups.length > 0)
    ) {
      throw badRequest(
        "Set a groups claim to use admin groups or allowed groups.",
      )
    }
    if (
      settings.enabled &&
      plainHttpRefused(settings.issuerUrl, env.MATINEE_OIDC_ALLOW_HTTP)
    ) {
      throw badRequest(PLAIN_HTTP_REFUSED)
    }
    // The secret in use belongs to the client it was given for. Moving to
    // another issuer or client ID without a word about it would send it
    // there, or quietly leave the new client without one.
    const clientChanged =
      !sameIssuer(before.settings.issuerUrl, settings.issuerUrl) ||
      before.settings.clientId !== settings.clientId
    if (
      clientChanged &&
      input.oidc.clientSecret === undefined &&
      before.secretSource === "saved"
    ) {
      throw badRequest(
        "The saved client secret is for the previous issuer and client ID. Enter the new client's secret, or remove the saved one.",
      )
    }

    const wasActive = isActive(before.settings)
    const willBeActive = isActive(settings)
    if (!passwordsAfter && !passkeysAfter && !willBeActive) {
      throw badRequest(
        "Keep passwords, passkeys, or single sign-on on. Without any of them, nobody can sign in.",
      )
    }

    // Never lock out the admin saving these settings.
    const issuerChanged = !sameIssuer(
      before.settings.issuerUrl,
      settings.issuerUrl,
    )
    const oidcLost = wasActive && (!willBeActive || issuerChanged)
    const passwordsLost = passwordsBefore && !passwordsAfter
    const passkeysLost = passkeysBefore && !passkeysAfter
    if (oidcLost || passwordsLost || passkeysLost) {
      const keepsWayIn =
        (passwordsAfter && (await hasPassword(context.user.id))) ||
        (passkeysAfter && (await hasPasskey(context.user.id))) ||
        (willBeActive && (await linkedAt(context.user.id, settings.issuerUrl)))
      if (!keepsWayIn) {
        throw badRequest(
          lockoutMessage({
            passwordsLost,
            passkeysLost,
            passwordsBefore,
            passkeysBefore,
            oidcKept: wasActive && willBeActive && !issuerChanged,
            oidcOn: willBeActive,
          }),
        )
      }
    }

    // Catch a mistyped issuer now rather than at someone's next sign-in, and
    // refresh discovered endpoints (such as end_session_endpoint).
    const connectionChanged =
      !wasActive ||
      issuerChanged ||
      before.settings.clientId !== settings.clientId ||
      before.secret !== next.secret
    const needsDiscovery =
      willBeActive &&
      (connectionChanged ||
        (settings.rpInitiatedLogout && before.endSessionEndpoint === null))
    let discovered: client.Configuration | null = null
    if (needsDiscovery) {
      try {
        discovered = await discover(next)
      } catch (cause) {
        log.warn(
          `Couldn't load the sign-in provider's discovery document at ${settings.issuerUrl}`,
          cause,
        )
        throw badRequest(discoveryError(settings.issuerUrl, cause))
      }
    }

    let saved = await saveOidc(input.oidc)
    if (discovered) {
      saved = await saveOidcMetadata(
        saved.settings.issuerUrl,
        discoveredEndSessionEndpoint(discovered),
      )
    }
    const [passwords, passkeys] = await Promise.all([
      savePasswords(input.passwords),
      savePasskeys(input.passkeys),
    ])
    log.info(
      `Sign-in settings saved by ${context.user.username}${passwordsLost ? ", with passwords turned off" : ""}${passkeysLost ? ", with passkeys turned off" : ""}`,
    )
    return describe(saved, passwords, passkeys)
  }),

  inspectOidc: authed.admin.auth.inspectOidc.handler(({ context, input }) =>
    inspectOidcClaims(context.user.id, input),
  ),
}
