import type { CatalogRef, ShowScope, TitleKind } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import {
  library,
  request,
  requestFollower,
  requestSeason,
  user,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm"

import { can, type Viewer } from "../access/viewer"
import { inLibraries } from "../access/visible"
import { details, routedDetails } from "../catalog"
import { detailProvider } from "../catalog/cache"
import { db, type Tx } from "../db"
import { events } from "../realtime/events"
import { accountAsks, ExternalIds } from "./availability"
import { destinations, followerAccess, seenByAll } from "./destinations"
import { titleFacts } from "./facts"
import { loadRouting, type Plan, type Routing } from "./fulfilment/connections"
import { isoDay } from "./fulfilment/release"
import { clearProgress } from "./progress"
import {
  arrivedAt,
  heldInPlace,
  itemById,
  mine,
  queue,
  type RequestRow,
  unavailable,
  visibleRequest,
} from "./queries"
import { requestAction, requestLimit, undoable } from "./rules"
import {
  notifyRequestApproved,
  notifyRequestCreated,
  notifyRequestDeclined,
} from "./webhooks"

export { mine, queue }

type Scope = t.infer<typeof ShowScope>

/** Lock the account in Postgres so two titles cannot both spend the last slot. */
async function quota(tx: Tx, viewer: Viewer) {
  await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, viewer.id))
    .for("update")
  const limit = viewer.access.requestLimit
  if (!limit) return null
  return requestLimit(limit, await accountAsks(viewer.id, limit.days, tx))
}

async function mergeScope(
  tx: Tx,
  row: RequestRow,
  scope: Scope | null,
  seasonsMeta?: readonly {
    number: number
    airDate: string | null
    availability: { episodesAired: number }
  }[],
) {
  if (!scope) return false
  const existing = await tx
    .select()
    .from(requestSeason)
    .where(eq(requestSeason.requestId, row.id))
  const numbers = [...new Set(scope.seasons)].filter(
    (number) => !existing.some((s) => s.number === number),
  )
  if (numbers.length)
    await tx.insert(requestSeason).values(
      numbers.map((number) => {
        const meta = seasonsMeta?.find((season) => season.number === number)
        const airDay = isoDay(meta?.airDate)
        const waitingForRelease = Boolean(
          meta && meta.availability.episodesAired === 0 && !airDay,
        )
        return {
          requestId: row.id,
          number,
          releaseDate: airDay,
          waitingForRelease,
        }
      }),
    )
  return numbers.length > 0
}

