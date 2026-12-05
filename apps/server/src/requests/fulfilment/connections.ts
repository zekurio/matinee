import type {
  CatalogRef,
  FulfilmentLanding,
  FulfilmentValues,
} from "@matinee/contracts"
import {
  fulfilmentConnection,
  fulfilmentConnectionFolder,
  fulfilmentRule,
  fulfilmentRuleUser,
  libraryFolder,
  library,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { asc, eq, isNotNull } from "drizzle-orm"

import { type Seer, seesLibrary } from "../../access/visible"
import { db } from "../../db"
import { log } from "../../log"
import { readSecretFile } from "../../overrides"
import { sources } from "./sources"
import type { FulfilmentSource, TitleFacts } from "./types"

type ConnectionRow = typeof fulfilmentConnection.$inferSelect
type RuleRow = typeof fulfilmentRule.$inferSelect
type Library = typeof library.$inferSelect
type Kind = CatalogRef["kind"]
type Reader = Pick<typeof db, "select">

export function getSource(id: string) {
  const source = sources.get(id)
  if (!source)
    throw new ORPCError("BAD_REQUEST", {
      message: "Choose an available fulfilment source.",
    })
  return source
}

export function environmentKey(slug: string) {
  const name = `MATINEE_CONNECTION_${slug}_API_KEY`
  const value = process.env[name]
  const file = process.env[`${name}_FILE`]
  if (value && file)
    throw new ORPCError("BAD_REQUEST", {
      message: "Set the connection key or its file, not both.",
    })
  if (value) return value
  if (!file) return null
  try {
    return readSecretFile(file).trim() || null
  } catch {
    throw new ORPCError("BAD_REQUEST", {
      message:
        "Cannot read the connection key file. Check its path and permissions.",
    })
  }
}

/**
 * The environment key, or null when it's unset or can't be used. The admin
 * list reads every connection's key state, so one bad key file logs here
 * instead of hiding every connection behind a 500.
 */
function environmentKeyState(slug: string): string | null {
  try {
    return environmentKey(slug)
  } catch (cause) {
    log.warn(`Connection ${slug}'s environment key can't be used`, cause)
    return null
  }
}

export async function connectionById(id: string, tx: Reader = db) {
  const [row] = await tx
    .select()
    .from(fulfilmentConnection)
    .where(eq(fulfilmentConnection.id, id))
  if (!row)
    throw new ORPCError("NOT_FOUND", { message: "Connection not found." })
  return row
}

async function connectionBySlug(slug: string, tx: Reader = db) {
  const [row] = await tx
    .select()
    .from(fulfilmentConnection)
    .where(eq(fulfilmentConnection.slug, slug))
  return row ?? null
}

const KEY_MOVED =
  "The connection's URL or source changed, so Matinee won't send its saved API key there. Enter the API key for the new server."

/**
 * Whether a saved connection's key may go with these details: to the
 * same source, at the same destination, as its source normalizes it.
 */
function keepsDestination(
  row: ConnectionRow,
  sourceId: string,
  settings: FulfilmentValues,
) {
  const source = sources.get(sourceId)
  if (row.source !== sourceId || !source?.destination) return false
  const to = source.destination
  const before = parsed(() => to(source.settings.parse(row.settings)))
  return before !== null && before === to(settings)
}

/**
 * The key a connection's details go out with when none was typed: the
 * saved one of `saved`, when `keep`, else the environment's for the slug.
 * Either is bound to the connection it belongs to, so details whose
 * source or destination differ from it get an error asking for the key
 * again. An environment key no connection uses yet is free to take.
 * `settings` were parsed by the details' source.
 */
export async function boundKey(
  details: { source: string; slug: string; settings: FulfilmentValues },
  saved: ConnectionRow | null,
  keep: boolean,
  readEnvironment: (slug: string) => string | null = environmentKey,
): Promise<string | null> {
  const moved = (row: ConnectionRow) =>
    !keepsDestination(row, details.source, details.settings)
  if (saved && keep && saved.apiKey) {
    if (moved(saved)) throw new ORPCError("BAD_REQUEST", { message: KEY_MOVED })
    return saved.apiKey
  }
  const key = readEnvironment(details.slug)
  if (!key) return null
  const owner =
    saved?.slug === details.slug ? saved : await connectionBySlug(details.slug)
  if (owner && owner.id !== saved?.id)
    throw new ORPCError("CONFLICT", {
      message: "A connection already uses this slug. Choose another slug.",
    })
  if (owner && moved(owner))
    throw new ORPCError("BAD_REQUEST", { message: KEY_MOVED })
  return key
}

export function resolveConnection(row: ConnectionRow) {
  return {
    id: row.id,
    slug: row.slug,
    settings: getSource(row.source).settings.parse(row.settings),
    apiKey: row.apiKey ?? environmentKey(row.slug),
  }
}

/** The kinds of title a connection is the default for. */
export function defaultFor(row: ConnectionRow): Kind[] {
  return [
    ...(row.defaultMovies ? (["movie"] as const) : []),
    ...(row.defaultShows ? (["show"] as const) : []),
  ]
}

/**
 * A connection as a viewer may read it: no secrets, and no library the
 * viewer can't see, neither where a folder lands nor among its picks.
 */
export function redactConnection(
  row: ConnectionRow,
  routing: Routing,
  viewer: Seer,
) {
  const source = getSource(row.source)
  const settings = source.settings.parse(row.settings)
  for (const field of source.fields())
    if (field.kind === "secret") delete settings[field.key]
  const environment = Boolean(environmentKeyState(row.slug))
  const secretSource: "saved" | "environment" | null = row.apiKey
    ? "saved"
    : environment
      ? "environment"
      : null
  const landings = shownLandings(routing, row.id, viewer)
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    source: row.source,
    settings,
    options: row.options,
    defaultFor: defaultFor(row),
    folderLibraries: Object.fromEntries(
      Object.entries(routing.folderLibraries(row.id)).filter(([, library]) =>
        seesLibrary(viewer, library),
      ),
    ),
    apiKey: {
      source: secretSource,
      environment,
    },
    landings,
    editable: !landings.some((each) => each.hidden),
  }
}

