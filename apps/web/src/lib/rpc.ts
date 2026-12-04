import {
  createMatineeClient,
  createMatineeLastCall,
  ORPCError,
} from "@matinee/client"
import { PROFILE_HEADER } from "@matinee/contracts/paths"
import { t } from "@matinee/contracts/schema"
import { createTanstackQueryUtils } from "@orpc/tanstack-query"
import {
  type FetchStatus,
  MutationCache,
  QueryCache,
  QueryClient,
} from "@tanstack/solid-query"

import { knownMessage, tr, translateKnown } from "@/i18n"
import { ShownError } from "@/lib/shown-error"
import { activeProfileId } from "@/stores/profile"

declare global {
  interface Window {
    /**
     * Answers `index.html` asked for while the app's code loaded, by path
     * and body. Each goes to the first request that matches.
     */
    __matineePreload?: Record<string, Promise<Response> | undefined>
  }
}

async function preloadedFetch(request: Request): Promise<Response> {
  const preload = window.__matineePreload
  // `index.html` asks without naming a profile, so a tab that names one
  // can't take its answer.
  if (
    preload &&
    request.method === "POST" &&
    !request.headers.has(PROFILE_HEADER)
  ) {
    const path = new URL(request.url).pathname
    // Only a request to a path that has an answer waiting reads its body.
    const waiting = Object.keys(preload).some((key) =>
      key.startsWith(`${path} `),
    )
    const key = waiting ? `${path} ${await request.clone().text()}` : ""
    const answer = preload[key]
    if (answer) {
      delete preload[key]
      // Once they're all taken, requests no longer read their bodies here.
      if (Object.keys(preload).length === 0) delete window.__matineePreload
      const response = await answer.catch(() => null)
      if (response) return response
    }
  }
  return fetch(request)
}

export const client = createMatineeClient({
  fetch: preloadedFetch,
  profile: activeProfileId,
})

/**
 * The same client, with requests the browser finishes after the page
 * closes, for a call whose answer matters, made while the page may be
 * closing. Its fetch waits for the client, which a page that closes now
 * never gets to; `lastCall` doesn't. Only for small bodies: a keepalive
 * request carries at most 64 KB.
 */
export const keepaliveClient = createMatineeClient({
  profile: activeProfileId,
  fetch: async (request) =>
    fetch(request.url, {
      method: request.method,
      headers: request.headers,
      credentials: request.credentials,
      // Read out first, since a keepalive request can't send a stream.
      body: request.method === "GET" ? undefined : await request.text(),
      keepalive: true,
    }),
})

/** A call made as the page closes, which the browser finishes after it. */
export const lastCall = createMatineeLastCall({ profile: activeProfileId })
export const orpc = createTanstackQueryUtils(client)

/** Called when the server says the session is gone. Set by the router. */
export const sessionLost = { handler: () => {} }

function onError(error: Error) {
  if (error instanceof ORPCError && error.code === "UNAUTHORIZED") {
    sessionLost.handler()
  }
}

/** The server turned the request down, so asking again won't help. */
export function refused(error: Error | null): boolean {
  return error instanceof ORPCError && error.status < 500
}

// A stream that ended, as the server ends each after a few minutes, opens
// again after this. Failed ones back off up to the cap.
const RECONNECT_MS = 1000
const MAX_RECONNECT_MS = 10_000

/**
 * Options for a query that follows a stream from the server, spread after
 * `experimental_liveOptions()`. Its data is the latest value. It opens a
 * new stream on mount and whenever one ends or fails, unless the server
 * refused it.
 */
export const liveQuery = {
  staleTime: 0,
  retry: (_failures: number, error: Error) => !refused(error),
  retryDelay: (failures: number) =>
    Math.min(RECONNECT_MS * 2 ** failures, MAX_RECONNECT_MS),
  // While the stream is open the query is still fetching, so this only
  // runs once it has ended.
  refetchInterval: (query: {
    state: { fetchStatus: FetchStatus; error: Error | null }
  }) =>
    query.state.fetchStatus === "idle" && !refused(query.state.error)
      ? RECONNECT_MS
      : false,
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) => !refused(error) && failures < 2,
    },
  },
})

/** What oRPC says for input that fails its schema, before the server's own words. */
const ORPC_VALIDATION_MESSAGE = "Input validation failed"

const WebAuthnCodeError = t.object({ code: t.string() })

function webAuthnMessage(error: Error): string | null {
  if (error.name === "NotAllowedError") return tr("common.error.passkeyClosed")
  if (error.name === "InvalidStateError") {
    return tr("common.error.passkeyExists")
  }
  if (error.name === "SecurityError") return tr("common.error.passkeySecurity")
  if (error.name !== "WebAuthnError") return null
  const code = WebAuthnCodeError.safeParse(error).data?.code
  switch (code) {
    case "ERROR_CEREMONY_ABORTED":
      return tr("common.error.passkeyClosed")
    case "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED":
      return tr("common.error.passkeyExists")
    case "ERROR_INVALID_DOMAIN":
    case "ERROR_INVALID_RP_ID":
      return tr("common.error.passkeySecurity")
    case "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT":
    case "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT":
      return tr("common.error.passkeyUnsupported")
    case "ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY":
      if (error.cause instanceof Error) {
        const inner = webAuthnMessage(error.cause)
        if (inner) return inner
      }
      return tr("common.error.passkeyWebAuthn")
    default:
      return tr("common.error.passkeyWebAuthn")
  }
}

/** A message to show the user for a failed call. */
export function errorMessage(cause: unknown): string {
  if (cause instanceof ORPCError) {
    if (cause.status >= 500 || !cause.message) return tr("common.error.server")
    // A server message is written for the user, so one the catalog lacks
    // still shows, in English. oRPC's own text for a schema failure is the
    // exception: it names nothing the user can fix.
    if (cause.message === ORPC_VALIDATION_MESSAGE) {
      return tr("common.error.invalidInput")
    }
    return translateKnown(cause.message)
  }
  if (cause instanceof Error) {
    const passkey = webAuthnMessage(cause)
    if (passkey) return passkey
  }
  if (cause instanceof ShownError) return cause.message
  // Only text the catalog knows is shown. Other errors (a failed fetch, a
  // TypeError, a JSON parse) mean nothing to the user.
  if (cause instanceof Error) {
    return knownMessage(cause.message) ?? tr("common.error.unknown")
  }
  return tr("common.error.unknown")
}
