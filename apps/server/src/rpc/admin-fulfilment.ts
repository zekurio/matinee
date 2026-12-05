import type {
  CatalogRef,
  FulfilmentConnectionInput,
  FulfilmentRuleInput,
  FulfilmentValues,
} from "@matinee/contracts"
import { SchemaError, t } from "@matinee/contracts/schema"
import {
  fulfilmentConnection,
  fulfilmentConnectionFolder,
  fulfilmentRule,
  fulfilmentRuleUser,
  profile,
  user,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm"

import { type Seer, seesLibrary } from "../access/visible"
import { languagesIn, withCodes } from "../catalog/browse"
import { genreProvider, keywordProvider } from "../catalog/cache"
import { db, type Tx } from "../db"
import { loadMetadataSettings } from "../metadata/settings"
import { sources as metadata } from "../metadata/sources"
import { events } from "../realtime/events"
import {
  bare,
  boundKey,
  checkLandings,
  connectionById,
  environmentKey,
  getSource,
  landing,
  loadRouting,
  redactConnection,
  requireEditable,
  requireReplaceableDefault,
  resolveConnection,
} from "../requests/fulfilment/connections"
import { sourceList } from "../requests/fulfilment/sources"
import { clearTracked } from "../requests/fulfilment/tracked"
import type { FulfilmentSource } from "../requests/fulfilment/types"
import { progressPolls } from "../requests/poll"
import { authed } from "./base"
import { providerFailure } from "./titles"

type Transaction = Tx
type RuleRow = typeof fulfilmentRule.$inferSelect
type ConnectionRow = typeof fulfilmentConnection.$inferSelect

function connectionFailure(cause: unknown): never {
  const error = t
    .object({
      cause: t.object({ code: t.string() }).optional(),
      code: t.string().optional(),
    })
    .safeParse(cause)
  const code = error.success
    ? (error.data.code ?? error.data.cause?.code)
    : null
  if (code === "23505")
    throw new ORPCError("CONFLICT", {
      message: "A connection already uses this slug. Choose another slug.",
    })
  // A pick of a library that went between the form loading and the save.
  if (code === "23503")
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose a library that exists.",
    })
  throw cause
}

/**
 * Values a source parses, or an error an admin can act on: the source's
 * own message when it has one, like "Use an HTTP or HTTPS URL.", else
 * `message`.
 */
function parse(run: () => FulfilmentValues, message: string): FulfilmentValues {
  try {
    return run()
  } catch (cause) {
    const own = cause instanceof SchemaError ? cause.issues[0]?.message : null
    throw new ORPCError("BAD_REQUEST", {
      message: own?.startsWith("Use ") ? own : message,
    })
  }
}

/** The kinds a connection is the default for, of those its source takes. */
function defaults(source: FulfilmentSource, kinds: CatalogRef["kind"][]) {
  return {
    defaultMovies: kinds.includes("movie") && source.kinds.includes("movie"),
    defaultShows: kinds.includes("show") && source.kinds.includes("show"),
  }
}

/**
 * Turns each folder of `picks` into `bare`, the form the connection keeps
 * and looks up, giving the last pick for a folder.
 */
function barePicks(picks: Record<string, string>) {
  const wanted = new Map<string, string>()
  for (const [folder, libraryId] of Object.entries(picks))
    wanted.set(bare(folder), libraryId)
  return wanted
}

/** Picks the library each folder of `picks` lands in, replacing a pick there. */
async function placePicks(
  tx: Transaction,
  connectionId: string,
  picks: { folder: string; libraryId: string }[],
) {
  if (!picks.length) return
  await tx
    .insert(fulfilmentConnectionFolder)
    .values(picks.map((pick) => ({ connectionId, ...pick })))
    .onConflictDoUpdate({
      target: [
        fulfilmentConnectionFolder.connectionId,
        fulfilmentConnectionFolder.folder,
      ],
      set: { libraryId: sql`excluded.library_id` },
    })
}

