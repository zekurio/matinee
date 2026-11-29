import { t } from "@matinee/contracts/schema"

import { limiter } from "../../media/process"
import { fetchJson } from "../http"
import { tmdbApiKey } from "../settings"
import { apiUrl } from "../url"

// TMDB's public endpoints, the same for every install.
const API = "https://api.themoviedb.org/3"
const IMAGES = "https://image.tmdb.org/t/p/"
// TMDB allows about 50 requests a second; stay well below.
const limit = limiter(6)
// Every TMDB v3 reply is an object. Its fields are the endpoint's to check.
const reply = t.record(t.string(), t.unknown())

function authRequest(
  path: string,
  params: Record<string, string | number | undefined>,
  key: string,
) {
  const url = apiUrl(API, path, params)
  const headers: Record<string, string> = {}
  // Read access tokens are JWTs; v3 keys are 32 hex characters.
  if (key.startsWith("eyJ")) headers.authorization = `Bearer ${key}`
  else url.searchParams.set("api_key", key)
  return { url, headers }
}

export async function request<T>(
  path: string,
  params: Record<string, string | number | undefined>,
): Promise<T> {
  const key = await tmdbApiKey()
  if (!key) throw new Error("MATINEE_TMDB_API_KEY isn't set")
  const { url, headers } = authRequest(path, params, key)
  return limit(async () => {
    const data = await fetchJson("TMDB", url, reply, { headers })
    // SAFETY: The reply is checked to be a JSON object. Callers name the
    // shape TMDB documents for the endpoint they call; its fields aren't
    // schema-checked yet.
    return data as T
  })
}

/** Verify a TMDB API key or read access token against `/configuration`. */
export async function testTmdbKey(key: string): Promise<void> {
  const { url, headers } = authRequest("/configuration", {}, key)
  await fetchJson("TMDB", url, reply, { headers, attempts: 1 })
}

export function image(
  path: string | null | undefined,
  size: string,
): string | null {
  return path ? `${IMAGES}${size}${path}` : null
}
