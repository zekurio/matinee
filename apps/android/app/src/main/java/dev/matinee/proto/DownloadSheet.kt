package dev.matinee.proto

import android.content.Context
import android.Manifest
import android.net.ConnectivityManager
import android.os.Build
import android.os.StatFs
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Switch
import androidx.compose.material3.TextButton
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import dev.matinee.core.DownloadScopeFile
import dev.matinee.core.DownloadScopeOption
import dev.matinee.core.DownloadScopeSeason
import dev.matinee.core.R as CoreR
import dev.matinee.core.seasonName
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.matinee.core.Api
import dev.matinee.core.ApiPaths
import dev.matinee.core.AppText
import dev.matinee.core.Device
import dev.matinee.core.MediaItem
import dev.matinee.core.Server
import dev.matinee.core.ServerText
import dev.matinee.core.VideoPreset
import dev.matinee.core.attempt
import dev.matinee.core.dynamicRanges
import dev.matinee.core.load
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonEpisode
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.io.IOException

/** Asks the server what it would make of [itemId] at [preset]; null lets it pick for this phone. */
private suspend fun resolve(context: Context, itemId: String, preset: VideoPreset?): Resolution =
    Server.post<List<Resolution>>(
        ApiPaths.DOWNLOADS_RESOLVE,
        buildJsonObject {
            putJsonArray("ids") { add(itemId) }
            put("device", Device.json(context, DevicePrefs.playerBackend))
            put("wishes", wishesJson(preset))
        },
    ).firstOrNull() ?: throw IOException(AppText.get(R.string.downloads_nothing_to_download))

/** The other files of the same film or episode, the item's own first: its versions. */
private suspend fun versionsOf(item: MediaItem): List<MediaItem> {
    val titleId = item.title?.id ?: return listOf(item)
    val all = Api.items(titleId, item.seasonNumber)
    val same = all.filter { other ->
        (other.role == null || other.role == "main") &&
            other.seasonNumber == item.seasonNumber &&
            other.episodeNumber == item.episodeNumber &&
            other.partNumber == item.partNumber
    }
    return (listOf(item) + same.filter { it.id != item.id }).takeIf { same.isNotEmpty() } ?: listOf(item)
}

/** "4K · Dolby Vision · HDR10 · Director's Cut", from what the server says about the file. */
internal fun versionName(item: MediaItem): String {
    val video = item.probe?.video
    val parts = listOfNotNull(video?.resolution) + (video?.let(::dynamicRanges) ?: emptyList()) + listOfNotNull(item.edition)
    return parts.joinToString(" · ").ifEmpty { item.label?.title ?: AppText.get(R.string.downloads_version) }
}

/** One way to download the chosen file: what to call it, what it comes to, and what to start. */
private data class QualityOption(
    val key: String,
    val title: String,
    val detail: String?,
    val bytes: Long?,
    val kind: String,
    val spec: JsonObject?,
    val pending: Boolean = false,
    /** What the wishes ask for, so the queue can resolve it again when the spec goes stale. */
    val preset: VideoPreset? = null,
    val offline: DownloadOfflineInfo? = null,
    /** The server's name for the picture's size, which the downloaded row shows. */
    val resolution: String? = null,
)

