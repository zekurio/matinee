package dev.matinee.tv

import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Logout
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Audiotrack
import androidx.compose.material.icons.outlined.AutoAwesomeMotion
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.ClosedCaption
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.FastForward
import androidx.compose.material.icons.outlined.FastRewind
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.Gavel
import androidx.compose.material.icons.outlined.HighQuality
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.QueryStats
import androidx.compose.material.icons.outlined.SkipNext
import androidx.compose.material.icons.outlined.Subtitles
import androidx.compose.material.icons.outlined.SwitchAccount
import androidx.compose.material.icons.outlined.Tv
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Icon
import androidx.tv.material3.ListItem
import androidx.tv.material3.ListItemDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.RadioButton
import androidx.tv.material3.Switch
import androidx.tv.material3.Text
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.Cache
import dev.matinee.core.LibraryPrefs
import dev.matinee.core.MatineePalette
import dev.matinee.core.PlaybackPrefs
import dev.matinee.core.PlayerBackend
import dev.matinee.core.QualityPreset
import dev.matinee.core.ServerAccount
import dev.matinee.core.SessionScope
import dev.matinee.core.VideoPreset
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.languageName
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.launch
import java.util.Locale
import dev.matinee.core.R as CoreR

/*
 * Settings as a TV lays them out: categories on the left, their settings on
 * the right, and focus on a category shows it. What follows the account to
 * every device (languages, subtitles, skips, specials) is saved on the
 * server; what depends on this TV (quality, auto-play, stats) stays here.
 * The choices come from the server's playback options, never a list of the
 * app's own.
 */

/** The left pane's categories, top to bottom. */
private enum class TvSettingsSection(@StringRes val label: Int, val icon: ImageVector) {
    Servers(R.string.tv_settings_servers_accounts, Icons.Outlined.Dns),
    Languages(R.string.tv_settings_languages_subtitles, Icons.Outlined.Subtitles),
    Playback(R.string.tv_settings_playback, Icons.Outlined.PlayCircle),
    Library(R.string.tv_settings_library, Icons.Outlined.VideoLibrary),
    About(R.string.tv_settings_about, Icons.Outlined.Info),
}

/** One option in a picker: what it saves, what it reads, and a line about it. */
private class TvSettingsChoice(val value: String?, val label: String, val detail: String? = null)

/** One open picker: its title, its options, which one is chosen, and what a pick does. */
private class TvSettingsPicker(
    val title: String,
    val choices: List<TvSettingsChoice>,
    val selected: String?,
    val onPick: (String?) -> Unit,
)

/** The skip steps a server without its own list offers, as `PlaybackOptions` defaults them. */
private val TvSettingsDefaultSkipSteps = listOf(5, 10, 15, 20, 30, 45, 60)

