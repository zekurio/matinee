package dev.matinee.proto

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.outlined.ClosedCaption
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.HighQuality
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.DeleteSweep
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.FastForward
import androidx.compose.material.icons.outlined.FastRewind
import androidx.compose.material.icons.outlined.FormatSize
import androidx.compose.material.icons.outlined.GraphicEq
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material.icons.outlined.AccountCircle
import androidx.compose.material.icons.outlined.AutoAwesomeMotion
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.SdStorage
import androidx.compose.material.icons.outlined.SignalCellularAlt
import androidx.compose.material.icons.outlined.Subtitles
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeFlexibleTopAppBar
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.Locale

/*
 * Settings: what follows the account to every device (languages, subtitles,
 * skips) is saved on the server; what depends on this phone (streaming
 * quality, caption style, downloads) stays here. The choices come from the
 * server's playback options, never a list of the app's own.
 */

/** The audio, subtitle, and skip choices the account syncs, as `/account/playback` takes them. */
@Serializable
data class PlaybackPrefs(
    val audioLanguage: String? = null,
    val subtitleMode: String = "default",
    val subtitleLanguage: String? = null,
    val rememberSubtitles: Boolean = true,
    val rememberAudio: Boolean = true,
    val skipBackSeconds: Int = 10,
    val skipForwardSeconds: Int = 10,
) {
    /** Every field, nulls included, since the server wants them all. */
    fun toJson(): JsonObject = buildJsonObject {
        if (audioLanguage == null) put("audioLanguage", JsonNull) else put("audioLanguage", audioLanguage)
        put("subtitleMode", subtitleMode)
        if (subtitleLanguage == null) put("subtitleLanguage", JsonNull) else put("subtitleLanguage", subtitleLanguage)
        put("rememberSubtitles", rememberSubtitles)
        put("rememberAudio", rememberAudio)
        put("skipBackSeconds", skipBackSeconds)
        put("skipForwardSeconds", skipForwardSeconds)
    }
}

/** What the server lets this account pick from. */
@Serializable
data class PlaybackOptions(
    val qualities: List<QualityPreset> = emptyList(),
    val downloads: Boolean = false,
    /** What a download can be made at; empty when this account can't have one made. */
    val downloadVideoPresets: List<VideoPreset> = emptyList(),
    val skipSteps: List<Int> = listOf(5, 10, 15, 20, 30, 45, 60),
    val audioLanguages: List<String> = emptyList(),
    val subtitleLanguages: List<String> = emptyList(),
)

/** A height and a bitrate a download can be made at, from the server's list. */
@Serializable
data class VideoPreset(val height: Int, val bitrate: Long) {
    val id: String get() = "${height}p-$bitrate"

    /** "4K · 20 Mbps", "720p · 2.5 Mbps", "360p · 800 kbps". */
    val label: String
        get() {
            val size = if (height >= 2160) "4K" else "${height}p"
            val rate = if (bitrate >= 1_000_000) {
                val mbps = bitrate / 1_000_000.0
                (if (mbps % 1.0 == 0.0) "${mbps.toInt()}" else oneDecimal(mbps)) + " Mbps"
            } else {
                "${bitrate / 1000} kbps"
            }
            return "$size · $rate"
        }
}

/** This phone's own choices, kept in its preferences file. */
object DevicePrefs {
    private const val ORIGINAL = "original"
    private lateinit var context: Context
    private val prefs by lazy { context.getSharedPreferences("matinee", Context.MODE_PRIVATE) }

    var wifiQuality by mutableStateOf(ORIGINAL)
        private set
    var cellularQuality by mutableStateOf(ORIGINAL)
        private set