export async function ask(
  viewer: Viewer,
  input: { ref: CatalogRef; libraryId?: string; scope?: Scope },
) {
  const { detail, plan } = await routedDetails(viewer, input)
  const destination = detail.destinations.find((row) => row.selected)
  if (!destination) unavailable()
  if (detail.ref.kind === "movie" && detail.availability.state === "here")
    throw new ORPCError("CONFLICT", {
      message: "This film is already here, so there's nothing to request.",
    })
  // Provider payload, never client input, supplies external ids and artwork.
  const targetLibrary = (await destinations(viewer, input.ref.kind)).find(
    (row) => row.id === destination.id,
  )
  const metadata = await detailProvider(
    detail.ref,
    targetLibrary?.metadataLanguage ?? "en-US",
  )
  const scope =
    detail.ref.kind === "show" ? (input.scope ?? detail.defaultScope) : null
  if (
    scope?.seasons.some(
      (number) => !detail.seasons.some((season) => season.number === number),
    )
  ) {
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose seasons listed for this show.",
    })
  }
  const result = await db.transaction(async (tx) => {
    const limit = await quota(tx, viewer)
    // The identity index arbitrates simultaneous first asks, including different users.
    const [inserted] = await tx
      .insert(request)
      .values({
        libraryId: destination.id,
        ...detail.ref,
        name: detail.name,
        year: detail.year,
        posterId: detail.poster?.id,
        externalIds: metadata.value.externalIds,
        releaseDate:
          detail.ref.kind === "movie" ? isoDay(detail.releaseDate) : null,
        waitingForRelease:
          detail.ref.kind === "movie" &&
          !isoDay(detail.releaseDate) &&
          detail.status === "unreleased",
        connectionId: plan?.connection.id ?? null,
        options: plan?.options ?? null,
      })
      .onConflictDoNothing()
      .returning()
    const [row] = await tx
      .select()
      .from(request)
      .where(
        and(
          eq(request.libraryId, destination.id),
          eq(request.kind, detail.ref.kind),
          eq(request.provider, detail.ref.provider),
          eq(request.providerId, detail.ref.providerId),
        ),
      )
      .for("update")
    if (!row) unavailable()
    const own = await tx
      .select()
      .from(requestFollower)
      .where(
        and(
          eq(requestFollower.requestId, row.id),
          eq(requestFollower.userId, viewer.id),
        ),
      )
    const self = own.find((entry) => entry.profileId === viewer.profile.id)
    const action = requestAction(viewer, {
      destination: true,
      declined: row.status === "declined",
      limit,
      status: null,
      asked: !!self,
      here: false,
      existingTitle: own.length > 0,
      approvedTitle: row.status === "approved",
    })
    if (action.disabledReason === "declined")
      throw new ORPCError("FORBIDDEN", {
        message:
          "This title was declined, so it can't be requested until an admin allows it again.",
      })
    if (action.disabledReason)
      throw new ORPCError("FORBIDDEN", {
        message: "You can't request this title right now.",
      })
    const changed = await mergeScope(tx, row, scope, detail.seasons)
    const approved =
      can(viewer, "request.autoApprove") || row.status === "approved"
    const status = approved ? "approved" : "asked"
    const replanned = !row.connectionId && plan
    const queued =
      approved && (inserted || changed || row.status !== "approved")
    await tx
      .update(request)
      .set({
        status,
        ...(replanned && {
          connectionId: plan.connection.id,
          options: plan.options,
          ...(queued && { remoteRef: null }),
        }),
        fulfilmentState: queued ? "queued" : row.fulfilmentState,
        approvedAt: approved ? (row.approvedAt ?? new Date()) : null,
      })
      .where(eq(request.id, row.id))
    if (!self)
      await tx.insert(requestFollower).values({
        requestId: row.id,
        userId: viewer.id,
        profileId: viewer.profile.id,
      })
    return {
      id: row.id,
      created: Boolean(inserted),
      newlyApproved:
        approved && (Boolean(inserted) || row.status !== "approved"),
    }
  })
  events.publish("requests", undefined)
  const subject = {
    id: result.id,
    name: detail.name,
    year: detail.year,
    kind: detail.ref.kind,
  }
  if (result.created) {
    notifyRequestCreated(subject, viewer.username, destination.name)
  }
  if (result.newlyApproved) {
    notifyRequestApproved(subject, viewer.username, {
      libraryName: destination.name,
      autoApproved: true,
    })
  }
  return itemById(viewer, result.id)
}

export async function addSeasons(
  viewer: Viewer,
  input: { id: string; scope: Scope },
) {
  const row = await visibleRequest(viewer, input.id)
  if (row.kind !== "show") unavailable()
  return ask(viewer, {
    ref: { kind: row.kind, provider: row.provider, providerId: row.providerId },
    libraryId: row.libraryId,
    scope: input.scope,
  })
}

/**
 * Takes the viewer's ask back, and the request with it once nobody asks.
 * Whoever may approve or decline removes it outright.
 */
export async function cancel(viewer: Viewer, id: string) {
  await db.transaction(async (tx) => {
    const row = await visibleRequest(viewer, id, tx)
    const identity = and(
      eq(requestFollower.requestId, id),
      eq(requestFollower.profileId, viewer.profile.id),
    )
    const [self] = await tx.select().from(requestFollower).where(identity)
    if (
      can(viewer, "adminRequest.approve") ||
      can(viewer, "adminRequest.decline")
    ) {
      await tx.delete(request).where(eq(request.id, id))
      return
    }
    if (!self) unavailable()
    if (row.status !== "asked") {
      // Accounts, not profiles: two profiles of one account are one asker.
      const askers = await tx
        .selectDistinct({ id: requestFollower.userId })
        .from(requestFollower)
        .where(eq(requestFollower.requestId, id))
      if (!undoable(row, askers.length)) unavailable()
    }
    await tx.delete(requestFollower).where(identity)
    const [remaining] = await tx
      .select()
      .from(requestFollower)
      .where(eq(requestFollower.requestId, id))
      .limit(1)
    if (!remaining) await tx.delete(request).where(eq(request.id, id))
  })
  events.publish("requests", undefined)
}

/**
 * What a request is now: its facts from its details, read through the
 * provider cache, and who asked for it first, whose request it counts as
 * for override rules on users.
 */
async function requestFacts(row: RequestRow) {
  // ACCESS: the library of a request the caller has already loaded.
  const [own] = await db
    .select({ language: library.metadataLanguage })
    .from(library)
    .where(eq(library.id, row.libraryId))
  const ref = {
    kind: row.kind,
    provider: row.provider,
    providerId: row.providerId,
  }
  const detail = await detailProvider(ref, own?.language ?? "en-US")
    .then((result) => result.value)
    .catch(() => null)
  const facts = await titleFacts(row.kind, [
    detail,
    { externalIds: ExternalIds.parse(row.externalIds) },
  ])
  const [first] = await db
    .select({ userId: requestFollower.userId })
    .from(requestFollower)
    .where(eq(requestFollower.requestId, row.id))
    .orderBy(asc(requestFollower.createdAt))
    .limit(1)
  return { facts, user: first?.userId ?? null }
}

