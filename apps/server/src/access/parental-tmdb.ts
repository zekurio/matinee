import { certificationProvider } from "../catalog/cache"
import { log } from "../log"
import { hasTmdbApiKey } from "../metadata/settings"
import {
  setTmdbCertifications,
  type TmdbCertificationTable,
  UNRATED_CODES,
} from "./parental"

let cachedTmdb: { table: TmdbCertificationTable; loadedAt: number } | null =
  null
let loadingTmdb: Promise<TmdbCertificationTable | null> | null = null
const TMDB_MEMORY_TTL_MS = 6 * 3600_000

/**
 * Load TMDB movie & show certification tables into memory (via the persistent
 * `provider_cache`) for synchronous `toAccess` / `visibleTitles` filtering.
 * Returns null without a TMDB key.
 */
export async function loadTmdbCertifications(): Promise<TmdbCertificationTable | null> {
  if (cachedTmdb && Date.now() - cachedTmdb.loadedAt < TMDB_MEMORY_TTL_MS) {
    return cachedTmdb.table
  }
  if (!(await hasTmdbApiKey())) return null
  if (loadingTmdb) return loadingTmdb
  loadingTmdb = (async () => {
    try {
      const [movieCerts, showCerts] = await Promise.all([
        certificationProvider("movie"),
        certificationProvider("show"),
      ])
      const toMap = (
        value: Record<string, { certification: string; order: number }[]>,
      ) =>
        new Map(
          Object.entries(value).map(([country, list]) => [
            country,
            new Map(
              list
                .filter(
                  (entry) =>
                    !UNRATED_CODES.has(
                      entry.certification.trim().toUpperCase(),
                    ),
                )
                .map((entry) => [entry.certification, entry.order]),
            ),
          ]),
        )
      const table: TmdbCertificationTable = {
        movie: toMap(movieCerts.value),
        show: toMap(showCerts.value),
      }
      cachedTmdb = { table, loadedAt: Date.now() }
      setTmdbCertifications(table)
      return table
    } catch (cause) {
      log.warn("Couldn't load TMDB certifications for parental controls", cause)
      return cachedTmdb?.table ?? null
    } finally {
      loadingTmdb = null
    }
  })()
  return loadingTmdb
}
