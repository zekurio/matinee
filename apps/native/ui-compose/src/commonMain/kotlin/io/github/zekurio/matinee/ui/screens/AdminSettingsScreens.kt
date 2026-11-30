package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import io.github.zekurio.matinee.api.AdminAuthSettings
import io.github.zekurio.matinee.api.AdminGroupsListOutput
import io.github.zekurio.matinee.api.AdminNetworkSettings
import io.github.zekurio.matinee.api.AdminTranscodingSettings
import io.github.zekurio.matinee.api.AdminTrickplaySettings
import io.github.zekurio.matinee.api.AdminUser
import io.github.zekurio.matinee.api.Branding
import io.github.zekurio.matinee.api.DirectoryListing
import io.github.zekurio.matinee.api.FulfilmentConnection
import io.github.zekurio.matinee.api.JobsOverview
import io.github.zekurio.matinee.api.Library
import io.github.zekurio.matinee.api.LibraryInput
import io.github.zekurio.matinee.api.ThemeAccents
import io.github.zekurio.matinee.api.TitleKind
import io.github.zekurio.matinee.core.ToastKind
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.query.LiveResult
import io.github.zekurio.matinee.query.reconnectingFlow
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.KeyValueRow
import io.github.zekurio.matinee.ui.kit.KitBadge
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
import kotlinx.coroutines.launch

@Composable
fun AdminSettingsPageScreen(
    graph: AppGraph,
    pageKey: String,
    onPreviewBranding: (String?, String?) -> Unit,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    when (pageKey) {
        "admin.libraries" -> AdminLibrariesScreen(graph, onBack, onNavigate)
        "admin.connections" -> AdminConnectionsScreen(graph, onBack, onNavigate)
        "admin.users" -> AdminUsersScreen(graph, onBack, onNavigate)
        "admin.access" -> AdminAccessGroupsScreen(graph, onBack, onNavigate)
        "admin.auth" -> AdminAuthScreen(graph, onBack)
        "admin.transcoding" -> AdminTranscodingScreen(graph, onBack)
        "admin.trickplay" -> AdminTrickplayScreen(graph, onBack)
        "admin.jobs" -> AdminJobsScreen(graph, onBack)
        "admin.network" -> AdminNetworkScreen(graph, onBack)
        "admin.branding" -> AdminBrandingScreen(graph, onPreviewBranding, onBack)
        else -> onBack()
    }
}