/** The Settings tab: servers and accounts, languages and subtitles, playback, library, about. */
@Composable
fun SettingsScreen(onAddServer: () -> Unit) {
    val scope = rememberCoroutineScope()
    val toast = LocalTvToast.current
    LaunchedEffect(Unit) { Account.ensure() }
    val me = Account.me
    val options = cached("playback:options") { Api.playbackOptions() }.value?.getOrNull()
    var section by rememberSaveable { mutableStateOf(TvSettingsSection.Servers) }
    var picker by remember { mutableStateOf<TvSettingsPicker?>(null) }
    var signingOut by remember { mutableStateOf<ServerAccount?>(null) }
    var showLicenses by remember { mutableStateOf(false) }
    val saveFailed = stringResource(R.string.tv_settings_save_failed)
    val sectionFocus = remember { TvSettingsSection.entries.associateWith { FocusRequester() } }

    val prefs = me?.playback ?: PlaybackPrefs()

    // Shown at once, saved behind it, and put back with a word if the server says no.
    fun save(next: PlaybackPrefs) {
        val before = Account.me ?: return
        Account.me = before.copy(playback = next)
        scope.launch {
            attempt { Api.setPlaybackPrefs(next) }
                .onSuccess { Account.me = it }
                .onFailure {
                    Account.me = before
                    toast.show(peopleMessage(it, saveFailed))
                }
        }
    }

    fun saveSpecials(on: Boolean) {
        val before = Account.me ?: return
        Account.me = before.copy(library = LibraryPrefs(showSpecials = on))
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
                    toast.show(peopleMessage(it, saveFailed))
                }
        }
    }

    Row(Modifier.fillMaxSize()) {
        // The categories, wide enough for the longest label with its chevron in
        // every language ("Sprachen & Untertitel": 16 + 24 icon + 8 + label + 8 +
        // 20 chevron + 16 inside 276 dp). Coming back from the right lands on the
        // one showing.
        Column(
            Modifier.width(304.dp)
                .fillMaxHeight()
                .background(Brush.horizontalGradient(listOf(MatineePalette.SurfaceContainerLowest, MatineePalette.Surface)))
                .padding(start = 16.dp, end = 12.dp, top = TvVerticalPadding, bottom = TvVerticalPadding)
                .focusProperties { onEnter = { runCatching { sectionFocus.getValue(section).requestFocus() } } }
                .focusGroup(),
        ) {
            Text(
                stringResource(R.string.tv_settings_title),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(start = 12.dp, top = 4.dp, bottom = 16.dp),
            )
            TvSettingsSection.entries.forEach { entry ->
                val selected = entry == section
                ListItem(
                    selected = selected,
                    onClick = { section = entry },
                    headlineContent = { Text(stringResource(entry.label), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    leadingContent = { Icon(entry.icon, contentDescription = null, modifier = Modifier.size(24.dp)) },
                    trailingContent = if (selected) {
                        { Icon(Icons.Outlined.ChevronRight, contentDescription = null, modifier = Modifier.size(20.dp)) }
                    } else {
                        null
                    },
                    modifier = Modifier.focusRequester(sectionFocus.getValue(entry))
                        .tvFocusMemory()
                        .onFocusChanged { if (it.isFocused) section = entry },
                    colors = ListItemDefaults.colors(
                        containerColor = Color.Transparent,
                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
                        selectedContainerColor = MatineePalette.SurfaceContainerHighest,
                        selectedContentColor = MaterialTheme.colorScheme.onSurface,
                        focusedContainerColor = MaterialTheme.colorScheme.onSurface,
                        focusedContentColor = MaterialTheme.colorScheme.surface,
                        focusedSelectedContainerColor = MaterialTheme.colorScheme.onSurface,
                        focusedSelectedContentColor = MaterialTheme.colorScheme.surface,
                    ),
                )
                Spacer(Modifier.height(4.dp))
            }
        }

        // The settings of the category showing.
        Box(Modifier.weight(1f).fillMaxHeight().focusGroup()) {
            AnimatedContent(
                targetState = section,
                transitionSpec = { fadeIn(tween(220, delayMillis = 40)) togetherWith fadeOut(tween(120)) },
                label = "settings-section",
            ) { shown ->
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 24.dp, end = TvHorizontalPadding, top = TvVerticalPadding, bottom = TvVerticalPadding + 16.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    when (shown) {
                        TvSettingsSection.Servers -> accountSettings(
                            onAddServer = onAddServer,
                            onSignOut = { signingOut = it },
                        )
                        TvSettingsSection.Languages -> languageSettings(
                            prefs = prefs,
                            audioLanguages = options?.audioLanguages.orEmpty(),
                            subtitleLanguages = options?.subtitleLanguages.orEmpty(),
                            onPicker = { picker = it },
                            onSave = ::save,
                        )
                        TvSettingsSection.Playback -> playbackSettings(
                            prefs = prefs,
                            skipSteps = options?.skipSteps ?: TvSettingsDefaultSkipSteps,
                            qualities = options?.qualities.orEmpty(),
                            onPicker = { picker = it },
                            onSave = ::save,
                        )
                        TvSettingsSection.Library -> librarySettings(
                            showSpecials = me?.library?.showSpecials == true,
                            onShowSpecials = ::saveSpecials,
                        )
                        TvSettingsSection.About -> aboutSettings(onLicenses = { showLicenses = true })
                    }
                }
            }
        }
    }

    picker?.let { open -> TvSettingsPickerDialog(open, onDismiss = { picker = null }) }

    signingOut?.let { leaving ->
        TvModalDialog(
            onDismiss = { signingOut = null },
            title = stringResource(R.string.tv_settings_sign_out_confirm_title, leaving.host),
        ) {
            TvDialogButtons(
                confirmLabel = stringResource(R.string.tv_settings_sign_out),
                onConfirm = {
                    signingOut = null
                    scope.launch {
                        // Ends that account's session on its server, whichever shows; a server that can't be
                        // reached is forgotten anyway.
                        attempt { Api.signOut(leaving) }
                        Accounts.remove(leaving.id)
                    }
                },
                dismissLabel = stringResource(CoreR.string.common_cancel),
                onDismiss = { signingOut = null },
            )
        }
    }

    if (showLicenses) {
        TvModalDialog(
            onDismiss = { showLicenses = false },
            title = stringResource(R.string.tv_settings_licenses),
            maxWidth = 720.dp,
        ) {
            listOf(
                "Red Hat Display and Red Hat Text" to "SIL Open Font License 1.1",
                "Jetpack Compose, Compose for TV (TV Material), Media3" to "Apache License 2.0",
                "OkHttp, Coil, ZXing, kotlinx.serialization" to "Apache License 2.0",
                "Jellyfin's FFmpeg decoder for Media3" to "FFmpeg's license (LGPL or GPL)",
                "libmpv (mpv, FFmpeg, libass, libplacebo)" to "GPL / LGPL",
            ).forEach { (software, license) ->
                Text(software, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface)
                Text(
                    license,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp, bottom = 14.dp),
                )
            }
            Spacer(Modifier.height(8.dp))
            TvDialogButtons(confirmLabel = stringResource(CoreR.string.common_done), onConfirm = { showLicenses = false })
        }
    }
}

