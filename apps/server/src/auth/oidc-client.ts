import { oidcAccount } from "@matinee/db"
import { and, eq } from "drizzle-orm"
import * as client from "openid-client"

import { db } from "../db"
import { env } from "../env"
import { log } from "../log"
import { OidcError } from "./oidc-accounts"
import {
  activeOidc,
  type OidcState,
  sameIssuer,
  saveOidcMetadata,
} from "./oidc-settings"
import { PLAIN_HTTP_REFUSED, plainHttpRefused } from "./oidc-transport"
import { atIssuer } from "./users"

let discovered: {
  version: number
  config: Promise<client.Configuration>
} | null = null

/**
 * The discovery document names a different issuer than the settings. The
 * message is for the log; visitors get a generic one from auth/oidc.ts.
 */
export class WrongIssuerError extends OidcError {
  constructor(readonly issuer: string) {
    super(
      `Single sign-on is set up with the wrong issuer URL. An admin needs to change it to ${issuer}.`,
    )
  }
}

/**
 * The issuer is plain http off loopback, which the operator didn't allow.
 * Like WrongIssuerError, the message is for the admin and the log.
 */
export class InsecureIssuerError extends OidcError {
  constructor() {
    super(PLAIN_HTTP_REFUSED)
  }
}

/**
 * Validate an `end_session_endpoint` URL from discovery metadata so sign-out
 * never redirects to an unsafe scheme or disallowed plain http host.
 */
export function safeEndSessionEndpoint(
  endpoint: string | undefined,
  allowHttp = env.MATINEE_OIDC_ALLOW_HTTP,
): string | null {
  if (!endpoint) return null
  const trimmed = endpoint.trim()
  if (!trimmed || !URL.canParse(trimmed)) return null
  const url = new URL(trimmed)
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  if (plainHttpRefused(url.href, allowHttp)) return null
  return url.href
}

/** Extract a safe `end_session_endpoint` from discovered provider metadata. */
export function discoveredEndSessionEndpoint(
  config: client.Configuration,
  allowHttp = env.MATINEE_OIDC_ALLOW_HTTP,
): string | null {
  return safeEndSessionEndpoint(
    config.serverMetadata().end_session_endpoint,
    allowHttp,
  )
}

/**
 * Build the RP-initiated logout redirect URL for an OIDC provider's
 * `end_session_endpoint`, returning null if the URL is missing or unsafe.
 */
export function buildLogoutUrl(
  endSessionEndpoint: string | null | undefined,
  clientId: string,
  publicUrl = env.PUBLIC_URL,
  allowHttp = env.MATINEE_OIDC_ALLOW_HTTP,
): string | null {
  const safe = safeEndSessionEndpoint(
    endSessionEndpoint ?? undefined,
    allowHttp,
  )
  if (!safe || !clientId) return null
  const url = new URL(safe)
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("post_logout_redirect_uri", `${publicUrl}/login`)
  return url.href
}

/** Also used to check settings before they're saved. */
export async function discover(
  state: OidcState,
): Promise<client.Configuration> {
  // Saved settings from before this check, or a variable that changed, can
  // still name one. Refuse before anything, the secret above all, is sent.
  if (plainHttpRefused(state.settings.issuerUrl, env.MATINEE_OIDC_ALLOW_HTTP)) {
    throw new InsecureIssuerError()
  }
  const issuer = new URL(state.settings.issuerUrl)
  const config = await client.discovery(
    issuer,
    state.settings.clientId,
    state.secret,
    state.secret ? undefined : client.None(),
    {
      timeout: 10,
      execute:
        issuer.protocol === "http:" ? [client.allowInsecureRequests] : [],
    },
  )
  // Discovery URLs supplied directly don't get openid-client's issuer check.
  const named = config.serverMetadata().issuer
  if (!sameIssuer(named, state.settings.issuerUrl)) {
    throw new WrongIssuerError(named)
  }
  return config
}

/** Rediscover after settings change; failed discovery is retried next time. */
export async function oidcConfig(): Promise<{
  state: OidcState
  config: client.Configuration
}> {
  const state = await activeOidc()
  if (!state) throw new OidcError("Single sign-on is turned off.")
  if (discovered?.version !== state.version) {
    const entry = {
      version: state.version,
      config: discover(state)
        .then(async (config) => {
          await saveOidcMetadata(
            state.settings.issuerUrl,
            discoveredEndSessionEndpoint(config),
          ).catch((cause: unknown) => {
            log.warn("Couldn't cache OIDC discovery metadata", cause)
          })
          return config
        })
        .catch((cause: unknown) => {
          if (discovered === entry) discovered = null
          throw cause
        }),
    }
    discovered = entry
  }
  return { state, config: await discovered.config }
}

/**
 * The provider's RP-initiated logout URL for a browser sign-out of `userId`,
 * or null when RP-initiated logout is off, the user has no active link, or
 * the provider advertises no safe `end_session_endpoint`.
 */
export async function oidcLogoutUrl(userId: string): Promise<string | null> {
  const provider = await activeOidc()
  if (!provider?.settings.rpInitiatedLogout) return null
  const [linked] = await db
    .select({ id: oidcAccount.id })
    .from(oidcAccount)
    .where(
      and(
        eq(oidcAccount.userId, userId),
        atIssuer(provider.settings.issuerUrl),
      ),
    )
    .limit(1)
  if (!linked) return null
  let endpoint = provider.endSessionEndpoint
  if (endpoint === null) {
    try {
      const { config } = await oidcConfig()
      endpoint = discoveredEndSessionEndpoint(config)
    } catch (cause) {
      log.warn("Couldn't read OIDC end_session_endpoint for sign-out", cause)
      return null
    }
  }
  return buildLogoutUrl(endpoint, provider.settings.clientId)
}