    fun init(app: Context) {
        context = app.applicationContext
        wifiQuality = prefs.getString("quality.wifi", ORIGINAL) ?: ORIGINAL
        cellularQuality = prefs.getString("quality.cellular", ORIGINAL) ?: ORIGINAL
        recentSearches = prefs.getString("search.recent", null)?.split('\n')?.filter { it.isNotBlank() }.orEmpty()
        downloadQuality = prefs.getString("download.quality", "device") ?: "device"
        downloadWifiOnly = prefs.getBoolean("download.wifiOnly", false)
        wallpaperColors = prefs.getBoolean("theme.wallpaper", false)
    }

    /** Material You: the app takes its colors from the wallpaper instead of Matinee's. */
    var wallpaperColors by mutableStateOf(false)
        private set

    fun pickWallpaperColors(on: Boolean) {
        wallpaperColors = on
        prefs.edit().putBoolean("theme.wallpaper", on).apply()
    }

    /** What you searched for last, newest first, kept on this phone only. */
    var recentSearches by mutableStateOf<List<String>>(emptyList())
        private set

    fun rememberSearch(query: String) {
        val text = query.trim()
        if (text.isEmpty()) return
        storeSearches(listOf(text) + recentSearches.filterNot { it.equals(text, ignoreCase = true) })
    }

    fun forgetSearch(query: String) = storeSearches(recentSearches - query)

    fun clearSearches() = storeSearches(emptyList())

    private fun storeSearches(list: List<String>) {
        recentSearches = list.take(8)
        prefs.edit().putString("search.recent", recentSearches.joinToString("\n")).apply()
    }

    fun pickWifiQuality(id: String) {
        wifiQuality = id
        prefs.edit().putString("quality.wifi", id).apply()
    }

    fun pickCellularQuality(id: String) {
        cellularQuality = id
        prefs.edit().putString("quality.cellular", id).apply()
    }

    /** What the download sheet picks first: "device", "original", or a [VideoPreset.id]. */
    var downloadQuality by mutableStateOf("device")
        private set

    /** Downloads wait for Wi-Fi or another network that isn't metered. */
    var downloadWifiOnly by mutableStateOf(false)
        private set

    fun pickDownloadQuality(id: String) {
        downloadQuality = id
        prefs.edit().putString("download.quality", id).apply()
    }

    fun pickDownloadWifiOnly(on: Boolean) {
        downloadWifiOnly = on
        prefs.edit().putBoolean("download.wifiOnly", on).apply()
    }

    /** The quality to ask the server for on the network the phone is on now; null plays the original. */
    fun streamingQuality(): String? {
        val metered = (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).isActiveNetworkMetered
        return (if (metered) cellularQuality else wifiQuality).takeIf { it != ORIGINAL }
    }
}

/** A language tag in the app's language: "ja" reads "Japanese", or "Japanisch" in German. */
fun languageName(tag: String): String =
    Locale.forLanguageTag(tag).getDisplayName(AppLocale).replaceFirstChar { it.titlecase(AppLocale) }

private fun qualityName(id: String, qualities: List<QualityPreset>): String {
    if (id == "original") return AppText.get(R.string.settings_original)
    val preset = qualities.firstOrNull { it.id == id } ?: return id
    return "${preset.height}p · ${preset.bitrate / 1_000_000} Mbps"
}

private fun subtitleModes() = listOf(
    Triple("default", AppText.get(R.string.settings_subtitles_default), AppText.get(R.string.settings_subtitles_default_detail)),
    Triple("always", AppText.get(R.string.settings_subtitles_always), AppText.get(R.string.settings_subtitles_always_detail)),
    Triple("foreign", AppText.get(R.string.settings_subtitles_foreign), AppText.get(R.string.settings_subtitles_foreign_detail)),
    Triple("forced", AppText.get(R.string.settings_subtitles_forced), AppText.get(R.string.settings_subtitles_forced_detail)),
    Triple("off", AppText.get(R.string.settings_subtitles_off), AppText.get(R.string.settings_subtitles_off_detail)),
)

private fun seconds(n: Int) = AppText.plural(R.plurals.settings_seconds, n, n)