/** A path as written, without the separators it may end in. */
export function bare(path: string) {
  return path.replace(/(?<=.)[/\\]+$/, "")
}

/** `folder` is `root`, or inside it. */
function inside(folder: string, root: string) {
  return (
    folder === root ||
    [`/`, `\\`].some((separator) =>
      folder.startsWith(root.endsWith(separator) ? root : root + separator),
    )
  )
}

const libraryKind = (kind: Kind): Library["kind"] =>
  kind === "movie" ? "movies" : "shows"

/**
 * Every library folder Matinee scans, longest first, of the libraries
 * that can take requests: those with a metadata provider.
 */
async function scannedFolders(tx: Reader = db) {
  // ACCESS: routing, which sends to every library whoever asked. What a
  // procedure returns from it goes through `shown` or `shownLandings`.
  const rows = await tx
    .select({ path: libraryFolder.path, library })
    .from(libraryFolder)
    .innerJoin(library, eq(library.id, libraryFolder.libraryId))
    .where(isNotNull(library.metadataProvider))
  return rows
    .map((row) => ({ path: bare(row.path), library: row.library }))
    .toSorted((a, b) => b.path.length - a.path.length)
}
type Folders = Awaited<ReturnType<typeof scannedFolders>>

/**
 * The library of a kind a folder lands in: the one with that folder, or
 * the folder it is inside of, the deepest first. A download manager in a
 * container may see the folder under another path, so none can be found.
 */
function foundIn(folders: Folders, folder: string, kind: Kind) {
  const path = bare(folder)
  return (
    folders.find(
      (entry) =>
        entry.library.kind === libraryKind(kind) && inside(path, entry.path),
    )?.library ?? null
  )
}

/**
 * A library as a viewer may read it: by name when it sees it, else
 * hidden, which says no more than that the viewer can't see it.
 */
