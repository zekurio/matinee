import type { Availability, CatalogRef } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import {
  mediaItem,
  profile,
  request,
  requestFollower,
  requestSeason,
  title,
  user,
} from "@matinee/db"
import { and, eq, gt, inArray, min, ne, or, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { inLibraries, visibleItems, visibleTitles } from "../access/visible"
import { db, type Tx } from "../db"
import {
  allDestinations,
  defaultDestination,
  type ViewerDestinations,
} from "./destinations"
import { noFacts } from "./fulfilment/facts"
import {
  isoDay,
  isReleaseAhead,
  isWaitingForRelease,
} from "./fulfilment/release"
import { findTrackedForViewer, hasTracked } from "./fulfilment/tracked"
import type { TitleFacts } from "./fulfilment/types"
import { getProgress } from "./progress"
import { oneByAccount, requestAction, requestLimit, undoable } from "./rules"

/**
 * When the account asked for each request it follows that isn't declined,
 * in the last `days`: once a request, however many of its profiles follow
 * it, so a second profile asking for the same title costs nothing more.
 */
export async function accountAsks(
  accountId: string,
  days: number,
  executor: Tx | typeof db = db,
): Promise<Date[]> {
  const since = new Date(Date.now() - days * 86400000)
  const rows = await executor
    .select({ at: min(requestFollower.createdAt) })
    .from(requestFollower)
    .innerJoin(request, eq(request.id, requestFollower.requestId))
    .where(
      and(
        eq(requestFollower.userId, accountId),
        ne(request.status, "declined"),
      ),
    )
    .groupBy(requestFollower.requestId)
    .having(gt(min(requestFollower.createdAt), since))
  return rows.flatMap((row) => (row.at ? [row.at] : []))
}

type TrackedScope = {
  monitored: boolean
  waitingForRelease: boolean
  releaseDate: string | null
  downloading: boolean
  progress: number | null
  etaSeconds: number | null
}

export const ExternalIds = t.record(t.string(), t.string())
export type AvailabilityInput = {
  /** Request cards describe this exact row and only the seasons it covers. */
  requestId?: string
  ref: CatalogRef
  libraryId?: string
  externalIds?: t.infer<typeof ExternalIds>
  seasons?: { number: number; episodesAired: number; airDate: string | null }[]
  releaseDate?: string | null
  /** What details already read say for anime fields and override rules. */
  facts?: TitleFacts
}

/** All holdings and requests are batched, including external-id containment matches. */
export async function availability(
  viewer: Viewer,
  inputs: AvailabilityInput[],
  dests?: ViewerDestinations,
) {
  if (!inputs.length) return []
  const {
    routing,
    movie: movies,
    show: shows,
  } = dests ?? (await allDestinations(viewer))
  const identities = inputs.map((input) =>
    and(
      eq(title.kind, input.ref.kind),
      or(
        and(
          eq(title.provider, input.ref.provider),
          eq(title.providerId, input.ref.providerId),
        ),
        ...Object.entries(
          ExternalIds.parse({
            ...input.externalIds,
            [input.ref.provider]: input.ref.providerId,
          }),
        ).map(
          ([site, id]) =>
            sql`${title.externalIds} @> ${JSON.stringify({ [site]: id })}::jsonb`,
        ),
      ),
    ),
  )
  // Holdings only count when playable and visible. A hidden copy must not change a card.
  const holdings = await db
    .select({
      titleId: title.id,
      kind: title.kind,
      provider: title.provider,
      providerId: title.providerId,
      externalIds: title.externalIds,
      season: mediaItem.seasonNumber,
      episode: mediaItem.episodeNumber,
    })
    .from(title)
    .innerJoin(mediaItem, eq(mediaItem.titleId, title.id))
    .where(
      and(
        visibleTitles(viewer),
        visibleItems(viewer),
        eq(mediaItem.role, "main"),
        or(...identities),
      ),
    )
  const requests = await db
    .select()
    .from(request)
    .where(
      and(
        inLibraries(viewer, request.libraryId),
        or(
          ...inputs.map((input) =>
            and(
              eq(request.kind, input.ref.kind),
              or(
                and(
                  eq(request.provider, input.ref.provider),
                  eq(request.providerId, input.ref.providerId),
                ),
                ...Object.entries(
                  ExternalIds.parse({
                    ...input.externalIds,
                    [input.ref.provider]: input.ref.providerId,
                  }),
                ).map(
                  ([site, id]) =>
                    sql`${request.externalIds} @> ${JSON.stringify({ [site]: id })}::jsonb`,
                ),
              ),
            ),
          ),
        ),
      ),
    )
  const ids = requests.map((row) => row.id)
  const followers = ids.length
    ? await db
        .select({
          requestId: requestFollower.requestId,
          userId: requestFollower.userId,
          profileId: requestFollower.profileId,
          createdAt: requestFollower.createdAt,
          name: profile.name,
          username: user.username,
        })
        .from(requestFollower)
        .innerJoin(user, eq(user.id, requestFollower.userId))
        .innerJoin(
          profile,
          and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
        )
        .where(inArray(requestFollower.requestId, ids))
    : []
  const scopes = ids.length
    ? await db
        .select()
        .from(requestSeason)
        .where(inArray(requestSeason.requestId, ids))
    : []
  // Only the rolling window affects quota. Do not load a viewer's full history.
  const usage = viewer.access.requestLimit
    ? await accountAsks(viewer.id, viewer.access.requestLimit.days)
    : []
  const limit = requestLimit(viewer.access.requestLimit, usage)
  const trackedActive = hasTracked()
  return inputs.map((input) => {
    const externalIds = ExternalIds.parse({
      ...input.externalIds,
      [input.ref.provider]: input.ref.providerId,
    })
    const owned = holdings.filter(
      (row) =>
        row.kind === input.ref.kind &&
        ((row.provider === input.ref.provider &&
          row.providerId === input.ref.providerId) ||
          Object.entries(ExternalIds.parse(row.externalIds)).some(
            ([site, id]) => externalIds[site] === id,
          )),
    )
    const matching = requests.filter(
      (row) =>
        row.kind === input.ref.kind &&
        ((row.provider === input.ref.provider &&
          row.providerId === input.ref.providerId) ||
          Object.entries(ExternalIds.parse(row.externalIds)).some(
            ([site, id]) => externalIds[site] === id,
          )),
    )
    const tracked = trackedActive
      ? (findTrackedForViewer(viewer, routing, {
          kind: input.ref.kind,
          externalIds,
          libraryId: input.libraryId ?? null,
        })?.tracked ?? null)
      : null
    const titleTracked: TrackedScope | null =
      tracked &&
      tracked.monitored &&
      (tracked.kind === "movie" ||
        tracked.seasons.length === 0 ||
        tracked.seasons.some((season) => season.number > 0 && season.monitored))
        ? {
            monitored: true,
            waitingForRelease: tracked.waitingForRelease,
            releaseDate: tracked.releaseDate,
            downloading: tracked.downloading,
            progress: tracked.progress,
            etaSeconds: tracked.etaSeconds,
          }
        : null
    const candidates = input.ref.kind === "movie" ? movies : shows
    const selected = input.libraryId
      ? candidates.find((library) => library.id === input.libraryId)
      : defaultDestination(routing, candidates, {
          facts: input.facts ?? noFacts(input.ref.kind),
          user: viewer.id,
          requestedIn: matching.map((row) => row.libraryId),
        })?.library
    // A title can have a request in more than one library, as when one
    // went to the anime library and a later one to the library the show
    // is in. The one in the library it's shown for speaks for it, else the
    // latest.
    const home = input.libraryId ?? selected?.id
    const pick = (rows: typeof matching) =>
      rows.find((row) => row.libraryId === home) ??
      rows.toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]
    const contextOf = (row: (typeof matching)[number] | undefined) => ({
      row,
      people: followers.filter((f) => f.requestId === row?.id),
      destination: !!selected,
      limit,
    })
    const row = input.requestId
      ? matching.find((entry) => entry.id === input.requestId)
      : pick(matching)
    const context = contextOf(row)
    const unarrivedSeasons = row
      ? scopes.filter((scope) => scope.requestId === row.id && !scope.arrivedAt)
      : []
    const titleDbWait = row
      ? row.kind === "movie"
        ? isWaitingForRelease(row)
        : unarrivedSeasons.length > 0 &&
          unarrivedSeasons.every((scope) => isWaitingForRelease(scope))
      : false
    const titleDbReleaseDate = row
      ? row.kind === "movie"
        ? row.releaseDate
        : (unarrivedSeasons
            .flatMap((scope) => (scope.releaseDate ? [scope.releaseDate] : []))
            .sort()[0] ?? null)
      : null
    return {
      ref: input.ref,
      libraryId: selected?.id ?? null,
      availability: availabilityForScope(
        viewer,
        context,
        owned[0]?.titleId ?? null,
        true,
        input.releaseDate ?? null,
        false,
        null,
        {
          dbWait: titleDbWait,
          dbReleaseDate: titleDbReleaseDate,
          trackedScope: titleTracked,
        },
      ),
      seasons: (input.seasons ?? []).flatMap((season) => {
        const files = owned.filter((file) => file.season === season.number)
        // The request that covers the season, whichever library it's in.
        const covering = pick(
          matching.filter((row) =>
            scopes.some(
              (scope) =>
                scope.requestId === row.id && scope.number === season.number,
            ),
          ),
        )
        if (input.requestId && covering?.id !== input.requestId) return []
        const seasonRow = covering
          ? scopes.find(
              (scope) =>
                scope.requestId === covering.id &&
                scope.number === season.number,
            )
          : undefined
        const trackedSeason = tracked?.seasons.find(
          (entry) => entry.number === season.number,
        )
        const seasonTracked: TrackedScope | null =
          tracked?.monitored && trackedSeason?.monitored
            ? {
                monitored: true,
                waitingForRelease: trackedSeason.waitingForRelease,
                releaseDate: trackedSeason.releaseDate,
                downloading: trackedSeason.downloading,
                progress: trackedSeason.progress,
                etaSeconds: trackedSeason.etaSeconds,
              }
            : null
        const episodesHere = new Set(
          files
            .map((file) => file.episode)
            .filter((ep): ep is number => ep !== null),
        ).size
        return {
          ...availabilityForScope(
            viewer,
            covering ? contextOf(covering) : context,
            files[0]?.titleId ?? null,
            !!covering,
            season.airDate,
            episodesHere < season.episodesAired,
            season.number,
            {
              dbWait: seasonRow ? isWaitingForRelease(seasonRow) : false,
              dbReleaseDate: seasonRow?.releaseDate ?? null,
              trackedScope: seasonTracked,
            },
          ),
          number: season.number,
          episodesHere,
          episodesAired: season.episodesAired,
        }
      }),
    }
  })
}