async function planInto(row: RequestRow, libraryId: string, routing?: Routing) {
  const { facts, user: firstUser } = await requestFacts(row)
  return (routing ?? (await loadRouting())).into(libraryId, facts, firstUser)
}

function notWaiting(): never {
  throw new ORPCError("CONFLICT", {
    message: "Only a waiting request can move to another library.",
  })
}

function alreadyThere(libraryName: string): never {
  throw new ORPCError("CONFLICT", {
    message: `${libraryName} already has a request for this title. Leave this one where it is, or decline it.`,
  })
}

/** A unique index refused a write, as when the target already has the title. */
function duplicate(cause: unknown) {
  const error = t
    .object({
      code: t.string().optional(),
      cause: t.object({ code: t.string() }).optional(),
    })
    .safeParse(cause)
  return (
    error.success &&
    (error.data.code === "23505" || error.data.cause?.code === "23505")
  )
}

/**
 * Where a waiting request would move to: the title's identity in that
 * library, the provider and id there, resolved as its page resolves a
 * reference to another provider, and the connection and options that
 * send it there, worked out again for the title and its first asker.
 */
async function moveTarget(viewer: Viewer, id: string, libraryId: string) {
  const row = await visibleRequest(viewer, id)
  if (row.libraryId === libraryId) return null
  if (row.status !== "asked") notWaiting()
  if ((await heldInPlace(viewer, [row])).size) {
    const [own] = await db
      .select({ name: library.name })
      .from(library)
      // ACCESS: the library of a request in the queue the caller may run.
      .where(eq(library.id, row.libraryId))
    throw new ORPCError("CONFLICT", {
      message: `${own?.name ?? ""} already has this show, so its new seasons go there too.`,
    })
  }
  const target = seenByAll(
    await destinations(viewer, row.kind),
    (await followerAccess([row.id])).get(row.id),
  ).find((entry) => entry.id === libraryId)
  if (!target)
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose a library this title can go to.",
    })
  const ref = {
    kind: row.kind,
    provider: row.provider,
    providerId: row.providerId,
  }
  const detail =
    target.metadataProvider === row.provider
      ? null
      : await details(viewer, { ref, libraryId: target.id })
  const moved = detail?.ref ?? ref
  const metadata = detail
    ? (await detailProvider(moved, target.metadataLanguage)).value.externalIds
    : {}
  const plan = await planInto(row, target.id)
  return {
    from: row,
    library: target,
    plan,
    provider: moved.provider,
    providerId: moved.providerId,
    externalIds: { ...ExternalIds.parse(row.externalIds), ...metadata },
  }
}

/**
 * Approves waiting requests, or retries one. Approving one with
 * `libraryId` moves it there first, in the same transaction: the title's
 * identity in that library, with its askers, seasons and dates as they
 * were.
 */
