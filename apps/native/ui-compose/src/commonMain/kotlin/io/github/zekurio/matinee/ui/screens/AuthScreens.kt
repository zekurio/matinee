package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.AuthConfig
import io.github.zekurio.matinee.api.DeviceCode
import io.github.zekurio.matinee.core.AuthState
import io.github.zekurio.matinee.core.ConnectErrorKind
import io.github.zekurio.matinee.core.ConnectResult
import io.github.zekurio.matinee.core.DeviceCodeEvent
import io.github.zekurio.matinee.core.DiscoveredServer
import io.github.zekurio.matinee.core.SavedServer
import io.github.zekurio.matinee.core.SignInErrorKind
import io.github.zekurio.matinee.core.SignInResult
import io.github.zekurio.matinee.core.Unreachability
import io.github.zekurio.matinee.core.deviceCodeSignIn
import io.github.zekurio.matinee.core.discoverNearbyServers
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ConfirmDialog
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.KitSheet
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.MatineeWordmark
import io.github.zekurio.matinee.ui.kit.QrCodeView
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.tv.TvButton
import io.github.zekurio.matinee.ui.tv.TvConfirmPanel
import io.github.zekurio.matinee.ui.tv.TvFocusSurface
import io.github.zekurio.matinee.ui.tv.TvSidePanel
import kotlinx.coroutines.launch

@Composable
fun ConnectingScreen(
    server: String,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Box(
        modifier = modifier.fillMaxSize().background(colors.background).padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            MatineeWordmark(height = 28.dp)
            Spinner(size = 28.dp, color = colors.accent)
            BasicText(
                text = server,
                style = text.sm.copy(color = colors.mutedForeground),
            )
        }
    }
}

