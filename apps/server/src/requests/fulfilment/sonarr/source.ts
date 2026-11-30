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
import { isoDay, sonarrRelease, utcDay } from "../release"
import type { FulfilmentSource, TrackedSeason, TrackedTitle } from "../types"

const SERIES_TYPES = ["standard", "daily", "anime"] as const
const seriesType = t.enum(SERIES_TYPES)

const options = t.object({
  qualityProfileId: profileId,
  rootFolderPath: t.string().min(1),
  seriesType: seriesType.$default("standard"),
  seasonFolders: t.boolean().$default(true),
  /** Monitor seasons that come out later for every show, asked for or not. */
  monitorNewSeasons: t.boolean().$default(false),
  tags: tagIds.$default([]),
  // Used for anime instead of the ones above, each when it's filled.
  animeSeriesType: seriesType.optional(),
  animeQualityProfileId: profileId.optional(),
  animeRootFolderPath: t.string().min(1).optional(),
  animeTags: tagIds.optional(),
})

/** What a show is sent with, its anime fields already applied. */
const sending = t.object({
  qualityProfileId: profileId,
  rootFolderPath: t.string().min(1),
  seriesType: seriesType,
  seasonFolders: t.boolean(),
  monitorNewSeasons: t.boolean(),
  tags: tagIds,
})

const rule = ruleSettings.extend({ seriesType: seriesType.optional() })

const typeChoices = SERIES_TYPES.map((value) => ({
  value,
  label:
    value === "standard" ? "Standard" : value === "daily" ? "Daily" : "Anime",
  description: null,
}))

const object = t.record(t.string(), t.unknown())
/** The seasons an earlier send asked for, from the reference `submit` returns. */
const sentSeasons = t.object({ seasons: t.array(t.number()) })
const seasonStats = t.object({
  nextAiring: t.string().nullable().optional(),
  previousAiring: t.string().nullable().optional(),
  episodeFileCount: t.number().optional(),
  episodeCount: t.number().optional(),
  totalEpisodeCount: t.number().optional(),
})
const title = t.object({
  firstAired: t.string().nullable().optional(),
  nextAiring: t.string().nullable().optional(),
  status: t.string().nullable().optional(),
  id: t.number(),
  tvdbId: t.number(),
  tmdbId: t.number().nullable().optional(),
  imdbId: t.string().nullable().optional(),
  titleSlug: t.string().nullable().optional(),
  rootFolderPath: t.string().nullable().optional(),
  path: t.string().nullable().optional(),
  monitored: t.boolean(),
  statistics: seasonStats.nullable().optional(),
  seasons: t
    .array(
      t.object({
        seasonNumber: t.number(),
        monitored: t.boolean(),
        statistics: seasonStats.nullable().optional(),
      }),
    )
    .optional(),
})

const episode = t.object({
  seasonNumber: t.number(),
  hasFile: t.boolean(),
  airDateUtc: t.string().nullable().optional(),
})

/**
 * How long a progress poll goes on a show's record and its episodes
 * before reading them again. An episode list runs to hundreds of entries
 * for a long show.
 */
const RECORD_MS = 5 * 60_000
const titleRecords = remember<t.infer<typeof title> | null>(RECORD_MS)
const episodeLists = remember<t.infer<typeof episode>[]>(RECORD_MS)
const allSeries = remember<t.infer<typeof title>[]>(RECORD_MS)

