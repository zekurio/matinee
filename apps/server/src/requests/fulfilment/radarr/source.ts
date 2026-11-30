import { t } from "@matinee/contracts/schema"
import { ORPCError } from "@orpc/server"

import { call, list, remember, search, searching } from "../arr/client"
import {
  destination,
  field,
  filled,
  link,
  override,
  profileId,
  requesterTag,
  ruleFolder,
  ruleSettings,
  serverChoices,
  settingFields,
  settings,
  tagIds,
} from "../arr/shared"
import { radarrRelease } from "../release"
import type { FulfilmentSource, TrackedTitle } from "../types"

const AVAILABILITY = ["announced", "inCinemas", "released"] as const

const options = t.object({
  qualityProfileId: profileId,
  rootFolderPath: t.string().min(1),
  minimumAvailability: t.enum(AVAILABILITY).$default("released"),
  tags: tagIds.$default([]),
})

/** What a film is sent with: the options themselves, Radarr has no anime fields. */
const sending = options

const title = t.object({
  id: t.number(),
  tmdbId: t.number(),
  imdbId: t.string().nullable().optional(),
  titleSlug: t.string().nullable().optional(),
  rootFolderPath: t.string().nullable().optional(),
  path: t.string().nullable().optional(),
  monitored: t.boolean(),
  hasFile: t.boolean().optional(),
  isAvailable: t.boolean(),
  status: t.string().nullable().optional(),
  inCinemas: t.string().nullable().optional(),
  digitalRelease: t.string().nullable().optional(),
  physicalRelease: t.string().nullable().optional(),
  releaseDate: t.string().nullable().optional(),
  seasons: t
    .array(t.object({ seasonNumber: t.number(), monitored: t.boolean() }))
    .optional(),
})

/** How long a progress poll goes on a film's record before reading it again. */
const RECORD_MS = 5 * 60_000
const titleRecords = remember<t.infer<typeof title> | null>(RECORD_MS)
const allMovies = remember<t.infer<typeof title>[]>(RECORD_MS)

const queue = t.object({
  totalRecords: t.number(),
  records: t.array(
    t.object({
      movieId: t.number().optional(),
      size: t.number(),
      sizeleft: t.number(),
      status: t.string(),
      trackedDownloadStatus: t.string().optional(),
      estimatedCompletionTime: t.string().nullable().optional(),
    }),
  ),
})

function transferStats(
  active: readonly t.infer<typeof queue>["records"][number][],
) {
  const size = active.reduce((sum, value) => sum + value.size, 0)
  const remaining = active.reduce((sum, value) => sum + value.sizeleft, 0)
  const eta = active
    .map((value) =>
      value.estimatedCompletionTime
        ? Date.parse(value.estimatedCompletionTime)
        : NaN,
    )
    .filter(Number.isFinite)
  return {
    downloading: active.length > 0,
    progress: size ? Math.max(0, Math.min(1, 1 - remaining / size)) : null,
    etaSeconds: eta.length
      ? Math.max(0, Math.round((Math.max(...eta) - Date.now()) / 1000))
      : null,
  }
}
async function queueRecords(connection: Parameters<typeof call>[0]) {
  const records: t.infer<typeof queue>["records"] = []
  let page = 1
  while (true) {
    const result = queue.parse(
      await call(
        connection,
        `queue?page=${page}&pageSize=100&includeUnknownSeriesItems=true`,
        queue,
      ),
    )
    records.push(...result.records)
    if (page * 100 >= result.totalRecords) return records
    page++
  }
}