export async function moderate(
  viewer: Viewer,
  ids: string[],
  operation: "approve" | "retry",
  libraryId?: string,
) {
  const [only] = ids
  const move =
    operation === "approve" && libraryId && only && ids.length === 1
      ? await moveTarget(viewer, only, libraryId)
      : null
  const replans = new Map<string, Plan>()
  const orphans = await db
    .select()
    .from(request)
    .where(
      and(
        inArray(request.id, ids),
        inLibraries(viewer, request.libraryId),
        isNull(request.connectionId),
      ),
    )
  if (orphans.length) {
    const routing = await loadRouting()
    for (const row of orphans) {
      if (move && row.id === only) continue
      const plan = await planInto(row, row.libraryId, routing)
      if (plan) replans.set(row.id, plan)
    }
  }
  const approvedRows: {
    id: string
    name: string
    year: number | null
    kind: TitleKind
  }[] = []
  await db.transaction(async (tx) => {
    // Stable lock order prevents overlapping approve-all batches deadlocking.
    for (const id of [...new Set(ids)].sort()) {
      const row = await visibleRequest(viewer, id, tx)
      if (move) {
        if (row.status !== "asked") notWaiting()
        if (
          row.libraryId !== move.from.libraryId ||
          row.providerId !== move.from.providerId
        )
          throw new ORPCError("CONFLICT", {
            message: "This request changed. Reload the list and try again.",
          })
        const movedIds = ExternalIds.parse(move.externalIds)
        const [taken] = await tx
          .select({ id: request.id })
          .from(request)
          .where(
            and(
              eq(request.libraryId, move.library.id),
              eq(request.kind, row.kind),
              ne(request.id, row.id),
              or(
                and(
                  eq(request.provider, move.provider),
                  eq(request.providerId, move.providerId),
                ),
                ...Object.entries(movedIds).map(
                  ([site, value]) =>
                    sql`${request.externalIds} @> ${JSON.stringify({ [site]: value })}::jsonb`,
                ),
              ),
            ),
          )
          .limit(1)
        if (taken) alreadyThere(move.library.name)
        await tx
          .update(request)
          .set({
            libraryId: move.library.id,
            provider: move.provider,
            providerId: move.providerId,
            externalIds: movedIds,
            connectionId: move.plan?.connection.id ?? null,
            options: move.plan?.options ?? null,
          })
          .where(eq(request.id, id))
          .catch((cause: unknown) => {
            if (duplicate(cause)) alreadyThere(move.library.name)
            throw cause
          })
      }
      if (operation === "approve" && row.status !== "asked") {
        if (ids.length === 1 && row.status === "declined")
          throw new ORPCError("CONFLICT", {
            message: "This request changed. Reload the list and try again.",
          })
        continue
      }
      if (
        operation === "retry" &&
        (row.status !== "approved" || row.fulfilmentState !== "failed")
      )
        throw new ORPCError("CONFLICT", {
          message: "This request isn't failing any more. Reload the list.",
        })
      const replan = replans.get(id)
      await tx
        .update(request)
        .set({
          status: "approved",
          fulfilmentState: "queued",
          fulfilmentError: null,
          ...(replan && {
            connectionId: replan.connection.id,
            options: replan.options,
            remoteRef: null,
          }),
          approvedAt: row.approvedAt ?? new Date(),
        })
        .where(eq(request.id, id))
      if (operation === "approve") {
        approvedRows.push({
          id: row.id,
          name: row.name,
          year: row.year,
          kind: row.kind,
        })
      }
    }
  })
  events.publish("requests", undefined)
  for (const approved of approvedRows) {
    notifyRequestApproved(approved, viewer.username)
  }
}

export async function decline(
  viewer: Viewer,
  id: string,
  answer: { operation: "decline" | "giveUp"; note: string | null },
) {
  const declined = await db.transaction(async (tx) => {
    const row = await visibleRequest(viewer, id, tx)
    if (answer.operation === "decline" && row.status !== "asked")
      throw new ORPCError("CONFLICT", {
        message:
          "Only a waiting request can be declined. Give up on an accepted one instead.",
      })
    if (
      answer.operation === "giveUp" &&
      (row.status !== "approved" ||
        arrivedAt(
          row,
          await tx
            .select({ arrivedAt: requestSeason.arrivedAt })
            .from(requestSeason)
            .where(eq(requestSeason.requestId, row.id)),
        ) !== null)
    )
      throw new ORPCError("CONFLICT", {
        message:
          "Only an accepted request that hasn't arrived can be given up.",
      })
    await tx
      .update(request)
      .set({
        status: "declined",
        declineReason: answer.operation === "giveUp" ? "notFound" : null,
        declineNote: answer.note || null,
        declinedBy: viewer.id,
        declinedAt: new Date(),
        fulfilmentState: null,
        fulfilmentError: null,
      })
      .where(eq(request.id, id))
    return {
      id: row.id,
      name: row.name,
      year: row.year,
      kind: row.kind,
    }
  })
  clearProgress(id)
  events.publish("requests", undefined)
  notifyRequestDeclined(declined, viewer.username, answer.note)
}

export async function reopen(
  viewer: Viewer,
  id: string,
  operation: "allowAgain" | "addAfterAll",
) {
  const approved = await db.transaction(async (tx) => {
    const row = await visibleRequest(viewer, id, tx)
    if (row.status !== "declined")
      throw new ORPCError("CONFLICT", {
        message: "This request isn't declined any more. Reload the list.",
      })
    if (operation === "allowAgain") {
      await tx.delete(request).where(eq(request.id, id))
      return null
    }
    await tx
      .update(request)
      .set({
        status: "approved",
        fulfilmentState: "queued",
        fulfilmentError: null,
        approvedAt: new Date(),
        declineReason: null,
        declineNote: null,
        declinedBy: null,
        declinedAt: null,
      })
      .where(eq(request.id, id))
    return {
      id: row.id,
      name: row.name,
      year: row.year,
      kind: row.kind,
    }
  })
  events.publish("requests", undefined)
  if (approved) {
    notifyRequestApproved(approved, viewer.username)
  }
}