@Composable
private fun AdminLibrariesScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()
    var libs by remember { mutableStateOf<List<Library>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api) {
        loading = true
        libs = runCatching { api.libraries.list() }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = strings.settingsAdminLibraries,
            onBack = onBack,
            trailing = {
                MatineeButton(
                    onClick = { onNavigate(Route.LibraryEditor(null)) },
                    icon = Lucide.plus,
                    look = ButtonLook.PRIMARY,
                    size = ButtonSize.ICON,
                )
            },
        )
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(libs, key = { it.id }) { lib ->
                    KitCard {
                        SettingsRow(
                            title = lib.name,
                            subtitle = lib.paths.joinToString(", "),
                            badge = lib.kind,
                            onClick = { onNavigate(Route.LibraryEditor(lib.id)) },
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { api.libraries.scan(lib.id) }
                                            .onSuccess { graph.toasts.show("Scan started", kind = ToastKind.SUCCESS) }
                                    }
                                },
                                label = "Scan",
                                icon = Lucide.refreshCw,
                                look = ButtonLook.OUTLINE,
                                size = ButtonSize.SM,
                            )
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { api.libraries.refreshMetadata(lib.id) }
                                            .onSuccess { graph.toasts.show("Metadata refresh started", kind = ToastKind.SUCCESS) }
                                    }
                                },
                                label = "Refresh metadata",
                                look = ButtonLook.GHOST,
                                size = ButtonSize.SM,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun LibraryEditorScreen(
    graph: AppGraph,
    libraryId: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val routerState by graph.router.state.collectAsState()
    val colors = MatineeTheme.colors
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    var name by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf(TitleKind.movie) }
    var paths by remember { mutableStateOf<List<String>>(emptyList()) }
    var language by remember { mutableStateOf("en-US") }
    var saving by remember { mutableStateOf(false) }

    LaunchedEffect(api, libraryId) {
        if (libraryId != null) {
            runCatching { api.libraries.get(libraryId) }.getOrNull()?.let { lib ->
                name = lib.name
                kind = lib.kind
                paths = lib.paths
                language = lib.metadataLanguage
            }
        }
    }

    LaunchedEffect(routerState.folderPickerResult) {
        val picked = graph.router.consumeFolderPickerResult()
        if (picked != null && picked !in paths) {
            paths = paths + picked
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = if (libraryId == null) "New library" else name.ifBlank { "Library" }, onBack = onBack)
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item(key = "form") {
                KitCard {
                    MatineeTextField(value = name, onValueChange = { name = it }, label = "Name")
                    ChipStrip(
                        items = listOf(TitleKind.movie to strings.favoritesMovies, TitleKind.show to strings.favoritesShows),
                        selectedId = kind,
                        onSelect = { kind = it },
                    )
                    SectionHeader(title = "Folders")
                    for (p in paths) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            BasicText(p, style = MatineeTheme.text.xs.copy(color = colors.foreground), modifier = Modifier.weight(1f))
                            MatineeButton(
                                onClick = { paths = paths - p },
                                icon = Lucide.trash,
                                look = ButtonLook.GHOST,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                    MatineeButton(
                        onClick = { onNavigate(Route.FolderPicker(existingPaths = paths.toSet())) },
                        label = "Add folder",
                        icon = Lucide.folderPlus,
                        look = ButtonLook.OUTLINE,
                    )
                    MatineeButton(
                        onClick = {
                            if (!saving && name.isNotBlank() && paths.isNotEmpty()) {
                                saving = true
                                scope.launch {
                                    runCatching {
                                        if (libraryId == null) {
                                            api.libraries.create(LibraryInput(name.trim(), kind, paths, null, language))
                                        } else {
                                            api.libraries.update(
                                                id = libraryId,
                                                name = name.trim(),
                                                kind = kind,
                                                paths = paths,
                                                metadataProvider = null,
                                                metadataLanguage = language,
                                            )
                                        }
                                    }.onSuccess {
                                        graph.toasts.show(strings.webCommonSaveBarSaved, kind = ToastKind.SUCCESS)
                                        onBack()
                                    }.onFailure { err ->
                                        graph.toasts.show(err.message ?: strings.webCommonErrorUnknown, kind = ToastKind.ERROR)
                                    }
                                    saving = false
                                }
                            }
                        },
                        label = strings.webCommonSaveBarSave,
                        look = ButtonLook.PRIMARY,
                        loading = saving,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
fun FolderPickerScreen(
    graph: AppGraph,
    initialPath: String?,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var currentPath by remember { mutableStateOf(initialPath) }
    var listing by remember { mutableStateOf<DirectoryListing?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, currentPath) {
        loading = true
        listing = runCatching { api.admin.browse(currentPath) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = listing?.path ?: "/",
            onBack = onBack,
            trailing = {
                listing?.path?.let { chosen ->
                    MatineeButton(
                        onClick = { graph.router.deliverFolderPickerResult(chosen) },
                        label = "Select",
                        look = ButtonLook.PRIMARY,
                        size = ButtonSize.SM,
                    )
                }
            },
        )
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            val l = listing
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                l?.parent?.let { parent ->
                    item(key = "parent") {
                        KitCard(padding = 6.dp) {
                            SettingsRow(title = "..", subtitle = parent, icon = Lucide.arrowLeft, onClick = { currentPath = parent })
                        }
                    }
                }
                items(l?.directories.orEmpty(), key = { it.path }) { dir ->
                    KitCard(padding = 6.dp) {
                        SettingsRow(title = dir.name, subtitle = dir.path, icon = Lucide.folderPlus, onClick = { currentPath = dir.path })
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminConnectionsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var list by remember { mutableStateOf<List<FulfilmentConnection>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api) {
        loading = true
        list = runCatching { api.admin.fulfilment.connections() }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.webSettingsSectionRequestsLabel, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(list, key = { it.id }) { conn ->
                    KitCard(padding = 6.dp) {
                        SettingsRow(
                            title = conn.name,
                            subtitle = conn.source,
                            badge = conn.defaultFor.joinToString(",").takeIf { it.isNotEmpty() },
                            onClick = { onNavigate(Route.ConnectionEditor(conn.id)) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminUsersScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var users by remember { mutableStateOf<List<AdminUser>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api) {
        loading = true
        users = runCatching { api.admin.users.list() }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminUsers, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(users, key = { it.id }) { u ->
                    KitCard(padding = 6.dp) {
                        SettingsRow(
                            title = u.displayName ?: u.username,
                            subtitle = "@${u.username} · ${u.sessions} sessions",
                            badge = u.role,
                            onClick = { onNavigate(Route.UserAccess(u.id)) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminAccessGroupsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var groups by remember { mutableStateOf<List<AdminGroupsListOutput>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api) {
        loading = true
        groups = runCatching { api.admin.groups.list() }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminAccess, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(groups, key = { it.id }) { g ->
                    KitCard(padding = 6.dp) {
                        SettingsRow(
                            title = g.name,
                            subtitle = "${g.members} members · downloads=${g.policy.downloads}",
                            badge = if (g.everyone) "Everyone" else null,
                            onClick = { onNavigate(Route.AccessGroup(g.id)) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminAuthScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var settings by remember { mutableStateOf<AdminAuthSettings?>(null) }

    LaunchedEffect(api) {
        settings = runCatching { api.admin.auth.get() }.getOrNull()
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminAuthentication, onBack = onBack)
        val s = settings
        if (s == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item(key = "auth") {
                    KitCard {
                        KeyValueRow("Passkeys enabled", s.passkeys.enabled.toString())
                        KeyValueRow("Passkey sign-up", s.passkeys.allowSignUp.toString())
                        KeyValueRow("OIDC enabled", s.oidc.enabled.toString())
                        KeyValueRow("OIDC provider", s.oidc.displayName.ifBlank { "-" })
                        KeyValueRow("Callback URL", s.callbackUrl)
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminTranscodingScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<AdminTranscodingSettings?>(null) }

    LaunchedEffect(api) {
        state = runCatching { api.admin.transcoding.get() }.getOrNull()
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminTranscoding, onBack = onBack)
        val s = state
        if (s == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item(key = "tc") {
                    KitCard {
                        KeyValueRow("Hardware acceleration", s.settings.hardwareAcceleration)
                        KeyValueRow("Encoder preset", s.settings.encoderPreset)
                        KeyValueRow("Hardware encoding", s.settings.enableHardwareEncoding.toString())
                        KeyValueRow("HEVC encoding", s.settings.allowHevcEncoding.toString())
                        KeyValueRow("AV1 encoding", s.settings.allowAv1Encoding.toString())
                        MatineeButton(
                            onClick = {
                                scope.launch {
                                    runCatching { api.admin.transcoding.detect() }
                                        .onSuccess {
                                            state = it
                                            graph.toasts.show("Detected hardware capabilities", kind = ToastKind.SUCCESS)
                                        }
                                }
                            },
                            label = "Detect hardware",
                            look = ButtonLook.OUTLINE,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminTrickplayScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()
    var state by remember { mutableStateOf<AdminTrickplaySettings?>(null) }

    LaunchedEffect(api) {
        state = runCatching { api.admin.trickplay.get() }.getOrNull()
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsAdminTrickplay, onBack = onBack)
        val s = state
        if (s == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item(key = "tp") {
                    KitCard {
                        SettingsRow(
                            title = "Enabled",
                            trailing = {
                                MatineeSwitch(
                                    checked = s.settings.enabled,
                                    onCheckedChange = { on ->
                                        val updated = s.settings.copy(enabled = on)
                                        scope.launch {
                                            runCatching { api.admin.trickplay.update(updated) }
                                                .onSuccess { state = it }
                                        }
                                    },
                                )
                            },
                        )
                        KeyValueRow("Progress", "${s.ready} / ${s.videos}")
                        KeyValueRow("Interval", "${s.settings.intervalSeconds}s")
                        KeyValueRow("Width", "${s.settings.width}px")
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminJobsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()
    var overview by remember { mutableStateOf<JobsOverview?>(null) }

    LaunchedEffect(api) {
        reconnectingFlow(open = { api.admin.jobs.live() }).collect { res ->
            if (res is LiveResult.Data) overview = res.value
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminJobs, onBack = onBack)
        val o = overview
        if (o == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(o.queues, key = { "q-${it.id}" }) { q ->
                    KitCard {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            BasicText(q.name, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
                            KitBadge(label = if (q.paused) "Paused" else "${q.active} active · ${q.waiting} waiting")
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching {
                                            if (q.paused) api.admin.jobs.resume(q.id) else api.admin.jobs.pause(q.id)
                                        }
                                    }
                                },
                                label = if (q.paused) "Resume" else "Pause",
                                look = ButtonLook.OUTLINE,
                                size = ButtonSize.SM,
                            )
                        }
                    }
                }
                items(o.tasks, key = { "t-${it.id}" }) { task ->
                    KitCard {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                BasicText(task.name, style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground))
                                BasicText(task.description, style = text.xs.copy(color = colors.mutedForeground))
                            }
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { api.admin.jobs.runTask(task.id) }
                                    }
                                },
                                icon = Lucide.play,
                                look = ButtonLook.OUTLINE,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminNetworkScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var state by remember { mutableStateOf<AdminNetworkSettings?>(null) }

    LaunchedEffect(api) {
        state = runCatching { api.admin.network.get() }.getOrNull()
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = MatineeTheme.strings.settingsAdminNetwork, onBack = onBack)
        val s = state
        if (s == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item(key = "net") {
                    KitCard {
                        KeyValueRow("Local networks", s.settings.localNetworks.joinToString(", ").ifBlank { "-" })
                        KeyValueRow("Trusted proxies", s.settings.trustedProxies.joinToString(", ").ifBlank { "-" })
                        KeyValueRow("Upload bitrate", s.settings.uploadBitrate?.let { "$it kbps" } ?: "Unlimited")
                    }
                }
            }
        }
    }
}

@Composable
private fun AdminBrandingScreen(
    graph: AppGraph,
    onPreviewBranding: (String?, String?) -> Unit,
    onBack: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val colors = MatineeTheme.colors
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    var loaded by remember { mutableStateOf<Branding?>(null) }
    var lightHex by remember { mutableStateOf("") }
    var darkHex by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }

    LaunchedEffect(api) {
        val b = runCatching { api.admin.branding.get() }.getOrNull()
        loaded = b
        lightHex = b?.themeAccents?.light.orEmpty()
        darkHex = b?.themeAccents?.dark.orEmpty()
    }

    LaunchedEffect(lightHex, darkHex) {
        onPreviewBranding(lightHex.trim().takeIf { it.isNotEmpty() }, darkHex.trim().takeIf { it.isNotEmpty() })
    }

    DisposableEffect(Unit) {
        onDispose { onPreviewBranding(null, null) }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.settingsAdminBranding, onBack = onBack)
        val b = loaded
        if (b == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(color = colors.accent) }
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item(key = "brand") {
                    KitCard {
                        MatineeTextField(value = lightHex, onValueChange = { lightHex = it }, label = "Light accent (#RRGGBB)", placeholder = "#C85B2D")
                        MatineeTextField(value = darkHex, onValueChange = { darkHex = it }, label = "Dark accent (#RRGGBB)", placeholder = "#E87A48")
                        MatineeButton(
                            onClick = {
                                if (!saving) {
                                    saving = true
                                    scope.launch {
                                        val nextAccents = ThemeAccents(
                                            light = lightHex.trim().takeIf { it.isNotEmpty() },
                                            dark = darkHex.trim().takeIf { it.isNotEmpty() },
                                        )
                                        runCatching { api.admin.branding.update(b.copy(themeAccents = nextAccents)) }
                                            .onSuccess { saved ->
                                                loaded = saved
                                                st.activeOrigin?.let { graph.accentsStore.saveForOrigin(it, saved.themeAccents) }
                                                graph.toasts.show(strings.webCommonSaveBarSaved, kind = ToastKind.SUCCESS)
                                            }
                                            .onFailure { err ->
                                                graph.toasts.show(err.message ?: strings.webCommonErrorUnknown, kind = ToastKind.ERROR)
                                            }
                                        saving = false
                                    }
                                }
                            },
                            label = strings.webCommonSaveBarSave,
                            look = ButtonLook.PRIMARY,
                            loading = saving,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }
    }
}