/**
 * What to download: which version, when the title has several, and at
 * which quality. The server says what it can make of the chosen file: its
 * own pick for this phone, each preset that fits, with what each comes to,
 * and the file as it is.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun DownloadSheet(item: MediaItem, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val versions = load("versions:${item.id}") { versionsOf(item) }.value?.getOrNull() ?: listOf(item)
    var chosenId by rememberSaveable { mutableStateOf(item.id) }
    val chosen = versions.firstOrNull { it.id == chosenId } ?: item

    var options by remember(chosen.id) { mutableStateOf<List<QualityOption>?>(null) }
    var problem by remember(chosen.id) { mutableStateOf<String?>(null) }
    var picked by remember(chosen.id) { mutableStateOf<String?>(null) }

    LaunchedEffect(chosen.id) {
        val first = attempt { resolve(context, chosen.id, null) }
        val base = first.getOrNull()
        if (base == null) {
            problem = peopleMessage(first.exceptionOrNull(), AppText.get(R.string.downloads_resolve_failed))
            options = emptyList()
            return@LaunchedEffect
        }
        val original = QualityOption(
            key = "original",
            title = AppText.get(R.string.downloads_original),
            detail = listOfNotNull(
                chosen.container?.uppercase(),
                AppText.get(R.string.downloads_may_not_play).takeIf { !base.originalPlays },
            ).joinToString(" · ").ifEmpty { null },
            bytes = chosen.sizeBytes,
            kind = "original",
            spec = null,
            offline = base.offline,
            resolution = chosen.probe?.video?.resolution,
        )
        if (base.status != "ready" || base.spec == null) {
            problem = base.message?.let(ServerText::translate) ?: AppText.get(R.string.downloads_cant_make_version)
            options = listOf(original)
            picked = "original"
            return@LaunchedEffect
        }
        val presets = base.choices?.presets.orEmpty()
        // The server's own pick for this phone. When it's one of the presets, that preset says so
        // instead of a second row; when it keeps the picture as it is, it gets a row of its own.
        val pickVideo = base.plan?.video
        val pickPreset = presets.firstOrNull { it.height == pickVideo?.height && it.bitrate == pickVideo.bitrate }
            ?.takeIf { pickVideo?.mode == "encode" }
        val best = AppText.get(R.string.downloads_best_for_device)
        val device = QualityOption(
            key = "device",
            title = AppText.get(R.string.downloads_for_this_device),
            detail = if (pickVideo?.mode == "copy") AppText.get(R.string.downloads_original_video) else pickVideo?.height?.let { h -> VideoPreset(h, pickVideo.bitrate ?: 0).label },
            bytes = base.plan?.estimatedBytes,
            kind = "device",
            spec = base.spec,
            offline = base.offline,
            resolution = pickVideo?.resolution,
        ).takeIf { pickPreset == null }
        val pickOption = pickPreset?.let { preset ->
            QualityOption(
                preset.id,
                preset.label,
                best,
                base.plan?.estimatedBytes,
                "device",
                base.spec,
                preset = preset,
                offline = base.offline,
                resolution = pickVideo?.resolution,
            )
        }
        options = listOfNotNull(device) + presets.map { preset ->
            if (preset == pickPreset && pickOption != null) {
                pickOption
            } else {
                QualityOption(preset.id, preset.label, null, null, "device", null, pending = true)
            }
        } + original
        picked = defaultPick(presets).let { if (it == "device" && pickPreset != null) pickPreset.id else it }

        // Each preset's size is the server's own estimate, so ask for each.
        val sized = coroutineScope {
            presets.filter { it != pickPreset }.map { preset -> async { preset to attempt { resolve(context, chosen.id, preset) }.getOrNull() } }.awaitAll()
        }.toMap()
        options = listOfNotNull(device) + presets.mapNotNull { preset ->
            if (preset == pickPreset && pickOption != null) return@mapNotNull pickOption
            val answer = sized[preset]
            if (answer?.status != "ready" || answer.spec == null) return@mapNotNull null
            QualityOption(
                preset.id,
                preset.label,
                null,
                answer.plan?.estimatedBytes,
                "device",
                answer.spec,
                preset = preset,
                offline = answer.offline,
                resolution = answer.plan?.video?.resolution,
            )
        } + original
        if (options?.none { it.key == picked } == true) picked = pickPreset?.id ?: "device"
    }

    // Android 13 asks before an app may show a notification, and a download shows one.
    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }

    val selected = options?.firstOrNull { it.key == picked }
    fun startDownload() {
        val option = selected ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        DownloadStore.start(
            context,
            DownloadRequest(
                item = chosen,
                kind = option.kind,
                spec = option.spec,
                estimatedBytes = option.bytes ?: 0,
                resolution = option.resolution,
                version = if (versions.size > 1) versionName(chosen) else null,
                wishes = wishesJson(option.preset),
                offline = option.offline,
            ),
        )
        onDismiss()
    }

    val waitsForWifi = rememberWaitsForWifi()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberExpandedSheetState(),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        // The choices scroll; the button stays under them, however many there are.
        val scroll = rememberScrollState()
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(scroll)) {
                Text(androidx.compose.ui.res.stringResource(R.string.downloads_sheet_title), style = MaterialTheme.typography.headlineSmall)
                Text(
                    listOfNotNull(
                        item.title?.name ?: item.label?.title,
                        item.seasonNumber?.let { s -> item.episodeNumber?.let { e -> seasonEpisode(s, e) } },
                        item.episode?.name,
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )

                if (versions.size > 1) {
                    SheetLabel(androidx.compose.ui.res.stringResource(R.string.downloads_version))
                    ChoiceGroup(
                        versions.map { version ->
                            Choice(
                                key = version.id,
                                title = versionName(version),
                                detail = listOfNotNull(version.sizeBytes?.let(::bytesText), version.container?.uppercase()).joinToString(" · "),
                            )
                        },
                        selected = chosen.id,
                        onSelect = { chosenId = it },
                    )
                }

                SheetLabel(androidx.compose.ui.res.stringResource(R.string.downloads_quality))
                val shown = options
                if (shown == null) {
                    Row(Modifier.fillMaxWidth().height(120.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                        LoadingIndicator(Modifier.size(40.dp))
                    }
                } else {
                    ChoiceGroup(
                        shown.map { option ->
                            Choice(
                                key = option.key,
                                title = option.title,
                                detail = listOfNotNull(
                                    option.detail,
                                    if (option.pending) "…" else option.bytes?.let { b -> if (option.kind == "device") androidx.compose.ui.res.stringResource(R.string.downloads_about_size, bytesText(b)) else bytesText(b) },
                                ).joinToString(" · "),
                                enabled = !option.pending,
                            )
                        },
                        selected = picked,
                        onSelect = { picked = it },
                    )
                }
                problem?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                }
            }

            MoreBelow(scroll)
            Button(
                onClick = ::startDownload,
                enabled = selected != null && !selected.pending && (selected.kind == "original" || selected.spec != null),
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(selected?.bytes?.let { androidx.compose.ui.res.stringResource(R.string.downloads_start_with_size, bytesText(it)) } ?: androidx.compose.ui.res.stringResource(R.string.downloads_start))
            }
            if (waitsForWifi) {
                Text(
                    androidx.compose.ui.res.stringResource(R.string.downloads_wifi_only_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                )
            }
        }
    }
}

/**
 * Whether a download started now waits for Wi-Fi: Settings keeps it to Wi-Fi and the phone is on
 * mobile data, or on nothing. Read when the sheet opens.
 */