// ---- The categories ----

private fun LazyListScope.accountSettings(onAddServer: () -> Unit, onSignOut: (ServerAccount) -> Unit) {
    item(key = "head") { TvSettingsHeader(stringResource(R.string.tv_settings_servers_accounts)) }
    items(Accounts.all, key = { "account:" + it.id }) { account ->
        val showing = account.id == Accounts.activeId
        TvSettingsRow(
            title = account.host,
            // The check marks the server showing now.
            supporting = accountSummary(account, showing),
            icon = Icons.Outlined.Dns,
            onClick = {
                if (!showing) {
                    Api.lockOnLeaving(account.id, null)
                    Accounts.switchTo(account.id)
                }
            },
            trailing = if (showing) {
                { Icon(Icons.Filled.CheckCircle, contentDescription = stringResource(R.string.tv_settings_showing_now), modifier = Modifier.size(24.dp)) }
            } else {
                null
            },
        )
    }
    if (TvProfiles.canSwitch) {
        item(key = "switch-profile") {
            TvSettingsRow(
                title = stringResource(CoreR.string.profiles_switch),
                value = Account.activeProfile?.name,
                icon = Icons.Outlined.SwitchAccount,
                onClick = { TvProfiles.open() },
            )
        }
        item(key = "ask-profile") {
            TvSettingsToggle(
                title = stringResource(CoreR.string.profiles_ask_on_launch),
                icon = Icons.Outlined.Groups,
                checked = TvPrefs.askWhoIsWatching,
                onChange = { TvPrefs.askWhoIsWatching = it },
            )
        }
    }
    item(key = "add") {
        TvSettingsRow(title = stringResource(R.string.tv_settings_add_server), icon = Icons.Outlined.Add, onClick = onAddServer)
    }
    item(key = "sign-out") {
        val showing = Accounts.active
        if (showing != null) {
            TvSettingsRow(
                title = stringResource(R.string.tv_settings_sign_out),
                icon = Icons.AutoMirrored.Outlined.Logout,
                onClick = { onSignOut(showing) },
            )
        }
    }
}

