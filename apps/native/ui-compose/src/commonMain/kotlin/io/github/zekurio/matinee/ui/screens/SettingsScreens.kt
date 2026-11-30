package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.DEFAULT_PLAYBACK_PREFERENCES
import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.api.Session
import io.github.zekurio.matinee.api.SubtitleMode
import io.github.zekurio.matinee.core.AppLicenses
import io.github.zekurio.matinee.core.KnownLogValues
import io.github.zekurio.matinee.core.MAX_LOG_LINES
import io.github.zekurio.matinee.core.ToastKind
import io.github.zekurio.matinee.core.UserCode
import io.github.zekurio.matinee.core.can
import io.github.zekurio.matinee.core.formatAppLog
import io.github.zekurio.matinee.core.formatBytes
import io.github.zekurio.matinee.downloads.DownloadSubtitleMode
import io.github.zekurio.matinee.l10n.AppLanguage
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.SubtitleEdge
import io.github.zekurio.matinee.player.SUBTITLE_SCALES
import io.github.zekurio.matinee.player.SubtitleBackgroundChoice
import io.github.zekurio.matinee.player.SubtitleColorChoice
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.ConfirmDialog
import io.github.zekurio.matinee.ui.kit.KeyValueRow
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeSwitch
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.PageHeader
import io.github.zekurio.matinee.ui.kit.SectionHeader
import io.github.zekurio.matinee.ui.kit.SettingsRow
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.kit.ThemeAppearance
import io.github.zekurio.matinee.ui.kit.ThemePreferences
import io.github.zekurio.matinee.ui.resources.Res
import kotlinx.coroutines.launch