// Playable holdings win over request history. A declined title is
// unavailable to everyone, the whole of it, until an admin lifts the
// decline; only the people who asked hear why.
function availabilityState(
  here: string | null,
  status: "asked" | "approved" | "declined" | null,
  declined: boolean,
  externallyTracked: boolean,
  waitingForRelease: boolean,
): Availability["state"] {
  if (here) return "here"
  if (declined) return "unavailable"
  if (status === "asked") return "asked"
  if (status === "approved" || externallyTracked) {
    return waitingForRelease ? "release" : "coming"
  }
  return "none"
}

/** One policy evaluation serves title cards and season cards, including partial holdings. */
function availabilityForScope(
  viewer: Viewer,
  context: {
    row: typeof request.$inferSelect | undefined
    people: (typeof requestFollower.$inferSelect & {
      name: string | null
      username: string
    })[]
    destination: boolean
    limit: Availability["limit"]
  },
  here: string | null,
  covered: boolean,
  releaseDate: string | null,
  /**
   * Some of a season's aired episodes are here and some aren't. It still
   * plays, and the state and the action are about the rest of it.
   */
  incomplete = false,
  /** The season to read progress for. Null for the title as a whole. */
  season: number | null = null,
  extra: {
    dbWait: boolean
    dbReleaseDate: string | null
    trackedScope: TrackedScope | null
  } = { dbWait: false, dbReleaseDate: null, trackedScope: null },
): Availability {
  const { row, people, destination, limit } = context
  const self = people.find((person) => person.profileId === viewer.profile.id)
  // Another of the account's profiles may have asked: the account asks once.
  const askers = oneByAccount(people)
  const accountAsked = askers.some((person) => person.userId === viewer.id)
  const progress = row ? getProgress(row.id, season) : undefined
  const status = covered ? (row?.status ?? null) : null
  const declined = row?.status === "declined"
  const externallyTracked =
    !declined &&
    (!here || incomplete) &&
    status === null &&
    Boolean(extra.trackedScope?.monitored)
  const action = externallyTracked
    ? { action: null, disabledReason: null }
    : requestAction(viewer, {
        destination: destination,
        existingTitle:
          accountAsked &&
          (row?.status === "asked" || row?.status === "approved"),
        approvedTitle: row?.status === "approved",
        declined,
        limit,
        status,
        asked: !!self,
        undoable: !!row && undoable(row, askers.length),
        // An incomplete season still plays, but can ask for its missing episodes.
        here: !!here && !incomplete,
      })
  // Who else asked is part of a request's story, so only someone it is
  // told to hears it: nobody hears who asked for a declined title unless
  // they asked for it too.
  const others =
    row && (row.status !== "declined" || self)
      ? askers.filter((f) => f.userId !== viewer.id)
      : []
  const effectiveReleaseDate =
    isoDay(progress?.releaseDate) ??
    extra.dbReleaseDate ??
    extra.trackedScope?.releaseDate ??
    isoDay(releaseDate)
  const waitingForRelease =
    progress !== undefined
      ? progress.waitingForRelease
      : status === "approved"
        ? extra.dbWait || isReleaseAhead(effectiveReleaseDate)
        : externallyTracked
          ? Boolean(
              extra.trackedScope?.waitingForRelease ||
              (!extra.trackedScope?.downloading &&
                isReleaseAhead(effectiveReleaseDate)),
            )
          : false
  const state = availabilityState(
    incomplete ? null : here,
    status,
    declined,
    externallyTracked,
    waitingForRelease,
  )
  return {
    state,
    ...action,
    progress:
      state === "coming"
        ? (progress?.progress ??
          (extra.trackedScope?.downloading
            ? extra.trackedScope.progress
            : null))
        : null,
    etaSeconds:
      state === "coming"
        ? (progress?.etaSeconds ??
          (extra.trackedScope?.downloading
            ? extra.trackedScope.etaSeconds
            : null))
        : null,
    stillLooking: state === "coming" && (progress?.stillLooking ?? false),
    releaseDate: effectiveReleaseDate,
    // The reason is an answer to the people who requested it, and only
    // they hear it: it could point at a library someone can't see.
    reason:
      state === "unavailable" && row && self
        ? {
            kind: row.declineReason === "notFound" ? "notFound" : "declined",
            note: row.declineNote,
          }
        : null,
    askedBySelf: !!self,
    requestId: row?.id ?? null,
    others: {
      count: others.length,
      names: others.slice(0, 3).map((f) => f.name ?? f.username),
    },
    limit,
    libraryTitleId: here,
  }
}
