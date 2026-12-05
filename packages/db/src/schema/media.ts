import {
  MEDIA_ITEM_ROLES,
  type MediaItemRole,
  type MediaProbe,
  type SegmentSource,
  type StoredMediaSegment,
} from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, instant, inValues } from "./columns"
import { library, libraryFolder } from "./library"

/** A playable file found by a library scan. */
export const mediaItem = pgTable(
  "media_item",
  {
    id: uuid().primaryKey().defaultRandom(),
    libraryId: uuid()
      .notNull()
      .references(() => library.id, { onDelete: "cascade" }),
    folderId: uuid().notNull(),
    path: text().notNull(),
    relativePath: text().notNull(),
    /** Display name parsed from the filename before metadata grouping. */
    name: text().notNull(),
    /**
     * Set by the scan after the file is found. Tied to `(title_id, library_id)`
     * via the Postgres 17 `ON DELETE SET NULL ("title_id")` composite FK in
     * `0000_initial_schema.sql` so a file can never link to another library's title.
     */
    titleId: uuid(),
    /** The title's feature or episode, or an extra beside it. */
    role: text().$type<MediaItemRole>().notNull().default("main"),
    /** Which cut of the title it is, like `Director's Cut`. Null for none. */
    edition: text(),
    seasonNumber: integer(),
    episodeNumber: integer(),
    /** Ending episode for multi-episode files like `S01E01-E02`. */
    episodeEndNumber: integer(),
    /** Part number for multi-part stacked files like `CD1` / `Part 2`. */
    partNumber: integer(),
    /** Protects manual file-to-title/episode/role/edition links from scanner overwrites. */
    linkLocked: boolean().notNull().default(false),
    container: text().notNull(),
    sizeBytes: bigint({ mode: "number" }).notNull(),
    modifiedAt: instant().notNull(),
    /**
     * When the file appeared on its disk: its birth time, or its ctime on a
     * file system that keeps none. Unlike the mtime, which a release or a
     * copy can carry over from years back, nothing sets it to the past.
     * Null until a scan reads it.
     */
    fileCreatedAt: instant(),
    /** Learned from ffprobe or the player; null until then. */
    durationSeconds: doublePrecision(),
    /**
     * What ffprobe read. Null until probed, or when that failed. A change
     * to `MediaProbe` needs a migration that clears `probedAt` too, so
     * files are read again.
     */
    probe: jsonb().$type<MediaProbe>(),
    /**
     * When ffprobe last read the file, whether or not it could. Null means
     * it's due: the file is new, changed, or from before probing.
     */
    probedAt: instant(),
    /** Why the last probe failed. */
    probeError: text(),
    createdAt: createdAt(),
    /** Start of the last scan that found the file new, changed, or moved. */
    seenAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "media_item_folder_library_fk",
      columns: [t.folderId, t.libraryId],
      foreignColumns: [libraryFolder.id, libraryFolder.libraryId],
    }).onDelete("cascade"),
    uniqueIndex("media_item_library_path_uidx").on(t.libraryId, t.path),
    index("media_item_title_id_idx").on(
      t.titleId,
      t.seasonNumber,
      t.episodeNumber,
    ),
    index("media_item_unprobed_idx")
      .on(t.libraryId)
      .where(sql`${t.probedAt} is null`),
    // Deleting a library folder finds its files by it.
    index("media_item_folder_idx").on(t.folderId),
    // Files under a folder, by `starts_with(path, ...)`, whatever the
    // database's collation.
    index("media_item_path_pattern_idx").on(
      t.libraryId,
      t.path.op("text_pattern_ops"),
    ),
    // A scan groups files by the top folder of their path.
    index("media_item_top_level_idx").on(
      t.libraryId,
      sql`split_part(${t.relativePath}, '/', 1)`,
    ),
    // Search matches names by trigrams.
    index("media_item_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    check("media_item_role_check", inValues(t.role, MEDIA_ITEM_ROLES)),
    check("media_item_size_check", sql`${t.sizeBytes} >= 0`),
    check(
      "media_item_duration_check",
      sql`${t.durationSeconds} is null or ${t.durationSeconds} >= 0`,
    ),
    check(
      "media_item_season_check",
      sql`${t.seasonNumber} is null or ${t.seasonNumber} >= 0`,
    ),
    check(
      "media_item_episode_check",
      sql`${t.episodeNumber} is null or ${t.episodeNumber} >= 0`,
    ),
    check(
      "media_item_episode_end_check",
      sql`${t.episodeEndNumber} is null or (${t.episodeNumber} is not null and ${t.episodeEndNumber} > ${t.episodeNumber})`,
    ),
    check(
      "media_item_part_check",
      sql`${t.partNumber} is null or ${t.partNumber} >= 1`,
    ),
  ],
)