function shown(found: Pick<Library, "id" | "name"> | null, viewer: Seer) {
  if (!found) return { library: null, hidden: false }
  if (!seesLibrary(viewer, found.id)) return { library: null, hidden: true }
  return { library: { id: found.id, name: found.name }, hidden: false }
}

/** Where a folder lands by the folders Matinee scans, for the settings. */
export async function landing(kind: Kind, folder: string, viewer: Seer) {
  return shown(foundIn(await scannedFolders(), folder, kind), viewer)
}

/** What a rule's conditions read: its columns, and the accounts it names. */
type RuleConditions = Pick<
  RuleRow,
  "matchUsers" | "genres" | "languages" | "keywords"
> & {
  /** `fulfilmentRuleUser`: empty for a rule that applies to anyone. */
  users: readonly string[]
}

/**
 * How many of a rule's conditions a title meets, or 0 when one fails. A
 * rule scoped to accounts goes by `matchUsers`, not by the accounts it
 * names: deleting one of them leaves none behind, and the rule must not
 * widen to everyone's requests.
 */
export function matchedConditions(
  rule: RuleConditions,
  facts: TitleFacts,
  user: string | null,
) {
  const primary = (tag: string) => tag.split("-")[0]?.toLowerCase()
  const language = facts.language ? primary(facts.language) : null
  const conditions: [boolean, () => boolean][] = [
    [rule.matchUsers, () => !!user && rule.users.includes(user)],
    [
      rule.genres.length > 0,
      () => rule.genres.some((genre) => facts.genres.includes(genre)),
    ],
    [
      rule.languages.length > 0,
      () => rule.languages.some((code) => primary(code) === language),
    ],
    [
      rule.keywords.length > 0,
      () =>
        rule.keywords.some((keyword) => facts.keywords.includes(keyword.id)),
    ],
  ]
  let matched = 0
  for (const [set, meets] of conditions) {
    if (!set) continue
    if (!meets()) return 0
    matched++
  }
  return matched
}

/** A connection's override rule, with its settings and the accounts it applies to. */
type RuleEntry = {
  row: RuleRow
  settings: FulfilmentValues
  /** `fulfilmentRuleUser`, empty unless `row.matchUsers`. */
  users: string[]
}

/** A connection, with its options and rules parsed by its source. */
type Entry = {
  row: ConnectionRow
  source: FulfilmentSource
  /** Null when they no longer parse, as after its server changed. */
  options: FulfilmentValues | null
  /** The library each folder no library holds lands in, by `bare` folder. */
  folderLibraries: Record<string, string>
  rules: RuleEntry[]
}

/**
 * Where a request goes and what it is sent with: the connection, the
 * options from its settings, anime fields, and override rules, and the
 * library their folder lands in.
 */
export type Plan = {
  connection: ConnectionRow
  source: FulfilmentSource
  options: FulfilmentValues
  library: Library
}

function parsed<T>(parse: () => T): T | null {
  try {
    return parse()
  } catch {
    return null
  }
}

/**
 * Every connection with its rules, and the folders their settings send
 * to, read once, for working out where requests land.
 */
export class Routing {
  constructor(
    private readonly entries: Entry[],
    private readonly folders: Folders,
    private readonly libraries: Library[],
  ) {}

  /** The library a connection's folder lands in, found or picked. */
  landsIn(entry: Entry, folder: string | null, kind: Kind): Library | null {
    if (!folder) return null
    const found = foundIn(this.folders, folder, kind)
    if (found) return found
    const path = bare(folder)
    const picked =
      entry.folderLibraries[path] ??
      Object.entries(entry.folderLibraries)
        .toSorted(([a], [b]) => b.length - a.length)
        .find(([root]) => inside(path, root))?.[1]
    return (
      this.libraries.find(
        (row) => row.id === picked && row.kind === libraryKind(kind),
      ) ?? null
    )
  }