/** Drops a connection's picks of these folders. */
async function dropPicks(
  tx: Transaction,
  connectionId: string,
  folders: string[],
) {
  if (!folders.length) return
  await tx
    .delete(fulfilmentConnectionFolder)
    .where(
      and(
        eq(fulfilmentConnectionFolder.connectionId, connectionId),
        inArray(fulfilmentConnectionFolder.folder, folders),
      ),
    )
}

/**
 * Keeps a connection's folder picks in step with the form's. A pick of a
 * library the viewer can't see was never shown to it, so it stays as it
 * was rather than being dropped.
 */
async function savePicks(
  tx: Transaction,
  connectionId: string,
  picks: Record<string, string>,
  viewer: Seer,
) {
  const wanted = barePicks(picks)
  const existing = await tx
    .select()
    .from(fulfilmentConnectionFolder)
    .where(eq(fulfilmentConnectionFolder.connectionId, connectionId))
  await dropPicks(
    tx,
    connectionId,
    existing
      .filter(
        (row) => seesLibrary(viewer, row.libraryId) && !wanted.has(row.folder),
      )
      .map((row) => row.folder),
  )
  await placePicks(
    tx,
    connectionId,
    [...wanted].map(([folder, libraryId]) => ({ folder, libraryId })),
  )
}

/**
 * Saves a connection, checks that every folder it sends to lands in a
 * library the viewer sees, and makes it the only default for the kinds
 * it's the default for. All in one transaction, so a refused save
 * changes nothing. A connection that sends to a library the viewer can't
 * see is refused before and after the change, and so is taking the
 * default from one.
 *
 * An update that keeps its key, saved or from the environment, keeps its
 * source and destination too; moving it needs the key typed again.
 */
async function saveConnection(
  viewer: Seer,
  input: FulfilmentConnectionInput,
  saved?: ConnectionRow,
) {
  const id = saved?.id
  const source = getSource(input.source)
  const settings = parse(
    () => source.settings.parse(input.settings),
    "Check the connection's settings.",
  )
  // A source without a key drops the one saved for the source before.
  const apiKey = source.apiKey ? input.apiKey : null
  if (saved && source.apiKey && !apiKey)
    await boundKey(
      { source: input.source, slug: input.slug, settings },
      saved,
      apiKey === undefined,
      environmentKey,
    )
  const options = parse(
    () => source.parseOptions(input.options),
    "Choose each of the connection's options.",
  )
  const flags = defaults(source, input.defaultFor)
  const result = await db
    .transaction(async (tx) => {
      const before = await loadRouting(tx)
      if (id) requireEditable(before, id, viewer)
      if (flags.defaultMovies)
        requireReplaceableDefault(before, "movie", id, viewer)
      if (flags.defaultShows)
        requireReplaceableDefault(before, "show", id, viewer)
      const others = id ? ne(fulfilmentConnection.id, id) : undefined
      if (flags.defaultMovies)
        await tx
          .update(fulfilmentConnection)
          .set({ defaultMovies: false })
          .where(and(eq(fulfilmentConnection.defaultMovies, true), others))
      if (flags.defaultShows)
        await tx
          .update(fulfilmentConnection)
          .set({ defaultShows: false })
          .where(and(eq(fulfilmentConnection.defaultShows, true), others))
      const values = {
        name: input.name,
        slug: input.slug,
        source: input.source,
        settings,
        options,
        ...flags,
      }
      const [row] = id
        ? await tx
            .update(fulfilmentConnection)
            .set({ ...values, apiKey })
            .where(eq(fulfilmentConnection.id, id))
            .returning()
        : await tx
            .insert(fulfilmentConnection)
            .values({ ...values, apiKey: apiKey ?? null })
            .returning()
      if (!row) throw new Error("Connection save failed")
      await savePicks(tx, row.id, input.folderLibraries, viewer)
      const routing = await loadRouting(tx)
      checkLandings(routing, row.id, input.defaultFor, viewer)
      return redactConnection(row, routing, viewer)
    })
    .catch(connectionFailure)
  events.publish("fulfilment", undefined)
  if (source.tracked || source.progress) progressPolls.push(result.id)
  return result
}

