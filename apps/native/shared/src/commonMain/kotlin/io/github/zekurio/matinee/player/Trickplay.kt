package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.api.Trickplay
import kotlin.math.floor
import kotlin.math.max

data class TrickplayCell(
    val tile: Int,
    val column: Int,
    val row: Int,
    val width: Int,
    val height: Int,
    val columns: Int,
    val rows: Int,
)

fun trickplayCell(images: Trickplay, seconds: Double): TrickplayCell? {
    if (images.count <= 0 || images.intervalSeconds <= 0.0) return null
    val index = floor(seconds / images.intervalSeconds).toInt().coerceIn(0, images.count - 1)
    val cols = max(1, images.columns)
    val rows = max(1, images.rows)
    val perTile = cols * rows
    val tile = index / perTile
    val local = index % perTile
    return TrickplayCell(
        tile = tile,
        column = local % cols,
        row = local / cols,
        width = images.width,
        height = images.height,
        columns = cols,
        rows = rows,
    )
}