const queue = t.object({
  totalRecords: t.number(),
  records: t.array(
    t.object({
      seriesId: t.number().optional(),
      seasonNumber: t.number().optional(),
      episode: t
        .object({
          seasonNumber: t.number(),
          episodeNumber: t.number().optional(),
        })
        .nullable()
        .optional(),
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
        `queue?page=${page}&pageSize=100&includeUnknownSeriesItems=true&includeEpisode=true`,
        queue,
      ),
    )
    records.push(...result.records)
    if (page * 100 >= result.totalRecords) return records
    page++
  }
}

export const adapter = {
  id: "sonarr",
  name: "Sonarr",
  kinds: ["show"],
  needs: ["tvdb"],
  scope: "season",
  apiKey: true,
  rules: true,
  settings,
  fields: settingFields,
  destination,
  defaults: { search: true, tagRequests: false },
  parseOptions: (value) => options.parse(filled(value)),
  sending(value, title) {
    const own = options.parse(value)
    const anime = title.anime
    return {
      qualityProfileId:
        (anime && own.animeQualityProfileId) || own.qualityProfileId,
      rootFolderPath: (anime && own.animeRootFolderPath) || own.rootFolderPath,
      seriesType: (anime && own.animeSeriesType) || own.seriesType,
      seasonFolders: own.seasonFolders,
      monitorNewSeasons: own.monitorNewSeasons,
      tags: anime && own.animeTags?.length ? own.animeTags : own.tags,
    }
  },
  override,
  folder: (value) => sending.parse(value).rootFolderPath,
  ruleFolder,
  parseRule: (value) => rule.parse(filled(value)),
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
    if (status.appName.toLowerCase() !== "sonarr")
      throw new ORPCError("BAD_REQUEST", {
        message: "This URL is not a Sonarr server.",
      })
  },
  async options(connection) {
    const { profiles, roots, tags } = await serverChoices(connection)
    const quality = (key: string, label: string, required: boolean) =>
      field(
        key,
        label,
        "select",
        key.startsWith("anime") ? "anime" : "defaults",
        {
          required,
          choices: profiles,
        },
      )
    const root = (key: string, label: string, required: boolean) =>
      field(
        key,
        label,
        "select",
        key.startsWith("anime") ? "anime" : "defaults",
        {
          required,
          choices: roots,
          folder: "show",
        },
      )
    const type = (key: string, label: string, required: boolean) =>
      field(
        key,
        label,
        "select",
        key.startsWith("anime") ? "anime" : "defaults",
        {
          required,
          choices: typeChoices,
        },
      )
    const tagField = (key: string, label: string) =>
      field(
        key,
        label,
        "multiselect",
        key.startsWith("anime") ? "anime" : "defaults",
        {
          choices: tags,
        },
      )
    return {
      fields: [
        quality("qualityProfileId", "Quality profile", true),
        root("rootFolderPath", "Root folder", true),
        type("seriesType", "Series type", true),
        tagField("tags", "Tags"),
        field("seasonFolders", "Season folders", "switch", "defaults"),
        field("monitorNewSeasons", "Monitor new seasons", "switch", "defaults"),
        type("animeSeriesType", "Anime series type", false),
        quality("animeQualityProfileId", "Anime quality profile", false),
        root("animeRootFolderPath", "Anime root folder", false),
        tagField("animeTags", "Anime tags"),
      ],
      values: {
        qualityProfileId: profiles[0]?.value ?? "",
        rootFolderPath: roots[0]?.value ?? "",
        seriesType: "standard",
        seasonFolders: true,
        monitorNewSeasons: false,
        tags: [],
        animeSeriesType: "anime",
      },
      rule: [
        root("rootFolderPath", "Root folder", false),
        quality("qualityProfileId", "Quality profile", false),
        tagField("tags", "Tags"),
        type("seriesType", "Series type", false),
      ],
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
      .parse(order.externalIds.get("tvdb"))
    const existing = (await list(connection, `series?tvdbId=${externalId}`))[0]
    const lookup =
      existing ??
      (await list(connection, `series/lookup?term=tvdb:${externalId}`))[0]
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
        seriesType: chosen.seriesType,
        seasonFolder: chosen.seasonFolders,
        tags: [...tags],
      })
    }
    // Each season is searched once, on the send that first asks for it.
    const searched = new Set(
      sentSeasons.safeParse(order.sent ?? {}).data?.seasons ?? [],
    )
    const toSearch = behaviour.search
      ? (order.scope?.seasons ?? []).filter((value) => !searched.has(value))
      : []
    if (!existing)
      for (const seasonNumber of toSearch)
        searching(connection, `series:${externalId}:${seasonNumber}`)
    const payload = {
      ...lookup,
      monitored: true,
      monitorNewItems: chosen.monitorNewSeasons ? "all" : "none",
      seasons: t
        .object({
          seasons: t.array(
            t.object({ seasonNumber: t.number(), monitored: t.boolean() }),
          ),
        })
        .parse(lookup)
        .seasons.map((season) => ({
          ...season,
          monitored:
            (season.monitored && Boolean(existing)) ||
            Boolean(order.scope?.seasons.includes(season.seasonNumber)),
        })),
      // Sonarr fills a new series' episodes in the refresh after the add,
      // so a search sent now would find none. Let Sonarr search once they
      // exist, as Seerr does, when the connection searches on approval.
      addOptions: { searchForMissingEpisodes: toSearch.length > 0 },
    }
    const saved = title.parse(
      await call(
        connection,
        existing ? `series/${title.parse(existing).id}` : "series",
        title,
        existing ? "PUT" : "POST",
        payload,
      ),
    )
    if (existing) {
      const episodes = (
        await list(connection, `episode?seriesId=${saved.id}`)
      ).map((value) =>
        t.object({ id: t.number(), seasonNumber: t.number() }).parse(value),
      )
      const episodeIds = episodes
        .filter((value) => order.scope?.seasons.includes(value.seasonNumber))
        .map((value) => value.id)
      if (episodeIds.length) {
        await call(connection, "episode/monitor", t.array(object), "PUT", {
          episodeIds,
          monitored: true,
        })
      }
      for (const seasonNumber of toSearch) {
        await search(connection, `series:${externalId}:${seasonNumber}`, {
          name: "SeasonSearch",
          seriesId: saved.id,
          seasonNumber,
        })
      }
    }
    allSeries.forget(connection.id)
    titleRecords.forget(connection.id, `series/${saved.id}`)
    episodeLists.forget(connection.id, `episode?seriesId=${saved.id}`)
    return {
      id: saved.id,
      slug: saved.titleSlug ?? null,
      seasons: order.scope?.seasons ?? [],
    }
  },
  link: (connection, ref) => link(connection, ref, "series"),
  async progress(connection, sent) {
    const queued = await queueRecords(connection)
    return Promise.all(
      sent.map(async (item) => {
        const id = t.object({ id: t.number() }).parse(item.ref).id
        const current = await titleRecords(connection, `series/${id}`, () =>
          call(connection, `series/${id}`, title, "GET", undefined, true),
        )
        const forTitle = queued.filter((value) => value.seriesId === id)
        const requested = t
          .object({ seasons: t.array(t.number()).optional() })
          .parse(item.ref)
        const requestedSeasons = requested.seasons ?? []
        // The whole list is kept, and read for the seasons asked for now,
        // so a season added since is in it.
        const episodes = current
          ? (
              await episodeLists(
                connection,
                `episode?seriesId=${id}`,
                async () =>
                  (await list(connection, `episode?seriesId=${id}`)).map(
                    (value) => episode.parse(value),
                  ),
              )
            ).filter(
              (value) =>
                !value.hasFile && requestedSeasons.includes(value.seasonNumber),
            )
          : []
        const statsFor = (season: number | null) => {
          if (season !== null) {
            return (
              current?.seasons?.find((each) => each.seasonNumber === season)
                ?.statistics ?? null
            )
          }
          if (!requestedSeasons.length) return current?.statistics ?? null
          const matching = (current?.seasons ?? []).filter((each) =>
            requestedSeasons.includes(each.seasonNumber),
          )
          if (!matching.length) return null
          const nextAirings = matching
            .map((each) => isoDay(each.statistics?.nextAiring))
            .filter((day): day is string => day !== null)
            .sort()
          return {
            nextAiring: nextAirings[0] ?? null,
            episodeFileCount: matching.reduce(
              (sum, each) => sum + (each.statistics?.episodeFileCount ?? 0),
              0,
            ),
            episodeCount: matching.reduce(
              (sum, each) => sum + (each.statistics?.episodeCount ?? 0),
              0,
            ),
            totalEpisodeCount: matching.reduce(
              (sum, each) => sum + (each.statistics?.totalEpisodeCount ?? 0),
              0,
            ),
          }
        }
        const summarize = (season: number | null) => {
          const active = forTitle.filter(
            (value) =>
              season === null ||
              (value.episode?.seasonNumber ?? value.seasonNumber) === season,
          )
          const transfer = transferStats(active)
          const missing = episodes.filter(
            (value) => season === null || value.seasonNumber === season,
          )
          const release = current
            ? sonarrRelease({
                status: current.status,
                firstAired: current.firstAired,
                seriesNextAiring: current.nextAiring,
                seasonNumber: season,
                stats: statsFor(season),
                missingEpisodes: missing,
                activeDownloads: active.length,
              })
            : { waitingForRelease: false, releaseDate: null }
          return {
            requestId: item.requestId,
            season,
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
        }
        const seasons = [
          ...new Set([
            ...requestedSeasons,
            ...episodes.map((value) => value.seasonNumber),
          ]),
        ]
        return [summarize(null), ...seasons.map(summarize)]
      }),
    ).then((results) => results.flat())
  },
  async tracked(connection): Promise<TrackedTitle[]> {
    const [seriesList, queued] = await Promise.all([
      allSeries(connection, "series", async () =>
        (await list(connection, "series")).flatMap((entry) => {
          const parsed = title.safeParse(entry)
          return parsed.success ? [parsed.data] : []
        }),
      ),
      queueRecords(connection),
    ])
    const today = utcDay()
    return seriesList.map((series) => {
      const forTitle = queued.filter((value) => value.seriesId === series.id)
      const seasons: TrackedSeason[] = (series.seasons ?? []).map((season) => {
        const active = forTitle.filter(
          (value) =>
            (value.episode?.seasonNumber ?? value.seasonNumber) ===
            season.seasonNumber,
        )
        const transfer = transferStats(active)
        const episodeDownloads = new Map<number, number | null>()
        for (const item of active) {
          const ep = item.episode?.episodeNumber
          if (ep === undefined) continue
          const share = item.size
            ? Math.max(0, Math.min(1, 1 - item.sizeleft / item.size))
            : null
          episodeDownloads.set(ep, share)
        }
        const release = sonarrRelease({
          status: series.status,
          firstAired: series.firstAired,
          seriesNextAiring: series.nextAiring,
          seasonNumber: season.seasonNumber,
          stats: season.statistics,
          activeDownloads: active.length,
        })
        return {
          number: season.seasonNumber,
          monitored: season.monitored,
          episodeFileCount: season.statistics?.episodeFileCount ?? 0,
          episodeCount: season.statistics?.episodeCount ?? 0,
          totalEpisodeCount: season.statistics?.totalEpisodeCount ?? 0,
          nextAiring: isoDay(season.statistics?.nextAiring),
          waitingForRelease: release.waitingForRelease,
          releaseDate: release.releaseDate,
          downloading: transfer.downloading,
          progress: transfer.progress,
          etaSeconds: transfer.etaSeconds,
          downloadingEpisodes: [...episodeDownloads.entries()].map(
            ([ep, progress]) => ({ episode: ep, progress }),
          ),
        }
      })
      const transfer = transferStats(forTitle)
      const monitoredSeasons = seasons.filter(
        (season) => season.number > 0 && season.monitored,
      )
      const hasFile =
        (series.statistics?.episodeFileCount ?? 0) > 0 ||
        seasons.some((season) => season.episodeFileCount > 0)
      const waitingForRelease =
        !transfer.downloading &&
        !hasFile &&
        (monitoredSeasons.length > 0
          ? monitoredSeasons.every((season) => season.waitingForRelease)
          : series.status === "upcoming")
      const waitingDates = monitoredSeasons
        .flatMap((season) =>
          season.waitingForRelease && season.releaseDate
            ? [season.releaseDate]
            : [],
        )
        .sort()
      const showNextAirings = [
        isoDay(series.nextAiring),
        ...seasons.map((season) => season.nextAiring),
      ]
        .filter((day): day is string => day !== null && day >= today)
        .sort()
      const releaseDate = waitingForRelease
        ? (waitingDates[0] ?? showNextAirings[0] ?? isoDay(series.firstAired))
        : null
      const ids: [string, string][] = [["tvdb", String(series.tvdbId)]]
      if (series.tmdbId && series.tmdbId > 0)
        ids.push(["tmdb", String(series.tmdbId)])
      if (series.imdbId) ids.push(["imdb", series.imdbId])
      return {
        kind: "show",
        remoteId: series.id,
        remoteRef: {
          id: series.id,
          slug: series.titleSlug ?? null,
        },
        externalIds: Object.fromEntries(ids),
        rootFolderPath: series.rootFolderPath || series.path || null,
        monitored: series.monitored,
        hasFile,
        status: series.status ?? null,
        waitingForRelease,
        releaseDate,
        nextAiring: showNextAirings[0] ?? null,
        downloading: transfer.downloading,
        progress: transfer.progress,
        etaSeconds: transfer.etaSeconds,
        seasons,
      }
    })
  },
} satisfies FulfilmentSource
