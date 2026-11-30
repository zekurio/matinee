package io.github.zekurio.matinee.launcher

import io.github.zekurio.matinee.platform.WatchNextProgram

/** A row of ours in the launcher's table: its id there, whether the person hid it, and its columns as text. */
internal data class WatchNextRow(
    val id: Long,
    val browsable: Boolean,
    val engagementMillis: Long?,
    val values: Map<String, String?>,
)

/**
 * What the app remembers between syncs, by file: when the card the person
 * removed was last watched, and what it published with which watch time.
 */
internal data class WatchNextMemory(
    val dismissed: Map<String, Long> = emptyMap(),
    val published: Map<String, Long> = emptyMap(),
)

internal typealias WatchNextColumns = Map<String, Any?>

internal data class WatchNextPlan(
    val delete: List<Long>,
    val insert: List<WatchNextColumns>,
    val update: List<Pair<Long, WatchNextColumns>>,
    val memory: WatchNextMemory,
)

internal fun WatchNextProgram.watchedAfter(dismissedAt: Long): Boolean {
    val engagement = engagementMillis
    return (positionMillis ?: 0) > 0 && engagement != null && engagement > dismissedAt
}

internal fun planWatchNext(
    rows: Map<String, WatchNextRow>,
    memory: WatchNextMemory,
    programs: List<WatchNextProgram>,
    columns: (WatchNextProgram) -> WatchNextColumns,
): WatchNextPlan {
    val dismissed = memory.dismissed.toMutableMap()
    for ((itemId, row) in rows) {
        if (!row.browsable && itemId !in dismissed) dismissed[itemId] = row.engagementMillis ?: NEVER
    }
    for ((itemId, engagement) in memory.published) {
        if (itemId !in rows && itemId !in dismissed) dismissed[itemId] = engagement
    }
    val wanted = programs.map { it.itemId }.toSet()
    val delete = rows.filterKeys { it !in wanted }.values.map { it.id }.toMutableList()
    val published = rows.filterKeys { it in wanted }.mapValues { it.value.engagementMillis ?: NEVER }.toMutableMap()
    val insert = mutableListOf<WatchNextColumns>()
    val update = mutableListOf<Pair<Long, WatchNextColumns>>()
    for (program in programs.distinctBy { it.itemId }) {
        var row = rows[program.itemId]
        val dismissedAt = dismissed[program.itemId]
        if (dismissedAt != null) {
            if (!program.watchedAfter(dismissedAt)) continue
            row?.let { delete += it.id }
            row = null
            dismissed -= program.itemId
        }
        val values = columns(program)
        if (row == null) {
            insert += values
        } else if (values.any { (name, value) -> row.values[name] != value?.toString() }) {
            update += row.id to values
        }
        published[program.itemId] = program.engagementMillis ?: NEVER
    }
    return WatchNextPlan(delete, insert, update, WatchNextMemory(dismissed, published))
}

private const val NEVER = -1L
