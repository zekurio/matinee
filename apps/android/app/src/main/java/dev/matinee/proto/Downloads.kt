package dev.matinee.proto

import android.content.Context
import android.os.StatFs
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.WavyProgressIndicatorDefaults
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/*
 * Downloads: the phone's own shelf. A storage bar says how much of the phone
 * Matinee has, what's still arriving sits above what's already here, and the
 * finished ones are grouped by show, so a season reads as a season.
 */

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun DownloadsScreen(contentPadding: PaddingValues, onPlayLocal: (DownloadEntry) -> Unit) {
    val context = LocalContext.current
    // The index is a few kilobytes, so it is read before the first frame: no spinner, no flash.
    remember(context) { DownloadStore.init(context) }

    val all = DownloadStore.entries
    val active = all.filter { it.state == "downloading" || it.state == "queued" }
    val failed = all.filter { it.state == "failed" }
    val done = all.filter { it.state == "done" }
    // Bytes on disk, including what a running transfer has already written.
    val stored = all.sumOf { it.bytes }
    val storage = remember(stored) { storageSummary(context, stored) }
    val remove: (String) -> Unit = { DownloadStore.remove(context, it) }

    if (all.isEmpty()) {
        DownloadsEmpty()
        return
    }

    val groups = groupByShow(done)
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = contentPadding.calculateBottomPadding() + 24.dp),
    ) {
        item(key = "header") { DownloadsHeader(active, done) }
        item(key = "storage") { StorageCard(storage, Modifier.padding(top = 12.dp)) }

        if (active.isNotEmpty()) {
            item(key = "active-header") {
                Spacer(Modifier.height(8.dp))
                SectionHeader(androidx.compose.ui.res.stringResource(R.string.downloads_section_downloading), onMore = null)
            }
            items(active, key = { "active-${it.itemId}" }) { entry ->
                ActiveRow(entry, onRemove = { remove(entry.itemId) })
            }
        }

        if (failed.isNotEmpty()) {
            item(key = "failed-header") {
                Spacer(Modifier.height(8.dp))
                SectionHeader(androidx.compose.ui.res.stringResource(R.string.downloads_section_failed), onMore = null)
            }
            items(failed, key = { "failed-${it.itemId}" }) { entry ->
                FailedRow(
                    entry = entry,
                    onRetry = { DownloadStore.retry(context, entry.itemId) },
                    onRemove = { remove(entry.itemId) },
                )
            }
        }

        if (groups.isNotEmpty()) {
            item(key = "done-header") {
                Spacer(Modifier.height(8.dp))
                SectionHeader(androidx.compose.ui.res.stringResource(R.string.downloads_section_done))
            }
            groups.forEach { group ->
                item(key = "group-${group.titleId}") { GroupHeader(group) }
                items(group.entries, key = { "done-${it.itemId}" }) { entry ->
                    SwipeToRemove(onRemove = { remove(entry.itemId) }) {
                        DoneRow(entry, showName = group.isShow, onPlay = { onPlayLocal(entry) })
                    }
                }
            }
        }
    }
}

// ---- The top ----

@Composable
private fun DownloadsHeader(active: List<DownloadEntry>, done: List<DownloadEntry>) {
    val scheme = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().statusBarsPadding()) {
        DownloadsTitle()
        val downloading = androidx.compose.ui.res.pluralStringResource(R.plurals.downloads_downloading_count, active.size, active.size)
        val downloaded = androidx.compose.ui.res.pluralStringResource(R.plurals.downloads_count, done.size, done.size)
        val line = listOfNotNull(
            downloading.takeIf { active.isNotEmpty() },
            downloaded.takeIf { done.isNotEmpty() },
            done.sumOf { it.bytes }.takeIf { it > 0 }?.let(::bytesText),
        ).joinToString(" · ")
        Text(
            line.ifEmpty { androidx.compose.ui.res.stringResource(R.string.downloads_ready_offline) },
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
    }
}