@Composable
fun SettingsScreen(
    graph: AppGraph,
    themePrefs: ThemePreferences,
    onUpdateTheme: (ThemePreferences) -> Unit,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val user = st.currentUser
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    var filter by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.webSettingsTitle, onBack = onBack)
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
            MatineeTextField(
                value = filter,
                onValueChange = { filter = it },
                placeholder = strings.webSettingsSearch,
                leadingIcon = Lucide.search,
            )
        }
        val q = filter.trim().lowercase()
        fun matches(label: String): Boolean = q.isEmpty() || label.lowercase().contains(q)

        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "user-group") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionHeader(title = strings.webSettingsGroupAccount)
                    KitCard(padding = 6.dp) {
                        if (!st.isOffline && matches(strings.settingsPageAccount)) {
                            SettingsRow(title = strings.settingsPageAccount, icon = Lucide.userRound, onClick = { onNavigate(Route.SettingsPage("account")) })
                        }
                        if (matches(strings.settingsPageAppearance)) {
                            SettingsRow(title = strings.settingsPageAppearance, icon = Lucide.palette, onClick = { onNavigate(Route.SettingsPage("appearance")) })
                        }
                        if (matches(strings.settingsPagePlayback)) {
                            SettingsRow(title = strings.settingsPagePlayback, icon = Lucide.play, onClick = { onNavigate(Route.SettingsPage("playback")) })
                        }
                        if (matches(strings.settingsSubtitlesTitle)) {
                            SettingsRow(title = strings.settingsSubtitlesTitle, icon = Lucide.captions, onClick = { onNavigate(Route.SettingsPage("subtitles")) })
                        }
                        if (graph.platform.downloads.supported && matches(strings.downloadsTitle)) {
                            SettingsRow(title = strings.downloadsTitle, icon = Lucide.download, onClick = { onNavigate(Route.SettingsPage("downloads")) })
                        }
                        if (!st.isOffline && matches("Link device")) {
                            SettingsRow(title = "Link a TV or device", icon = Lucide.scanQrCode, onClick = { onNavigate(Route.LinkDevice) })
                        }
                        if (matches(strings.aboutTitle)) {
                            SettingsRow(title = strings.aboutTitle, icon = Lucide.info, onClick = { onNavigate(Route.SettingsPage("about")) })
                        }
                    }
                }
            }

            // Admin sections gated strictly by permissions (`can(user, ...)`).
            if (!st.isOffline && user != null) {
                val adminEntries = buildList {
                    if (can(user, Permission.libraryUpdate)) add(Triple("admin.libraries", strings.settingsAdminLibraries, Lucide.libraryBig))
                    if (can(user, Permission.fulfilmentRead)) add(Triple("admin.connections", strings.webSettingsSectionRequestsLabel, Lucide.link))
                    if (can(user, Permission.adminUserRead)) add(Triple("admin.users", strings.settingsAdminUsers, Lucide.users))
                    if (can(user, Permission.groupRead)) add(Triple("admin.access", strings.settingsAdminAccess, Lucide.shield))
                    if (can(user, Permission.authSettingsRead)) add(Triple("admin.auth", strings.settingsAdminAuthentication, Lucide.keyRound))
                    if (can(user, Permission.transcodingSettingsRead)) add(Triple("admin.transcoding", strings.settingsAdminTranscoding, Lucide.gauge))
                    if (can(user, Permission.trickplaySettingsRead)) add(Triple("admin.trickplay", strings.settingsAdminTrickplay, Lucide.image))
                    if (can(user, Permission.jobRead)) add(Triple("admin.jobs", strings.settingsAdminJobs, Lucide.activity))
                    if (can(user, Permission.networkSettingsRead)) add(Triple("admin.network", strings.settingsAdminNetwork, Lucide.network))
                    if (can(user, Permission.brandingRead)) add(Triple("admin.branding", strings.settingsAdminBranding, Lucide.paintbrush))
                }.filter { matches(it.second) }

                if (adminEntries.isNotEmpty()) {
                    item(key = "admin-group") {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            SectionHeader(title = strings.webSettingsGroupAdmin)
                            KitCard(padding = 6.dp) {
                                for ((key, label, icon) in adminEntries) {
                                    SettingsRow(title = label, icon = icon, onClick = { onNavigate(Route.SettingsPage(key)) })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SettingsPageScreen(
    graph: AppGraph,
    pageKey: String,
    themePrefs: ThemePreferences,
    hasDynamicColor: Boolean,
    onUpdateTheme: (ThemePreferences) -> Unit,
    onPreviewBranding: (String?, String?) -> Unit,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    when {
        pageKey.startsWith("admin.") -> AdminSettingsPageScreen(
            graph = graph,
            pageKey = pageKey,
            onPreviewBranding = onPreviewBranding,
            onBack = onBack,
            onNavigate = onNavigate,
        )
        pageKey == "account" -> AccountSettingsScreen(graph = graph, onBack = onBack)
        pageKey == "appearance" -> AppearanceSettingsScreen(
            graph = graph,
            themePrefs = themePrefs,
            hasDynamicColor = hasDynamicColor,
            onUpdateTheme = onUpdateTheme,
            onBack = onBack,
        )
        pageKey == "playback" -> PlaybackSettingsScreen(graph = graph, onBack = onBack)
        pageKey == "subtitles" -> SubtitlesSettingsScreen(graph = graph, onBack = onBack)
        pageKey == "downloads" -> DownloadsSettingsScreen(graph = graph, onBack = onBack)
        pageKey == "about" -> AboutSettingsScreen(graph = graph, onBack = onBack, onNavigate = onNavigate)
        pageKey == "licenses" -> LicensesListScreen(graph = graph, onBack = onBack, onNavigate = onNavigate)
        else -> onBack()
    }
}

@Composable
private fun AccountSettingsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val user = st.currentUser ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()

    var displayName by remember(user.displayName) { mutableStateOf(user.displayName.orEmpty()) }
    var sessions by remember { mutableStateOf<List<Session>>(emptyList()) }
    var confirmSignOut by remember { mutableStateOf(false) }

    LaunchedEffect(api) {
        sessions = runCatching { api.account.sessions.list() }.getOrDefault(emptyList())
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsPageAccount, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item(key = "profile") {
                KitCard {
                    MatineeTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = user.username,
                    )
                    MatineeButton(
                        onClick = {
                            scope.launch {
                                runCatching { api.account.profile.update(displayName = displayName.trim().takeIf { it.isNotEmpty() }) }
                                    .onSuccess {
                                        graph.session.updateUser(it)
                                        graph.toasts.show(strings.webCommonSaveBarSaved, kind = ToastKind.SUCCESS)
                                    }
                            }
                        },
                        label = strings.webCommonSaveBarSave,
                        look = ButtonLook.PRIMARY,
                    )
                }
            }
            item(key = "sessions") {
                KitCard {
                    SectionHeader(title = strings.tvSettingsDevices)
                    for (s in sessions) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                BasicText(s.deviceName ?: s.client, style = text.sm.copy(color = colors.foreground))
                                if (s.current) BasicText(strings.settingsThisComputer, style = text.xs.copy(color = colors.accent))
                            }
                            if (!s.current) {
                                MatineeButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { api.account.sessions.revoke(s.id) }
                                                .onSuccess { sessions = sessions.filterNot { it.id == s.id } }
                                        }
                                    },
                                    icon = Lucide.trash,
                                    look = ButtonLook.GHOST,
                                    size = ButtonSize.ICON_SM,
                                )
                            }
                        }
                    }
                }
            }
            item(key = "signout") {
                MatineeButton(
                    onClick = { confirmSignOut = true },
                    label = strings.webSettingsGroupAccount,
                    icon = Lucide.logOut,
                    look = ButtonLook.DESTRUCTIVE,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }

    if (confirmSignOut) {
        ConfirmDialog(
            title = "Sign out",
            message = strings.tvSignOutDescription,
            confirmLabel = "Sign out",
            cancelLabel = strings.commonCancel,
            destructive = true,
            onDismiss = { confirmSignOut = false },
            onConfirm = {
                confirmSignOut = false
                scope.launch { graph.session.signOut() }
            },
        )
    }
}