  /** The library a connection's folder lands in, by connection id. */
  libraryForFolder(
    connectionId: string,
    folder: string | null,
    kind: Kind,
  ): Library | null {
    const entry = this.entries.find((each) => each.row.id === connectionId)
    return entry ? this.landsIn(entry, folder, kind) : null
  }

  /** The library picked for each folder of a connection, by folder. */
  folderLibraries(connectionId: string): Record<string, string> {
    return (
      this.entries.find((entry) => entry.row.id === connectionId)
        ?.folderLibraries ?? {}
    )
  }

  /** What a title goes with through a connection, before any rule. */
  private sending(entry: Entry, kind: Kind, anime: boolean) {
    const { options } = entry
    return (
      options && parsed(() => entry.source.sending(options, { kind, anime }))
    )
  }

  /** What a title goes with through a connection: anime fields, then rules. */
  private resolved(entry: Entry, facts: TitleFacts, user: string | null) {
    const sending = this.sending(entry, facts.kind, facts.anime)
    if (!sending || !entry.source.override) return sending
    const matches = entry.rules
      .map((rule) => ({
        rule,
        count: matchedConditions(
          { ...rule.row, users: rule.users },
          facts,
          user,
        ),
      }))
      .filter((match) => match.count > 0)
    // The most conditions met wins, then the one listed first.
    const winner = matches.reduce<(typeof matches)[number] | null>(
      (best, match) => (!best || match.count > best.count ? match : best),
      null,
    )
    if (!winner) return sending
    return entry.source.override(
      sending,
      winner.rule.settings,
      matches.map((match) => match.rule.settings),
    )
  }

  private plan(
    entry: Entry,
    options: FulfilmentValues | null,
    kind: Kind,
  ): Plan | null {
    if (!options) return null
    const library = this.landsIn(
      entry,
      parsed(() => entry.source.folder(options)),
      kind,
    )
    return library
      ? { connection: entry.row, source: entry.source, options, library }
      : null
  }

  /** The connections that take a kind, the default first, then by name. */
  private fitting(kind: Kind) {
    const isDefault = (entry: Entry) =>
      kind === "movie" ? entry.row.defaultMovies : entry.row.defaultShows
    return this.entries
      .filter((entry) => entry.source.kinds.includes(kind))
      .toSorted(
        (a, b) =>
          Number(isDefault(b)) - Number(isDefault(a)) ||
          a.row.name.localeCompare(b.row.name),
      )
  }

  private defaultEntry(kind: Kind) {
    return this.entries.find(
      (entry) =>
        entry.source.kinds.includes(kind) &&
        (kind === "movie" ? entry.row.defaultMovies : entry.row.defaultShows),
    )
  }

  /**
   * Where a title goes when nobody chose: through the default connection
   * for its kind, with what its anime fields and rules make of it, into
   * the library that folder lands in. Null when there's no default, or
   * the folder lands in no library.
   */
  resolve(facts: TitleFacts, user: string | null): Plan | null {
    const entry = this.defaultEntry(facts.kind)
    return entry
      ? this.plan(entry, this.resolved(entry, facts, user), facts.kind)
      : null
  }

  /**
   * How a title goes to a chosen library: what it would be sent with, if
   * that lands there; else the first of a connection's settings that
   * land there, the default connection's first, its anime fields and
   * rules as they apply to the title before the others.
   */
  into(libraryId: string, facts: TitleFacts, user: string | null): Plan | null {
    for (const entry of this.fitting(facts.kind)) {
      const sendings = [this.resolved(entry, facts, user)]
      for (const anime of [facts.anime, !facts.anime]) {
        const base = this.sending(entry, facts.kind, anime)
        sendings.push(base)
        for (const rule of entry.rules)
          if (base && entry.source.override)
            sendings.push(
              entry.source.override(base, rule.settings, [rule.settings]),
            )
      }
      for (const options of sendings) {
        const plan = this.plan(entry, options, facts.kind)
        if (plan?.library.id === libraryId) return plan
      }
    }
    return null
  }