@Composable
fun ConnectScreen(
    graph: AppGraph,
    canCancel: Boolean,
    isTv: Boolean,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    var address by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var discovered by remember { mutableStateOf<List<DiscoveredServer>>(emptyList()) }
    var scanning by remember { mutableStateOf(true) }
    var scanNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(scanNonce) {
        scanning = true
        try {
            discoverNearbyServers(graph.platform.lanDiscovery, graph.platform.localNetwork)
                .collect { found -> discovered = found }
        } catch (_: Throwable) {
            // LAN discovery is best-effort.
        } finally {
            scanning = false
        }
    }

    fun submit(raw: String, name: String? = null) {
        if (busy) return
        busy = true
        errorMessage = null
        scope.launch {
            when (val res = graph.session.connect(raw, name)) {
                ConnectResult.Connected -> Unit
                is ConnectResult.Failure -> {
                    errorMessage = when (res.kind) {
                        ConnectErrorKind.EMPTY -> strings.connectEmpty
                        ConnectErrorKind.NOT_MATINEE -> strings.serverUnreachable
                        ConnectErrorKind.FAILED -> res.cause?.message ?: strings.serverUnreachable
                    }
                }
            }
            busy = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .padding(if (isTv) 40.dp else 20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = if (isTv) 620.dp else 440.dp)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            MatineeWordmark(height = if (isTv) 32.dp else 26.dp)
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                BasicText(
                    text = if (isTv) strings.tvConnectTitle else strings.connectTitle,
                    style = text.xl.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground, textAlign = TextAlign.Center),
                )
                BasicText(
                    text = if (isTv) strings.tvConnectDescription else strings.connectDescription,
                    style = text.sm.copy(color = colors.mutedForeground, textAlign = TextAlign.Center),
                )
            }

            if (discovered.isNotEmpty() || scanning) {
                KitCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        BasicText(
                            text = if (scanning) strings.tvConnectSearching else strings.tvConnectFound,
                            style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                        )
                        if (scanning) {
                            Spinner(size = 16.dp, color = colors.accent)
                        } else {
                            MatineeButton(
                                onClick = { scanNonce++ },
                                label = strings.tvConnectSearchAgain,
                                look = ButtonLook.GHOST,
                                size = ButtonSize.SM,
                            )
                        }
                    }
                    for (srv in discovered) {
                        val rowContent: @Composable () -> Unit = {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                KitIcon(icon = Lucide.server, tint = colors.accent, size = 18.dp)
                                Column(modifier = Modifier.weight(1f)) {
                                    BasicText(
                                        text = srv.name,
                                        style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                                    )
                                    BasicText(
                                        text = srv.display,
                                        style = text.xs.copy(color = colors.mutedForeground),
                                    )
                                }
                                KitIcon(icon = Lucide.chevronRight, tint = colors.mutedForeground, size = 16.dp)
                            }
                        }
                        if (isTv) {
                            TvFocusSurface(onActivate = { submit(srv.url, srv.name) }, modifier = Modifier.fillMaxWidth()) {
                                rowContent()
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(KitRadius.control))
                                    .background(colors.surface)
                                    .clickable { submit(srv.url, srv.name) },
                            ) {
                                rowContent()
                            }
                        }
                    }
                }
            }

            KitCard {
                MatineeTextField(
                    value = address,
                    onValueChange = { address = it },
                    placeholder = strings.connectPlaceholder,
                    error = errorMessage,
                    leadingIcon = Lucide.globe,
                    enabled = !busy,
                    onSubmit = { submit(address) },
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                ) {
                    if (canCancel) {
                        if (isTv) {
                            TvButton(label = strings.commonCancel, onClick = { graph.session.cancelAdd() })
                        } else {
                            MatineeButton(
                                onClick = { graph.session.cancelAdd() },
                                label = strings.commonCancel,
                                look = ButtonLook.GHOST,
                                enabled = !busy,
                            )
                        }
                    }
                    if (isTv) {
                        TvButton(
                            label = strings.connectButton,
                            primary = true,
                            enabled = !busy,
                            onClick = { submit(address) },
                        )
                    } else {
                        MatineeButton(
                            onClick = { submit(address) },
                            label = strings.connectButton,
                            look = ButtonLook.PRIMARY,
                            loading = busy,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun SignInScreen(
    graph: AppGraph,
    server: String,
    config: AuthConfig,
    adding: Boolean,
    isTv: Boolean,
) {
    if (isTv) {
        TvSignInScreen(graph = graph, server = server, adding = adding)
        return
    }
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val sessionState by graph.session.state.collectAsState()
    val downloads by graph.downloads.entries.collectAsState()
    val scope = rememberCoroutineScope()

    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var showServers by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .padding(20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 420.dp)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            MatineeWordmark(height = 28.dp)
            KitCard {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    KitIcon(icon = Lucide.server, tint = colors.accent, size = 16.dp)
                    BasicText(
                        text = server,
                        style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                        modifier = Modifier.weight(1f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    MatineeButton(
                        onClick = {
                            if (adding) graph.session.cancelAdd() else showServers = true
                        },
                        label = if (adding) strings.commonCancel else strings.connectChangeServer,
                        look = ButtonLook.GHOST,
                        size = ButtonSize.SM,
                    )
                }

                if (error != null) {
                    BasicText(
                        text = error!!,
                        style = text.xs.copy(color = colors.danger),
                    )
                }

                MatineeButton(
                    onClick = {
                        if (!busy) {
                            busy = true
                            error = null
                            scope.launch {
                                when (val res = graph.session.browserSignIn()) {
                                    SignInResult.SignedIn, SignInResult.Cancelled -> Unit
                                    is SignInResult.Failure -> {
                                        error = when (res.kind) {
                                            SignInErrorKind.WRONG_STATE -> strings.webCommonErrorUnknown
                                            SignInErrorKind.FAILED -> res.cause?.message ?: strings.webCommonErrorUnknown
                                        }
                                    }
                                }
                                busy = false
                            }
                        }
                    },
                    label = config.oidc?.displayName?.let { "${strings.connectButton} ($it)" } ?: strings.connectButton,
                    icon = Lucide.logIn,
                    look = ButtonLook.PRIMARY,
                    size = ButtonSize.LG,
                    loading = busy,
                    modifier = Modifier.fillMaxWidth(),
                )

                val hasOfflineDownloads = downloads.any { it.state.wire == "done" } && sessionState.lastUser != null
                if (hasOfflineDownloads && !adding) {
                    MatineeButton(
                        onClick = { graph.session.enterOfflineMode() },
                        label = strings.downloadsWatchOffline,
                        icon = Lucide.cloudOff,
                        look = ButtonLook.OUTLINE,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }

    if (showServers) {
        ServerSwitcherSheet(graph = graph, onDismiss = { showServers = false })
    }
}

@Composable
private fun TvSignInScreen(
    graph: AppGraph,
    server: String,
    adding: Boolean,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var code by remember { mutableStateOf<DeviceCode?>(null) }
    var expired by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var restartNonce by remember { mutableIntStateOf(0) }
    var showServers by remember { mutableStateOf(false) }

    val origin = graph.session.activeSignInOrigin()
    LaunchedEffect(origin, restartNonce) {
        if (origin == null) return@LaunchedEffect
        code = null
        expired = false
        error = null
        val api = graph.session.plainApiFor(origin)
        deviceCodeSignIn(
            api = api,
            device = graph.platform.device,
            renewExpired = true,
        ).collect { ev ->
            when (ev) {
                is DeviceCodeEvent.Shown -> {
                    code = ev.code
                    expired = false
                    error = null
                }
                is DeviceCodeEvent.Approved -> {
                    graph.session.completeSignIn(origin, ev.session)
                }
                DeviceCodeEvent.Expired -> expired = true
                is DeviceCodeEvent.Failed -> {
                    if (ev.fatal) error = ev.error.message ?: strings.serverUnreachable
                }
                else -> Unit
            }
        }
    }

    Box(
        modifier = Modifier.fillMaxSize().background(colors.background).padding(48.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = Modifier.widthIn(max = 860.dp).fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(44.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                MatineeWordmark(height = 30.dp)
                BasicText(
                    text = strings.tvSigninTitle,
                    style = text.xl.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                )
                BasicText(
                    text = server,
                    style = text.sm.copy(color = colors.mutedForeground),
                )
                if (error != null) {
                    BasicText(text = error!!, style = text.sm.copy(color = colors.danger))
                    TvButton(label = strings.tvSigninNewCode, primary = true, onClick = { restartNonce++ })
                } else if (code == null) {
                    Spinner(size = 28.dp, color = colors.accent)
                } else {
                    val activeCode = code!!
                    BasicText(
                        text = activeCode.verificationUri,
                        style = text.sm.copy(color = colors.mutedForeground),
                    )
                    BasicText(
                        text = activeCode.userCode,
                        style = text.display.copy(fontWeight = FontWeight.Bold, color = colors.foreground),
                    )
                    if (expired) {
                        BasicText(text = strings.tvSigninExpiredShort, style = text.xs.copy(color = colors.warning))
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    TvButton(
                        label = if (adding) strings.commonCancel else strings.connectChangeServer,
                        onClick = {
                            if (adding) graph.session.cancelAdd() else showServers = true
                        },
                    )
                    TvButton(
                        label = strings.tvSigninNewCode,
                        onClick = { restartNonce++ },
                    )
                }
            }

            code?.let { activeCode ->
                QrCodeView(
                    data = activeCode.verificationUriComplete,
                    size = 220.dp,
                )
            }
        }

        TvServerPanel(
            visible = showServers,
            graph = graph,
            onDismiss = { showServers = false },
        )
    }
}

@Composable
fun UnreachableScreen(
    graph: AppGraph,
    state: AuthState.Unreachable,
    isTv: Boolean,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val sessionState by graph.session.state.collectAsState()
    var showServers by remember { mutableStateOf(false) }

    val reasonText = when (state.reason) {
        Unreachability.NO_NETWORK -> strings.downloadsOffline
        Unreachability.UNREADABLE_SESSION -> strings.webCommonErrorUnknown
        else -> strings.serverUnreachable
    }

    Box(
        modifier = Modifier.fillMaxSize().background(colors.background).padding(28.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.widthIn(max = 460.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            KitIcon(
                icon = if (state.reason == Unreachability.NO_NETWORK) Lucide.cloudOff else Lucide.server,
                tint = colors.mutedForeground,
                size = 38.dp,
            )
            BasicText(
                text = reasonText,
                style = text.lg.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground, textAlign = TextAlign.Center),
            )
            BasicText(
                text = state.server,
                style = text.sm.copy(color = colors.mutedForeground, textAlign = TextAlign.Center),
            )
            if (state.retrying) {
                Spinner(size = 24.dp, color = colors.accent)
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (isTv) {
                        TvButton(label = strings.commonRetry, primary = true, onClick = { graph.session.retry() })
                        if (state.reason == Unreachability.UNREADABLE_SESSION) {
                            TvButton(label = strings.connectButton, onClick = { graph.session.signInAgain() })
                        }
                        TvButton(label = strings.connectChangeServer, onClick = { showServers = true })
                    } else {
                        MatineeButton(onClick = { graph.session.retry() }, label = strings.commonRetry, look = ButtonLook.PRIMARY)
                        if (state.reason == Unreachability.UNREADABLE_SESSION) {
                            MatineeButton(onClick = { graph.session.signInAgain() }, label = strings.connectButton, look = ButtonLook.OUTLINE)
                        }
                        if (sessionState.lastUser != null) {
                            MatineeButton(
                                onClick = { graph.session.enterOfflineMode() },
                                label = strings.downloadsWatchOffline,
                                look = ButtonLook.OUTLINE,
                            )
                        }
                        MatineeButton(
                            onClick = { showServers = true },
                            label = strings.connectChangeServer,
                            look = ButtonLook.GHOST,
                        )
                    }
                }
            }
        }
    }

    if (showServers) {
        if (isTv) {
            TvServerPanel(visible = true, graph = graph, onDismiss = { showServers = false })
        } else {
            ServerSwitcherSheet(graph = graph, onDismiss = { showServers = false })
        }
    }
}

@Composable
fun ServerSwitcherSheet(
    graph: AppGraph,
    onDismiss: () -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val st by graph.session.state.collectAsState()
    val scope = rememberCoroutineScope()
    var confirmRemove by remember { mutableStateOf<SavedServer?>(null) }

    KitSheet(
        onDismiss = onDismiss,
        title = strings.serversTitle,
        headerTrailing = {
            MatineeButton(
                onClick = {
                    onDismiss()
                    graph.session.addServer()
                },
                label = strings.serversAdd,
                icon = Lucide.plus,
                look = ButtonLook.OUTLINE,
                size = ButtonSize.SM,
            )
        },
    ) {
        for (srv in st.servers) {
            val active = srv.origin == st.activeOrigin
            val removing = srv.origin in st.removing
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(KitRadius.control))
                    .background(if (active) colors.accentSurface else colors.surface)
                    .clickable(enabled = !removing) {
                        onDismiss()
                        graph.session.switchTo(srv.origin)
                    }
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                KitIcon(icon = Lucide.server, tint = if (active) colors.accent else colors.mutedForeground, size = 18.dp)
                Column(modifier = Modifier.weight(1f)) {
                    BasicText(
                        text = srv.label,
                        style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    BasicText(
                        text = srv.user?.displayName ?: srv.user?.username ?: strings.serversSignedOut,
                        style = text.xs.copy(color = colors.mutedForeground),
                        maxLines = 1,
                    )
                }
                if (active) {
                    KitBadge(label = strings.serversInUse)
                }
                MatineeButton(
                    onClick = { confirmRemove = srv },
                    icon = Lucide.trash,
                    look = ButtonLook.GHOST,
                    size = ButtonSize.ICON_SM,
                    loading = removing,
                )
            }
        }
    }

    confirmRemove?.let { target ->
        ConfirmDialog(
            title = strings.commonRemove,
            message = strings.serversRemoveBody,
            confirmLabel = strings.commonRemove,
            cancelLabel = strings.commonCancel,
            destructive = true,
            onDismiss = { confirmRemove = null },
            onConfirm = {
                confirmRemove = null
                scope.launch { graph.session.removeServer(target.origin) }
            },
        )
    }
}

@Composable
fun TvServerPanel(
    visible: Boolean,
    graph: AppGraph,
    onDismiss: () -> Unit,
) {
    val strings = MatineeTheme.strings
    val st by graph.session.state.collectAsState()
    val scope = rememberCoroutineScope()
    var confirmRemove by remember { mutableStateOf<SavedServer?>(null) }

    TvSidePanel(visible = visible && confirmRemove == null, title = strings.serversTitle, onDismiss = onDismiss) {
        for (srv in st.servers) {
            val active = srv.origin == st.activeOrigin
            TvButton(
                label = srv.label + (if (active) " (${strings.serversInUse})" else ""),
                icon = Lucide.server,
                primary = active,
                modifier = Modifier.fillMaxWidth(),
                onClick = {
                    onDismiss()
                    graph.session.switchTo(srv.origin)
                },
            )
            if (st.servers.size > 1 || !active) {
                TvButton(
                    label = "${strings.tvServersRemove}: ${srv.label}",
                    icon = Lucide.trash,
                    destructive = true,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { confirmRemove = srv },
                )
            }
        }
        Spacer(Modifier.height(8.dp))
        TvButton(
            label = strings.serversAdd,
            icon = Lucide.plus,
            modifier = Modifier.fillMaxWidth(),
            onClick = {
                onDismiss()
                graph.session.addServer()
            },
        )
    }

    confirmRemove?.let { target ->
        TvConfirmPanel(
            visible = true,
            title = strings.tvServersRemove,
            message = strings.tvServersRemoveDescription,
            confirmLabel = strings.commonRemove,
            cancelLabel = strings.commonCancel,
            destructive = true,
            onDismiss = { confirmRemove = null },
            onConfirm = {
                confirmRemove = null
                scope.launch { graph.session.removeServer(target.origin) }
            },
        )
    }
}