/**
 * Who you are on [account] and how this TV's session acts there: "Playback
 * only" for a device session, "Locked to Kids" for one pinned to a profile,
 * and its profiles on a second line when there's more than one to pick.
 */
@Composable
private fun accountSummary(account: ServerAccount, showing: Boolean): String? {
    val pinned = account.pinnedProfileId?.let { id -> account.profiles.firstOrNull { it.id == id }?.name ?: Account.activeProfile?.takeIf { showing }?.name }
    val watching = if (showing) Account.activeProfile?.takeUnless { it.isPrimary }?.name else null
    val first = listOfNotNull(
        account.displayName ?: account.userName,
        when {
            pinned != null -> stringResource(CoreR.string.profiles_locked_to, pinned)
            watching != null -> stringResource(CoreR.string.profiles_watching_as, watching)
            else -> null
        },
        if (account.sessionScope == SessionScope.DEVICE) stringResource(CoreR.string.profiles_playback_only) else null,
    ).joinToString("  ·  ").ifEmpty { null }
    val profiles = account.profiles.takeIf { it.size > 1 && account.pinnedProfileId == null }?.joinToString(", ") { it.name }
    return listOfNotNull(first, profiles).joinToString("\n").ifEmpty { null }
}

private fun LazyListScope.languageSettings(
    prefs: PlaybackPrefs,
    audioLanguages: List<String>,
    subtitleLanguages: List<String>,
    onPicker: (TvSettingsPicker) -> Unit,
    onSave: (PlaybackPrefs) -> Unit,
) {
    item(key = "head") { TvSettingsHeader(stringResource(R.string.tv_settings_languages_subtitles)) }
    item(key = "audio") {
        val title = stringResource(R.string.tv_settings_audio_language)
        val choices = listOf(
            TvSettingsChoice(null, stringResource(R.string.tv_settings_file_default)),
            TvSettingsChoice("original", stringResource(R.string.tv_settings_original_language)),
        ) + audioLanguages.map { TvSettingsChoice(it, languageName(it)) }
        TvSettingsRow(
            title = title,
            value = when (val language = prefs.audioLanguage) {
                null -> stringResource(R.string.tv_settings_file_default)
                "original" -> stringResource(R.string.tv_settings_original_language)
                else -> languageName(language)
            },
            icon = Icons.Outlined.Audiotrack,
            onClick = { onPicker(TvSettingsPicker(title, choices, prefs.audioLanguage) { onSave(prefs.copy(audioLanguage = it)) }) },
        )
    }
    item(key = "subtitles") {
        val title = stringResource(R.string.tv_settings_subtitles)
        val modes = listOf(
            TvSettingsChoice("default", stringResource(R.string.tv_settings_subtitles_default), stringResource(R.string.tv_settings_subtitles_default_detail)),
            TvSettingsChoice("always", stringResource(R.string.tv_settings_subtitles_always)),
            TvSettingsChoice("smart", stringResource(R.string.tv_settings_subtitles_foreign), stringResource(R.string.tv_settings_subtitles_foreign_detail)),
            TvSettingsChoice("onlyForced", stringResource(R.string.tv_settings_subtitles_forced), stringResource(R.string.tv_settings_subtitles_forced_detail)),
            TvSettingsChoice("none", stringResource(R.string.tv_settings_subtitles_off)),
        )
        TvSettingsRow(
            title = title,
            value = modes.firstOrNull { it.value == prefs.subtitleMode }?.label ?: prefs.subtitleMode,
            icon = Icons.Outlined.ClosedCaption,
            onClick = { onPicker(TvSettingsPicker(title, modes, prefs.subtitleMode) { onSave(prefs.copy(subtitleMode = it ?: "default")) }) },
        )
    }
    item(key = "subtitle-language") {
        val title = stringResource(R.string.tv_settings_subtitle_language)
        val choices = listOf(
            TvSettingsChoice(null, stringResource(R.string.tv_settings_device_language), languageName(Locale.getDefault().language)),
        ) + subtitleLanguages.map { TvSettingsChoice(it, languageName(it)) }
        TvSettingsRow(
            title = title,
            value = prefs.subtitleLanguage?.let(::languageName) ?: stringResource(R.string.tv_settings_device_language),
            icon = Icons.Outlined.Language,
            enabled = prefs.subtitleMode != "none",
            onClick = { onPicker(TvSettingsPicker(title, choices, prefs.subtitleLanguage) { onSave(prefs.copy(subtitleLanguage = it)) }) },
        )
    }
    item(key = "remember-audio") {
        TvSettingsToggle(
            title = stringResource(R.string.tv_settings_remember_audio),
            icon = Icons.Outlined.History,
            checked = prefs.rememberAudio,
            onChange = { onSave(prefs.copy(rememberAudio = it)) },
        )
    }
    item(key = "remember-subtitles") {
        TvSettingsToggle(
            title = stringResource(R.string.tv_settings_remember_subtitles),
            icon = Icons.Outlined.History,
            checked = prefs.rememberSubtitles,
            onChange = { onSave(prefs.copy(rememberSubtitles = it)) },
        )
    }
}