/** The tab's title row, the same as every other tab's: name on the left, your avatar on the right. */
@Composable
private fun DownloadsTitle() {
    Row(
        Modifier.fillMaxWidth().height(64.dp).padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(androidx.compose.ui.res.stringResource(R.string.downloads_title), style = MaterialTheme.typography.headlineLarge, modifier = Modifier.weight(1f))
        AccountAvatar()
    }
}

/** How the phone's space is spent: Matinee's downloads, other apps, and what's free. */
private data class StorageSummary(val total: Long, val free: Long, val matinee: Long) {
    val other: Long get() = (total - free - matinee).coerceAtLeast(0)
    val used: Long get() = total - free
}

private fun storageSummary(context: Context, matinee: Long): StorageSummary {
    val fs = StatFs(context.filesDir.absolutePath)
    val total = fs.blockCountLong * fs.blockSizeLong
    val free = fs.availableBlocksLong * fs.blockSizeLong
    return StorageSummary(total, free, matinee.coerceIn(0, (total - free).coerceAtLeast(0)))
}

@Composable
private fun StorageCard(storage: StorageSummary, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerLow)
            .padding(16.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text(
                androidx.compose.ui.res.stringResource(R.string.downloads_storage_used, bytesText(storage.used)),
                style = MaterialTheme.typography.titleMedium,
                modifier = Modifier.weight(1f),
            )
            Text(
                androidx.compose.ui.res.stringResource(R.string.downloads_storage_free, bytesText(storage.free)),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
        Spacer(Modifier.height(10.dp))
        Row(
            Modifier.fillMaxWidth().height(12.dp),
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Segment(storage.matinee.toFloat(), scheme.primary)
            Segment(storage.other.toFloat(), scheme.secondaryContainer)
            Segment(storage.free.toFloat(), scheme.surfaceContainerHighest)
        }
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Legend("Matinee", bytesText(storage.matinee), scheme.primary, Modifier.weight(1f))
            Legend(androidx.compose.ui.res.stringResource(R.string.downloads_storage_other_apps), bytesText(storage.other), scheme.secondaryContainer, Modifier.weight(1f))
            Legend(androidx.compose.ui.res.stringResource(R.string.downloads_storage_free_legend), bytesText(storage.free), scheme.surfaceContainerHighest, Modifier.weight(1f))
        }
    }
}

@Composable
private fun RowScope.Segment(weight: Float, color: Color) {
    Box(
        Modifier.weight(weight.coerceAtLeast(0.001f))
            .fillMaxHeight()
            .clip(RoundedCornerShape(999.dp))
            .background(color),
    )
}