  /** Each folder a connection's settings and rules send to, by kind. */
  private folderList(entry: Entry) {
    const found: {
      kind: Kind
      from: FulfilmentLanding["from"]
      folder: string
    }[] = []
    const add = (
      kind: Kind,
      from: FulfilmentLanding["from"],
      folder: string | null,
    ) => {
      if (
        folder &&
        !found.some((entry) => entry.kind === kind && entry.folder === folder)
      )
        found.push({ kind, from, folder })
    }
    for (const kind of entry.source.kinds) {
      for (const anime of [false, true]) {
        const sending = this.sending(entry, kind, anime)
        add(
          kind,
          anime ? "anime" : "default",
          sending && parsed(() => entry.source.folder(sending)),
        )
      }
      for (const rule of entry.rules)
        add(kind, "rule", entry.source.ruleFolder?.(rule.settings) ?? null)
    }
    return found
  }

  /**
   * Every folder a connection sends to, and the library it lands in,
   * whoever can see it. `shownLandings` is what a viewer reads.
   */
  landings(connectionId: string) {
    const entry = this.entries.find((each) => each.row.id === connectionId)
    if (!entry) return []
    return this.folderList(entry).map((each) => ({
      ...each,
      library: this.landsIn(entry, each.folder, each.kind),
    }))
  }

  /**
   * The libraries of a kind some connection's settings or rules land in,
   * each with the first connection that reaches it.
   */
  reached(kind: Kind): Map<string, string> {
    const found = new Map<string, string>()
    for (const entry of this.fitting(kind))
      for (const each of this.folderList(entry)) {
        if (each.kind !== kind) continue
        const library = this.landsIn(entry, each.folder, kind)
        if (library && !found.has(library.id))
          found.set(library.id, entry.row.name)
      }
    return found
  }

  /** The connections marked the default for a kind, whatever their source takes. */
  defaultsFor(kind: Kind): string[] {
    return this.entries
      .filter((entry) =>
        kind === "movie" ? entry.row.defaultMovies : entry.row.defaultShows,
      )
      .map((entry) => entry.row.id)
  }

  /** The library a connection's options send a kind to, for the language to read in. */
  defaultLibrary(kind: Kind): Library | null {
    return (
      this.resolve(
        { kind, anime: false, genres: [], language: null, keywords: [] },
        null,
      )?.library ?? null
    )
  }
}

/** Reads every connection, rule, and library folder for routing. */
export async function loadRouting(tx: Reader = db): Promise<Routing> {
  const [connections, rules, ruleUsers, folderPicks, folders, libraries] =
    await Promise.all([
      tx.select().from(fulfilmentConnection),
      tx
        .select()
        .from(fulfilmentRule)
        .orderBy(asc(fulfilmentRule.position), asc(fulfilmentRule.createdAt)),
      tx.select().from(fulfilmentRuleUser),
      tx.select().from(fulfilmentConnectionFolder),
      scannedFolders(tx),
      // ACCESS: routing reads every library a folder can be picked for, so
      // it sends to the same place whoever asked. What a procedure returns
      // goes through `shownLandings`, and a write through `checkLandings`.
      tx.select().from(library).where(isNotNull(library.metadataProvider)),
    ])
  const usersByRule = new Map<string, string[]>()
  for (const row of ruleUsers) {
    const users = usersByRule.get(row.ruleId) ?? []
    users.push(row.userId)
    usersByRule.set(row.ruleId, users)
  }
  const rulesByConnection = new Map<string, RuleRow[]>()
  for (const rule of rules) {
    const siblings = rulesByConnection.get(rule.connectionId) ?? []
    siblings.push(rule)
    rulesByConnection.set(rule.connectionId, siblings)
  }
  const picksByConnection = new Map<string, Record<string, string>>()
  for (const pick of folderPicks) {
    const picks = picksByConnection.get(pick.connectionId) ?? {}
    picks[pick.folder] = pick.libraryId
    picksByConnection.set(pick.connectionId, picks)
  }
  const entries = connections.flatMap((row): Entry[] => {
    const source = sources.get(row.source)
    if (!source) return []
    return [
      {
        row,
        source,
        options: parsed(() => source.parseOptions(row.options)),
        folderLibraries: picksByConnection.get(row.id) ?? {},
        rules: (rulesByConnection.get(row.id) ?? []).flatMap(
          (rule): RuleEntry[] => {
            const settings = parsed(
              () => source.parseRule?.(rule.settings) ?? rule.settings,
            )
            return settings
              ? [{ row: rule, settings, users: usersByRule.get(rule.id) ?? [] }]
              : []
          },
        ),
      },
    ]
  })
  return new Routing(entries, folders, libraries)
}

