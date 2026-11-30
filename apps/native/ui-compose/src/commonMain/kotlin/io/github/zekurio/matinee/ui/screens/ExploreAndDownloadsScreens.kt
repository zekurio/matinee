package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.AdminRequestItem
import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.CatalogBrowseInput
import io.github.zekurio.matinee.api.CatalogBrowseTitle
import io.github.zekurio.matinee.api.CatalogFilters
import io.github.zekurio.matinee.api.CatalogInput
import io.github.zekurio.matinee.api.CatalogRef
import io.github.zekurio.matinee.api.CatalogTitleDetail
import io.github.zekurio.matinee.api.CatalogTitleSummary
import io.github.zekurio.matinee.api.DiscoverRails
import io.github.zekurio.matinee.api.DownloadResolutionReady
import io.github.zekurio.matinee.api.DownloadResolutionUnavailable
import io.github.zekurio.matinee.api.DownloadResolveInput
import io.github.zekurio.matinee.api.DownloadWishes
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.RequestId
import io.github.zekurio.matinee.api.RequestItem
import io.github.zekurio.matinee.api.RequestQueue
import io.github.zekurio.matinee.core.ToastKind
import io.github.zekurio.matinee.core.formatBytes
import io.github.zekurio.matinee.core.itemNames
import io.github.zekurio.matinee.core.runsQueue
import io.github.zekurio.matinee.downloads.DownloadMeta
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.platform.NativeDownloadKind
import io.github.zekurio.matinee.platform.NativeDownloadRequest
import io.github.zekurio.matinee.platform.NativeDownloadState
import io.github.zekurio.matinee.platform.SavedSubtitleFile
import io.github.zekurio.matinee.player.buildPlaybackDevice
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.ConfirmDialog
import io.github.zekurio.matinee.ui.kit.EmptyState
import io.github.zekurio.matinee.ui.kit.ErrorState
import io.github.zekurio.matinee.ui.kit.ExpandableText
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.KitDialog
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.KitSheet
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.MeterBar
import io.github.zekurio.matinee.ui.kit.PageHeader
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.media.CatalogPosterCard
import io.github.zekurio.matinee.ui.media.MatineeArtwork
import io.github.zekurio.matinee.ui.media.MediaRail
import io.github.zekurio.matinee.ui.media.WideMediaCard
import io.github.zekurio.matinee.ui.media.progressFractionOf
import kotlinx.coroutines.launch

