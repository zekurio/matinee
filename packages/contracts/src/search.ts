import { t } from "./schema"
import { Facet, PersonSummary, TitleSummary } from "./titles"
import { ProfileUser } from "./users"

/**
 * A search across the server. `limit` caps each kind of result; the
 * search page takes the default, and a short list like a spotlight asks
 * for fewer.
 */
export const SearchInput = t.object({
  query: t.string().trim().min(1).max(200, "Use at most 200 characters."),
  limit: t.number().int().min(1).max(100).$default(60),
})
export type SearchInput = t.infer<typeof SearchInput>

/**
 * What a search found, a list per kind, best matches first: names that
 * start with the query, then the rest. A new kind of result gets its own
 * list here.
 */
export const SearchResults = t.object({
  /** Accounts on the server, by username or display name. */
  users: t.array(ProfileUser),
  /** Movies and shows in every library, by name or original name. */
  titles: t.array(TitleSummary),
  /**
   * The libraries `titles` come from, the one with the best match first.
   * A client shows a section per library in this order.
   */
  libraries: t.array(t.uuid()),
  /**
   * Cast and crew of those titles, by name. Among equal matches, people
   * with more titles come first.
   */
  people: t.array(PersonSummary),
  genres: t.array(Facet),
  studios: t.array(Facet),
  /**
   * The `limit` a list was cut at, since it had more matches, so a client
   * says to narrow the search down. Null when every list is whole.
   */
  cappedAt: t.number().int().nullable(),
})
export type SearchResults = t.infer<typeof SearchResults>
