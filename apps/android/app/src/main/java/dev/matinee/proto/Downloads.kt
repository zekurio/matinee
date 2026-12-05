package dev.matinee.proto

import android.content.Context
import android.os.StatFs
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.WavyProgressIndicatorDefaults
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import dev.matinee.core.AppText
import dev.matinee.core.Artwork
import dev.matinee.core.R as CoreR
import dev.matinee.core.formatMinutes
import dev.matinee.core.oneDecimal
import dev.matinee.core.runtimeMinutes
import dev.matinee.core.seasonName
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/*
 * Downloads: the phone's own shelf. What's still arriving or stuck sits at the
 * top; under it each title has one row. A film plays from its row, and a show
 * opens a page of its episodes by season.
 */

/**
 * Deletes downloads with a moment to take it back. They vanish from the lists
 * at once and are only deleted when the snackbar goes, so the files stay until
 * then. The app holds one, so the snackbar outlives the page it came from.
 */
class DownloadUndo(private val context: Context, val host: SnackbarHostState, private val scope: CoroutineScope) {
    fun remove(keys: List<String>) {
        if (keys.isEmpty()) return
        // Only ones still on their way: that stops them rather than deleting anything finished.
        val wanted = keys.toSet()
        val canceling = DownloadStore.activeEntries.filter { it.key in wanted }
            .all { it.state == DownloadStore.QUEUED || it.state == DownloadStore.DOWNLOADING }
        DownloadStore.hide(keys)
        // A second delete settles the first at once rather than waiting behind it.
        host.currentSnackbarData?.dismiss()
        scope.launch {
            var undone = false
            try {
                undone = host.showSnackbar(
                    message = AppText.plural(
                        if (canceling) R.plurals.downloads_canceled else R.plurals.downloads_deleted,
                        keys.size,
                        keys.size,
                    ),
                    actionLabel = AppText.get(R.string.downloads_undo),
                    duration = SnackbarDuration.Long,
                ) == SnackbarResult.ActionPerformed
            } finally {
                // Also when the app goes away mid-snackbar: what was deleted stays deleted.
                if (undone) DownloadStore.restore(keys) else DownloadStore.remove(context, keys)
            }
        }
    }
}