function ruleOut(row: RuleRow, users: string[]) {
  return {
    id: row.id,
    connectionId: row.connectionId,
    users,
    genres: row.genres,
    languages: row.languages,
    keywords: row.keywords,
    settings: row.settings,
  }
}

async function rulesOf(
  connectionId: string,
  tx: Pick<typeof db, "select"> = db,
) {
  const rows = await tx
    .select()
    .from(fulfilmentRule)
    .where(eq(fulfilmentRule.connectionId, connectionId))
    .orderBy(asc(fulfilmentRule.position), asc(fulfilmentRule.createdAt))
  if (!rows.length) return []
  const named = await tx
    .select()
    .from(fulfilmentRuleUser)
    .where(
      inArray(
        fulfilmentRuleUser.ruleId,
        rows.map((row) => row.id),
      ),
    )
  const usersByRule = new Map<string, string[]>()
  for (const row of named) {
    const users = usersByRule.get(row.ruleId) ?? []
    users.push(row.userId)
    usersByRule.set(row.ruleId, users)
  }
  return rows.map((row) => ruleOut(row, usersByRule.get(row.id) ?? []))
}

/**
 * Checks a rule and saves it: it has a condition and a setting, its
 * settings are choices the connection takes, and its folder lands in a
 * library the viewer sees. A pick for that folder is kept on the
 * connection. A connection that sends to a library the viewer can't see
 * is refused before and after the change.
 */
async function saveRule(viewer: Seer, input: FulfilmentRuleInput, id?: string) {
  const connection = await connectionById(input.connectionId)
  const source = getSource(connection.source)
  if (!source.rules || !source.parseRule)
    throw new ORPCError("BAD_REQUEST", {
      message: "This connection doesn't take override rules.",
    })
  if (
    !input.users.length &&
    !input.genres.length &&
    !input.languages.length &&
    !input.keywords.length
  )
    throw new ORPCError("BAD_REQUEST", {
      message: "Give the rule at least one condition.",
    })
  const parseRule = source.parseRule
  const settings = parse(
    () => parseRule(input.settings),
    "Choose each of the rule's settings from the connection's choices.",
  )
  if (!Object.keys(settings).length)
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose at least one setting the rule changes.",
    })
  if (input.users.length) {
    const found = await db
      .select({ id: user.id })
      .from(user)
      .where(inArray(user.id, input.users))
    if (found.length !== new Set(input.users).size)
      throw new ORPCError("BAD_REQUEST", {
        message: "Choose accounts that exist.",
      })
  }
  const folder = source.ruleFolder?.(settings) ?? null
  const users = [...new Set(input.users)]
  const result = await db
    .transaction(async (tx: Transaction) => {
      requireEditable(await loadRouting(tx), connection.id, viewer)
      if (folder && input.folderLibraryId !== undefined) {
        if (input.folderLibraryId)
          await placePicks(tx, connection.id, [
            { folder: bare(folder), libraryId: input.folderLibraryId },
          ])
        else {
          const [picked] = await tx
            .select()
            .from(fulfilmentConnectionFolder)
            .where(
              and(
                eq(fulfilmentConnectionFolder.connectionId, connection.id),
                eq(fulfilmentConnectionFolder.folder, bare(folder)),
              ),
            )
          // The viewer wasn't shown a pick of a library it can't see.
          if (picked && seesLibrary(viewer, picked.libraryId))
            await dropPicks(tx, connection.id, [picked.folder])
        }
      }
      const values = {
        matchUsers: users.length > 0,
        genres: [...new Set(input.genres)],
        languages: [...new Set(input.languages)],
        keywords: input.keywords.filter(
          (keyword, index, all) =>
            all.findIndex((each) => each.id === keyword.id) === index,
        ),
        settings,
      }
      let saved: RuleRow | undefined
      if (id) {
        ;[saved] = await tx
          .update(fulfilmentRule)
          .set(values)
          .where(
            and(
              eq(fulfilmentRule.id, id),
              eq(fulfilmentRule.connectionId, connection.id),
            ),
          )
          .returning()
        if (!saved)
          throw new ORPCError("NOT_FOUND", { message: "Rule not found." })
      } else {
        const existing = await rulesOf(connection.id, tx)
        ;[saved] = await tx
          .insert(fulfilmentRule)
          .values({
            ...values,
            connectionId: connection.id,
            position: existing.length,
          })
          .returning()
      }
      if (!saved) throw new Error("Rule save failed")
      await tx
        .delete(fulfilmentRuleUser)
        .where(eq(fulfilmentRuleUser.ruleId, saved.id))
      if (users.length)
        await tx
          .insert(fulfilmentRuleUser)
          .values(users.map((userId) => ({ ruleId: saved.id, userId })))
      const routing = await loadRouting(tx)
      checkLandings(routing, connection.id, [], viewer)
      return { row: saved, users }
    })
    .catch(connectionFailure)
  events.publish("fulfilment", undefined)
  return ruleOut(result.row, result.users)
}

