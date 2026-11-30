import type {
  FulfilmentSourceId,
  ExternalIdSite,
  CatalogRef,
  DescribedField,
  FulfilmentValues,
  RemoteRef,
  ShowScope,
} from "@matinee/contracts"
import type { t } from "@matinee/contracts/schema"

import type { Seer } from "../../access/visible"

/**
 * What a source throws when its server can't be reached. Dispatch tries
 * again on exactly this message, so sources use the constant.
 */
export const UNREACHABLE =
  "Cannot reach the connection. Check its URL and network access."

export type FulfilmentConnection = {
  id: string
  slug: string
  settings: FulfilmentValues
  /** Resolved saved secret or environment fallback. Never sent to clients. */
  apiKey: string | null
}

/** What a title is, as override rules and anime fields look at it. */
export type TitleFacts = {
  kind: CatalogRef["kind"]
  /** TheTVDB's Anime genre, or TMDB's "anime" keyword. */
  anime: boolean
  /** TMDB genre ids. Empty when TMDB's details aren't known. */
  genres: number[]
  /** BCP 47 tag of the language it was made in, when known. */
  language: string | null
  /** TMDB keyword ids. Empty when TMDB's details aren't known. */
  keywords: number[]
}

export type FulfilmentOrder = {
  requestId: string
  ref: CatalogRef
  externalIds: Map<ExternalIdSite, string>
  name: string
  year: number | null
  scope: t.infer<typeof ShowScope> | null
  /** What `sending` and the override rules made of the connection's options. */
  options: FulfilmentValues
  /** Who asked for it first, for tagging the request with them. */
  requester: { id: string; username: string } | null
  /**
   * What `submit` returned the last time this request went out, or null
   * if it never has. A title is searched for once, on its first send, and
   * a show's season on the send that first asks for it. Later sends only
   * keep the order in place: the connection's RSS sync and its handling
   * of failed downloads go on looking without Matinee.
   */
  sent: RemoteRef | null
}

/** A sent request to ask about, with the reference `submit` returned for it. */
export type FulfilmentSent = {
  requestId: string
  ref: RemoteRef
}

export type FulfilmentProgress = {
  requestId: string
  /** Null for a film, or for a show as a whole. */
  season: number | null
  /** 0 to 1. Null while nothing is being fetched. */
  fraction: number | null
  /** Whole seconds to the latest active transfer completion, or null without an estimate. */
  etaSeconds: number | null
  /** Not released for home viewing yet. */
  waitingForRelease: boolean
  /** ISO date it comes out, when the source knows. */
  releaseDate: string | null
  /** The title is present remotely, but has neither a transfer nor a release wait. */
  stillLooking: boolean
  /**
   * Something an admin has to fix, like a title the source no longer has.
   * It puts the request in "Needs attention". Null when all is well.
   */
  problem: string | null
  /** Admin-only troubleshooting values. No adapter may report arrival. */
  diagnostics: { label: string; value: string }[]
}

/** One season of a show tracked by a connection such as Sonarr. */
export type TrackedSeason = {
  number: number
  monitored: boolean
  episodeFileCount: number
  episodeCount: number
  totalEpisodeCount: number
  /** Next airing day, YYYY-MM-DD, when known. */
  nextAiring: string | null
  waitingForRelease: boolean
  /** Release or air day, YYYY-MM-DD, while waiting for release. */
  releaseDate: string | null
  downloading: boolean
  progress: number | null
  etaSeconds: number | null
  /** Episodes actively transferring in the queue, with their 0..1 share. */
  downloadingEpisodes: { episode: number; progress: number | null }[]
}

/** A movie or show present in a connection such as Radarr or Sonarr. */
export type TrackedTitle = {
  kind: CatalogRef["kind"]
  remoteId: number
  /** Reference `source.link` takes to build its external URL. */
  remoteRef: RemoteRef
  externalIds: Record<string, string>
  /** Root folder path on the connection's server, for mapping to a library. */
  rootFolderPath: string | null
  monitored: boolean
  hasFile: boolean
  status: string | null
  waitingForRelease: boolean
  /** Release or air day, YYYY-MM-DD, while waiting for release. */
  releaseDate: string | null
  /** Next airing day, YYYY-MM-DD, for continuing shows. */
  nextAiring: string | null
  downloading: boolean
  progress: number | null
  etaSeconds: number | null
  seasons: TrackedSeason[]
}

export interface FulfilmentSource {
  id: FulfilmentSourceId
  name: string
  kinds: CatalogRef["kind"][]
  needs: ExternalIdSite[]
  scope: "title" | "season"
  /** Reads a connection key, saved or from the environment. */
  apiKey: boolean
  /** Takes override rules. */
  rules: boolean
  /** How to reach it and how it behaves, described by `fields`. */
  settings: { parse: (value: FulfilmentValues) => FulfilmentValues }
  fields(): DescribedField[]
  /**
   * Where these settings send the connection key, normalized so the same
   * server reads the same, or null when they don't parse. A saved or
   * environment key only goes to the destination it was saved for.
   * Sources without a key leave it out.
   */
  destination?(settings: FulfilmentValues): string | null
  /** What a new connection's settings start from. */
  defaults: FulfilmentValues
  /** The connection's options, as `options` describes them. Throws when one is missing. */
  parseOptions(value: FulfilmentValues): FulfilmentValues
  /**
   * The fields of its options with the choices its server offers, what a
   * new connection starts from, and the fields a rule can change. A choice
   * that names a Matinee library offers only those `viewer` sees.
   */
  options(
    connection: FulfilmentConnection,
    viewer: Seer,
  ): Promise<{
    fields: DescribedField[]
    values: FulfilmentValues
    rule: DescribedField[]
  }>
  /**
   * What a title is sent with, from parsed options, before any rule:
   * the anime fields for anime when they're filled, the rest otherwise.
   */
  sending(
    options: FulfilmentValues,
    title: Pick<TitleFacts, "kind" | "anime">,
  ): FulfilmentValues
  /**
   * `sending` with a rule's settings over it: those of `winner`, and the
   * tags of every rule that matched. Sources without rules leave it out.
   */
  override?(
    sending: FulfilmentValues,
    winner: FulfilmentValues,
    matched: FulfilmentValues[],
  ): FulfilmentValues
  /**
   * The folder a title sent with these is saved to, as the source's server
   * names it, for finding the Matinee library it lands in.
   */
  folder(sending: FulfilmentValues): string | null
  /** The folder a rule's settings send to, if it sets one. */
  ruleFolder?(settings: FulfilmentValues): string | null
  /** Checks a rule's settings, throwing when one isn't a choice it takes. */
  parseRule?(settings: FulfilmentValues): FulfilmentValues
  test(connection: FulfilmentConnection): Promise<void>
  /** Idempotent: ensure the whole order is in place, including newly added seasons. */
  submit(
    connection: FulfilmentConnection,
    order: FulfilmentOrder,
  ): Promise<RemoteRef>
  progress?(
    connection: FulfilmentConnection,
    sent: FulfilmentSent[],
  ): Promise<FulfilmentProgress[]>
  /**
   * Every title the connection currently holds, with monitoring, release,
   * and queue progress, so Matinee knows about titles added outside
   * Matinee and ongoing shows already in the library.
   */
  tracked?(connection: FulfilmentConnection): Promise<TrackedTitle[]>
  /** Where a person opens what `submit` made, from the connection's external URL. */
  link?(connection: FulfilmentConnection, ref: RemoteRef): string | null
  cancel?(connection: FulfilmentConnection, ref: RemoteRef): Promise<void>
}
