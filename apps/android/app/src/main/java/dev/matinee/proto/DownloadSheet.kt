package dev.matinee.proto

import android.content.Context
import android.Manifest
import android.os.Build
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
import androidx.compose.material3.rememberModalBottomSheetState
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
import dev.matinee.core.AppText
import dev.matinee.core.Device
import dev.matinee.core.MediaItem
import dev.matinee.core.Server
import dev.matinee.core.ServerText
import dev.matinee.core.VideoPreset
import dev.matinee.core.attempt
import dev.matinee.core.dynamicRanges
import dev.matinee.core.formatBytes
import dev.matinee.core.load
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonEpisode
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import java.io.IOException

// ---- What `downloads.resolve` answers: only what the sheet shows or hands on ----

@Serializable
private data class Resolution(
    val status: String,
    val message: String? = null,
    /** Whether this phone can play the file as it is. */
    val originalPlays: Boolean = false,
    /** Handed to the download as it came, never rebuilt here. */
    val spec: JsonObject? = null,
    val plan: ResolvedPlan? = null,
    val choices: ResolvedChoices? = null,
)

@Serializable
private data class ResolvedPlan(val estimatedBytes: Long = 0, val video: ResolvedVideo? = null)

@Serializable
private data class ResolvedVideo(val mode: String = "copy", val height: Int? = null, val bitrate: Long? = null)

/** The presets the server can make of this file: its list, cut to what fits the source. */
@Serializable
private data class ResolvedChoices(val presets: List<VideoPreset> = emptyList())

/** Asks the server what it would make of [itemId] at [preset]; null lets it pick for this phone. */
private suspend fun resolve(context: Context, itemId: String, preset: VideoPreset?): Resolution =
    Server.post<List<Resolution>>(
        "/downloads/resolve",
        buildJsonObject {
            putJsonArray("ids") { add(itemId) }
            put("device", Device.json(context))
            putJsonObject("wishes") {
                // Segments are what let a stopped download carry on; they come as MP4.
                put("container", "mp4")
                if (preset == null) {
                    put("preset", JsonNull)
                } else {
                    putJsonObject("preset") {
                        put("height", preset.height)
                        put("bitrate", preset.bitrate)
                    }
                }
                put("audio", "preferred")
                put("subtitles", "used")
            }
        },
    ).firstOrNull() ?: throw IOException(AppText.get(R.string.downloads_nothing_to_download))

/** The other files of the same film or episode, the item's own first: its versions. */
private suspend fun versionsOf(item: MediaItem): List<MediaItem> {
    val all = Api.items(item.title.id, item.seasonNumber)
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
        val best = AppText.get(R.string.downloads_best_for_phone)
        val device = QualityOption(
            key = "device",
            title = AppText.get(R.string.downloads_for_this_phone),
            detail = if (pickVideo?.mode == "copy") AppText.get(R.string.downloads_picture_as_is) else pickVideo?.height?.let { h -> VideoPreset(h, pickVideo.bitrate ?: 0).label },
            bytes = base.plan?.estimatedBytes,
            kind = "device",
            spec = base.spec,
        ).takeIf { pickPreset == null }
        options = listOfNotNull(device) + presets.map { preset ->
            if (preset == pickPreset) {
                QualityOption(preset.id, preset.label, best, base.plan?.estimatedBytes, "device", base.spec)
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
            if (preset == pickPreset) return@mapNotNull QualityOption(preset.id, preset.label, best, base.plan?.estimatedBytes, "device", base.spec)
            val answer = sized[preset]
            if (answer?.status != "ready" || answer.spec == null) return@mapNotNull null
            QualityOption(preset.id, preset.label, null, answer.plan?.estimatedBytes, "device", answer.spec)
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
                quality = option.title,
                version = if (versions.size > 1) versionName(chosen) else null,
            ),
        )
        onDismiss()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        // The choices scroll; the button stays under them, however many there are.
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                Text(androidx.compose.ui.res.stringResource(R.string.downloads_sheet_title), style = MaterialTheme.typography.headlineSmall)
                Text(
                    listOfNotNull(
                        item.title.name,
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
                                detail = listOfNotNull(version.sizeBytes?.let(::formatBytes), version.container?.uppercase()).joinToString(" · "),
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
                                    if (option.pending) "…" else option.bytes?.let { b -> if (option.kind == "device") androidx.compose.ui.res.stringResource(R.string.downloads_about_size, formatBytes(b)) else formatBytes(b) },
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

            Spacer(Modifier.height(16.dp))
            Button(
                onClick = ::startDownload,
                enabled = selected != null && !selected.pending && (selected.kind == "original" || selected.spec != null),
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(selected?.bytes?.let { androidx.compose.ui.res.stringResource(R.string.downloads_start_with_size, formatBytes(it)) } ?: androidx.compose.ui.res.stringResource(R.string.downloads_start))
            }
            if (DevicePrefs.downloadWifiOnly) {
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