@Composable
private fun rememberWaitsForWifi(): Boolean {
    val context = LocalContext.current
    return remember {
        DevicePrefs.downloadWifiOnly &&
            (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered
    }
}

/**
 * The line between a sheet's choices and its button: a divider while more choices sit below the
 * fold, so a long list says it scrolls, and only space once it's all in view.
 */
@Composable
private fun MoreBelow(scroll: ScrollState) {
    Box(Modifier.fillMaxWidth().height(16.dp), contentAlignment = Alignment.TopCenter) {
        if (scroll.canScrollForward) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
    }
}

/** The quality Settings asks for first, or the nearest preset under it, or the server's own pick. */
private fun defaultPick(presets: List<VideoPreset>): String {
    val wanted = DevicePrefs.downloadQuality
    if (wanted == "device" || wanted == "original") return wanted
    presets.firstOrNull { it.id == wanted }?.let { return it.id }
    val height = wanted.substringBefore('p').toIntOrNull() ?: return "device"
    return presets.filter { it.height <= height }.maxByOrNull { it.height * 1_000_000_000L + it.bitrate }?.id ?: "device"
}

@Composable
private fun SheetLabel(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 4.dp, top = 24.dp, bottom = 8.dp),
    )
}

private class Choice(val key: String, val title: String, val detail: String, val enabled: Boolean = true)