/** One open picker: its title, its options as (value, label, description), and what a pick does. */
private data class Picker(
    val title: String,
    val options: List<Triple<String?, String, String?>>,
    val selected: String?,
    val onPick: (String?) -> Unit,
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SettingsScreen(onBack: () -> Unit, onAddServer: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(Unit) { Account.ensure() }
    val me = Account.me
    val options = cached("playback:options") { Server.get<PlaybackOptions>("/playback/options") }.value?.getOrNull()
    var picker by remember { mutableStateOf<Picker?>(null) }
    var failure by remember { mutableStateOf<String?>(null) }
    var confirmClear by remember { mutableStateOf(false) }
    var showLicenses by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }

    val prefs = me?.playback ?: PlaybackPrefs()
    fun save(next: PlaybackPrefs) {
        val before = Account.me
        Account.me = before?.copy(playback = next)
        failure = null
        scope.launch {
            runCatching { Api.setPlaybackPrefs(next) }
                .onSuccess { Account.me = it }
                .onFailure {
                    Account.me = before
                    failure = peopleMessage(it, AppText.get(R.string.settings_save_failed))
                }
        }
    }

    fun saveSpecials(on: Boolean) {
        val before = Account.me
        Account.me = before?.copy(library = LibraryPrefs(showSpecials = on))
        failure = null
        scope.launch {
            attempt { Api.setShowSpecials(on) }
                .onSuccess {
                    Account.me = it
                    // Next up, continue watching, and every season list change with it.
                    Cache.drop("home")
                    Cache.drop("title:")
                    Cache.drop("items:")
                }
                .onFailure {
                    Account.me = before
                    failure = peopleMessage(it, AppText.get(R.string.settings_save_failed))
                }
        }
    }

    val scrollBehavior = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        containerColor = MaterialTheme.colorScheme.surface,
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text(stringResource(R.string.settings_title)) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.common_back)) }
                },
                scrollBehavior = scrollBehavior,
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.surface,
                    scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                ),
            )
        },
    ) { padding ->
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 16.dp,
                end = 16.dp,
                top = padding.calculateTopPadding() + 8.dp,
                bottom = padding.calculateBottomPadding() + 32.dp,
            ),
        ) {
            failure?.let { message ->
                item(key = "failure") {
                    Text(
                        message,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 12.dp),
                    )
                }
            }

            group(AppText.get(R.string.settings_servers)) {
                val active = Accounts.active
                Accounts.all.map { account ->
                    @Composable {
                        ServerRow(account, active = account.id == active?.id, onClick = { Accounts.switchTo(account.id) })
                    }
                } + listOf(
                    {
                        SettingRow(
                            icon = Icons.Outlined.Add,
                            title = stringResource(R.string.settings_add_server),
                            value = null,
                            trailingArrow = true,
                            onClick = onAddServer,
                        )
                    },
                    {
                        SettingRow(
                            icon = Icons.AutoMirrored.Outlined.Logout,
                            title = active?.host?.let { stringResource(R.string.settings_sign_out_of, it) } ?: stringResource(R.string.settings_sign_out_this),
                            value = null,
                            destructive = true,
                            onClick = { confirmSignOut = true },
                        )
                    },
                )
            }

            group(AppText.get(R.string.settings_languages), AppText.get(R.string.settings_languages_detail)) {
                listOf(
                    {
                        val audioOptions = listOf<Triple<String?, String, String?>>(
                            Triple(null, stringResource(R.string.settings_file_default), stringResource(R.string.settings_file_default_detail)),
                            Triple("original", stringResource(R.string.settings_original_language), stringResource(R.string.settings_original_language_detail)),
                        ) + options?.audioLanguages.orEmpty().map { Triple(it, languageName(it), null) }
                        val audioTitle = stringResource(R.string.settings_audio_language)
                        SettingRow(
                            icon = Icons.Outlined.GraphicEq,
                            title = stringResource(R.string.settings_audio),
                            value = when (val l = prefs.audioLanguage) {
                                null -> stringResource(R.string.settings_file_default)
                                "original" -> stringResource(R.string.settings_original_language)
                                else -> languageName(l)
                            },
                            onClick = {
                                picker = Picker(audioTitle, audioOptions, prefs.audioLanguage) { save(prefs.copy(audioLanguage = it)) }
                            },
                        )
                    },
                    {
                        val subtitleModes = subtitleModes()
                        val subtitlesTitle = stringResource(R.string.settings_subtitles)
                        SettingRow(
                            icon = Icons.Outlined.Subtitles,
                            title = subtitlesTitle,
                            value = subtitleModes.firstOrNull { it.first == prefs.subtitleMode }?.second ?: prefs.subtitleMode,
                            onClick = {
                                picker = Picker(subtitlesTitle, subtitleModes.map { Triple(it.first, it.second, it.third) }, prefs.subtitleMode) {
                                    save(prefs.copy(subtitleMode = it ?: "default"))
                                }
                            },
                        )
                    },
                    {
                        val subtitleOptions = listOf<Triple<String?, String, String?>>(
                            Triple(null, stringResource(R.string.settings_device_language), languageName(Locale.getDefault().language)),
                        ) + options?.subtitleLanguages.orEmpty().map { Triple(it, languageName(it), null) }
                        val subtitleLanguageTitle = stringResource(R.string.settings_subtitle_language)
                        SettingRow(
                            icon = Icons.Outlined.Language,
                            title = subtitleLanguageTitle,
                            value = prefs.subtitleLanguage?.let(::languageName) ?: stringResource(R.string.settings_device_language),
                            enabled = prefs.subtitleMode != "off",
                            onClick = {
                                picker = Picker(subtitleLanguageTitle, subtitleOptions, prefs.subtitleLanguage) { save(prefs.copy(subtitleLanguage = it)) }
                            },
                        )
                    },
                    {
                        SwitchRow(
                            icon = Icons.Outlined.History,
                            title = stringResource(R.string.settings_remember_tracks),
                            supporting = stringResource(R.string.settings_remember_tracks_detail),
                            checked = prefs.rememberAudio && prefs.rememberSubtitles,
                            onChange = { save(prefs.copy(rememberAudio = it, rememberSubtitles = it)) },
                        )
                    },
                )
            }

            group(AppText.get(R.string.settings_player)) {
                val steps = options?.skipSteps ?: listOf(5, 10, 15, 20, 30, 45, 60)
                val stepOptions = steps.map { Triple<String?, String, String?>(it.toString(), seconds(it), null) }
                listOf(
                    {
                        val skipBack = stringResource(R.string.settings_skip_back)
                        SettingRow(
                            icon = Icons.Outlined.FastRewind,
                            title = skipBack,
                            value = seconds(prefs.skipBackSeconds),
                            onClick = {
                                picker = Picker(skipBack, stepOptions, prefs.skipBackSeconds.toString()) {
                                    save(prefs.copy(skipBackSeconds = it?.toInt() ?: 10))
                                }
                            },
                        )
                    },
                    {
                        val skipForward = stringResource(R.string.settings_skip_forward)
                        SettingRow(
                            icon = Icons.Outlined.FastForward,
                            title = skipForward,
                            value = seconds(prefs.skipForwardSeconds),
                            onClick = {
                                picker = Picker(skipForward, stepOptions, prefs.skipForwardSeconds.toString()) {
                                    save(prefs.copy(skipForwardSeconds = it?.toInt() ?: 10))
                                }
                            },
                        )
                    },
                    {
                        SettingRow(
                            icon = Icons.Outlined.ClosedCaption,
                            title = stringResource(R.string.settings_caption_style),
                            value = stringResource(R.string.settings_caption_style_detail),
                            trailingArrow = true,
                            onClick = { context.startActivity(Intent(android.provider.Settings.ACTION_CAPTIONING_SETTINGS)) },
                        )
                    },
                )
            }

            group(AppText.get(R.string.settings_library), AppText.get(R.string.settings_saved_to_account)) {
                listOf(
                    {
                        SwitchRow(
                            icon = Icons.Outlined.AutoAwesomeMotion,
                            title = stringResource(R.string.settings_show_specials),
                            supporting = stringResource(R.string.settings_show_specials_detail),
                            checked = me?.library?.showSpecials == true,
                            onChange = ::saveSpecials,
                        )
                    },
                )
            }

            if (wallpaperColorsAvailable) {
                group(AppText.get(R.string.settings_appearance), AppText.get(R.string.settings_device_only)) {
                    listOf(
                        {
                            SwitchRow(
                                icon = Icons.Outlined.Palette,
                                title = stringResource(R.string.settings_wallpaper_colors),
                                supporting = stringResource(R.string.settings_wallpaper_colors_detail),
                                checked = DevicePrefs.wallpaperColors,
                                onChange = DevicePrefs::pickWallpaperColors,
                            )
                        },
                    )
                }
            }

            group(AppText.get(R.string.settings_streaming_quality), AppText.get(R.string.settings_device_only)) {
                val qualities = options?.qualities.orEmpty()
                val qualityOptions = listOf<Triple<String?, String, String?>>(Triple("original", AppText.get(R.string.settings_original), AppText.get(R.string.settings_original_streaming_detail))) +
                    qualities.map { Triple(it.id, qualityName(it.id, qualities), null) }
                listOf(
                    {
                        val wifiTitle = stringResource(R.string.settings_quality_wifi)
                        SettingRow(
                            icon = Icons.Outlined.Wifi,
                            title = stringResource(R.string.settings_on_wifi),
                            value = qualityName(DevicePrefs.wifiQuality, qualities),
                            onClick = { picker = Picker(wifiTitle, qualityOptions, DevicePrefs.wifiQuality) { DevicePrefs.pickWifiQuality(it ?: "original") } },
                        )
                    },
                    {
                        val cellularTitle = stringResource(R.string.settings_quality_cellular)
                        SettingRow(
                            icon = Icons.Outlined.SignalCellularAlt,
                            title = stringResource(R.string.settings_on_cellular),
                            value = qualityName(DevicePrefs.cellularQuality, qualities),
                            onClick = { picker = Picker(cellularTitle, qualityOptions, DevicePrefs.cellularQuality) { DevicePrefs.pickCellularQuality(it ?: "original") } },
                        )
                    },
                )
            }

            group(AppText.get(R.string.settings_downloads), AppText.get(R.string.settings_device_only)) {
                val done = DownloadStore.entries.filter { it.state == "done" }
                val bytes = DownloadStore.entries.sumOf { it.bytes }
                val presets = options?.downloadVideoPresets.orEmpty()
                val downloadOptions = listOf<Triple<String?, String, String?>>(
                    Triple("device", AppText.get(R.string.settings_download_device), AppText.get(R.string.settings_download_device_detail)),
                ) + presets.map { Triple(it.id, it.label, null) } +
                    Triple("original", AppText.get(R.string.settings_original), AppText.get(R.string.settings_original_download_detail))
                val downloadQualityName = downloadOptions.firstOrNull { it.first == DevicePrefs.downloadQuality }?.second
                    ?: DevicePrefs.downloadQuality.substringBefore('-')
                listOf(
                    {
                        val downloadTitle = stringResource(R.string.settings_download_quality)
                        SettingRow(
                            icon = Icons.Outlined.HighQuality,
                            title = stringResource(R.string.settings_quality),
                            value = stringResource(R.string.settings_download_quality_value, downloadQualityName),
                            onClick = { picker = Picker(downloadTitle, downloadOptions, DevicePrefs.downloadQuality) { DevicePrefs.pickDownloadQuality(it ?: "device") } },
                        )
                    },
                    {
                        SwitchRow(
                            icon = Icons.Outlined.Wifi,
                            title = stringResource(R.string.settings_wifi_only),
                            supporting = stringResource(R.string.settings_wifi_only_detail),
                            checked = DevicePrefs.downloadWifiOnly,
                            onChange = DevicePrefs::pickDownloadWifiOnly,
                        )
                    },
                    {
                        SettingRow(
                            icon = Icons.Outlined.SdStorage,
                            title = stringResource(R.string.settings_storage),
                            value = if (done.isEmpty()) stringResource(R.string.settings_nothing_downloaded) else pluralStringResource(R.plurals.settings_storage_value, done.size, done.size, formatBytes(bytes)),
                            onClick = null,
                        )
                    },
                    {
                        SettingRow(
                            icon = Icons.Outlined.DeleteSweep,
                            title = stringResource(R.string.settings_remove_all_downloads),
                            value = null,
                            enabled = DownloadStore.entries.isNotEmpty(),
                            destructive = true,
                            onClick = { confirmClear = true },
                        )
                    },
                )
            }

            group(AppText.get(R.string.settings_about)) {
                listOf(
                    {
                        SettingRow(
                            icon = Icons.Outlined.Info,
                            title = stringResource(R.string.settings_app_name),
                            value = stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
                            onClick = null,
                        )
                    },
                    {
                        SettingRow(
                            icon = Icons.Outlined.Gavel,
                            title = stringResource(R.string.settings_licenses),
                            value = null,
                            trailingArrow = true,
                            onClick = { showLicenses = true },
                        )
                    },
                )
            }
        }
    }

    picker?.let { open ->
        PickerSheet(open, onDismiss = { picker = null })
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text(stringResource(R.string.settings_remove_all_title)) },
            text = { Text(stringResource(R.string.settings_remove_all_body)) },
            confirmButton = {
                TextButton(onClick = {
                    DownloadStore.entries.map { it.itemId }.forEach { DownloadStore.remove(context, it) }
                    confirmClear = false
                }) { Text(stringResource(R.string.settings_remove_all)) }
            },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text(stringResource(R.string.common_cancel)) } },
        )
    }

    if (confirmSignOut) {
        val active = Accounts.active
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text(active?.host?.let { stringResource(R.string.settings_sign_out_title, it) } ?: stringResource(R.string.settings_sign_out_this_title)) },
            text = {
                Text(
                    if (Accounts.all.size > 1) {
                        stringResource(R.string.settings_sign_out_body_others)
                    } else {
                        stringResource(R.string.settings_sign_out_body_last)
                    },
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmSignOut = false
                    val leaving = active ?: return@TextButton
                    scope.launch {
                        // Ends this phone's session on the server; a server that can't be reached is forgotten anyway.
                        attempt { Server.call("/auth/sign-out", "{}") }
                        Accounts.remove(leaving.id)
                    }
                }) { Text(stringResource(R.string.settings_sign_out)) }
            },
            dismissButton = { TextButton(onClick = { confirmSignOut = false }) { Text(stringResource(R.string.common_cancel)) } },
        )
    }

    if (showLicenses) {
        AlertDialog(
            onDismissRequest = { showLicenses = false },
            title = { Text(stringResource(R.string.settings_licenses)) },
            text = {
                Text(
                    "Red Hat Display and Red Hat Text: SIL Open Font License 1.1\n" +
                        "Jetpack Compose, Material 3, Media3: Apache License 2.0\n" +
                        "OkHttp, Coil, kotlinx.serialization: Apache License 2.0\n" +
                        "Jellyfin's FFmpeg decoder for Media3: FFmpeg's license (LGPL or GPL)",
                    style = MaterialTheme.typography.bodyMedium,
                )
            },
            confirmButton = { TextButton(onClick = { showLicenses = false }) { Text(stringResource(R.string.common_done)) } },
        )
    }
}