@Composable
fun ExploreScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    var rails by remember { mutableStateOf<DiscoverRails?>(null) }
    var rows by remember { mutableStateOf<Map<String, List<CatalogBrowseTitle>>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(api) {
        loading = true
        error = null
        try {
            val loaded = api.discover.rails()
            rails = loaded
            val map = LinkedHashMap<String, List<CatalogBrowseTitle>>()
            for (rail in loaded.rails) {
                val res = runCatching { api.discover.row(id = rail.id, seed = rail.seed) }.getOrNull()
                if (res != null && res.items.isNotEmpty()) {
                    map[rail.id] = res.items
                }
            }
            rows = map
        } catch (cause: Throwable) {
            error = cause.message ?: strings.discoverFailed
        } finally {
            loading = false
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = strings.tabExplore,
            trailing = {
                MatineeButton(
                    onClick = { onNavigate(Route.Requests(queue = false)) },
                    icon = Lucide.inbox,
                    look = ButtonLook.GHOST,
                    size = ButtonSize.ICON,
                )
                if (runsQueue(st.currentUser)) {
                    MatineeButton(
                        onClick = { onNavigate(Route.Requests(queue = true)) },
                        icon = Lucide.listChecks,
                        look = ButtonLook.GHOST,
                        size = ButtonSize.ICON,
                    )
                }
            },
        )
        when {
            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
            error != null -> ErrorState(message = error, onRetry = {}, modifier = Modifier.fillMaxSize())
            rows.isEmpty() -> EmptyState(
                icon = Lucide.compass,
                title = strings.webDiscoverEmpty,
                message = strings.webDiscoverEmptyHint,
                modifier = Modifier.fillMaxSize(),
            )
            else -> LazyColumn(
                contentPadding = PaddingValues(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                val loadedRails = rails?.rails.orEmpty()
                for (rail in loadedRails) {
                    val items = rows[rail.id].orEmpty()
                    if (items.isNotEmpty()) {
                        item(key = rail.id) {
                            MediaRail(
                                title = rail.seed?.name ?: rail.id.replace('_', ' ').replaceFirstChar { it.uppercase() },
                                items = items,
                                key = { "${it.ref.kind}:${it.ref.provider}:${it.ref.providerId}" },
                                actionLabel = if (rail.browse != null) strings.commonSeeAll else null,
                                onAction = rail.browse?.let { b ->
                                    { onNavigate(Route.CatalogBrowse(kind = b.kinds.firstOrNull() ?: "movie", sort = b.sort)) }
                                },
                            ) { item ->
                                CatalogPosterCard(
                                    item = CatalogTitleSummary(
                                        ref = item.ref,
                                        name = item.name,
                                        year = item.year,
                                        poster = item.poster,
                                        availability = item.availability,
                                    ),
                                    onClick = {
                                        onNavigate(Route.CatalogDetail(item.ref.kind, item.ref.provider, item.ref.providerId))
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CatalogScreen(
    graph: AppGraph,
    kind: String,
    provider: String,
    providerId: String,
    libraryId: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()
    val ref = remember(kind, provider, providerId) { CatalogRef(kind = kind, provider = provider, providerId = providerId) }

    var detail by remember { mutableStateOf<CatalogTitleDetail?>(null) }
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(api, ref, libraryId) {
        loading = true
        detail = runCatching { api.catalog.details(CatalogInput(ref = ref, libraryId = libraryId)) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = detail?.name ?: "", onBack = onBack)
        if (loading || detail == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            val d = detail!!
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                item(key = "backdrop") {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .aspectRatio(16f / 9f)
                            .clip(RoundedCornerShape(KitRadius.panel)),
                    ) {
                        MatineeArtwork(artwork = d.backdrop ?: d.poster, size = ArtworkSize.LARGE, modifier = Modifier.fillMaxSize())
                    }
                }
                item(key = "meta") {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        BasicText(text = d.name, style = text.xl.copy(fontWeight = FontWeight.Bold, color = colors.foreground))
                        val facts = listOfNotNull(d.year?.toString(), d.status, d.contentRating).joinToString(" · ")
                        if (facts.isNotEmpty()) BasicText(text = facts, style = text.sm.copy(color = colors.mutedForeground))
                        val avail = d.availability
                        val reqId = avail.requestId
                        when {
                            avail.state == "available" || avail.state == "here" -> MatineeButton(
                                onClick = { onBack() },
                                label = strings.webCatalogBadgeHere,
                                icon = Lucide.check,
                                look = ButtonLook.PRIMARY,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            reqId != null && (avail.state == "asked" || avail.state == "requested") -> MatineeButton(
                                onClick = {
                                    graph.requestsHub.holdAndRun(
                                        ids = listOf(reqId),
                                        message = strings.webRequestsToastCancelled(d.name),
                                        undo = !graph.platform.device.isTv,
                                    ) {
                                        api.requests.cancel(RequestId(reqId))
                                    }
                                },
                                label = strings.webRequestsCancel,
                                look = ButtonLook.DESTRUCTIVE,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            else -> MatineeButton(
                                onClick = {
                                    if (!busy) {
                                        busy = true
                                        scope.launch {
                                            runCatching {
                                                graph.requestsHub.ask(
                                                    api = api,
                                                    ref = ref,
                                                    libraryId = libraryId,
                                                    undo = !graph.platform.device.isTv,
                                                )
                                            }.onSuccess {
                                                detail = runCatching { api.catalog.details(CatalogInput(ref = ref, libraryId = libraryId)) }.getOrNull()
                                            }
                                            busy = false
                                        }
                                    }
                                },
                                label = strings.webRequestsAdd,
                                icon = Lucide.plus,
                                look = ButtonLook.PRIMARY,
                                loading = busy,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        d.overview?.takeIf { it.isNotBlank() }?.let { ov ->
                            ExpandableText(body = ov)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun CatalogBrowseScreen(
    graph: AppGraph,
    kind: String,
    sort: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var items by remember { mutableStateOf<List<CatalogBrowseTitle>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, kind, sort) {
        loading = true
        val page = runCatching {
            api.discover.browse(CatalogBrowseInput(kind = kind, filters = CatalogFilters(), sort = sort, page = 1))
        }.getOrNull()
        items = page?.items.orEmpty()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = if (kind == "show") MatineeTheme.strings.favoritesShows else MatineeTheme.strings.favoritesMovies, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 118.dp),
                contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(items, key = { "${it.ref.kind}:${it.ref.provider}:${it.ref.providerId}" }) { item ->
                    CatalogPosterCard(
                        item = CatalogTitleSummary(item.ref, item.name, item.year, item.poster, item.availability),
                        onClick = { onNavigate(Route.CatalogDetail(item.ref.kind, item.ref.provider, item.ref.providerId)) },
                    )
                }
            }
        }
    }
}

@Composable
fun RequestsScreen(
    graph: AppGraph,
    initialQueue: Boolean,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val heldIds by graph.requestsHub.heldIds.collectAsState()
    val hubVersion by graph.requestsHub.version.collectAsState()
    val canQueue = runsQueue(st.currentUser)
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var queueTab by remember(initialQueue) { mutableStateOf(initialQueue && canQueue) }
    var myRequests by remember { mutableStateOf<List<RequestItem>>(emptyList()) }
    var queue by remember { mutableStateOf<RequestQueue?>(null) }
    var loading by remember { mutableStateOf(true) }
    var declineTarget by remember { mutableStateOf<AdminRequestItem?>(null) }
    var declineNote by remember { mutableStateOf("") }

    LaunchedEffect(api, queueTab, hubVersion) {
        loading = true
        if (queueTab && canQueue) {
            queue = runCatching { api.admin.requests.queue(limit = 50) }.getOrNull()
        } else {
            myRequests = runCatching { api.requests.mine(limit = 50).items }.getOrDefault(emptyList())
        }
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.webSettingsSectionRequestsLabel, onBack = onBack)
        if (canQueue) {
            ChipStrip(
                items = listOf("mine" to "Mine", "queue" to "Queue"),
                selectedId = if (queueTab) "queue" else "mine",
                onSelect = { queueTab = it == "queue" },
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
        }
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else if (!queueTab) {
            val visible = myRequests.filter { it.id !in heldIds }
            if (visible.isEmpty()) {
                EmptyState(icon = Lucide.inbox, title = strings.webRequestsEmptyNone, message = strings.webRequestsEmptyNoneHint, modifier = Modifier.fillMaxSize())
            } else {
                LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(visible, key = { it.id }) { req ->
                        KitCard(onClick = { onNavigate(Route.CatalogDetail(req.title.ref.kind, req.title.ref.provider, req.title.ref.providerId)) }) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    BasicText(req.title.name, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
                                    BasicText(req.state, style = text.xs.copy(color = colors.mutedForeground))
                                }
                                MatineeButton(
                                    onClick = {
                                        graph.requestsHub.holdAndRun(
                                            ids = listOf(req.id),
                                            message = strings.webRequestsToastCancelled(req.title.name),
                                            undo = !graph.platform.device.isTv,
                                        ) {
                                            api.requests.cancel(RequestId(req.id))
                                        }
                                    },
                                    label = strings.webRequestsCancel,
                                    look = ButtonLook.DESTRUCTIVE,
                                    size = ButtonSize.SM,
                                )
                            }
                        }
                    }
                }
            }
        } else {
            val q = queue
            val allQueue = ((q?.waiting.orEmpty()) + (q?.needsAttention.orEmpty()) + (q?.onTheWay.orEmpty())).filter { it.id !in heldIds }
            if (allQueue.isEmpty()) {
                EmptyState(icon = Lucide.inbox, title = strings.webRequestsEmptyNone, modifier = Modifier.fillMaxSize())
            } else {
                LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(allQueue, key = { it.id }) { req ->
                        KitCard {
                            BasicText(req.title.name, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
                            BasicText(req.status, style = text.xs.copy(color = colors.mutedForeground))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (req.status == "waiting") {
                                    MatineeButton(
                                        onClick = {
                                            graph.requestsHub.holdAndRun(
                                                ids = listOf(req.id),
                                                message = strings.webRequestsToastAdded(req.title.name),
                                                undo = !graph.platform.device.isTv,
                                            ) {
                                                api.admin.requests.approve(id = req.id)
                                            }
                                        },
                                        label = strings.webRequestsAdd,
                                        look = ButtonLook.PRIMARY,
                                        size = ButtonSize.SM,
                                    )
                                    MatineeButton(
                                        onClick = {
                                            declineTarget = req
                                            declineNote = ""
                                        },
                                        label = strings.webRequestsDecline,
                                        look = ButtonLook.DESTRUCTIVE,
                                        size = ButtonSize.SM,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    declineTarget?.let { target ->
        KitDialog(
            onDismiss = { declineTarget = null },
            title = strings.webRequestsDecline,
            actions = {
                MatineeButton(onClick = { declineTarget = null }, label = strings.webRequestsDeclineCancel, look = ButtonLook.GHOST)
                MatineeButton(
                    onClick = {
                        val note = declineNote.trim().takeIf { it.isNotEmpty() }
                        declineTarget = null
                        graph.requestsHub.holdAndRun(
                            ids = listOf(target.id),
                            message = strings.webRequestsToastDeclined(target.title.name),
                            undo = !graph.platform.device.isTv,
                        ) {
                            api.admin.requests.decline(id = target.id, note = note)
                        }
                    },
                    label = strings.webRequestsDeclineSubmit,
                    look = ButtonLook.DESTRUCTIVE,
                )
            },
        ) {
            MatineeTextField(
                value = declineNote,
                onValueChange = { declineNote = it },
                label = strings.webRequestsDeclineNote,
                placeholder = strings.webRequestsDeclineNotePlaceholder,
            )
        }
    }
}

@Composable
fun DownloadsScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val allEntries by graph.downloads.entries.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    val entries = remember(allEntries, st.activeOrigin) { graph.downloads.entriesForServer(st.activeOrigin) }
    val totalBytes = remember(entries) { entries.sumOf { it.entry.bytes } }
    var confirmRemoveAll by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = strings.downloadsTitle,
            subtitle = if (totalBytes > 0) formatBytes(totalBytes, strings) else null,
            trailing = {
                if (entries.isNotEmpty()) {
                    MatineeButton(
                        onClick = { confirmRemoveAll = true },
                        icon = Lucide.trash,
                        look = ButtonLook.GHOST,
                        size = ButtonSize.ICON,
                    )
                }
            },
        )
        if (!graph.platform.downloads.supported) {
            EmptyState(icon = Lucide.download, title = strings.downloadsOffTitle, message = strings.downloadsOffDescription, modifier = Modifier.fillMaxSize())
        } else if (entries.isEmpty()) {
            EmptyState(icon = Lucide.download, title = strings.downloadsEmpty, message = strings.downloadsEmptyHint, modifier = Modifier.fillMaxSize())
        } else {
            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(entries, key = { it.entry.id }) { dl ->
                    val entry = dl.entry
                    KitCard(
                        onClick = if (entry.state == NativeDownloadState.DONE) {
                            { onNavigate(Route.Play(entry.id)) }
                        } else null,
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                BasicText(entry.name, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                val stateText = when (entry.state) {
                                    NativeDownloadState.DONE -> strings.downloadsDone
                                    NativeDownloadState.PAUSED -> strings.downloadsStatePaused
                                    NativeDownloadState.FAILED -> entry.errorMessage ?: strings.downloadsFailed
                                    NativeDownloadState.QUEUED -> strings.downloadsStateWaiting
                                    NativeDownloadState.RUNNING -> "${formatBytes(entry.bytes, strings)}" + (entry.totalBytes?.let { " / ${formatBytes(it, strings)}" } ?: "")
                                }
                                BasicText(stateText, style = text.xs.copy(color = colors.mutedForeground))
                                val total = entry.totalBytes
                                if (entry.state == NativeDownloadState.RUNNING && total != null && total > 0L) {
                                    MeterBar(fraction = (entry.bytes.toFloat() / total.toFloat()).coerceIn(0f, 1f))
                                }
                            }
                            when (entry.state) {
                                NativeDownloadState.RUNNING, NativeDownloadState.QUEUED -> MatineeButton(
                                    onClick = { graph.downloads.pause(entry.id) },
                                    icon = Lucide.pause,
                                    look = ButtonLook.OUTLINE,
                                    size = ButtonSize.ICON_SM,
                                )
                                NativeDownloadState.PAUSED, NativeDownloadState.FAILED -> MatineeButton(
                                    onClick = { graph.downloads.resume(entry.id) },
                                    icon = Lucide.play,
                                    look = ButtonLook.OUTLINE,
                                    size = ButtonSize.ICON_SM,
                                )
                                NativeDownloadState.DONE -> MatineeButton(
                                    onClick = { onNavigate(Route.Play(entry.id)) },
                                    icon = Lucide.play,
                                    look = ButtonLook.PRIMARY,
                                    size = ButtonSize.ICON_SM,
                                )
                            }
                            MatineeButton(
                                onClick = { graph.downloads.remove(entry.id) },
                                icon = Lucide.trash,
                                look = ButtonLook.GHOST,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                }
            }
        }
    }

    if (confirmRemoveAll) {
        ConfirmDialog(
            title = strings.downloadsRemoveAll,
            message = strings.downloadsRemoveAllConfirm,
            confirmLabel = strings.commonRemove,
            cancelLabel = strings.commonCancel,
            destructive = true,
            onDismiss = { confirmRemoveAll = false },
            onConfirm = {
                confirmRemoveAll = false
                for (e in entries) graph.downloads.remove(e.entry.id)
            },
        )
    }
}

@Composable
fun DownloadSheet(
    graph: AppGraph,
    item: MediaItem,
    onDismiss: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val origin = st.activeOrigin ?: return
    val settings by graph.downloads.settings.collectAsState()
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    var kind by remember { mutableStateOf(if (settings.defaultVersion == "original") NativeDownloadKind.ORIGINAL else NativeDownloadKind.DEVICE) }
    var busy by remember { mutableStateOf(false) }

    KitSheet(onDismiss = onDismiss, title = strings.downloadsAction, subtitle = itemNames(item, strings).title) {
        ChipStrip(
            items = listOf(
                NativeDownloadKind.DEVICE.wire to strings.downloadsChoiceDevice,
                NativeDownloadKind.ORIGINAL.wire to strings.downloadsChoiceOriginal,
            ),
            selectedId = kind.wire,
            onSelect = { kind = NativeDownloadKind.fromWire(it) },
        )
        Spacer(Modifier.height(8.dp))
        MatineeButton(
            onClick = {
                if (!busy) {
                    busy = true
                    scope.launch {
                        try {
                            graph.downloads.askToNotify()
                            val prefs = graph.playerPrefs.state.value
                            val device = buildPlaybackDevice(
                                engine = prefs.engine,
                                capabilities = graph.platform.playerHost.codecs(),
                                preferences = prefs,
                                languageTag = graph.platform.system.systemLanguageTag(),
                            )
                            val resolutions = api.downloads.resolve(
                                DownloadResolveInput(
                                    ids = listOf(item.id),
                                    device = device,
                                    wishes = DownloadWishes(container = if (kind == NativeDownloadKind.ORIGINAL) null else "mp4"),
                                ),
                            )
                            val first = resolutions.firstOrNull()
                            if (first is DownloadResolutionUnavailable) {
                                graph.toasts.show(first.message, kind = ToastKind.ERROR)
                            } else if (first is DownloadResolutionReady) {
                                val audioList = runCatching { api.media.audio(item.id) }.getOrDefault(emptyList())
                                val subList = runCatching { api.media.subtitles(item.id).tracks }.getOrDefault(emptyList())
                                val meta = DownloadMeta(
                                    item = item,
                                    audioTracks = audioList,
                                    subtitleTracks = subList,
                                    offline = first.offline,
                                )
                                val ext = if (kind == NativeDownloadKind.ORIGINAL) item.container else (first.plan.container ?: "mp4")
                                val fileName = "${item.id}.$ext"
                                val subs = first.plan.subtitles.map { sub ->
                                    SavedSubtitleFile(
                                        trackId = sub.id,
                                        file = "${item.id}_${sub.id}.vtt",
                                        url = api.paths.subtitle(item.id, sub.id).toString(),
                                    )
                                }
                                val streamUrl = api.paths.stream(item.id).toString()
                                graph.downloads.enqueue(
                                    NativeDownloadRequest(
                                        id = item.id,
                                        server = origin,
                                        apiBase = api.paths.base.toString(),
                                        kind = kind,
                                        file = fileName,
                                        name = itemNames(item, strings).showName + (item.label.code?.let { " $it" } ?: ""),
                                        meta = meta.encode(),
                                        streamUrl = streamUrl,
                                        subtitles = subs,
                                        imageUrl = (item.episode?.still ?: item.title?.images?.poster)?.let {
                                            api.paths.artwork(it.id, ArtworkSize.MEDIUM).toString()
                                        },
                                        spec = first.spec.toJson().toString(),
                                        totalBytes = if (kind == NativeDownloadKind.ORIGINAL) item.sizeBytes else first.plan.estimatedBytes,
                                    ),
                                )
                                graph.toasts.show(strings.downloadsStart, kind = ToastKind.SUCCESS)
                                onDismiss()
                            }
                        } catch (cause: Throwable) {
                            graph.toasts.show(cause.message ?: strings.downloadsFailed, kind = ToastKind.ERROR)
                        } finally {
                            busy = false
                        }
                    }
                }
            },
            label = strings.downloadsStart,
            icon = Lucide.download,
            look = ButtonLook.PRIMARY,
            loading = busy,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