private fun LazyListScope.playbackSettings(
    prefs: PlaybackPrefs,
    skipSteps: List<Int>,
    qualities: List<QualityPreset>,
    onPicker: (TvSettingsPicker) -> Unit,
    onSave: (PlaybackPrefs) -> Unit,
) {
    item(key = "head") { TvSettingsHeader(stringResource(R.string.tv_settings_playback)) }
    item(key = "skip-back") {
        val title = stringResource(R.string.tv_settings_skip_back)
        val choices = skipSteps.map { TvSettingsChoice(it.toString(), stringResource(R.string.tv_settings_seconds_value, it)) }
        TvSettingsRow(
            title = title,
            value = stringResource(R.string.tv_settings_seconds_value, prefs.skipBackSeconds),
            icon = Icons.Outlined.FastRewind,
            onClick = {
                onPicker(TvSettingsPicker(title, choices, prefs.skipBackSeconds.toString()) {
                    onSave(prefs.copy(skipBackSeconds = it?.toIntOrNull() ?: prefs.skipBackSeconds))
                })
            },
        )
    }
    item(key = "skip-forward") {
        val title = stringResource(R.string.tv_settings_skip_forward)
        val choices = skipSteps.map { TvSettingsChoice(it.toString(), stringResource(R.string.tv_settings_seconds_value, it)) }
        TvSettingsRow(
            title = title,
            value = stringResource(R.string.tv_settings_seconds_value, prefs.skipForwardSeconds),
            icon = Icons.Outlined.FastForward,
            onClick = {
                onPicker(TvSettingsPicker(title, choices, prefs.skipForwardSeconds.toString()) {
                    onSave(prefs.copy(skipForwardSeconds = it?.toIntOrNull() ?: prefs.skipForwardSeconds))
                })
            },
        )
    }
    item(key = "quality") {
        val title = stringResource(R.string.tv_settings_streaming_quality)
        val original = stringResource(R.string.tv_settings_quality_original)
        val choices = listOf(TvSettingsChoice(TvPrefs.ORIGINAL, original)) + qualities.map { TvSettingsChoice(it.id, tvSettingsQualityName(it)) }
        val current = TvPrefs.streamingQuality
        TvSettingsRow(
            title = title,
            value = if (current == TvPrefs.ORIGINAL) original else qualities.firstOrNull { it.id == current }?.let(::tvSettingsQualityName) ?: current,
            icon = Icons.Outlined.HighQuality,
            onClick = { onPicker(TvSettingsPicker(title, choices, current) { TvPrefs.streamingQuality = it ?: TvPrefs.ORIGINAL }) },
        )
    }
    item(key = "backend") {
        val title = stringResource(CoreR.string.player_backend_title)
        val media3 = stringResource(CoreR.string.player_backend_media3)
        val mpv = stringResource(CoreR.string.player_backend_mpv)
        val choices = listOf(
            TvSettingsChoice(PlayerBackend.MEDIA3.id, media3, stringResource(CoreR.string.player_backend_media3_detail)),
            TvSettingsChoice(PlayerBackend.MPV.id, mpv, stringResource(CoreR.string.player_backend_mpv_detail)),
        )
        val current = TvPrefs.playerBackend
        TvSettingsRow(
            title = title,
            value = if (current == PlayerBackend.MPV) mpv else media3,
            icon = Icons.Outlined.PlayCircle,
            onClick = { onPicker(TvSettingsPicker(title, choices, current.id) { TvPrefs.playerBackend = PlayerBackend.fromId(it) }) },
        )
    }
    item(key = "autoplay") {
        TvSettingsToggle(
            title = stringResource(R.string.tv_settings_autoplay_next),
            icon = Icons.Outlined.SkipNext,
            checked = TvPrefs.autoPlayNext,
            onChange = { TvPrefs.autoPlayNext = it },
        )
    }
    item(key = "stats") {
        TvSettingsToggle(
            title = stringResource(R.string.tv_settings_show_stats),
            icon = Icons.Outlined.QueryStats,
            checked = TvPrefs.showPlaybackStats,
            onChange = { TvPrefs.showPlaybackStats = it },
        )
    }
}