fun formatBytes(bytes: Long): String = when {
    bytes >= 1L shl 30 -> String.format(AppLocale, "%.1f GB", bytes / (1L shl 30).toDouble())
    bytes >= 1L shl 20 -> String.format(AppLocale, "%.0f MB", bytes / (1L shl 20).toDouble())
    else -> String.format(AppLocale, "%.0f KB", bytes / 1024.0)
}

/**
 * A heading and its rows in one rounded group, the rows 2 dp apart with the
 * group's outer corners large and the inner ones small, as Android's own
 * settings draw them.
 */
private fun LazyListScope.group(title: String, supporting: String? = null, rows: () -> List<@Composable () -> Unit>) {
    item(key = "group:$title") {
        Column(Modifier.padding(top = 28.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.padding(start = 16.dp, bottom = if (supporting == null) 8.dp else 2.dp),
            )
            if (supporting != null) {
                Text(
                    supporting,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 16.dp, bottom = 8.dp),
                )
            }
            val list = rows()
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                list.forEachIndexed { index, row ->
                    val top = if (index == 0) 24.dp else 4.dp
                    val bottom = if (index == list.lastIndex) 24.dp else 4.dp
                    Surface(
                        shape = RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom),
                        color = MaterialTheme.colorScheme.surfaceContainer,
                    ) { row() }
                }
            }
        }
    }
}

