import { t } from "@matinee/contracts/schema"

import { limiter } from "../../media/process"
import { fetchJson } from "../http"
import { onMetadataSettingsChange, tvdbCredentials } from "../settings"
import { ProviderError } from "../types"
import { apiUrl } from "../url"

// TVDB's public endpoints, the same for every install.
const API = "https://api4.thetvdb.com/v4"
// Tokens last a month. Renew well before that.
const TOKEN_TTL_MS = 25 * 24 * 60 * 60 * 1000
const limit = limiter(4)

export type Envelope<T> = { data: T; links?: { next?: string | null } }

// Every TVDB v4 reply wraps its record in `data`. The record is the
// endpoint's to check; the envelope and the paging link are checked here.
const envelope = t.looseObject({
  data: t.unknown(),
  links: t
    .looseObject({ next: t.string().nullable().optional() })
    .nullable()
    .optional(),
})
const loginReply = t.looseObject({
  data: t.looseObject({ token: t.string() }),
})

let token: { value: string; expires: number; fingerprint: string } | null = null
let loggingIn: { promise: Promise<string>; fingerprint: string } | null = null

export function invalidateTvdbToken(): void {
  token = null
  loggingIn = null
}

onMetadataSettingsChange(invalidateTvdbToken)

function credentialFingerprint(apiKey: string, pin: string | null): string {
  return `${apiKey}\0${pin ?? ""}`
}

async function loginWith(
  apiKey: string,
  pin: string | null,
  attempts?: number,
): Promise<string> {
  const body = {
    apikey: apiKey,
    pin: pin || undefined,
  }
  const data = await fetchJson("TheTVDB", `${API}/login`, loginReply, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    attempts,
  })
  return data.data.token
}

/** Verify a TheTVDB API key (and optional subscriber PIN) against `/login`. */
export async function testTvdbKey(
  apiKey: string,
  pin: string | null,
): Promise<void> {
  await loginWith(apiKey, pin, 1)
}

async function currentToken(): Promise<string> {
  const { apiKey, pin } = await tvdbCredentials()
  if (!apiKey) throw new Error("MATINEE_TVDB_API_KEY isn't set")
  const fingerprint = credentialFingerprint(apiKey, pin)
  if (
    token &&
    token.fingerprint === fingerprint &&
    token.expires > Date.now()
  ) {
    return token.value
  }
  if (!loggingIn || loggingIn.fingerprint !== fingerprint) {
    const promise = loginWith(apiKey, pin)
      .then((value) => {
        token = { value, expires: Date.now() + TOKEN_TTL_MS, fingerprint }
        return value
      })
      .finally(() => {
        if (loggingIn?.promise === promise) loggingIn = null
      })
    loggingIn = { promise, fingerprint }
  }
  return loggingIn.promise
}

export async function request<T>(
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<Envelope<T>> {
  const url = apiUrl(API, path, params)
  const send = async (): Promise<Envelope<T>> => {
    const reply = await fetchJson("TheTVDB", url, envelope, {
      headers: { authorization: `Bearer ${await currentToken()}` },
    })
    return {
      // SAFETY: The envelope is checked. Callers name the record TVDB
      // documents for the endpoint they call; its fields aren't
      // schema-checked yet.
      data: reply.data as T,
      links: reply.links ?? undefined,
    }
  }
  return limit(async () => {
    try {
      return await send()
    } catch (error) {
      // A revoked or expired token: log in again once.
      if (!(error instanceof ProviderError) || error.status !== 401) throw error
      token = null
      return send()
    }
  })
}