private fun LazyListScope.librarySettings(showSpecials: Boolean, onShowSpecials: (Boolean) -> Unit) {
    item(key = "head") { TvSettingsHeader(stringResource(R.string.tv_settings_library)) }
    item(key = "specials") {
        TvSettingsToggle(
            title = stringResource(R.string.tv_settings_show_specials),
            icon = Icons.Outlined.AutoAwesomeMotion,
            checked = showSpecials,
            onChange = onShowSpecials,
        )
    }
}

private fun LazyListScope.aboutSettings(onLicenses: () -> Unit) {
    item(key = "head") { TvSettingsHeader(stringResource(R.string.tv_settings_about)) }
    item(key = "version") {
        val context = LocalContext.current
        val versionName = remember(context) {
            runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }
                .getOrNull()
                .orEmpty()
        }
        TvSettingsRow(
            title = stringResource(R.string.tv_settings_version),
            value = stringResource(R.string.tv_settings_app_version, versionName),
            icon = Icons.Outlined.Tv,
            onClick = {},
        )
    }
    item(key = "server") {
        val showing = Accounts.active
        if (showing != null) {
            TvSettingsRow(
                title = stringResource(R.string.tv_settings_server),
                value = listOfNotNull(showing.host, showing.displayName ?: showing.userName).joinToString(" · "),
                icon = Icons.Outlined.Dns,
                onClick = {},
            )
        }
    }
    item(key = "licenses") {
        TvSettingsRow(
            title = stringResource(R.string.tv_settings_licenses),
            icon = Icons.Outlined.Gavel,
            onClick = onLicenses,
        )
    }
}

/** "1080p · 8 Mbps" for a preset the server offers, or its id when it has no size. */
private fun tvSettingsQualityName(preset: QualityPreset): String =
    if (preset.height > 0 && preset.bitrate > 0) VideoPreset(preset.height, preset.bitrate).label else preset.id

// ---- Pieces ----

/** A category's heading on the right. */
@Composable
private fun TvSettingsHeader(title: String) {
    Text(
        title,
        style = MaterialTheme.typography.headlineSmall,
        color = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.fillMaxWidth().padding(start = 4.dp, top = 4.dp, bottom = 8.dp),
    )
}