val LocalDownloadUndo = staticCompositionLocalOf<DownloadUndo> { error("No DownloadUndo") }

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun DownloadsScreen(
    contentPadding: PaddingValues,
    onPlayLocal: (DownloadEntry) -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenShow: (titleId: String, name: String) -> Unit,
    onBrowse: () -> Unit,
) {
    val context = LocalContext.current
    // The index is a few kilobytes, so it is read before the first frame: no spinner, no flash.
    remember(context) { DownloadStore.init(context) }
    val undo = LocalDownloadUndo.current

    val all = DownloadStore.activeEntries.filter { it.key !in DownloadStore.leaving }
    val active = all.filter { it.isArriving }
    val failed = all.filter { it.state == DownloadStore.FAILED }
    val titles = byTitle(all.filter { it.state == DownloadStore.DONE })
    // Bytes on disk, including what a running transfer has already written.
    val stored = all.sumOf { it.bytes }
    val storage = remember(stored) { storageSummary(context, stored) }

    if (all.isEmpty()) {
        DownloadsEmpty(onBrowse)
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = contentPadding.calculateBottomPadding() + 24.dp),
    ) {
        item(key = "header") {
            Column(Modifier.fillMaxWidth().statusBarsPadding()) { DownloadsTitle() }
        }
        item(key = "storage") { StorageLine(storage, Modifier.padding(top = 4.dp, bottom = 8.dp)) }

        unfinished(active, failed, undo, all, onOpenShow)

        if (titles.isNotEmpty()) {
            // A heading only when there's something else to tell it from.
            if (active.isNotEmpty() || failed.isNotEmpty()) {
                item(key = "done-header") {
                    Spacer(Modifier.height(8.dp))
                    SectionHeader(stringResource(R.string.downloads_section_done))
                }
            }
            titles.forEach { title ->
                if (title.isShow) {
                    item(key = "show-${title.titleId}") {
                        SwipeToRemove(onRemove = { undo.remove(title.entries.map { it.key }) }, Modifier.animateItem()) {
                            ShowRow(title, onOpen = { onOpenShow(title.titleId, title.name) })
                        }
                    }
                } else {
                    // A film downloaded in two versions keeps both rows, each saying which it is.
                    val versions = title.entries.size > 1
                    items(title.entries, key = { "film-${it.key}" }) { entry ->
                        SwipeToRemove(onRemove = { undo.remove(listOf(entry.key)) }, Modifier.animateItem()) {
                            DownloadRow(
                                art = entry.art,
                                title = entry.name,
                                line = detailLine(entry, withVersion = versions),
                                onClick = { onPlayLocal(entry) },
                                onClickLabel = stringResource(R.string.downloads_play_offline),
                            ) {
                                RowMenu(onOpenTitle = { onOpenTitle(entry.titleId) }, onDelete = { undo.remove(listOf(entry.key)) })
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * One show's downloaded episodes, by season, with any still on their way at
 * the top. Deleting the last one goes back to the list, where the undo still is.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun DownloadedShowScreen(
    titleId: String,
    name: String,
    onBack: () -> Unit,
    onPlayLocal: (DownloadEntry) -> Unit,
    onOpenTitle: (String) -> Unit,
) {
    val context = LocalContext.current
    remember(context) { DownloadStore.init(context) }
    val undo = LocalDownloadUndo.current

    val mine = DownloadStore.activeEntries.filter { it.titleId == titleId && it.key !in DownloadStore.leaving }
    val active = mine.filter { it.isArriving }
        .sortedWith(compareBy<DownloadEntry>({ it.state != DownloadStore.DOWNLOADING }, { it.queuedAt }).then(EpisodeOrder))
    val failed = mine.filter { it.state == DownloadStore.FAILED }.sortedWith(EpisodeOrder)
    val done = mine.filter { it.state == DownloadStore.DONE }.sortedWith(EpisodeOrder)
    val seasons = done.groupBy { it.season }

    // Once only: the page may still be on screen for its exit while the list shows under it.
    var left by remember { mutableStateOf(false) }
    LaunchedEffect(mine.isEmpty()) {
        if (mine.isEmpty() && !left) {
            left = true
            onBack()
        }
    }

    val list = rememberLazyListState()
    val scrolled by remember { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > 0 } }
    val barColor by animateColorAsState(
        if (scrolled) MaterialTheme.colorScheme.surfaceContainer else MaterialTheme.colorScheme.surface,
        label = "bar",
    )
    Scaffold(
        containerColor = MaterialTheme.colorScheme.surface,
        topBar = {
            BackBar(
                title = name,
                // What's here; before any of it is, what's on its way or stuck.
                subtitle = if (done.isNotEmpty()) {
                    listOf(
                        pluralStringResource(R.plurals.downloads_episode_count, done.size, done.size),
                        bytesText(done.sumOf { it.bytes }),
                    )
                } else {
                    listOfNotNull(
                        active.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.downloads_summary_arriving, it, it) },
                        failed.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.downloads_summary_failed, it, it) },
                    )
                }.joinToString(" · "),
                onBack = onBack,
                modifier = Modifier.background(barColor),
                // The name leads to the show's page, so there's no menu just for that.
                onTitleClick = { onOpenTitle(titleId) },
                titleClickLabel = stringResource(R.string.downloads_open_title),
            ) {
                IconButton(onClick = { undo.remove(mine.map { it.key }) }) {
                    Icon(Icons.Outlined.Delete, contentDescription = stringResource(R.string.downloads_delete_all))
                }
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            state = list,
            contentPadding = PaddingValues(top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding() + 24.dp),
        ) {
            // One show's page: its episodes stay rows of their own.
            unfinished(active, failed, undo, mine, onOpenShow = null)
            seasons.forEach { (season, episodes) ->
                if (season != null) {
                    item(key = "season-$season") {
                        Row(Modifier.animateItem(), verticalAlignment = Alignment.CenterVertically) {
                            SectionHeader(
                                // Season 0 is Specials here, as on the show's page and in the sheet.
                                if (season == 0) stringResource(CoreR.string.title_specials) else seasonName(null, season),
                                Modifier.weight(1f),
                            )
                            IconButton(onClick = { undo.remove(episodes.map { it.key }) }, modifier = Modifier.padding(end = 4.dp)) {
                                Icon(
                                    Icons.Outlined.Delete,
                                    contentDescription = stringResource(R.string.downloads_delete_season),
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
                items(episodes, key = { "episode-${it.key}" }) { entry ->
                    SwipeToRemove(onRemove = { undo.remove(listOf(entry.key)) }, Modifier.animateItem()) {
                        DownloadRow(
                            art = entry.art,
                            title = entry.episodeTitle,
                            line = detailLine(entry, withVersion = false),
                            onClick = { onPlayLocal(entry) },
                            onClickLabel = stringResource(R.string.downloads_play_offline),
                        ) {
                            // Only one thing to do here, so it's a button rather than a menu of one.
                            IconButton(onClick = { undo.remove(listOf(entry.key)) }) {
                                Icon(
                                    Icons.Outlined.Delete,
                                    contentDescription = stringResource(R.string.downloads_delete),
                                    // Quieter than the page's delete-all above it.
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * What's still arriving and what didn't finish, each under its own heading. With [onOpenShow], a
 * show with several episodes in either takes one row that opens it, so a whole season queued
 * doesn't fill the tab; [mine] are all the profile's downloads, to count the batch against.
 */
private fun LazyListScope.unfinished(
    active: List<DownloadEntry>,
    failed: List<DownloadEntry>,
    undo: DownloadUndo,
    mine: List<DownloadEntry>,
    onOpenShow: ((titleId: String, name: String) -> Unit)?,
) {
    if (active.isNotEmpty()) {
        item(key = "active-header") {
            SectionHeader(stringResource(R.string.downloads_section_downloading), Modifier.animateItem())
        }
        grouped(active, onOpenShow != null).forEach { group ->
            if (group.size > 1 && onOpenShow != null) {
                val first = group.first()
                item(key = "active-show-${first.titleId}") {
                    ActiveGroupRow(
                        arriving = group,
                        done = mine.filter { it.titleId == first.titleId && it.state == DownloadStore.DONE },
                        onOpen = { onOpenShow(first.titleId, first.name) },
                        onStop = { undo.remove(group.map { it.key }) },
                        modifier = Modifier.animateItem(),
                    )
                }
            } else {
                items(group, key = { "active-${it.key}" }) { entry ->
                    ActiveRow(entry, inShow = onOpenShow == null, onRemove = { undo.remove(listOf(entry.key)) }, Modifier.animateItem())
                }
            }
        }
    }
    if (failed.isNotEmpty()) {
        item(key = "failed-header") {
            Spacer(Modifier.height(8.dp))
            SectionHeader(stringResource(R.string.downloads_section_failed), Modifier.animateItem())
        }
        grouped(failed, onOpenShow != null).forEach { group ->
            if (group.size > 1 && onOpenShow != null) {
                val first = group.first()
                item(key = "failed-show-${first.titleId}") {
                    val context = LocalContext.current
                    FailedGroupRow(
                        entries = group,
                        onOpen = { onOpenShow(first.titleId, first.name) },
                        onRetry = { DownloadStore.retry(context, group.map { it.key }) },
                        onRemove = { undo.remove(group.map { it.key }) },
                        modifier = Modifier.animateItem(),
                    )
                }
            } else {
                items(group, key = { "failed-${it.key}" }) { entry ->
                    val context = LocalContext.current
                    FailedRow(
                        entry = entry,
                        inShow = onOpenShow == null,
                        onRetry = { DownloadStore.retry(context, entry.key) },
                        onRemove = { undo.remove(listOf(entry.key)) },
                        modifier = Modifier.animateItem(),
                    )
                }
            }
        }
    }
}

/**
 * [entries] in runs to show: a show's episodes together where its first one stands, a film on
 * its own. Without [byShow], each entry is a run of one.
 */
private fun grouped(entries: List<DownloadEntry>, byShow: Boolean): List<List<DownloadEntry>> {
    if (!byShow) return entries.map { listOf(it) }
    val runs = LinkedHashMap<String, MutableList<DownloadEntry>>()
    entries.forEach { entry ->
        val isEpisode = entry.season != null || entry.episode != null || entry.subtitle != null
        runs.getOrPut(if (isEpisode) "show:${entry.titleId}" else "film:${entry.key}") { mutableListOf() }.add(entry)
    }
    return runs.values.map { run -> run.sortedWith(EpisodeOrder) }
}

// ---- The top ----

/** The tab's title row, the same as every other tab's: name on the left, your avatar on the right. */
@Composable
private fun DownloadsTitle() {
    Row(
        Modifier.fillMaxWidth().height(64.dp).padding(start = 16.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(stringResource(R.string.downloads_title), style = MaterialTheme.typography.headlineLarge, modifier = Modifier.weight(1f))
        AccountAvatar()
    }
}

/** How the phone's space is spent: Matinee's downloads, other apps, and what's free. */
private data class StorageSummary(val total: Long, val free: Long, val matinee: Long) {
    val other: Long get() = (total - free - matinee).coerceAtLeast(0)
}

private fun storageSummary(context: Context, matinee: Long): StorageSummary {
    val fs = StatFs(context.filesDir.absolutePath)
    val total = fs.blockCountLong * fs.blockSizeLong
    val free = fs.availableBlocksLong * fs.blockSizeLong
    return StorageSummary(total, free, matinee.coerceIn(0, (total - free).coerceAtLeast(0)))
}

/**
 * A thin bar and its key: Matinee's share, other apps', and what's free, each named beside a dot
 * of its color, in the bar's order.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StorageLine(storage: StorageSummary, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val matineeColor = scheme.primary
    val otherColor = scheme.onSurfaceVariant.copy(alpha = .45f)
    val freeColor = scheme.surfaceContainerHighest
    Column(modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        BoxWithConstraints(Modifier.fillMaxWidth().height(6.dp)) {
            val total = storage.total.coerceAtLeast(1).toFloat()
            val gap = 2.dp
            // Never thinner than a dot, so a few hundred megabytes on a big phone still shows.
            val matinee = if (storage.matinee > 0) maxOf(maxWidth * (storage.matinee / total), 6.dp) else 0.dp
            val other = min(maxWidth * (storage.other / total), maxWidth - matinee - gap * 3)
            Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                if (storage.matinee > 0) Bar(Modifier.width(matinee), matineeColor)
                Bar(Modifier.width(other.coerceAtLeast(0.dp)), otherColor)
                Bar(Modifier.weight(1f), freeColor)
            }
        }
        Spacer(Modifier.height(8.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            StorageKey(matineeColor, stringResource(R.string.downloads_storage_matinee, bytesText(storage.matinee)))
            StorageKey(otherColor, stringResource(R.string.downloads_storage_other, bytesText(storage.other)))
            StorageKey(freeColor, stringResource(R.string.downloads_storage_free, bytesText(storage.free)))
        }
    }
}

@Composable
private fun StorageKey(color: androidx.compose.ui.graphics.Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(RoundedCornerShape(999.dp)).background(color))
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun Bar(modifier: Modifier, color: androidx.compose.ui.graphics.Color) {
    Box(modifier.fillMaxHeight().clip(RoundedCornerShape(999.dp)).background(color))
}

// ---- Arriving ----

/**
 * A download's bar: wavy while bytes move, flat and grey while nothing does, so the line under
 * it says what it waits for. Both take the same height, so a row doesn't shift when its turn
 * comes, and neither draws the dot at the track's end, like the app's other bars.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ArrivingBar(fraction: Float, moving: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Box(
        Modifier.fillMaxWidth().height(WavyProgressIndicatorDefaults.LinearContainerHeight),
        contentAlignment = Alignment.Center,
    ) {
        if (moving) {
            LinearWavyProgressIndicator(
                progress = { fraction },
                modifier = Modifier.fillMaxSize(),
                color = scheme.primary,
                trackColor = scheme.surfaceContainerHighest,
                stopSize = 0.dp,
                // The default lies flat under 10 % and past 95 %, which looks stuck on a batch's
                // first episodes; while bytes move, the bar waves.
                amplitude = { 1f },
            )
        } else {
            LinearProgressIndicator(
                progress = { fraction },
                modifier = Modifier.fillMaxWidth().height(4.dp),
                color = scheme.outline,
                trackColor = scheme.surfaceContainerHighest,
                strokeCap = StrokeCap.Round,
                gapSize = 3.dp,
                drawStopIndicator = {},
            )
        }
    }
}

/**
 * A transfer, or one waiting for its turn: wavy while bytes move, flat while nothing does. [inShow]
 * is the show's own page, already titled with its name, so the row leads with the episode.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ActiveRow(entry: DownloadEntry, inShow: Boolean, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val fraction = entry.fraction ?: 0f
    Row(
        modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(96.dp, 54.dp).clip(RoundedCornerShape(12.dp))) {
            ArtImage(entry.art, Modifier.matchParentSize(), size = "thumb")
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            RowHeading(entry, inShow)
            Spacer(Modifier.height(8.dp))
            ArrivingBar(fraction, moving = entry.state == "downloading")
            Spacer(Modifier.height(6.dp))
            // The app's own words ("Wartet auf Fortsetzung · 45 %"), so they wrap rather than cut.
            Text(
                progressLine(entry),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
        IconButton(onClick = onRemove) { Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.downloads_cancel)) }
    }
}

/**
 * A show's episodes on their way, as one row: the one in hand, a bar for the whole batch, and
 * how far the batch has come. Tapping opens the show's page; the cross stops them all.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ActiveGroupRow(
    arriving: List<DownloadEntry>,
    done: List<DownloadEntry>,
    onOpen: () -> Unit,
    onStop: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val moving = arriving.firstOrNull { it.state == DownloadStore.DOWNLOADING }
    val current = moving ?: arriving.minByOrNull { it.queuedAt } ?: arriving.first()
    // The batch: what's on its way, and what came in since the oldest of it was asked for.
    val since = arriving.minOf { it.queuedAt }
    val finished = done.filter { it.queuedAt >= since }
    val count = finished.size + arriving.size
    val fraction = ((finished.size + arriving.sumOf { (it.fraction ?: 0f).toDouble() }) / count).toFloat().coerceIn(0f, 1f)
    val have = finished.sumOf { it.bytes } + arriving.sumOf { it.bytes }
    val total = finished.sumOf { it.bytes } + arriving.sumOf { maxOf(it.expectedBytes ?: it.estimatedBytes, it.bytes) }
    val line = listOfNotNull(
        // The one in hand, or the next to go: never "0 of 4" while the first comes in.
        stringResource(R.string.downloads_group_position, finished.size + 1, count),
        when {
            moving != null && total > 0 -> stringResource(R.string.downloads_bytes_of, bytesText(have), bytesText(total))
            moving != null -> bytesText(have)
            DevicePrefs.downloadWifiOnly && !DownloadStore.transferring -> stringResource(R.string.downloads_waiting_for_wifi)
            else -> stringResource(R.string.downloads_queued)
        },
    ).joinToString(" · ")
    Row(
        modifier.fillMaxWidth()
            .clickable(onClickLabel = stringResource(R.string.downloads_open_show), onClick = onOpen)
            .padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(96.dp, 54.dp).clip(RoundedCornerShape(12.dp))) {
            ArtImage(current.titleArt ?: current.art, Modifier.matchParentSize(), size = "thumb")
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(current.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            current.subtitle?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.height(8.dp))
            ArrivingBar(fraction, moving = moving != null)
            Spacer(Modifier.height(6.dp))
            Text(line, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
        IconButton(onClick = onStop) { Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.downloads_cancel_all)) }
    }
}

/**
 * What an unfinished row leads with: the title and, for an episode, its code and name under it.
 * On the show's own page, the episode alone, as the finished rows there have it.
 */
@Composable
private fun RowHeading(entry: DownloadEntry, inShow: Boolean) {
    val subtitle = entry.subtitle
    Text(
        if (inShow && subtitle != null) subtitle else entry.name,
        style = MaterialTheme.typography.titleSmall,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
    if (subtitle != null && !inShow) {
        Text(
            subtitle,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private fun progressLine(entry: DownloadEntry): String {
    val fraction = entry.fraction
    val total = entry.expectedBytes
    return when {
        entry.state == "queued" && entry.bytes > 0 && fraction != null ->
            AppText.get(R.string.downloads_waiting_to_resume, percent(fraction))
        // Behind a download that's moving, it waits its turn, not for Wi-Fi.
        entry.state == "queued" && DevicePrefs.downloadWifiOnly && !DownloadStore.transferring -> AppText.get(R.string.downloads_waiting_for_wifi)
        entry.state == "queued" -> AppText.get(R.string.downloads_queued)
        fraction == null -> bytesText(entry.bytes)
        total == null -> AppText.get(R.string.downloads_progress_size, percent(fraction), bytesText(entry.bytes))
        else -> AppText.get(R.string.downloads_progress, percent(fraction), bytesText(entry.bytes), bytesText(total))
    }
}

@Composable
private fun FailedRow(entry: DownloadEntry, inShow: Boolean, onRetry: () -> Unit, onRemove: () -> Unit, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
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
                RowHeading(entry, inShow)
                // The whole reason, since it says what to do next.
                Text(
                    entry.error ?: stringResource(R.string.downloads_failed),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.error,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = onRemove) { Text(stringResource(R.string.downloads_delete_short)) }
            TextButton(onClick = onRetry) { Text(stringResource(CoreR.string.common_try_again)) }
        }
    }
}

/** A show's episodes that didn't finish, as one row: how many, the first reason, and both ways out. */
@Composable
private fun FailedGroupRow(
    entries: List<DownloadEntry>,
    onOpen: () -> Unit,
    onRetry: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val first = entries.first()
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(scheme.surfaceContainerLow)
            .clickable(onClickLabel = stringResource(R.string.downloads_open_show), onClick = onOpen)
            .padding(start = 12.dp, top = 12.dp, end = 8.dp, bottom = 4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(72.dp, 40.dp).clip(RoundedCornerShape(10.dp))) {
                ArtImage(first.titleArt ?: first.art, Modifier.matchParentSize(), size = "thumb")
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(first.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    pluralStringResource(R.plurals.downloads_failed_count, entries.size, entries.size),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
                // The first reason, since it likely says what's wrong with the rest.
                Text(
                    entries.firstNotNullOfOrNull { it.error } ?: stringResource(R.string.downloads_failed),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.error,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = onRemove) { Text(stringResource(R.string.downloads_delete_short)) }
            TextButton(onClick = onRetry) { Text(stringResource(CoreR.string.common_try_again)) }
        }
    }
}

// ---- Here ----

private val DownloadEntry.isArriving: Boolean
    get() = state == DownloadStore.DOWNLOADING || state == DownloadStore.QUEUED

/** A title's finished downloads: one film (or its versions), or a show's episodes. */
private data class TitleDownloads(val titleId: String, val name: String, val entries: List<DownloadEntry>) {
    val isShow: Boolean get() = entries.any { it.season != null || it.episode != null || it.subtitle != null }
    val bytes: Long get() = entries.sumOf { it.bytes }

    /** The show's own picture; an entry from before the app kept one has its episode's still. */
    val art: Artwork? get() = entries.firstNotNullOfOrNull { it.titleArt } ?: entries.first().art
}

/** Newest title first, as the downloads came in; a show's episodes in their order. */
private fun byTitle(done: List<DownloadEntry>): List<TitleDownloads> {
    val order = LinkedHashMap<String, MutableList<DownloadEntry>>()
    done.forEach { entry -> order.getOrPut(entry.titleId) { mutableListOf() }.add(entry) }
    return order.map { (titleId, entries) -> TitleDownloads(titleId, entries.first().name, entries.sortedWith(EpisodeOrder)) }
}

/** The episode's own name, which an older entry only kept after the code in its line; null without one. */
internal val DownloadEntry.episodeOwnName: String?
    get() = episodeName ?: subtitle?.substringAfter(" · ", "")?.takeIf { it.isNotBlank() }

/** "4. Low Tide" under its season's heading; the code when there's no name. */
private val DownloadEntry.episodeTitle: String
    get() {
        val name = episodeOwnName
        val number = episode
        return when {
            name != null && number != null -> AppText.get(R.string.title_episode_numbered, number, name)
            name != null -> name
            else -> subtitle ?: this.name
        }
    }

/** "23m · 153 MB · 720p": the same order for a film and an episode, the length as the title pages write it. */
private fun detailLine(entry: DownloadEntry, withVersion: Boolean): String {
    val length = entry.durationSeconds?.takeIf { it > 0 }?.let { formatMinutes(runtimeMinutes(it)) }
    return listOfNotNull(entry.version.takeIf { withVersion }, length, bytesText(entry.bytes), entry.resolution).joinToString(" · ")
}

/** A row that plays or opens on tap, with its menu or a chevron at the end. */
@Composable
private fun DownloadRow(
    art: Artwork?,
    title: String,
    line: String,
    onClick: () -> Unit,
    onClickLabel: String,
    trailing: @Composable () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth()
            // Opaque, so the delete layer under it only shows while it's swiped.
            .background(scheme.surface)
            .clickable(onClickLabel = onClickLabel, onClick = onClick)
            .padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(96.dp, 54.dp).clip(RoundedCornerShape(12.dp))) {
            ArtImage(art, Modifier.matchParentSize(), size = "thumb")
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            // Length, size and quality are the app's words, so they wrap rather than cut.
            Text(line, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
        trailing()
    }
}

/** A show's row: how many episodes and how much they take, and a way into them. */
@Composable
private fun ShowRow(title: TitleDownloads, onOpen: () -> Unit) {
    DownloadRow(
        art = title.art,
        title = title.name,
        line = listOf(
            pluralStringResource(R.plurals.downloads_episode_count, title.entries.size, title.entries.size),
            bytesText(title.bytes),
        ).joinToString(" · "),
        onClick = onOpen,
        onClickLabel = stringResource(R.string.downloads_open_show),
    ) {
        Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
            Icon(
                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

/** A film row's ⋮: to the title's page, and delete. */
@Composable
private fun RowMenu(onOpenTitle: () -> Unit, onDelete: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { open = true }) {
            Icon(Icons.Filled.MoreVert, contentDescription = stringResource(CoreR.string.common_more))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.downloads_open_title)) },
                leadingIcon = { Icon(Icons.Outlined.Info, contentDescription = null) },
                onClick = {
                    open = false
                    onOpenTitle()
                },
            )
            DropdownMenuItem(
                text = { Text(stringResource(R.string.downloads_delete)) },
                leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null) },
                onClick = {
                    open = false
                    onDelete()
                },
            )
        }
    }
}

/** Swiping a finished download away deletes it, with the snackbar's undo. */
@Composable
private fun SwipeToRemove(onRemove: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val state = rememberSwipeToDismissBoxState()
    SwipeToDismissBox(
        state = state,
        modifier = modifier,
        enableDismissFromStartToEnd = false,
        onDismiss = { onRemove() },
        backgroundContent = {
            if (state.dismissDirection != SwipeToDismissBoxValue.EndToStart) return@SwipeToDismissBox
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
private fun DownloadsEmpty(onBrowse: () -> Unit) {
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
                stringResource(R.string.downloads_empty_title),
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                stringResource(R.string.downloads_empty_body),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            Button(onClick = onBrowse) { Text(stringResource(R.string.downloads_browse)) }
        }
    }
}

// ---- Words and numbers ----

private const val KB = 1024.0
private const val MB = KB * 1024
private const val GB = MB * 1024

/** 612 MB, 1.4 GB: a decimal until the number is big enough not to need one. */
internal fun bytesText(bytes: Long): String {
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

/** Rounded down, so 99.6 % of a transfer doesn't read as done. */
private fun percent(fraction: Float): Int = (fraction * 100).toInt()