/**
 * A subtitle file next to a media item, found by the scan. The server reads
 * it by id; clients never send a path.
 */
export const subtitleFile = pgTable(
  "subtitle_file",
  {
    id: uuid().primaryKey().defaultRandom(),
    mediaItemId: uuid()
      .notNull()
      .references(() => mediaItem.id, { onDelete: "cascade" }),
    path: text().notNull(),
    /** The extension: srt, vtt, ass, ssa, or sup and idx for pictures. */
    format: text().notNull(),
    /** BCP 47 tag from the file name, like `en` or `pt-BR`. */
    language: text(),
    /** Other words in the file name, like `Commentary`. */
    title: text(),
    forced: boolean().notNull().default(false),
    /** SDH, CC, or HI in the file name. */
    sdh: boolean().notNull().default(false),
    isDefault: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("subtitle_file_item_path_uidx").on(t.mediaItemId, t.path),
  ],
)

export type MediaItemRow = typeof mediaItem.$inferSelect
export type SubtitleFileRow = typeof subtitleFile.$inferSelect

/**
 * A file's trickplay images, the seek bar's thumbnails, from the last time
 * they were made. The tiles sit in `trickplay/<mediaItemId>/<key>` in the
 * data dir. A file whose size or time differs from the row's has changed,
 * and the images no longer fit it. Settings that differ from the row's
 * mean the images get made again, and show until then.
 */
export const trickplay = pgTable(
  "trickplay",
  {
    mediaItemId: uuid()
      .primaryKey()
      .references(() => mediaItem.id, { onDelete: "cascade" }),
    /** Names the folder of tiles. New images get a new key. */
    key: text().notNull(),
    /** The file the images were made from. */
    sizeBytes: bigint({ mode: "number" }).notNull(),
    modifiedAt: instant().notNull(),
    /** One thumbnail's size in pixels. The width is the setting's. */
    width: integer().notNull(),
    height: integer().notNull(),
    /** Thumbnails across and down a tile. */
    columns: integer().notNull(),
    rows: integer().notNull(),
    /** Thumbnails in all. */
    count: integer().notNull(),
    intervalSeconds: doublePrecision().notNull(),
    keyframesOnly: boolean().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("trickplay_size_check", sql`${t.sizeBytes} >= 0`),
    check(
      "trickplay_dimensions_check",
      sql`${t.width} > 0 and ${t.height} > 0 and ${t.columns} > 0 and ${t.rows} > 0 and ${t.count} > 0 and ${t.intervalSeconds} > 0`,
    ),
  ],
)

export type TrickplayRow = typeof trickplay.$inferSelect

export type { SegmentSource }
export type StoredSegment = StoredMediaSegment

/**
 * What the server found in an episode: its intro, credits, recap, and
 * preview, from the chapters or from audio it shares with the other
 * episodes of its season. A file whose size or time differs from the
 * row's has changed and gets looked at again, as does one looked at by an
 * older `version` of the search.
 */
export const mediaSegments = pgTable(
  "media_segments",
  {
    mediaItemId: uuid()
      .primaryKey()
      .references(() => mediaItem.id, { onDelete: "cascade" }),
    /** The file the segments were found in. */
    sizeBytes: bigint({ mode: "number" }).notNull(),
    modifiedAt: instant().notNull(),
    version: integer().notNull(),
    segments: jsonb().$type<StoredSegment[]>().notNull(),
    /**
     * The other episodes its audio was compared with. One compared with
     * fewer than it could be, as the first of a season, is looked at again
     * when another arrives.
     */
    peers: integer().notNull(),
    analyzedAt: createdAt(),
  },
  (t) => [
    check(
      "media_segments_bounds_check",
      sql`${t.sizeBytes} >= 0 and ${t.version} > 0 and ${t.peers} >= 0`,
    ),
  ],
)

export type MediaSegmentsRow = typeof mediaSegments.$inferSelect