/** Rows on a dark card at rest, inverted to near-white under focus, as TV settings draw them. */
@Composable
private fun tvSettingsRowColors() = ListItemDefaults.colors(
    containerColor = MatineePalette.SurfaceContainerLow,
    contentColor = MaterialTheme.colorScheme.onSurface,
    focusedContainerColor = MaterialTheme.colorScheme.onSurface,
    focusedContentColor = MaterialTheme.colorScheme.surface,
    selectedContainerColor = MatineePalette.SurfaceContainerHigh,
    selectedContentColor = MaterialTheme.colorScheme.onSurface,
    disabledContainerColor = MatineePalette.SurfaceContainerLow.copy(alpha = .5f),
    disabledContentColor = MaterialTheme.colorScheme.onSurface.copy(alpha = .38f),
)

/**
 * One setting: what it is, a line about it, and its value on the right, or
 * [trailing] in its place. A row with nothing to do still takes focus, so
 * the D-pad can scroll past it.
 */
@Composable
private fun TvSettingsRow(
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    supporting: String? = null,
    value: String? = null,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    trailing: (@Composable () -> Unit)? = null,
) {
    ListItem(
        selected = false,
        onClick = onClick,
        enabled = enabled,
        headlineContent = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = if (supporting != null) {
            { Text(supporting, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        } else {
            null
        },
        leadingContent = if (icon != null) {
            { Icon(icon, contentDescription = null, modifier = Modifier.size(24.dp)) }
        } else {
            null
        },
        trailingContent = when {
            trailing != null -> trailing
            value != null -> {
                { Text(value, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 16.dp)) }
            }
            else -> null
        },
        modifier = modifier.fillMaxWidth().tvFocusMemory(),
        colors = tvSettingsRowColors(),
    )
}

/** A setting that's on or off: OK flips it, and the switch shows which. */
@Composable
private fun TvSettingsToggle(
    title: String,
    icon: ImageVector,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
) {
    TvSettingsRow(
        title = title,
        icon = icon,
        onClick = { onChange(!checked) },
        // The row takes the press; the switch only shows the state.
        trailing = { Switch(checked = checked, onCheckedChange = null, modifier = Modifier.padding(start = 16.dp)) },
    )
}

/**
 * A picker's options as radio rows in a dialog, scrolled to and focused on
 * the one chosen. A pick saves it and closes the dialog.
 */
@Composable
private fun TvSettingsPickerDialog(picker: TvSettingsPicker, onDismiss: () -> Unit) {
    val chosen = picker.choices.indexOfFirst { it.value == picker.selected }
    val start = chosen.coerceAtLeast(0)
    val list = rememberLazyListState(initialFirstVisibleItemIndex = (start - 2).coerceAtLeast(0))
    val chosenFocus = remember { FocusRequester() }
    TvModalDialog(onDismiss = onDismiss, title = picker.title, maxWidth = 640.dp) {
        // After the dialog's own first focus, so the chosen option wins.
        LaunchedEffect(Unit) {
            awaitFrame()
            awaitFrame()
            runCatching { chosenFocus.requestFocus() }
        }
        LazyColumn(
            state = list,
            modifier = Modifier.fillMaxWidth().heightIn(max = 400.dp),
            contentPadding = PaddingValues(vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            itemsIndexed(picker.choices) { index, choice ->
                val isChosen = index == chosen
                ListItem(
                    selected = isChosen,
                    onClick = {
                        if (!isChosen) picker.onPick(choice.value)
                        onDismiss()
                    },
                    headlineContent = { Text(choice.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    supportingContent = choice.detail?.let { detail -> { Text(detail, maxLines = 2, overflow = TextOverflow.Ellipsis) } },
                    leadingContent = { RadioButton(selected = isChosen, onClick = null) },
                    modifier = if (index == start) Modifier.focusRequester(chosenFocus) else Modifier,
                )
            }
        }
    }
}