@Composable
private fun AppearanceSettingsScreen(
    graph: AppGraph,
    themePrefs: ThemePreferences,
    hasDynamicColor: Boolean,
    onUpdateTheme: (ThemePreferences) -> Unit,
    onBack: () -> Unit,
) {
    val localeOverride by graph.localeStore.override.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsPageAppearance, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item(key = "mode") {
                KitCard {
                    SectionHeader(title = strings.settingsPageAppearance)
                    ChipStrip(
                        items = listOf(
                            ThemeAppearance.SYSTEM.id to "System",
                            ThemeAppearance.LIGHT.id to "Light",
                            ThemeAppearance.DARK.id to "Dark",
                        ),
                        selectedId = themePrefs.appearance.id,
                        onSelect = { id -> onUpdateTheme(themePrefs.copy(appearance = ThemeAppearance.fromId(id))) },
                    )
                    if (hasDynamicColor) {
                        SettingsRow(
                            title = "Material You dynamic color",
                            trailing = {
                                MatineeSwitch(
                                    checked = themePrefs.materialYou,
                                    onCheckedChange = { on -> onUpdateTheme(themePrefs.copy(materialYou = on)) },
                                )
                            },
                        )
                    }
                }
            }
            item(key = "lang") {
                KitCard {
                    SectionHeader(title = "Language")
                    ChipStrip(
                        items = listOf(
                            "system" to "System",
                            AppLanguage.EN.tag to "English",
                            AppLanguage.DE.tag to "Deutsch",
                        ),
                        selectedId = localeOverride?.tag ?: "system",
                        onSelect = { tag ->
                            graph.localeStore.set(if (tag == "system") null else AppLanguage.fromTag(tag))
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun PlaybackSettingsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val prefs by graph.playerPrefs.state.collectAsState()
    val st by graph.session.state.collectAsState()
    val api = st.api
    val user = st.currentUser
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val scope = rememberCoroutineScope()
    val serverPlayback = user?.playback ?: DEFAULT_PLAYBACK_PREFERENCES

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsPagePlayback, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (graph.platform.playerHost.supportsMedia3) {
                item(key = "engine") {
                    KitCard {
                        SectionHeader(title = strings.playerStatsEngine)
                        ChipStrip(
                            items = listOf(PlayerEngineKind.MPV.id to "mpv", PlayerEngineKind.MEDIA3.id to "Media3"),
                            selectedId = prefs.engine.id,
                            onSelect = { id -> graph.playerPrefs.update { it.copy(engine = PlayerEngineKind.fromId(id)) } },
                        )
                        SettingsRow(
                            title = strings.playerStatsSoftware,
                            trailing = {
                                MatineeSwitch(
                                    checked = prefs.softwareDecoders,
                                    onCheckedChange = { on -> graph.playerPrefs.update { it.copy(softwareDecoders = on) } },
                                )
                            },
                        )
                    }
                }
            }
            item(key = "behavior") {
                KitCard {
                    SettingsRow(
                        title = strings.tvSettingsFrameRate,
                        subtitle = strings.tvSettingsFrameRateDescription,
                        trailing = {
                            MatineeSwitch(
                                checked = prefs.matchFrameRate,
                                onCheckedChange = { on -> graph.playerPrefs.update { it.copy(matchFrameRate = on) } },
                            )
                        },
                    )
                    SettingsRow(
                        title = strings.playerUpNext,
                        trailing = {
                            MatineeSwitch(
                                checked = prefs.autoplayNext,
                                onCheckedChange = { on -> graph.playerPrefs.update { it.copy(autoplayNext = on) } },
                            )
                        },
                    )
                    SettingsRow(
                        title = strings.playerFill,
                        trailing = {
                            MatineeSwitch(
                                checked = prefs.fillScreen,
                                onCheckedChange = { on -> graph.playerPrefs.update { it.copy(fillScreen = on) } },
                            )
                        },
                    )
                }
            }
            if (api != null) {
                item(key = "submode") {
                    KitCard {
                        SectionHeader(title = strings.settingsSubtitlesTitle)
                        ChipStrip(
                            items = listOf(
                                SubtitleMode.default to "Default",
                                SubtitleMode.foreign to "Foreign",
                                SubtitleMode.always to "Always",
                                SubtitleMode.forced to "Forced",
                                SubtitleMode.off to "Off",
                            ),
                            selectedId = serverPlayback.subtitleMode,
                            onSelect = { mode ->
                                scope.launch {
                                    runCatching {
                                        api.account.playback.setPreferences(serverPlayback.copy(subtitleMode = mode))
                                    }.onSuccess { graph.session.refreshUser() }
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SubtitlesSettingsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val prefs by graph.playerPrefs.state.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsSubtitlesTitle, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item(key = "size") {
                KitCard {
                    SectionHeader(title = strings.settingsSubtitlesSize)
                    ChipStrip(
                        items = SUBTITLE_SCALES.map { it.toString() to "${(it * 100).toInt()}%" },
                        selectedId = prefs.subtitleScale.toString(),
                        onSelect = { s -> s.toDoubleOrNull()?.let { v -> graph.playerPrefs.update { it.copy(subtitleScale = v) } } },
                    )
                }
            }
            item(key = "color") {
                KitCard {
                    SectionHeader(title = strings.settingsSubtitlesColor)
                    ChipStrip(
                        items = listOf(
                            SubtitleColorChoice.WHITE.id to strings.settingsSubtitlesColorWhite,
                            SubtitleColorChoice.YELLOW.id to strings.settingsSubtitlesColorYellow,
                            SubtitleColorChoice.CYAN.id to strings.settingsSubtitlesColorCyan,
                            SubtitleColorChoice.GREEN.id to strings.settingsSubtitlesColorGreen,
                        ),
                        selectedId = prefs.subtitleColor.id,
                        onSelect = { id -> graph.playerPrefs.update { it.copy(subtitleColor = SubtitleColorChoice.fromId(id)) } },
                    )
                }
            }
            item(key = "bg") {
                KitCard {
                    SectionHeader(title = strings.settingsSubtitlesBackground)
                    ChipStrip(
                        items = listOf(
                            SubtitleBackgroundChoice.NONE.id to strings.settingsSubtitlesBackgroundNone,
                            SubtitleBackgroundChoice.SHADED.id to strings.settingsSubtitlesBackgroundShaded,
                            SubtitleBackgroundChoice.BLACK.id to strings.settingsSubtitlesBackgroundBlack,
                        ),
                        selectedId = prefs.subtitleBackground.id,
                        onSelect = { id -> graph.playerPrefs.update { it.copy(subtitleBackground = SubtitleBackgroundChoice.fromId(id)) } },
                    )
                }
            }
            item(key = "edge") {
                KitCard {
                    SectionHeader(title = strings.settingsSubtitlesEdge)
                    ChipStrip(
                        items = listOf(
                            SubtitleEdge.NONE.id to strings.settingsSubtitlesEdgeNone,
                            SubtitleEdge.SHADOW.id to strings.settingsSubtitlesEdgeShadow,
                            SubtitleEdge.OUTLINE.id to strings.settingsSubtitlesEdgeOutline,
                        ),
                        selectedId = prefs.subtitleEdge.id,
                        onSelect = { id -> graph.playerPrefs.update { it.copy(subtitleEdge = SubtitleEdge.fromId(id)) } },
                    )
                }
            }
        }
    }
}

@Composable
private fun DownloadsSettingsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val settings by graph.downloads.settings.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.downloadsTitle, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item(key = "prefs") {
                KitCard {
                    SettingsRow(
                        title = strings.downloadsUnmetered,
                        trailing = {
                            MatineeSwitch(
                                checked = settings.unmeteredOnly,
                                onCheckedChange = { graph.downloads.setUnmeteredOnly(it) },
                            )
                        },
                    )
                    SectionHeader(title = strings.downloadsDefaultTitle)
                    ChipStrip(
                        items = listOf("device" to strings.downloadsChoiceDevice, "original" to strings.downloadsChoiceOriginal),
                        selectedId = settings.defaultVersion,
                        onSelect = { graph.downloads.setDefaultVersion(it) },
                    )
                    SectionHeader(title = strings.downloadsDefaultSubtitles)
                    ChipStrip(
                        items = listOf(
                            DownloadSubtitleMode.USED.id to strings.downloadsSubtitlesUsed,
                            DownloadSubtitleMode.ALL.id to strings.downloadsSubtitlesAll,
                            DownloadSubtitleMode.NONE.id to strings.downloadsSubtitlesNone,
                        ),
                        selectedId = settings.subtitles.id,
                        onSelect = { graph.downloads.setSubtitles(DownloadSubtitleMode.fromId(it)) },
                    )
                    KeyValueRow(strings.downloadsStorage, formatBytes(graph.downloads.freeBytes(), strings))
                }
            }
        }
    }
}

@Composable
fun LinkDeviceScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val scope = rememberCoroutineScope()

    var code by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = "Link a device", onBack = onBack)
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            KitCard {
                MatineeTextField(
                    value = code,
                    onValueChange = { code = it },
                    placeholder = "BCDF-GHJK",
                    error = error,
                )
                MatineeButton(
                    onClick = {
                        val normalized = UserCode.normalize(code)
                        if (normalized == null) {
                            error = strings.webCommonErrorInvalidInput
                        } else if (!busy) {
                            busy = true
                            error = null
                            scope.launch {
                                runCatching { api.auth.device.approve(normalized) }
                                    .onSuccess {
                                        graph.toasts.show("Device approved", kind = ToastKind.SUCCESS)
                                        onBack()
                                    }
                                    .onFailure { err -> error = err.message ?: strings.webCommonErrorUnknown }
                                busy = false
                            }
                        }
                    },
                    label = "Approve device",
                    look = ButtonLook.PRIMARY,
                    loading = busy,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (graph.platform.system.hasCamera()) {
                    MatineeButton(
                        onClick = {
                            if (busy) return@MatineeButton
                            scope.launch {
                                val answer = graph.platform.system.requestCamera()
                                if (answer == io.github.zekurio.matinee.platform.CameraAnswer.BLOCKED) {
                                    graph.platform.system.openAppSettings()
                                    return@launch
                                }
                                if (answer != io.github.zekurio.matinee.platform.CameraAnswer.ALLOWED) return@launch
                                val raw = graph.platform.system.scanQrCode() ?: return@launch
                                val parsed = io.github.zekurio.matinee.core.scannedCode(raw)
                                if (parsed != null) {
                                    code = parsed.code
                                    error = null
                                } else {
                                    error = strings.webCommonErrorInvalidInput
                                }
                            }
                        },
                        label = "Scan QR code",
                        icon = Lucide.scanQrCode,
                        look = ButtonLook.OUTLINE,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
private fun AboutSettingsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()
    var logText by remember { mutableStateOf<String?>(null) }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.aboutTitle, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item(key = "info") {
                KitCard {
                    KeyValueRow(strings.aboutVersion, graph.platform.device.appVersion)
                    KeyValueRow(strings.aboutDevice, "${graph.platform.device.systemName} ${graph.platform.device.osVersion}")
                    SettingsRow(
                        title = strings.aboutLicenses,
                        icon = Lucide.scale,
                        onClick = { onNavigate(Route.SettingsPage("licenses")) },
                    )
                }
            }
            item(key = "logs") {
                KitCard {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        MatineeButton(
                            onClick = {
                                scope.launch {
                                    val raw = graph.platform.system.readLog(MAX_LOG_LINES)
                                    val known = KnownLogValues(
                                        server = st.activeServer?.display,
                                        account = listOfNotNull(st.currentUser?.username, st.currentUser?.displayName),
                                    )
                                    logText = formatAppLog(raw, known)
                                }
                            },
                            label = "Load app log",
                            look = ButtonLook.OUTLINE,
                            size = ButtonSize.SM,
                        )
                        if (logText != null) {
                            MatineeButton(
                                onClick = {
                                    graph.platform.system.copyToClipboard(logText!!)
                                    graph.toasts.show("Copied", kind = ToastKind.SUCCESS)
                                },
                                icon = Lucide.copy,
                                look = ButtonLook.GHOST,
                                size = ButtonSize.ICON_SM,
                            )
                            MatineeButton(
                                onClick = { graph.platform.system.shareText("Matinee log", logText!!) },
                                icon = Lucide.share,
                                look = ButtonLook.GHOST,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                    logText?.let { body ->
                        BasicText(text = body, style = text.xs.copy(color = colors.mutedForeground))
                    }
                }
            }
        }
    }
}

@Composable
private fun LicensesListScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val licenses = remember(graph.platform.device.platform) { AppLicenses.forPlatform(graph.platform.device.platform) }
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.aboutLicenses, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(licenses, key = { it.packageName }) { lic ->
                KitCard(padding = 6.dp) {
                    SettingsRow(
                        title = lic.packageName,
                        subtitle = lic.licenseAsset.substringAfterLast('/').removeSuffix(".txt"),
                        onClick = { onNavigate(Route.LicenseText(lic.packageName)) },
                    )
                }
            }
        }
    }
}

@Composable
fun LicenseTextScreen(
    packageName: String,
    onBack: () -> Unit,
) {
    val entry = remember(packageName) {
        (AppLicenses.common + AppLicenses.android + AppLicenses.apple).firstOrNull { it.packageName == packageName }
    }
    var notice by remember(packageName) { mutableStateOf("") }
    LaunchedEffect(entry) {
        if (entry != null) {
            notice = runCatching { Res.readBytes("files/${entry.licenseAsset}").decodeToString() }.getOrDefault("")
        }
    }
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = packageName, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp)) {
            item(key = "text") {
                BasicText(
                    text = notice,
                    style = text.xs.copy(color = colors.mutedForeground),
                )
            }
        }
    }
}