export const adapter = {
  id: "radarr",
  name: "Radarr",
  kinds: ["movie"],
  needs: ["tmdb"],
  scope: "title",
  apiKey: true,
  rules: true,
  settings,
  fields: settingFields,
  destination,
  defaults: { search: true, tagRequests: false },
  parseOptions: (value) => options.parse(filled(value)),
  sending: (value) => sending.parse(value),
  override,
  folder: (value) => sending.parse(value).rootFolderPath,
  ruleFolder,
  parseRule: (value) => ruleSettings.parse(filled(value)),
  async test(connection) {
    const status = t
      .object({ appName: t.string() })
      .parse(
        await call(
          connection,
          "system/status",
          t.object({ appName: t.string() }),
        ),
      )
    if (status.appName.toLowerCase() !== "radarr")
      throw new ORPCError("BAD_REQUEST", {
        message: "This URL is not a Radarr server.",
      })
  },
  async options(connection) {
    const { profiles, roots, tags } = await serverChoices(connection)
    const quality = (required: boolean) =>
      field("qualityProfileId", "Quality profile", "select", "defaults", {
        required,
        choices: profiles,
      })
    const root = (required: boolean) =>
      field("rootFolderPath", "Root folder", "select", "defaults", {
        required,
        choices: roots,
        folder: "movie",
      })
    const tagField = field("tags", "Tags", "multiselect", "defaults", {
      choices: tags,
    })
    return {
      fields: [
        quality(true),
        root(true),
        field(
          "minimumAvailability",
          "Minimum availability",
          "select",
          "defaults",
          {
            required: true,
            choices: AVAILABILITY.map((value) => ({
              value,
              label:
                value === "announced"
                  ? "Announced"
                  : value === "inCinemas"
                    ? "In cinemas"
                    : "Released",
              description: null,
            })),
          },
        ),
        tagField,
      ],
      values: {
        qualityProfileId: profiles[0]?.value ?? "",
        rootFolderPath: roots[0]?.value ?? "",
        minimumAvailability: "released",
        tags: [],
      },
      rule: [root(false), quality(false), tagField],
    }
  },
  // Repeating an order must retain prior monitoring and include added seasons.
  async submit(connection, order) {
    const chosen = sending.parse(order.options)
    const behaviour = settings.parse(connection.settings)
    const externalId = t.coerce
      .number()
      .int()
      .min(1)
      .parse(order.externalIds.get("tmdb"))
    const existing = (await list(connection, `movie?tmdbId=${externalId}`))[0]
    const lookup =
      existing ??
      (await list(connection, `movie/lookup?term=tmdb:${externalId}`))[0]
    if (!lookup)
      throw new ORPCError("BAD_REQUEST", {
        message:
          "The connection could not find this title. Check its external identifier.",
      })
    // Keep the administrator's existing quality and destination settings.
    if (!existing) {
      const tags = new Set(chosen.tags)
      if (behaviour.tagRequests && order.requester)
        tags.add(await requesterTag(connection, order.requester.username))
      Object.assign(lookup, {
        qualityProfileId: chosen.qualityProfileId,
        rootFolderPath: chosen.rootFolderPath,
        minimumAvailability: chosen.minimumAvailability,
        tags: [...tags],
      })
    }
    const searchKey = `movie:${externalId}`
    if (!existing && behaviour.search && !order.sent)
      searching(connection, searchKey)
    const payload = {
      ...lookup,
      monitored: true,
      // Radarr searches a new movie after the refresh that follows the add,
      // when the connection searches on approval.
      addOptions: {
        searchForMovie: !existing && behaviour.search && !order.sent,
      },
    }
    const saved = title.parse(
      await call(
        connection,
        existing ? `movie/${title.parse(existing).id}` : "movie",
        title,
        existing ? "PUT" : "POST",
        payload,
      ),
    )
    // Searched once, on the first send. A film Radarr already has or is
    // fetching gains nothing from it; an unreadable queue counts as fetching.
    if (
      existing &&
      behaviour.search &&
      !order.sent &&
      !saved.hasFile &&
      !(await queueRecords(connection).then(
        (records) => records.some((value) => value.movieId === saved.id),
        () => true,
      ))
    )
      await search(connection, searchKey, {
        name: "MoviesSearch",
        movieIds: [saved.id],
      })
    allMovies.forget(connection.id)
    titleRecords.forget(connection.id, `movie/${saved.id}`)
    return { id: saved.id, slug: saved.titleSlug ?? String(saved.tmdbId) }
  },
  link: (connection, ref) => link(connection, ref, "movie"),
  async progress(connection, sent) {
    const queued = await queueRecords(connection)
    return Promise.all(
      sent.map(async (item) => {
        const id = t.object({ id: t.number() }).parse(item.ref).id
        const current = await titleRecords(connection, `movie/${id}`, () =>
          call(connection, `movie/${id}`, title, "GET", undefined, true),
        )
        const active = queued.filter((value) => value.movieId === id)
        const transfer = transferStats(active)
        const release = radarrRelease(current, active.length)
        return {
          requestId: item.requestId,
          season: null,
          fraction: transfer.progress,
          etaSeconds: transfer.etaSeconds,
          waitingForRelease: release.waitingForRelease,
          releaseDate: release.releaseDate,
          stillLooking: Boolean(
            current && !active.length && !release.waitingForRelease,
          ),
          problem: !current
            ? "The title was removed from the connection. Retry the request."
            : active.some(
                  (value) =>
                    value.trackedDownloadStatus === "error" ||
                    value.status === "failed",
                )
              ? "A transfer failed. Check the connection's queue."
              : null,
          diagnostics: [],
        }
      }),
    )
  },
  async tracked(connection): Promise<TrackedTitle[]> {
    const [movies, queued] = await Promise.all([
      allMovies(connection, "movie", async () =>
        (await list(connection, "movie")).flatMap((entry) => {
          const parsed = title.safeParse(entry)
          return parsed.success ? [parsed.data] : []
        }),
      ),
      queueRecords(connection),
    ])
    return movies.map((movie) => {
      const active = queued.filter((value) => value.movieId === movie.id)
      const transfer = transferStats(active)
      const release = radarrRelease(movie, active.length)
      const ids: [string, string][] = [["tmdb", String(movie.tmdbId)]]
      if (movie.imdbId) ids.push(["imdb", movie.imdbId])
      return {
        kind: "movie",
        remoteId: movie.id,
        remoteRef: {
          id: movie.id,
          slug: movie.titleSlug ?? String(movie.tmdbId),
        },
        externalIds: Object.fromEntries(ids),
        rootFolderPath: movie.rootFolderPath || movie.path || null,
        monitored: movie.monitored,
        hasFile: Boolean(movie.hasFile),
        status: movie.status ?? null,
        waitingForRelease: release.waitingForRelease,
        releaseDate: release.releaseDate,
        nextAiring: null,
        downloading: transfer.downloading,
        progress: transfer.progress,
        etaSeconds: transfer.etaSeconds,
        seasons: [],
      }
    })
  },
} satisfies FulfilmentSource