/** A server this phone is signed in to: tap to show it, with a check on the one showing. */
@Composable
private fun ServerRow(account: ServerAccount, active: Boolean, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(enabled = !active, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Dns, contentDescription = null, tint = if (active) scheme.primary else scheme.onSurfaceVariant)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(account.host, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                (account.displayName ?: account.userName)?.let { stringResource(R.string.settings_signed_in_as, it) } ?: stringResource(R.string.settings_signed_in),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (active) Icon(Icons.Filled.Check, contentDescription = stringResource(R.string.settings_showing_now), tint = scheme.primary)
    }
}

@Composable
private fun SettingRow(
    icon: ImageVector,
    title: String,
    value: String?,
    onClick: (() -> Unit)?,
    enabled: Boolean = true,
    trailingArrow: Boolean = false,
    destructive: Boolean = false,
) {
    val scheme = MaterialTheme.colorScheme
    val alpha = if (enabled) 1f else .38f
    val titleColor = (if (destructive) scheme.error else scheme.onSurface).copy(alpha = alpha)
    Row(
        Modifier.fillMaxWidth()
            .heightIn(min = 64.dp)
            .then(if (onClick != null && enabled) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = (if (destructive) scheme.error else scheme.onSurfaceVariant).copy(alpha = alpha))
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = titleColor)
            if (value != null) {
                Text(
                    value,
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant.copy(alpha = alpha),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        // A row that goes somewhere gets an arrow; one that opens a list of choices
        // gets the up-and-down mark, so neither passes for a line of information.
        when {
            trailingArrow -> Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = scheme.onSurfaceVariant)
            onClick != null && !destructive -> Icon(
                Icons.Outlined.UnfoldMore,
                contentDescription = null,
                tint = scheme.onSurfaceVariant.copy(alpha = alpha),
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun SwitchRow(icon: ImageVector, title: String, supporting: String?, checked: Boolean, onChange: (Boolean) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(role = Role.Switch) { onChange(!checked) }
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = scheme.onSurfaceVariant)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            if (supporting != null) {
                Text(supporting, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = null)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PickerSheet(picker: Picker, onDismiss: () -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = state, containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
        Text(
            picker.title,
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp),
        )
        LazyColumn(Modifier.fillMaxWidth().navigationBarsPadding(), contentPadding = PaddingValues(bottom = 16.dp)) {
            items(picker.options, key = { it.first ?: "\u0000" }) { (value, label, description) ->
                val chosen = value == picker.selected
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 56.dp)
                        .selectable(selected = chosen, role = Role.RadioButton) {
                            picker.onPick(value)
                            scope.launch { state.hide() }.invokeOnCompletion { onDismiss() }
                        }
                        .padding(horizontal = 24.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = chosen, onClick = null)
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text(label, style = MaterialTheme.typography.bodyLarge)
                        if (description != null) {
                            Text(description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CenteredLoading() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
}