/** The language to name genres and languages in: the default library's for a kind. */
async function languageFor(kind: CatalogRef["kind"]) {
  const routing = await loadRouting()
  return routing.defaultLibrary(kind)?.metadataLanguage ?? "en-US"
}

/** Languages by their names, from ICU, for when TMDB isn't set up. */
function knownLanguages(language: string) {
  const names = new Intl.DisplayNames([language], { type: "language" })
  const letters = "abcdefghijklmnopqrstuvwxyz"
  const found: { id: string; name: string }[] = []
  for (const a of letters)
    for (const b of letters) {
      const code = a + b
      try {
        // An old code, like `iw` for Hebrew, is the same language as its
        // new one.
        if (Intl.getCanonicalLocales(code)[0] !== code) continue
        const name = names.of(code)
        if (name && name !== code) found.push({ id: code, name })
      } catch {
        // Not a language ICU knows.
      }
    }
  const collator = new Intl.Collator(language)
  return withCodes(found).toSorted((x, y) => collator.compare(x.name, y.name))
}

export const adminFulfilment = {
  sources: authed.admin.fulfilment.sources.handler(() =>
    sourceList().map((source) => ({
      id: source.id,
      name: source.name,
      kinds: source.kinds,
      needs: source.needs,
      scope: source.scope,
      apiKey: source.apiKey,
      rules: source.rules,
      fields: source.fields(),
      values: source.defaults,
    })),
  ),
  connections: authed.admin.fulfilment.connections.handler(
    async ({ context }) => {
      const [rows, routing] = await Promise.all([
        db
          .select()
          .from(fulfilmentConnection)
          .orderBy(asc(fulfilmentConnection.name)),
        loadRouting(),
      ])
      return rows.map((row) => redactConnection(row, routing, context.user))
    },
  ),
  create: authed.admin.fulfilment.create.handler(({ input, context }) =>
    saveConnection(context.user, input),
  ),
  update: authed.admin.fulfilment.update.handler(async ({ input, context }) =>
    saveConnection(context.user, input, await connectionById(input.id)),
  ),
  remove: authed.admin.fulfilment.remove.handler(async ({ input, context }) => {
    await db.transaction(async (tx) => {
      requireEditable(await loadRouting(tx), input.id, context.user)
      await tx
        .delete(fulfilmentConnection)
        .where(eq(fulfilmentConnection.id, input.id))
    })
    const hadTracked = clearTracked(input.id)
    events.publish("fulfilment", undefined)
    if (hadTracked) events.publish("requests", undefined)
  }),
  test: authed.admin.fulfilment.test.handler(async ({ input }) => {
    const row = await connectionById(input.id)
    await getSource(row.source).test(resolveConnection(row))
  }),
  options: authed.admin.fulfilment.options.handler(
    async ({ input, context }) => {
      const source = getSource(input.source)
      const saved = input.id ? await connectionById(input.id) : null
      const settings = parse(
        () => source.settings.parse(input.settings),
        "Check the connection's settings.",
      )
      // A key typed in the form, else the one the connection would keep,
      // as long as it goes to the same source and destination.
      const apiKey =
        input.apiKey ??
        (source.apiKey
          ? await boundKey(
              { source: input.source, slug: input.slug, settings },
              saved,
              true,
            )
          : null)
      return source.options(
        { id: saved?.id ?? "", slug: input.slug, settings, apiKey },
        context.user,
      )
    },
  ),
  landing: authed.admin.fulfilment.landing.handler(({ input, context }) =>
    landing(input.kind, input.folder, context.user),
  ),
  rules: authed.admin.fulfilment.rules.handler(async ({ input }) => {
    await connectionById(input.connectionId)
    return rulesOf(input.connectionId)
  }),
  createRule: authed.admin.fulfilment.createRule.handler(({ input, context }) =>
    saveRule(context.user, input),
  ),
  updateRule: authed.admin.fulfilment.updateRule.handler(({ input, context }) =>
    saveRule(context.user, input, input.id),
  ),
  removeRule: authed.admin.fulfilment.removeRule.handler(
    async ({ input, context }) => {
      await db.transaction(async (tx) => {
        const [rule] = await tx
          .select({ connectionId: fulfilmentRule.connectionId })
          .from(fulfilmentRule)
          .where(eq(fulfilmentRule.id, input.id))
        if (!rule) return
        requireEditable(await loadRouting(tx), rule.connectionId, context.user)
        await tx.delete(fulfilmentRule).where(eq(fulfilmentRule.id, input.id))
      })
      events.publish("fulfilment", undefined)
    },
  ),
  reorderRules: authed.admin.fulfilment.reorderRules.handler(
    async ({ input, context }) => {
      const current = await rulesOf(input.connectionId)
      if (
        current.length !== input.ids.length ||
        current.some((rule) => !input.ids.includes(rule.id))
      )
        throw new ORPCError("CONFLICT", {
          message: "The rules changed. Reload them and try again.",
        })
      await db.transaction(async (tx) => {
        requireEditable(await loadRouting(tx), input.connectionId, context.user)
        if (input.ids.length > 0) {
          const rows = sql.join(
            input.ids.map(
              (id, position) => sql`(${id}::uuid, ${position}::integer)`,
            ),
            sql`, `,
          )
          await tx.execute(
            sql`update ${fulfilmentRule} as r set position = v.position from (values ${rows}) as v(id, position) where r.id = v.id and r.connection_id = ${input.connectionId}::uuid`,
          )
        }
      })
      events.publish("fulfilment", undefined)
      return rulesOf(input.connectionId)
    },
  ),
  ruleChoices: authed.admin.fulfilment.ruleChoices.handler(
    async ({ input }) => {
      const language = await languageFor(input.kind)
      await loadMetadataSettings()
      const tmdb = metadata.tmdb.configured()
      const [genres, languages, users] = await Promise.all([
        tmdb
          ? genreProvider(input.kind, language)
              .then((result) => result.value)
              .catch((cause: unknown) =>
                providerFailure(metadata.tmdb.name, cause),
              )
          : [],
        tmdb
          ? languagesIn(language)
              .then((result) => result.languages)
              .catch((cause: unknown) =>
                providerFailure(metadata.tmdb.name, cause),
              )
          : knownLanguages(language),
        db
          .select({
            id: user.id,
            username: user.username,
            name: profile.name,
          })
          .from(user)
          .innerJoin(
            profile,
            and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
          )
          .orderBy(asc(user.username)),
      ])
      return {
        tmdb,
        genres: genres.map((genre) => ({ id: genre.id, name: genre.name })),
        languages,
        users: users.map((row) => ({
          id: row.id,
          name: row.name,
        })),
      }
    },
  ),
  keywords: authed.admin.fulfilment.keywords.handler(async ({ input }) => {
    await loadMetadataSettings()
    if (!metadata.tmdb.configured())
      throw new ORPCError("BAD_REQUEST", {
        message: "Keywords come from TMDB. Set MATINEE_TMDB_API_KEY first.",
      })
    const result = await keywordProvider(input.query).catch((cause: unknown) =>
      providerFailure(metadata.tmdb.name, cause),
    )
    return result.value
  }),
}