/** A connection's landings as a viewer reads them. */
export function shownLandings(
  routing: Routing,
  connectionId: string,
  viewer: Seer,
): FulfilmentLanding[] {
  return routing
    .landings(connectionId)
    .map((each) => ({ ...each, ...shown(each.library, viewer) }))
}

/**
 * Refuses a change by a viewer to a connection that sends titles to a
 * library it can't see. The message names no library, so it says
 * nothing of which ones exist.
 */
export function requireEditable(
  routing: Routing,
  connectionId: string,
  viewer: Seer,
) {
  if (sendsHidden(routing, connectionId, viewer))
    throw new ORPCError("FORBIDDEN", {
      message:
        "This connection sends titles to a library you can't see, so you can't change it.",
    })
}

/**
 * Refuses a save that makes a connection the default for a kind when
 * the connection that holds that default now is one the viewer can't
 * change, since taking the default away changes that connection and
 * where its requests land. `routing` was loaded before the save.
 */
export function requireReplaceableDefault(
  routing: Routing,
  kind: Kind,
  connectionId: string | undefined,
  viewer: Seer,
) {
  const hidden = routing
    .defaultsFor(kind)
    .some((id) => id !== connectionId && sendsHidden(routing, id, viewer))
  if (hidden)
    throw new ORPCError("FORBIDDEN", {
      message:
        kind === "movie"
          ? "The default for films sends titles to a library you can't see, so you can't replace it."
          : "The default for shows sends titles to a library you can't see, so you can't replace it.",
    })
}

function sendsHidden(routing: Routing, connectionId: string, viewer: Seer) {
  return routing
    .landings(connectionId)
    .some((each) => each.library && !seesLibrary(viewer, each.library.id))
}

/**
 * Checks that the viewer sees every library the connection sends to,
 * that every folder its options or a rule sends to lands in a library of
 * its kind, found or picked, and that it has a folder for each kind it's
 * the default for. `routing` was loaded with the connection as it would
 * be saved.
 */
export function checkLandings(
  routing: Routing,
  connectionId: string,
  kinds: Kind[],
  viewer: Seer,
) {
  requireEditable(routing, connectionId, viewer)
  const landings = routing.landings(connectionId)
  const lost = landings.find((each) => !each.library)
  if (lost)
    throw new ORPCError("BAD_REQUEST", {
      message: `${lost.folder} isn't in any library Matinee scans for this kind of title. Choose the library it lands in, or save it to another folder.`,
    })
  for (const kind of kinds)
    if (!landings.some((each) => each.kind === kind && each.from === "default"))
      throw new ORPCError("BAD_REQUEST", {
        message:
          kind === "movie"
            ? "Choose the folder films are saved to."
            : "Choose the folder shows are saved to.",
      })
}

/** Internal dispatch entry point. Secrets must never leave the server. */
export async function sendingFor(row: {
  connectionId: string | null
  options: FulfilmentValues | null
}) {
  if (!row.connectionId || !row.options) return null
  try {
    const connection = await connectionById(row.connectionId)
    const source = getSource(connection.source)
    return { source, connection: resolveConnection(connection) }
  } catch (cause) {
    // A connection's own error names the problem, like "Set the connection key
    // or its file, not both." Anything else means it isn't usable.
    if (cause instanceof ORPCError) throw cause
    return null
  }
}