@Composable
private fun Legend(label: String, value: String, dot: Color, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(dot))
            Spacer(Modifier.width(6.dp))
            Text(
                label,
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(value, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

// ---- Arriving ----

/** A transfer, or one waiting for its turn: wavy while bytes move, flat while nothing does. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ActiveRow(entry: DownloadEntry, onRemove: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val fraction = if (entry.estimatedBytes > 0) {
        (entry.bytes.toFloat() / entry.estimatedBytes).coerceIn(0f, 1f)
    } else {
        0f
    }
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(96.dp, 54.dp).clip(RoundedCornerShape(12.dp))) {
            ArtImage(entry.art, Modifier.matchParentSize(), size = "thumb")
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(entry.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            entry.subtitle?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.height(8.dp))
            if (entry.state == "downloading") {
                LinearWavyProgressIndicator(
                    progress = { fraction },
                    modifier = Modifier.fillMaxWidth().height(WavyProgressIndicatorDefaults.LinearContainerHeight),
                    color = scheme.primary,
                    trackColor = scheme.surfaceContainerHighest,
                )
            } else {
                // Nothing is moving yet, so the bar stays still and the line says what it waits for.
                LinearProgressIndicator(
                    progress = { fraction },
                    modifier = Modifier.fillMaxWidth().height(4.dp),
                    color = scheme.outline,
                    trackColor = scheme.surfaceContainerHighest,
                    strokeCap = StrokeCap.Round,
                    gapSize = 3.dp,
                )
            }
            Spacer(Modifier.height(6.dp))
            Text(
                progressLine(entry),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = onRemove) { Icon(Icons.Filled.Close, contentDescription = androidx.compose.ui.res.stringResource(R.string.downloads_stop)) }
    }
}

private fun progressLine(entry: DownloadEntry): String = when {
    entry.state == "queued" && entry.bytes > 0 && entry.estimatedBytes > 0 ->
        AppText.get(R.string.downloads_waiting_to_resume, percent(entry.bytes, entry.estimatedBytes))
    entry.state == "queued" && entry.wifiOnly -> AppText.get(R.string.downloads_waiting_for_wifi)
    entry.state == "queued" -> AppText.get(R.string.downloads_queued)
    entry.estimatedBytes <= 0 -> bytesText(entry.bytes)
    else -> AppText.get(
        R.string.downloads_progress,
        percent(entry.bytes, entry.estimatedBytes),
        bytesText(entry.bytes),
        bytesText(entry.estimatedBytes),
    )
}

@Composable
private fun FailedRow(entry: DownloadEntry, onRetry: () -> Unit, onRemove: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerLow)
            .padding(start = 12.dp, top = 12.dp, end = 8.dp, bottom = 4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(72.dp, 40.dp).clip(RoundedCornerShape(10.dp))) {
                ArtImage(entry.art, Modifier.matchParentSize(), size = "thumb")
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(entry.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                entry.subtitle?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    entry.error ?: androidx.compose.ui.res.stringResource(R.string.downloads_failed),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.error,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = onRemove) { Text(androidx.compose.ui.res.stringResource(R.string.downloads_remove)) }
            TextButton(onClick = onRetry) { Text(androidx.compose.ui.res.stringResource(R.string.common_try_again)) }
        }
    }
}

// ---- Here ----

private data class DownloadGroup(
    val titleId: String,
    val name: String,
    val entries: List<DownloadEntry>,
) {
    /** Episodes carry a subtitle; a film doesn't, and its name says what it is. */
    val isShow: Boolean get() = entries.any { it.subtitle != null }
    val bytes: Long get() = entries.sumOf { it.bytes }
}

private fun groupByShow(done: List<DownloadEntry>): List<DownloadGroup> {
    val order = LinkedHashMap<String, MutableList<DownloadEntry>>()
    done.forEach { entry -> order.getOrPut(entry.titleId) { mutableListOf() }.add(entry) }
    return order.map { (titleId, entries) ->
        DownloadGroup(titleId, entries.first().name, entries.sortedBy { episodeKey(it.subtitle) })
    }
}

/** "S3 E10" sorts after "S3 E9", which a plain compare gets wrong. German codes read "S3 F10". */
private fun episodeKey(subtitle: String?): Int {
    val code = subtitle?.let { CODE.find(it) } ?: return 0
    val season = code.groupValues[1].toIntOrNull() ?: 0
    val episode = code.groupValues[2].toIntOrNull() ?: 0
    return season * 1000 + episode
}

private val CODE = Regex("S(\\d+) [EF](\\d+)")

@Composable
private fun GroupHeader(group: DownloadGroup) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            group.name,
            style = MaterialTheme.typography.titleMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            listOfNotNull(
                androidx.compose.ui.res.pluralStringResource(R.plurals.downloads_episode_count, group.entries.size, group.entries.size).takeIf { group.isShow },
                bytesText(group.bytes),
            ).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall,
            color = scheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

/** One episode, or one film, already here. Tapping it plays from this phone. */
@Composable
private fun DoneRow(entry: DownloadEntry, showName: Boolean, onPlay: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth()
            // Opaque, so the delete layer under it only shows while it's swiped.
            .background(scheme.surface)
            .clip(RoundedCornerShape(12.dp))
            .clickable(onClickLabel = androidx.compose.ui.res.stringResource(R.string.downloads_play_offline), onClick = onPlay)
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(96.dp, 54.dp).clip(RoundedCornerShape(12.dp))) {
            ArtImage(entry.art, Modifier.matchParentSize(), size = "thumb")
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                if (showName) entry.subtitle ?: entry.name else entry.name,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                doneLine(entry, showName),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.width(8.dp))
        Box(
            Modifier.size(36.dp).clip(CircleShape).background(scheme.secondaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.Filled.PlayArrow,
                contentDescription = null,
                tint = scheme.onSecondaryContainer,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

private fun doneLine(entry: DownloadEntry, showName: Boolean): String {
    val length = entry.durationSeconds?.takeIf { it > 0 }?.let(::minutesText)
    return if (showName) {
        listOfNotNull(bytesText(entry.bytes), length, entry.quality).joinToString(" · ")
    } else {
        listOfNotNull(AppText.get(R.string.common_movie), length, bytesText(entry.bytes), entry.quality).joinToString(" · ")
    }
}

/** Swiping a finished download away deletes it from the phone and from the server. */
@Composable
private fun SwipeToRemove(onRemove: () -> Unit, content: @Composable () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val state = rememberSwipeToDismissBoxState()
    SwipeToDismissBox(
        state = state,
        enableDismissFromStartToEnd = false,
        onDismiss = { onRemove() },
        backgroundContent = {
            if (state.dismissDirection != androidx.compose.material3.SwipeToDismissBoxValue.EndToStart) return@SwipeToDismissBox
            Box(
                Modifier.fillMaxWidth().fillMaxHeight()
                    .padding(horizontal = 16.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(scheme.errorContainer)
                    .padding(horizontal = 24.dp),
                contentAlignment = Alignment.CenterEnd,
            ) {
                Icon(Icons.Filled.Delete, contentDescription = null, tint = scheme.onErrorContainer)
            }
        },
    ) {
        content()
    }
}

// ---- Nothing yet ----

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DownloadsEmpty() {
    val scheme = MaterialTheme.colorScheme
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        DownloadsTitle()
        Column(
            Modifier.fillMaxWidth().weight(1f).padding(horizontal = 32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                Modifier.size(96.dp).clip(MaterialShapes.Sunny.toShape()).background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    Icons.Filled.Download,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(44.dp),
                )
            }
            Spacer(Modifier.height(24.dp))
            Text(
                androidx.compose.ui.res.stringResource(R.string.downloads_empty_title),
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                androidx.compose.ui.res.stringResource(R.string.downloads_empty_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
    }
}

// ---- Words and numbers ----

private const val KB = 1024.0
private const val MB = KB * 1024
private const val GB = MB * 1024

/** 612 MB, 1.4 GB: a decimal until the number is big enough not to need one. */
private fun bytesText(bytes: Long): String {
    val value = bytes.coerceAtLeast(0).toDouble()
    return when {
        value >= GB -> size(value / GB, R.string.downloads_gb)
        value >= MB -> size(value / MB, R.string.downloads_mb)
        value >= KB -> size(value / KB, R.string.downloads_kb)
        else -> AppText.get(R.string.downloads_b, bytes.coerceAtLeast(0).toString())
    }
}

private fun size(value: Double, unit: Int): String =
    AppText.get(unit, if (value >= 100) value.roundToInt().toString() else oneDecimal(value))

private fun percent(bytes: Long, total: Long): Int =
    (bytes * 100.0 / total).roundToInt().coerceIn(0, 100)

/** 141 becomes "2 h 21 min", 41 becomes "41 min". */
private fun minutesText(seconds: Double): String {
    val minutes = (seconds / 60).roundToInt().coerceAtLeast(1)
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> AppText.get(R.string.downloads_minutes, rest)
        rest == 0 -> AppText.get(R.string.downloads_hours, hours)
        else -> AppText.get(R.string.downloads_hours_minutes, hours, rest)
    }
}