/** Radio rows in one rounded group, the outer corners large and the inner ones small. */
@Composable
private fun ChoiceGroup(choices: List<Choice>, selected: String?, onSelect: (String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        choices.forEachIndexed { index, choice ->
            val top = if (index == 0) 20.dp else 4.dp
            val bottom = if (index == choices.lastIndex) 20.dp else 4.dp
            Surface(
                shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
            ) {
                val alpha = if (choice.enabled) 1f else .5f
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 64.dp)
                        .selectable(selected = choice.key == selected, enabled = choice.enabled, role = Role.RadioButton) { onSelect(choice.key) }
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = choice.key == selected, onClick = null, enabled = choice.enabled)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(choice.title, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface.copy(alpha = alpha))
                        if (choice.detail.isNotEmpty()) {
                            Text(
                                choice.detail,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = alpha),
                            )
                        }
                    }
                }
            }
        }
    }
}

// ---- A season, or the whole show ----

/** A season's chip: its number's name, Specials for season 0, and "Other" for files with none. */
private fun scopeSeasonName(season: DownloadScopeSeason): String = when (val number = season.number) {
    null -> AppText.get(R.string.downloads_season_other)
    0 -> AppText.get(CoreR.string.title_specials)
    else -> seasonName(null, number)
}

/** The seasons ticked first: the one asked for, else every one the show doesn't hide (or all, if it hides them all). */
private fun firstSeasons(seasons: List<DownloadScopeSeason>, season: Int?): Set<Int> {
    if (season != null) {
        val at = seasons.indexOfFirst { it.number == season }
        if (at >= 0) return setOf(at)
    }
    val shown = seasons.indices.filter { !seasons[it].hidden }
    return (shown.ifEmpty { seasons.indices.toList() }).toSet()
}

/** One way to download the picked episodes, summed over the files it can make. */
private class ScopeChoice(
    val index: Int,
    val option: DownloadScopeOption,
    val title: String,
    /** The files this way can make; a file the server hasn't probed yet counts until it says otherwise. */
    val usable: List<DownloadScopeFile>,
    val bytes: Long,
    /** Probed files this way can't make. */
    val unavailable: Int,
    /** Files without a size yet, left out of [bytes]. */
    val unsized: Int,
    val mayNotPlay: Boolean,
) {
    val original: Boolean get() = option.kind == "original"
}

private fun scopeChoice(index: Int, option: DownloadScopeOption, files: List<DownloadScopeFile>): ScopeChoice {
    val usable = files.filter { !it.probed || it.bytes.getOrNull(index) != null }
    // The file as it is has its own size even before the server has probed it.
    fun sizeOf(file: DownloadScopeFile): Long? = file.bytes.getOrNull(index) ?: file.item.sizeBytes.takeIf { option.kind == "original" }
    return ScopeChoice(
        index = index,
        option = option,
        title = when (option.kind) {
            "original" -> AppText.get(R.string.downloads_original)
            "preset" -> option.preset?.label ?: AppText.get(R.string.downloads_for_this_device)
            else -> AppText.get(R.string.downloads_for_this_device)
        },
        usable = usable,
        bytes = usable.sumOf { sizeOf(it) ?: 0L },
        unavailable = files.count { it.probed && it.bytes.getOrNull(index) == null },
        unsized = usable.count { sizeOf(it) == null },
        mayNotPlay = option.kind == "original" && usable.any { !it.originalPlays },
    )
}

/** "About 4.2 GB" for a version the server makes, which is its guess; "4.2 GB" for the files as they are. */
private fun scopeSize(choice: ScopeChoice): String =
    if (choice.original) bytesText(choice.bytes) else AppText.get(R.string.downloads_about_size, bytesText(choice.bytes))

/** Where the quality the Settings ask for first falls among the server's ways. */
private fun defaultScopeChoice(options: List<DownloadScopeOption>): Int {
    val pick = defaultPick(options.mapNotNull { it.preset })
    val at = options.indexOfFirst { option ->
        when (pick) {
            "device", "original" -> option.kind == pick
            else -> option.kind == "preset" && option.preset?.id == pick
        }
    }
    return at.takeIf { it >= 0 } ?: options.indexOfFirst { it.kind == "device" }.coerceAtLeast(0)
}

/**
 * Downloads a season, or several, at once. The server says what each season holds and what each
 * way of downloading comes to for this phone; the sheet leaves out what's here already, and can
 * leave out what's been watched. Each episode joins the queue with the wishes alone, and the
 * queue asks the server for its plan when its turn comes.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class, ExperimentalLayoutApi::class)
@Composable
fun ShowDownloadSheet(titleId: String, name: String, season: Int?, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var attempt by remember { mutableIntStateOf(0) }
    val loaded by load("scope:$titleId:$attempt") { Api.downloadScope(titleId, Device.json(context, DevicePrefs.playerBackend), wishesJson(null)) }
    val scope = loaded?.getOrNull()
    val seasons = scope?.seasons.orEmpty()
    val options = scope?.options.orEmpty()

    var picked by remember(scope) { mutableStateOf<Set<Int>?>(null) }
    val firstPicked = remember(scope, season) { firstSeasons(seasons, season) }
    val chosen = picked ?: firstPicked
    var unwatchedOnly by rememberSaveable { mutableStateOf(false) }
    var optionPick by remember(scope) { mutableStateOf<Int?>(null) }

    // Episodes this profile already has, or has on its way, by which episode they are.
    val have = DownloadStore.activeEntries
        .filter { it.titleId == titleId && it.state != DownloadStore.FAILED && it.key !in DownloadStore.leaving }
        .map { it.episodeKey }
        .toSet()
    val files = seasons.filterIndexed { index, _ -> index in chosen }.flatMap { it.files }.distinctBy { it.item.episodeKey }
    val already = files.count { it.item.episodeKey in have }
    val missing = files.filter { it.item.episodeKey !in have }
    val watched = missing.count { it.watched }
    val candidates = if (unwatchedOnly) missing.filterNot { it.watched } else missing

    val choices = options.mapIndexed { index, option -> scopeChoice(index, option, candidates) }
    val firstChoice = remember(scope) { defaultScopeChoice(options) }
    val wanted = optionPick ?: firstChoice
    // A way that can make none of the picked episodes can't be the one picked.
    val selected = choices.getOrNull(wanted)?.takeIf { it.usable.isNotEmpty() } ?: choices.firstOrNull { it.usable.isNotEmpty() }

    val free = remember { runCatching { StatFs(context.filesDir.absolutePath).availableBytes }.getOrDefault(Long.MAX_VALUE) }
    val tooBig = selected != null && selected.bytes > free

    val askNotifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    fun startDownloads() {
        val choice = selected ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        val wishes = wishesJson(choice.option.preset)
        DownloadStore.startAll(
            context,
            choice.usable.map { file ->
                DownloadRequest(
                    item = file.item,
                    kind = if (choice.original) "original" else "device",
                    spec = null,
                    estimatedBytes = file.bytes.getOrNull(choice.index) ?: file.item.sizeBytes ?: 0L,
                    // A version the server makes is named once the queue has its plan.
                    resolution = file.item.probe?.video?.resolution.takeIf { choice.original },
                    version = null,
                    wishes = wishes,
                )
            },
        )
        onDismiss()
    }

    val summary = when {
        scope == null -> null
        files.isEmpty() -> AppText.get(R.string.downloads_nothing_selected)
        missing.isEmpty() -> AppText.get(R.string.downloads_everything_here)
        already > 0 -> listOf(
            AppText.plural(R.plurals.downloads_new_count, missing.size, missing.size),
            AppText.plural(R.plurals.downloads_already_count, already, already),
        ).joinToString(" · ")
        else -> AppText.plural(R.plurals.downloads_episode_count, missing.size, missing.size)
    }

    val waitsForWifi = rememberWaitsForWifi()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberExpandedSheetState(),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        val scroll = rememberScrollState()
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(scroll)) {
                Text(stringResource(R.string.downloads_sheet_title), style = MaterialTheme.typography.headlineSmall)
                Text(
                    listOfNotNull(name, summary).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )

                val state = loaded
                when {
                    state == null -> Row(
                        Modifier.fillMaxWidth().height(160.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        LoadingIndicator(Modifier.size(40.dp))
                    }
                    state.isFailure -> Column(Modifier.fillMaxWidth().padding(top = 24.dp)) {
                        Text(
                            peopleMessage(state.exceptionOrNull(), AppText.get(R.string.downloads_scope_failed)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                        TextButton(onClick = { attempt++ }, modifier = Modifier.padding(top = 4.dp)) {
                            Text(stringResource(CoreR.string.common_try_again))
                        }
                    }
                    seasons.isEmpty() || options.isEmpty() -> Text(
                        stringResource(R.string.downloads_scope_empty),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 24.dp),
                    )
                    else -> {
                        if (seasons.size > 1) {
                            SheetLabel(stringResource(R.string.downloads_seasons))
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                seasons.forEachIndexed { index, item ->
                                    val on = index in chosen
                                    FilterChip(
                                        selected = on,
                                        onClick = { picked = if (on) chosen - index else chosen + index },
                                        label = { Text(scopeSeasonName(item)) },
                                        leadingIcon = if (on) {
                                            { Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                                        } else {
                                            null
                                        },
                                    )
                                }
                            }
                        }

                        if (missing.any { it.watched }) {
                            Spacer(Modifier.height(12.dp))
                            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                                Row(
                                    Modifier.fillMaxWidth()
                                        .heightIn(min = 64.dp)
                                        .toggleable(value = unwatchedOnly, role = Role.Switch) { unwatchedOnly = it }
                                        .padding(horizontal = 16.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        Text(stringResource(R.string.downloads_unwatched_only), style = MaterialTheme.typography.bodyLarge)
                                        Text(
                                            pluralStringResource(
                                                if (unwatchedOnly) R.plurals.downloads_skips_watched else R.plurals.downloads_includes_watched,
                                                watched,
                                                watched,
                                            ),
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Spacer(Modifier.width(12.dp))
                                    Switch(checked = unwatchedOnly, onCheckedChange = null)
                                }
                            }
                        }

                        SheetLabel(stringResource(R.string.downloads_quality))
                        ChoiceGroup(
                            choices.map { choice ->
                                Choice(
                                    key = choice.index.toString(),
                                    title = choice.title,
                                    detail = listOfNotNull(
                                        // What the device way means, as the one-file sheet and Settings say it.
                                        stringResource(R.string.downloads_device_detail).takeIf { choice.option.kind == "device" },
                                        scopeSize(choice).takeIf { choice.usable.isNotEmpty() && (choice.bytes > 0 || choice.unsized == 0) },
                                        if (choice.unsized > 0) {
                                            pluralStringResource(R.plurals.downloads_unsized_count, choice.unsized, choice.unsized)
                                        } else {
                                            null
                                        },
                                        if (choice.unavailable > 0) {
                                            pluralStringResource(R.plurals.downloads_unavailable_count, choice.unavailable, choice.unavailable)
                                        } else {
                                            null
                                        },
                                        stringResource(R.string.downloads_some_may_not_play).takeIf { choice.mayNotPlay },
                                    ).joinToString(" · "),
                                    enabled = choice.usable.isNotEmpty(),
                                )
                            },
                            selected = selected?.index?.toString(),
                            onSelect = { optionPick = it.toInt() },
                        )

                        Text(
                            if (tooBig) stringResource(R.string.downloads_not_enough_space, bytesText(free)) else stringResource(R.string.downloads_free_space, bytesText(free)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (tooBig) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 4.dp, top = 12.dp),
                        )
                    }
                }
            }

            MoreBelow(scroll)
            val count = selected?.usable?.size ?: 0
            Button(
                onClick = ::startDownloads,
                enabled = selected != null && count > 0 && !tooBig,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(
                    when {
                        selected == null || count == 0 -> stringResource(R.string.downloads_start)
                        // The rows say which sizes are estimates; the button, like the one-file sheet's, just the size.
                        selected.bytes > 0 -> pluralStringResource(R.plurals.downloads_start_episodes_size, count, count, bytesText(selected.bytes))
                        else -> pluralStringResource(R.plurals.downloads_start_episodes, count, count)
                    },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (waitsForWifi) {
                Text(
                    stringResource(R.string.downloads_wifi_only_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                )
            }
        }
    }
}

// ---- What's here of a show ----

/**
 * What to do with a show's or a season's downloads: how many are here, on their way, or stuck,
 * and a row for each thing that can be done about them. Deleting goes through the undo snackbar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ManageDownloadsSheet(
    title: String,
    entries: List<DownloadEntry>,
    canDownloadMore: Boolean,
    onDownloadMore: () -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val undo = LocalDownloadUndo.current
    val done = entries.filter { it.state == DownloadStore.DONE }
    val arriving = entries.filter { it.state == DownloadStore.QUEUED || it.state == DownloadStore.DOWNLOADING }
    val failed = entries.filter { it.state == DownloadStore.FAILED }
    // Everything went (from here, or the Downloads tab): nothing left to manage.
    LaunchedEffect(entries.isEmpty()) { if (entries.isEmpty()) onDismiss() }

    val summary = listOfNotNull(
        done.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.downloads_summary_done, it, it) },
        arriving.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.downloads_summary_arriving, it, it) },
        failed.size.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.downloads_summary_failed, it, it) },
    ).joinToString(" · ")

    val actions = buildList {
        if (canDownloadMore) {
            add(
                ManageAction(Icons.Filled.Download, AppText.get(R.string.downloads_download_more), null) {
                    onDismiss()
                    onDownloadMore()
                },
            )
        }
        if (failed.isNotEmpty()) {
            add(
                ManageAction(Icons.Filled.Refresh, AppText.get(CoreR.string.common_try_again), AppText.plural(R.plurals.downloads_episode_count, failed.size, failed.size)) {
                    DownloadStore.retry(context, failed.map { it.key })
                    onDismiss()
                },
            )
            add(
                ManageAction(Icons.Outlined.ErrorOutline, AppText.get(R.string.downloads_delete_failed), AppText.plural(R.plurals.downloads_episode_count, failed.size, failed.size)) {
                    undo.remove(failed.map { it.key })
                    onDismiss()
                },
            )
        }
        if (arriving.isNotEmpty()) {
            add(
                ManageAction(Icons.Filled.Close, AppText.get(R.string.downloads_cancel_all), AppText.plural(R.plurals.downloads_episode_count, arriving.size, arriving.size)) {
                    undo.remove(arriving.map { it.key })
                    onDismiss()
                },
            )
        }
        if (done.isNotEmpty()) {
            add(
                ManageAction(
                    Icons.Outlined.Delete,
                    AppText.get(R.string.downloads_delete_downloads),
                    listOf(AppText.plural(R.plurals.downloads_episode_count, done.size, done.size), bytesText(done.sumOf { it.bytes })).joinToString(" · "),
                    destructive = true,
                ) {
                    undo.remove(done.map { it.key })
                    onDismiss()
                },
            )
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberExpandedSheetState(),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp).verticalScroll(rememberScrollState())) {
            Text(title, style = MaterialTheme.typography.headlineSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (summary.isNotEmpty()) {
                Text(summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Spacer(Modifier.height(20.dp))
            ActionGroup(actions)
        }
    }
}

private class ManageAction(
    val icon: ImageVector,
    val title: String,
    val detail: String?,
    val destructive: Boolean = false,
    val onClick: () -> Unit,
)

/** Action rows in one rounded group, shaped like [ChoiceGroup]'s. */
@Composable
private fun ActionGroup(actions: List<ManageAction>) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        actions.forEachIndexed { index, action ->
            val top = if (index == 0) 20.dp else 4.dp
            val bottom = if (index == actions.lastIndex) 20.dp else 4.dp
            val tint = if (action.destructive) scheme.error else scheme.onSurface
            Surface(
                shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom),
                color = scheme.surfaceContainerHigh,
            ) {
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 64.dp)
                        .clickable(role = Role.Button, onClick = action.onClick)
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(action.icon, contentDescription = null, tint = if (action.destructive) scheme.error else scheme.onSurfaceVariant)
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text(action.title, style = MaterialTheme.typography.bodyLarge, color = tint)
                        action.detail?.let {
                            Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}
