package dev.matinee.proto

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.DownloadDone
import androidx.compose.material.icons.filled.DownloadForOffline
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.Movie
import androidx.compose.material.icons.filled.Hd
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material.icons.filled.SubtitlesOff
import androidx.compose.material.icons.outlined.Cast
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ButtonShapes
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FloatingToolbarDefaults
import androidx.compose.material3.HorizontalFloatingToolbar
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.IconToggleButton
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.runtime.rememberCoroutineScope
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.Artwork
import dev.matinee.core.Brand
import dev.matinee.core.Cache
import dev.matinee.core.Credit
import dev.matinee.core.Display
import dev.matinee.core.MediaItem
import dev.matinee.core.Probe
import dev.matinee.core.R as CoreR
import dev.matinee.core.Season
import dev.matinee.core.TitleDetail
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.dynamicRanges
import dev.matinee.core.episodeCode
import dev.matinee.core.episodeRuntimeMinutes
import dev.matinee.core.formatMinutes
import dev.matinee.core.isoLanguageName
import dev.matinee.core.oneDecimal
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.timeLeft
import kotlinx.coroutines.launch
import androidx.compose.animation.core.Animatable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.util.lerp
import kotlinx.coroutines.delay
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.ToggleButtonShapes
import androidx.compose.material3.ToggleButtonSize
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.text.TextAutoSize

private val Glass = Color(0x8C0E0E10)

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun TitleScreen(id: String, onBack: () -> Unit, onPlay: (itemId: String) -> Unit, onOpenEpisode: (itemId: String) -> Unit) {
    var attempt by remember(id) { mutableIntStateOf(0) }
    val loaded by cached("title:$id", refresh = attempt) { Api.title(id) }
    val scheme = MaterialTheme.colorScheme

    Box(Modifier.fillMaxSize().background(scheme.surface)) {
        val detail = loaded
        when {
            detail == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
            detail.isFailure -> TitleError(
                message = peopleMessage(detail.exceptionOrNull(), androidx.compose.ui.res.stringResource(R.string.title_load_failed)),
                onBack = onBack,
                onRetry = { attempt++ },
            )
            else -> detail.getOrNull()?.let { TitleContent(it, onBack = onBack, onPlay = onPlay, onOpenEpisode = onOpenEpisode) }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun BoxScope.TitleContent(detail: TitleDetail, onBack: () -> Unit, onPlay: (String) -> Unit, onOpenEpisode: (String) -> Unit) {
    val listState = rememberLazyListState()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val density = LocalDensity.current
    // About where the big title meets the status bar, so the small bar takes
    // over as the big one leaves, even on a short page that can't scroll far.
    val scrolledThreshold = remember(density) { with(density) { 200.dp.roundToPx() } }
    val scrolled by remember(listState, scrolledThreshold) {
        derivedStateOf {
            listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > scrolledThreshold
        }
    }
    // The floating toolbar takes over once the header's own buttons have gone under the small bar.
    val barBottom = WindowInsets.statusBars.getTop(density) + with(density) { 64.dp.toPx() }
    var actionsBottom by remember { mutableFloatStateOf(Float.POSITIVE_INFINITY) }
    val actionsGone by remember(listState, barBottom) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || actionsBottom < barBottom }
    }

    val seasons = remember(detail) {
        buildList {
            detail.seasons.forEach { add(SeasonChoice(it, seasonName(it.name, it.number))) }
            detail.specials?.let { add(SeasonChoice(it, AppText.get(CoreR.string.title_specials))) }
        }
    }
    val initialSeason = remember(seasons) {
        val next = detail.next?.seasonNumber
        seasons.indexOfFirst { next != null && it.season.number == next }.coerceAtLeast(0)
    }
    var selectedSeason by rememberSaveable(detail.id) { mutableIntStateOf(initialSeason) }
    val season = seasons.getOrNull(selectedSeason) ?: seasons.firstOrNull()

    var episodesAttempt by remember { mutableIntStateOf(0) }
    val seasonNumber = season?.season?.number
    val episodes by cached("items:${detail.id}:$seasonNumber", refresh = episodesAttempt) {
        if (detail.isShow && seasonNumber != null) Api.items(detail.id, seasonNumber) else emptyList()
    }

    val cast = remember(detail) { detail.credits.filter { it.kind == "actor" }.take(15) }
    val playNext: () -> Unit = { detail.next?.let { onPlay(it.id) } }
    val marks = rememberTitleMarks(detail)

    // A movie's button downloads its file; a show's downloads seasons, or manages what's here.
    val undo = LocalDownloadUndo.current
    val canDownload = cached("playback:options") { Api.playbackOptions() }.value?.getOrNull()?.downloads != false
    val next = detail.next
    val titleEntries = DownloadStore.activeEntries.filter { it.titleId == detail.id && it.key !in DownloadStore.leaving }
    // Picking the version and quality comes first, in a sheet.
    var downloadSheet by remember { mutableStateOf<MediaItem?>(null) }
    var showSheet by remember { mutableStateOf<ScopePick?>(null) }
    var manageSheet by remember { mutableStateOf<ScopePick?>(null) }
    downloadSheet?.let { item -> DownloadSheet(item, onDismiss = { downloadSheet = null }) }
    showSheet?.let { pick -> ShowDownloadSheet(detail.id, detail.name, pick.season, onDismiss = { showSheet = null }) }

    val seasonNumbers = remember(detail) { detail.seasons.map { it.number }.toSet() }
    val showTotal = remember(detail) { detail.seasons.sumOf { it.itemCount } }
    val downloadMark: DownloadMarkState
    val onDownload: (() -> Unit)?
    if (detail.isShow) {
        downloadMark = markOf(titleEntries, showTotal) { it.season in seasonNumbers }
        onDownload = {
            if (titleEntries.isEmpty()) showSheet = ScopePick(null) else manageSheet = ScopePick(null)
        }.takeIf { canDownload }
    } else {
        // Every version of the film that's here or on its way.
        val films = titleEntries.filter { it.state != DownloadStore.FAILED }
        downloadMark = markOf(films, 1)
        onDownload = next?.let { item ->
            { if (films.isEmpty()) downloadSheet = item else undo.remove(films.map { it.key }) }
        }?.takeIf { canDownload }
    }

    // The season's own downloads, for the button beside "Episodes".
    val seasonEntries = titleEntries.filter { seasonNumber != null && it.season == seasonNumber }
    val seasonMark = markOf(seasonEntries, season?.season?.itemCount ?: 0)
    val onDownloadSeason: (() -> Unit)? = seasonNumber?.let { number ->
        { if (seasonEntries.isEmpty()) showSheet = ScopePick(number) else manageSheet = ScopePick(number) }
    }?.takeIf { canDownload && detail.isShow }

    manageSheet?.let { pick ->
        val number = pick.season
        val shown = if (number == null) titleEntries else titleEntries.filter { it.season == number }
        val label = seasons.firstOrNull { it.season.number == number }?.label
        ManageDownloadsSheet(
            title = listOfNotNull(detail.name, label.takeIf { number != null }).joinToString(" · "),
            entries = shown,
            canDownloadMore = canDownload && (if (number == null) downloadMark else seasonMark) != DownloadMarkState.Done,
            onDownloadMore = { showSheet = ScopePick(number) },
            onDismiss = { manageSheet = null },
        )
    }

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = navBottom + 128.dp),
    ) {
        item(key = "header") {
            TitleHeader(
                detail,
                marks,
                downloadMark = downloadMark,
                onDownload = onDownload,
                onActionsMoved = { actionsBottom = it },
                onBack = onBack,
                onPlay = onPlay,
            )
        }

        if (detail.isShow && seasons.isNotEmpty()) {
            item(key = "episodes-header") {
                EpisodesHeader(
                    seasons = seasons,
                    selected = seasons.indexOf(season).coerceAtLeast(0),
                    onSelect = { selectedSeason = it },
                    downloadMark = seasonMark,
                    onDownload = onDownloadSeason,
                )
            }
            val state = episodes
            when {
                state == null -> item(key = "episodes-loading") { EpisodeLoading() }
                state.isFailure -> item(key = "episodes-error") {
                    EpisodeError(
                        message = peopleMessage(state.exceptionOrNull(), androidx.compose.ui.res.stringResource(R.string.title_episodes_failed)),
                        onRetry = { episodesAttempt++ },
                    )
                }
                else -> items(state.getOrNull().orEmpty(), key = { it.id }) { episode ->
                    val now = episode.id == detail.next?.id
                    EpisodeRow(
                        episode = episode,
                        // This file's download, else another version of the same episode.
                        download = titleEntries.firstOrNull { it.itemId == episode.id }
                            ?: titleEntries.firstOrNull { it.episodeKey == episode.episodeKey },
                        onClick = {
                            // The page shows the row's copy at once and fetches a fresh one behind it.
                            Cache.put("item:${episode.id}", episode)
                            Cache.expire("item:${episode.id}")
                            onOpenEpisode(episode.id)
                        },
                        modifier = Modifier.fillMaxWidth()
                            .padding(horizontal = 8.dp, vertical = if (now) 6.dp else 2.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .then(if (now) Modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh) else Modifier),
                        contentPadding = if (now) PaddingValues(8.dp) else PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }

        if (cast.isNotEmpty()) {
            item(key = "cast-header") { SectionHeader(androidx.compose.ui.res.stringResource(R.string.title_cast)) }
            item(key = "cast-row") { CastRow(cast) }
        }
    }

    // The bar that takes over once the big header has scrolled away.
    TitleTopBar(visible = scrolled, scrolledBy = { if (listState.firstVisibleItemIndex > 0) Int.MAX_VALUE else listState.firstVisibleItemScrollOffset }) {
        ScrolledBar(
            name = detail.name,
            subtitle = if (detail.isShow) season?.label else null,
            onBack = onBack,
        )
    }

    // The same actions, back as a floating toolbar under the thumb.
    FloatingActions(
        shown = actionsGone,
        marks = marks,
        downloadMark = downloadMark,
        onDownload = onDownload,
        onPlay = playNext,
        modifier = Modifier.align(Alignment.BottomCenter),
        removes = !detail.isShow,
    )
}

private data class SeasonChoice(val season: Season, val label: String)

/** Which season a download sheet is for; null for the whole show. */
private data class ScopePick(val season: Int?)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TitleHeader(
    detail: TitleDetail,
    marks: Marks,
    downloadMark: DownloadMarkState,
    onDownload: (() -> Unit)?,
    onActionsMoved: (bottom: Float) -> Unit,
    onBack: () -> Unit,
    onPlay: (String) -> Unit,
) {
    val next = detail.next

    TitleHero(detail.images.backdrop ?: detail.images.poster, detail.name, onBack) {
        Spacer(Modifier.height(6.dp))
        MetaRow(detail)
        Spacer(Modifier.height(16.dp))

        PlayActions(
            label = playLabel(detail),
            detail = playDetail(detail),
            marks = marks,
            downloadMark = downloadMark,
            onDownload = onDownload,
            onPlay = next?.let { item -> { onPlay(item.id) } },
            modifier = Modifier.onGloballyPositioned { onActionsMoved(it.positionInWindow().y + it.size.height) },
            removes = !detail.isShow,
        )

        next?.probe?.let { probe ->
            Spacer(Modifier.height(16.dp))
            TrackSummary(probe)
        }

        detail.overview?.let {
            Spacer(Modifier.height(12.dp))
            Overview(it, key = detail.id)
        }
        Spacer(Modifier.height(16.dp))
    }
}

/**
 * Play, then watched, favorite, and download, joined in one row. The row is
 * as tall as Play's label needs, and the three toggles stretch with it, so a
 * long label or a large font wraps instead of being cut. Play is off when
 * [onPlay] is null, and download when [onDownload] is.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun PlayActions(
    label: String,
    detail: String?,
    marks: Marks,
    downloadMark: DownloadMarkState,
    onDownload: (() -> Unit)?,
    onPlay: (() -> Unit)?,
    modifier: Modifier = Modifier,
    /** A single file's button removes it once it's here; a show's opens what can be done instead. */
    removes: Boolean = true,
) {
    val leading = ButtonGroupDefaults.connectedLeadingButtonShapes()
    val middle = ButtonGroupDefaults.connectedMiddleButtonShapes()
    val trailing = ButtonGroupDefaults.connectedTrailingButtonShapes()
    Row(
        modifier.fillMaxWidth().height(androidx.compose.foundation.layout.IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Button(
            onClick = { onPlay?.invoke() },
            enabled = onPlay != null,
            shapes = ButtonShapes(leading.shape, leading.pressedShape),
            modifier = Modifier.weight(1f).heightIn(min = 56.dp),
            // The label and the time left fill the 56 dp between them.
            contentPadding = PaddingValues(start = 20.dp, end = 24.dp, top = 8.dp, bottom = 8.dp),
        ) {
            Icon(Icons.Filled.PlayArrow, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            // "Resume S3 E3", then the time left on a line of its own: side by side,
            // "S3 F3 fortsetzen · noch 23 Min." didn't fit next to the toggles.
            Column {
                Text(label, style = MaterialTheme.typography.titleMedium)
                detail?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = LocalContentColor.current.copy(alpha = .78f))
                }
            }
        }
        ToggleButton(
            checked = marks.watched,
            onCheckedChange = marks::markWatched,
            buttonSize = ToggleButtonSize.Medium,
            shapes = middle,
            contentPadding = PaddingValues(0.dp),
            modifier = Modifier.width(52.dp).heightIn(min = 56.dp).fillMaxHeight(),
        ) {
            Icon(Icons.Filled.Check, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_watched), modifier = Modifier.size(24.dp))
        }
        ToggleButton(
            checked = marks.favorite,
            onCheckedChange = marks::markFavorite,
            buttonSize = ToggleButtonSize.Medium,
            shapes = middle,
            contentPadding = PaddingValues(0.dp),
            modifier = Modifier.width(52.dp).heightIn(min = 56.dp).fillMaxHeight(),
        ) {
            Icon(Icons.Filled.Favorite, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_favorite), modifier = Modifier.size(24.dp))
        }
        ToggleButton(
            checked = downloadMark != DownloadMarkState.None,
            enabled = onDownload != null,
            onCheckedChange = { onDownload?.invoke() },
            buttonSize = ToggleButtonSize.Medium,
            shapes = trailing,
            contentPadding = PaddingValues(0.dp),
            modifier = Modifier.width(52.dp).heightIn(min = 56.dp).fillMaxHeight(),
        ) {
            DownloadMark(downloadMark, removes)
        }
    }
}

/**
 * The name, big. Broken like a heading, and hyphenated only when one of its
 * words is wider than the line: "The Promised Neverland" breaks between
 * words, not at "Promi-sed", and a long compound still breaks at a syllable.
 */
@Composable
private fun HeroName(name: String) {
    val base = MaterialTheme.typography.displaySmall.forNames().copy(
        fontFamily = Display,
        fontWeight = FontWeight.Black,
        fontSize = 38.sp,
        lineHeight = 40.sp,
    )
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
        val width = constraints.maxWidth
        val widest = remember(name, base, width) {
            name.split(' ').filter { it.isNotEmpty() }.maxOfOrNull { measurer.measure(it, base, softWrap = false).size.width } ?: 0
        }
        val hyphens = if (widest > width) androidx.compose.ui.text.style.Hyphens.Auto else androidx.compose.ui.text.style.Hyphens.None
        Text(text = name, style = base.copy(hyphens = hyphens), color = Color.White)
    }
}

/**
 * A title page's top, for a library title, a catalog one, and an episode
 * alike: the backdrop fading into the page, the back button over it, then
 * [overline] if any, the name, big, and [content] under the name.
 */
@Composable
internal fun TitleHero(
    backdrop: Artwork?,
    name: String,
    onBack: () -> Unit,
    overline: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Box(Modifier.fillMaxWidth()) {
        // The backdrop and its fade into the surface.
        Box(Modifier.fillMaxWidth().height(330.dp)) {
            ArtImage(backdrop, Modifier.matchParentSize(), size = "medium")
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(
                        // Dark enough under the status bar that the clock reads on a white backdrop.
                        0f to Color.Black.copy(alpha = .58f),
                        .22f to Color.Black.copy(alpha = .2f),
                        .38f to Color.Transparent,
                        .72f to scheme.surface.copy(alpha = .75f),
                        1f to scheme.surface,
                    ),
                ),
            )
        }

        Column(Modifier.fillMaxWidth()) {
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                GlassButton(onClick = onBack, icon = Icons.AutoMirrored.Filled.ArrowBack, description = androidx.compose.ui.res.stringResource(CoreR.string.common_back))
                Spacer(Modifier.weight(1f))
            }

            Spacer(Modifier.height(110.dp))

            Column(Modifier.padding(horizontal = 16.dp)) {
                overline?.let {
                    Text(it, style = MaterialTheme.typography.titleSmall, color = Color.White.copy(alpha = .86f))
                    Spacer(Modifier.height(4.dp))
                }
                HeroName(name)
                content()
            }
        }
    }
}

/** The button's second part: time left when part way in, else nothing; the episode list names the episode. */
private fun playDetail(detail: TitleDetail): String? {
    val next = detail.next ?: return null
    return if (next.fraction != null) next.minutesLeft?.let(::timeLeft) else null
}

/** "Resume S3 E3" for a show that's part way in, "Play S3 E3" for one that isn't, or just Resume / Play. */
private fun playLabel(detail: TitleDetail): String {
    val next = detail.next ?: return AppText.get(R.string.title_play)
    val resumed = next.fraction != null
    if (!detail.isShow) return AppText.get(if (resumed) R.string.title_resume else R.string.title_play)
    val code = episodeCode(next) ?: next.label?.code.orEmpty()
    return when {
        code.isEmpty() -> AppText.get(if (resumed) R.string.title_resume else R.string.title_play)
        else -> AppText.get(if (resumed) R.string.title_resume_episode else R.string.title_play_episode, code)
    }
}

@Composable
internal fun GlassButton(onClick: () -> Unit, icon: ImageVector, description: String) {
    FilledIconButton(
        onClick = onClick,
        modifier = Modifier.size(40.dp),
        shape = CircleShape,
        colors = IconButtonDefaults.filledIconButtonColors(containerColor = Glass, contentColor = Color.White),
    ) {
        Icon(icon, contentDescription = description, modifier = Modifier.size(20.dp), tint = Color.White)
    }
}

@Composable
private fun MetaRow(detail: TitleDetail) {
    val length = if (detail.isShow) {
        detail.extent?.let {
            when (it.unit) {
                "seasons" -> AppText.plural(CoreR.plurals.title_season_count, it.count, it.count)
                "episodes" -> AppText.plural(CoreR.plurals.title_episode_count, it.count, it.count)
                else -> "${it.count} ${it.unit}"
            }
        } ?: detail.runtimeMinutes?.let(::formatMinutes)
    } else {
        detail.runtimeMinutes?.let(::formatMinutes)
    }
    MetaLine(listOfNotNull(detail.year?.toString(), length), detail.contentRating, detail.rating)
}

/** "2019 · 2 seasons", the age rating in its box, and the score, under a title's name. */
@Composable
internal fun MetaLine(parts: List<String>, contentRating: String?, rating: Double?) {
    val scheme = MaterialTheme.colorScheme
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        parts.takeIf { it.isNotEmpty() }?.let {
            Text(it.joinToString(" · "), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
        }
        contentRating?.let { age ->
            Box(
                Modifier.border(1.dp, scheme.outline, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp),
            ) {
                Text(
                    age,
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, lineHeight = 18.sp),
                    color = scheme.onSurfaceVariant,
                )
            }
        }
        rating?.let { score ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Star, contentDescription = null, modifier = Modifier.size(18.dp), tint = Brand.Sun)
                Spacer(Modifier.width(4.dp))
                Text(
                    oneDecimal(score),
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold),
                    color = Brand.Sun,
                )
            }
        }
    }
}


/**
 * What the file plays as, as one table. Video: the frame size and every HDR
 * format. Audio: the languages, the default first, then how the default
 * sounds ("5.1 Atmos"). Subtitles: the languages, without the forced ones,
 * which turn on by themselves.
 */
@Composable
internal fun TrackSummary(probe: Probe) {
    val scheme = MaterialTheme.colorScheme
    val video = probe.video
    val audio = probe.audio.firstOrNull { it.default } ?: probe.audio.firstOrNull()
    val unknown = androidx.compose.ui.res.stringResource(R.string.title_language_unknown)
    val sdh = androidx.compose.ui.res.stringResource(R.string.title_track_sdh)
    val forced = androidx.compose.ui.res.stringResource(R.string.title_track_forced)
    val none = androidx.compose.ui.res.stringResource(R.string.title_tracks_none)

    val picture = video?.let { listOfNotNull(it.resolution?.let { r -> if (r == "2160p") "4K" else r }) + dynamicRanges(it) }
        .orEmpty()
    val objectAudio = audio?.format?.let { format ->
        when {
            format.contains("Atmos", ignoreCase = true) -> "Atmos"
            format.contains("DTS:X", ignoreCase = true) -> "DTS:X"
            else -> null
        }
    }
    val sound = listOfNotNull(audio?.layout, objectAudio).joinToString(" ").ifEmpty { null }
    val audioNames = (listOfNotNull(audio) + probe.audio.filter { it !== audio })
        .map { isoLanguageName(it.language) ?: unknown }
        .distinct()
    val subtitleNames = probe.subtitles.filter { !it.forced }.ifEmpty { probe.subtitles }
        .sortedByDescending { it.default }
        .map { track ->
            listOfNotNull(
                isoLanguageName(track.language) ?: unknown,
                sdh.takeIf { track.hearingImpaired },
                forced.takeIf { track.forced },
            ).joinToString(" ")
        }
        .distinct()

    val videoLabel = androidx.compose.ui.res.stringResource(R.string.title_track_video)
    val audioLabel = androidx.compose.ui.res.stringResource(R.string.title_track_audio)
    val subtitlesLabel = androidx.compose.ui.res.stringResource(R.string.title_track_subtitles)
    // The labels' column is as wide as its longest word, so "Untertitel" in a large
    // font keeps to one line instead of breaking inside the word.
    val labelStyle = MaterialTheme.typography.bodyMedium
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    val density = LocalDensity.current
    val labelWidth = remember(videoLabel, audioLabel, subtitlesLabel, labelStyle, density) {
        val widest = listOf(videoLabel, audioLabel, subtitlesLabel).maxOf { measurer.measure(it, labelStyle, softWrap = false).size.width }
        maxOf(76.dp, with(density) { widest.toDp() } + 10.dp)
    }

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (picture.isNotEmpty()) {
            TrackLine(Icons.Filled.Movie, videoLabel, labelWidth, listOf(AnnotatedString(picture.joinToString(" · "))))
        }
        TrackLine(Icons.Filled.GraphicEq, audioLabel, labelWidth, languageChoices(audioNames, scheme.onSurfaceVariant, none, tail = sound))
        TrackLine(Icons.Filled.Subtitles, subtitlesLabel, labelWidth, languageChoices(subtitleNames, scheme.onSurfaceVariant, none))
    }
}

/** "German, Japanese", the first in bold since it's what plays; "None" when empty. */
private fun languageList(names: List<String>, quiet: Color, none: String): AnnotatedString = buildAnnotatedString {
    if (names.isEmpty()) {
        withStyle(SpanStyle(color = quiet)) { append(none) }
        return@buildAnnotatedString
    }
    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(names.first()) }
    if (names.size > 1) append(", " + names.drop(1).joinToString(", "))
}

/**
 * Every language, then fewer and fewer with a count for the rest ("German,
 * English +12 more"), so a file with many tracks fits its two lines without
 * "…". [tail] ("5.1 Atmos") stays on every one.
 */
private fun languageChoices(names: List<String>, quiet: Color, none: String, tail: String? = null): List<AnnotatedString> =
    (if (names.isEmpty()) listOf(0) else (names.size downTo 1).toList()).map { shown ->
        buildAnnotatedString {
            append(languageList(names.take(shown), quiet, none))
            if (shown < names.size) withStyle(SpanStyle(color = quiet)) { append(" " + AppText.get(R.string.title_tracks_more, names.size - shown)) }
            tail?.let { append(" · $it") }
        }
    }

@Composable
private fun TrackLine(icon: ImageVector, label: String, labelWidth: androidx.compose.ui.unit.Dp, choices: List<AnnotatedString>) {
    val scheme = MaterialTheme.colorScheme
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, contentDescription = null, modifier = Modifier.padding(top = 1.dp).size(18.dp), tint = scheme.onSurfaceVariant)
        Spacer(Modifier.width(8.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.width(labelWidth),
        )
        FittingRichText(choices, MaterialTheme.typography.bodyMedium, scheme.onSurface, maxLines = 2)
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EpisodesHeader(
    seasons: List<SeasonChoice>,
    selected: Int,
    onSelect: (Int) -> Unit,
    downloadMark: DownloadMarkState,
    onDownload: (() -> Unit)?,
) {
    Column {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                androidx.compose.ui.res.stringResource(R.string.title_episodes),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f),
            )
            // The selected season, all at once.
            if (onDownload != null) {
                IconButton(onClick = onDownload) {
                    DownloadMark(downloadMark, removes = false, season = true)
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        if (seasons.size > 1) LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        ) {
            itemsIndexed(seasons, key = { _, choice -> choice.season.number ?: -1 }) { index, choice ->
                ToggleButton(
                    checked = selected == index,
                    onCheckedChange = { if (it) onSelect(index) },
                    shapes = connectedShapes(index, seasons.lastIndex),
                ) {
                    Text(choice.label)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun connectedShapes(index: Int, lastIndex: Int): ToggleButtonShapes = when {
    lastIndex <= 0 -> ToggleButtonDefaults.shapesFor(ToggleButtonDefaults.size)
    index == 0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
    index == lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
/** An episode in its season's list: tap it for the episode's page. */
private fun EpisodeRow(
    episode: MediaItem,
    download: DownloadEntry?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(0.dp),
) {
    val scheme = MaterialTheme.colorScheme
    val progress = episode.fraction
    val minutes = episodeRuntimeMinutes(episode)
    val name = episode.episode?.name ?: episode.label?.title ?: androidx.compose.ui.res.stringResource(R.string.title_untitled)

    Row(modifier.clickable(onClick = onClick).padding(contentPadding), verticalAlignment = Alignment.Top) {
        Box(
            Modifier.size(width = 132.dp, height = 74.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.surfaceContainerHighest),
        ) {
            ArtImage(episode.episode?.still, Modifier.matchParentSize())
            if (episode.watched) {
                Box(
                    Modifier.align(Alignment.TopEnd).padding(6.dp).size(20.dp).background(scheme.primary, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Filled.Check, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_watched), modifier = Modifier.size(14.dp), tint = scheme.onPrimary)
                }
            }
            if (progress != null) {
                WatchProgress(
                    progress = progress,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(6.dp),
                    onArt = true,
                )
            }
        }

        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                text = episode.episodeNumber?.let { androidx.compose.ui.res.stringResource(R.string.title_episode_numbered, it, name) } ?: name,
                style = MaterialTheme.typography.titleSmall,
            )
            // The runtime and whether it's on the phone; how far in shows once, as the bar on the still.
            if (minutes != null || download != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    minutes?.let {
                        Text(formatMinutes(it), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                    }
                    download?.let { EpisodeDownloadGlyph(it) }
                }
            }
            episode.episode?.overview?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EpisodeLoading() {
    Box(Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
}

@Composable
private fun EpisodeError(message: String, onRetry: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.weight(1f),
        )
        TextButton(onClick = onRetry) { Text(androidx.compose.ui.res.stringResource(CoreR.string.common_try_again)) }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun CastRow(cast: List<Credit>) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        items(cast) { person ->
            Column(Modifier.width(108.dp)) {
                Box(
                    Modifier.size(108.dp).clip(MaterialShapes.Cookie9Sided.toShape())
                        .background(MaterialTheme.colorScheme.surfaceContainerHighest),
                    contentAlignment = Alignment.Center,
                ) {
                    if (person.photo != null) {
                        ArtImage(person.photo, Modifier.matchParentSize())
                    } else {
                        // No photo: their initials, so the shape doesn't read as a broken image.
                        Text(
                            person.name.split(' ').filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() },
                            style = MaterialTheme.typography.headlineSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Text(
                    person.name,
                    style = MaterialTheme.typography.labelLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 8.dp),
                )
                person.role?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

/**
 * Watched and favorite for a title or an episode page: the header and the
 * floating toolbar share them. A tap shows at once and goes to the server;
 * if the server says no, the mark goes back, and if it says yes, [forget]
 * lets the answers it changed go.
 */
internal class Marks(
    private val scope: kotlinx.coroutines.CoroutineScope,
    watched: Boolean,
    favorite: Boolean,
    private val sendWatched: suspend (Boolean) -> Unit,
    private val sendFavorite: suspend (Boolean) -> Unit,
    private val forget: () -> Unit,
) {

    var watched by mutableStateOf(watched)
        private set
    var favorite by mutableStateOf(favorite)
        private set

    fun markWatched(on: Boolean) {
        watched = on
        scope.launch {
            attempt { sendWatched(on) }
                .onSuccess { forget() }
                .onFailure { watched = !on }
        }
    }

    fun markFavorite(on: Boolean) {
        favorite = on
        scope.launch {
            attempt { sendFavorite(on) }
                .onSuccess { forget() }
                .onFailure { favorite = !on }
        }
    }
}

@Composable
private fun rememberTitleMarks(detail: TitleDetail): Marks {
    val scope = rememberCoroutineScope()
    return remember(detail.id, detail.watched, detail.favorite) {
        val id = detail.id
        Marks(
            scope,
            detail.watched,
            detail.favorite,
            sendWatched = { Api.setTitleWatched(id, it) },
            sendFavorite = { Api.setFavorite(id, it) },
            forget = {
                Cache.drop("title:$id")
                Cache.drop("items:$id")
                Cache.drop("item:")
                Cache.drop("home")
            },
        )
    }
}

@Composable
internal fun ScrolledBar(name: String, subtitle: String?, onBack: () -> Unit) {
    BackBar(name, subtitle, onBack, Modifier.background(MaterialTheme.colorScheme.surfaceContainer))
}

/**
 * The top of a title page over its scrolling content. Behind the status
 * bar, a backing in the small bar's color that stays put and fills in as
 * the page moves: the backdrop's own shade scrolls away with the art, and
 * without it the bright middle of the art, then the big name, passed
 * under the clock before the small bar came. [scrolledBy] is how far the
 * page has moved, in pixels, read while drawing. [bar] slides in once
 * [visible]; it doesn't fade, which let the art show through it too.
 */
@Composable
internal fun BoxScope.TitleTopBar(visible: Boolean, scrolledBy: () -> Int, bar: @Composable () -> Unit) {
    val color = MaterialTheme.colorScheme.surfaceContainer
    val range = with(LocalDensity.current) { STATUS_BACKING_RANGE.toPx() }
    Box(
        Modifier.align(Alignment.TopCenter).fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).drawBehind {
            drawRect(color, alpha = (scrolledBy() / range).coerceIn(0f, 1f))
        },
    )
    AnimatedVisibility(
        visible = visible,
        modifier = Modifier.align(Alignment.TopCenter),
        enter = slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
        exit = slideOutVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
    ) {
        bar()
    }
}

/** About how far the backdrop's shade reaches down from its top, so the backing is whole as it's gone. */
private val STATUS_BACKING_RANGE = 96.dp

/**
 * The header's actions again, under the thumb. Play pops up first and the
 * toolbar unfolds out from under it; on the way back the toolbar folds into
 * Play before Play drops away. Only drawing moves, never the layout, so
 * nothing slides sideways while it happens.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun FloatingActions(
    shown: Boolean,
    marks: Marks,
    downloadMark: DownloadMarkState,
    onDownload: (() -> Unit)?,
    onPlay: () -> Unit,
    modifier: Modifier = Modifier,
    removes: Boolean = true,
) {
    val motion = MaterialTheme.motionScheme
    val pop = remember { Animatable(0f) }
    val unfold = remember { Animatable(0f) }
    val popSpec = motion.fastSpatialSpec<Float>()
    val unfoldSpec = motion.defaultSpatialSpec<Float>()
    LaunchedEffect(shown) {
        if (shown) {
            launch { pop.animateTo(1f, popSpec) }
            delay(UNFOLD_AFTER_MS)
            unfold.animateTo(1f, unfoldSpec)
        } else {
            launch { unfold.animateTo(0f, unfoldSpec) }
            delay(DROP_AFTER_MS)
            pop.animateTo(0f, popSpec)
        }
    }
    val present by remember { derivedStateOf { pop.value > .01f || unfold.value > .01f } }
    if (!present) return

    val density = LocalDensity.current
    val toEnd = if (LocalLayoutDirection.current == LayoutDirection.Ltr) 1f else -1f
    val gap = 8.dp
    val fabSize = 56.dp
    // Where the toolbar starts: tucked under the middle of Play.
    val tucked = with(density) { (gap + fabSize / 2).toPx() } * toEnd
    val lift = with(density) { 32.dp.toPx() }
    val shadow = with(density) { FloatingToolbarDefaults.ContainerExpandedElevationWithFab.toPx() }
    val buttons = if (onDownload != null) 3 else 2

    Box(
        modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(gap), verticalAlignment = Alignment.CenterVertically) {
            HorizontalFloatingToolbar(
                expanded = true,
                colors = FloatingToolbarDefaults.vibrantFloatingToolbarColors(),
                expandedShadowElevation = 0.dp,
                collapsedShadowElevation = 0.dp,
                modifier = Modifier.graphicsLayer {
                    val p = unfold.value.coerceIn(0f, 1f)
                    shape = RevealShape(p, toEnd > 0)
                    clip = true
                    shadowElevation = shadow * p
                    translationX = (1f - unfold.value) * tucked
                },
            ) {
                IconToggleButton(
                    checked = marks.watched,
                    onCheckedChange = marks::markWatched,
                    modifier = Modifier.unfolding({ unfold.value }, fromEnd = buttons - 1),
                ) {
                    Icon(Icons.Filled.Check, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_watched))
                }
                IconToggleButton(
                    checked = marks.favorite,
                    onCheckedChange = marks::markFavorite,
                    modifier = Modifier.unfolding({ unfold.value }, fromEnd = buttons - 2),
                ) {
                    Icon(if (marks.favorite) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_favorite))
                }
                if (onDownload != null) {
                    IconToggleButton(
                        checked = downloadMark != DownloadMarkState.None,
                        onCheckedChange = { onDownload() },
                        modifier = Modifier.unfolding({ unfold.value }, fromEnd = 0),
                    ) {
                        DownloadMark(downloadMark, removes)
                    }
                }
            }
            FloatingToolbarDefaults.VibrantFloatingActionButton(
                onClick = onPlay,
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
                // Outside the toolbar's own layout nothing sizes it, and it would fill the screen.
                modifier = Modifier.size(fabSize).graphicsLayer {
                    val v = pop.value
                    scaleX = lerp(.5f, 1f, v)
                    scaleY = scaleX
                    alpha = v.coerceIn(0f, 1f)
                    translationY = (1f - v) * lift
                },
            ) {
                Icon(Icons.Filled.PlayArrow, contentDescription = androidx.compose.ui.res.stringResource(R.string.title_play))
            }
        }
    }
}

private const val UNFOLD_AFTER_MS = 70L
private const val DROP_AFTER_MS = 180L

/** One toolbar button growing in as the toolbar opens, the one nearest Play first. */
private fun Modifier.unfolding(progress: () -> Float, fromEnd: Int): Modifier = graphicsLayer {
    val local = ((progress() - fromEnd * .14f) / .58f).coerceIn(0f, 1f)
    scaleX = lerp(.6f, 1f, local)
    scaleY = scaleX
    alpha = local
}

/** The toolbar's pill, cut down to [fraction] of its width from the end nearest Play. */
private class RevealShape(private val fraction: Float, private val fromRight: Boolean) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val width = size.width * fraction
        val left = if (fromRight) size.width - width else 0f
        return Outline.Rounded(RoundRect(left, 0f, left + width, size.height, CornerRadius(minOf(width, size.height) / 2f)))
    }
}

/** What a download button shows for the files behind it. */
internal sealed interface DownloadMarkState {
    data object None : DownloadMarkState

    /** On its way; [fraction] is how far the batch has come, null while nothing measures it. */
    data class Arriving(val fraction: Float?) : DownloadMarkState

    /** Some of it is here. */
    data object Partial : DownloadMarkState

    data object Done : DownloadMarkState
}

/**
 * The mark for [entries], downloads of one title, against the [total] episodes (1 for a film)
 * that would make it whole. Only entries [countable] says belong count toward that whole, so a
 * show's specials don't make it look complete. Failed downloads show as nothing: tapping still
 * reaches them.
 */
internal fun markOf(entries: List<DownloadEntry>, total: Int, countable: (DownloadEntry) -> Boolean = { true }): DownloadMarkState {
    val shown = entries.filter { it.key !in DownloadStore.leaving }
    val arriving = shown.filter { it.state == DownloadStore.DOWNLOADING || it.state == DownloadStore.QUEUED }
    val done = shown.filter { it.state == DownloadStore.DONE }
    if (arriving.isNotEmpty()) {
        if (arriving.size == 1 && done.isEmpty()) {
            val entry = arriving.first()
            return DownloadMarkState.Arriving(entry.fraction?.takeIf { entry.state == DownloadStore.DOWNLOADING || entry.bytes > 0 })
        }
        // The batch: what's on its way, and what came in since the oldest of it was asked for.
        val since = arriving.minOf { it.queuedAt }
        val finished = done.count { it.queuedAt >= since }
        val moving = arriving.sumOf { (it.fraction ?: 0f).toDouble() }
        // All of it still waits: nothing to measure yet, as with one download above.
        if (finished == 0 && arriving.none { it.state == DownloadStore.DOWNLOADING || it.bytes > 0 }) {
            return DownloadMarkState.Arriving(null)
        }
        return DownloadMarkState.Arriving(((finished + moving) / (finished + arriving.size)).toFloat().coerceIn(0f, 1f))
    }
    val episodes = done.filter(countable).map { it.episodeKey }.distinct().size
    return when {
        total > 0 && episodes >= total -> DownloadMarkState.Done
        done.isNotEmpty() -> DownloadMarkState.Partial
        else -> DownloadMarkState.None
    }
}

/**
 * The download button's face: an arrow to start, a ring around it while files come in, a
 * still filled badge when some are here and nothing moves, so it never looks busier than a real
 * download, and a tick once it's all on the phone. [removes] says a tap
 * takes a single file off again; a show's or a season's button opens what can be done instead.
 */
@Composable
internal fun DownloadMark(state: DownloadMarkState, removes: Boolean = true, season: Boolean = false) {
    val arriving = state is DownloadMarkState.Arriving
    Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
        if (state is DownloadMarkState.Arriving) {
            val track = LocalContentColor.current.copy(alpha = .24f)
            val fraction = state.fraction
            if (fraction != null) {
                CircularProgressIndicator(
                    progress = { fraction.coerceIn(0f, 1f) },
                    modifier = Modifier.matchParentSize(),
                    color = LocalContentColor.current,
                    trackColor = track,
                    strokeWidth = 2.5.dp,
                    gapSize = 0.dp,
                )
            } else {
                CircularProgressIndicator(
                    modifier = Modifier.matchParentSize(),
                    color = LocalContentColor.current,
                    trackColor = track,
                    strokeWidth = 2.5.dp,
                )
            }
        }
        Icon(
            when (state) {
                DownloadMarkState.Done -> Icons.Filled.DownloadDone
                DownloadMarkState.Partial -> Icons.Filled.DownloadForOffline
                else -> Icons.Filled.Download
            },
            contentDescription = when {
                state == DownloadMarkState.None && season -> androidx.compose.ui.res.stringResource(R.string.title_download_season)
                state == DownloadMarkState.None -> androidx.compose.ui.res.stringResource(R.string.title_download)
                removes && arriving -> androidx.compose.ui.res.stringResource(R.string.title_cancel_download)
                removes -> androidx.compose.ui.res.stringResource(R.string.title_delete_download)
                else -> androidx.compose.ui.res.stringResource(R.string.title_manage_downloads)
            },
            modifier = Modifier.size(if (arriving) 18.dp else 24.dp),
        )
    }
}

/** A small mark beside an episode's runtime: here, arriving, waiting its turn, or stuck. Only shows. */
@Composable
private fun EpisodeDownloadGlyph(entry: DownloadEntry) {
    val scheme = MaterialTheme.colorScheme
    val glyph = Modifier.size(18.dp)
    when (entry.state) {
        DownloadStore.DONE -> Icon(
            Icons.Filled.DownloadDone,
            contentDescription = androidx.compose.ui.res.stringResource(R.string.title_downloaded),
            modifier = glyph,
            tint = scheme.primary,
        )
        DownloadStore.DOWNLOADING -> {
            val fraction = entry.fraction
            val description = androidx.compose.ui.res.stringResource(R.string.title_downloading)
            Box(glyph.padding(2.dp).semantics { contentDescription = description }) {
                if (fraction != null) {
                    CircularProgressIndicator(
                        progress = { fraction },
                        modifier = Modifier.matchParentSize(),
                        color = scheme.primary,
                        trackColor = scheme.surfaceContainerHighest,
                        strokeWidth = 2.dp,
                        gapSize = 0.dp,
                    )
                } else {
                    CircularProgressIndicator(Modifier.matchParentSize(), color = scheme.primary, strokeWidth = 2.dp)
                }
            }
        }
        DownloadStore.QUEUED -> Icon(
            Icons.Outlined.Schedule,
            contentDescription = androidx.compose.ui.res.stringResource(R.string.title_download_queued),
            modifier = glyph,
            tint = scheme.onSurfaceVariant,
        )
        else -> Icon(
            Icons.Outlined.ErrorOutline,
            contentDescription = androidx.compose.ui.res.stringResource(R.string.title_download_failed),
            modifier = glyph,
            tint = scheme.error,
        )
    }
}

@Composable
internal fun TitleError(message: String, onBack: () -> Unit, onRetry: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = androidx.compose.ui.res.stringResource(CoreR.string.common_back))
            }
        }
        Column(
            Modifier.fillMaxWidth().weight(1f).padding(32.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(12.dp))
            Button(onClick = onRetry) { Text(androidx.compose.ui.res.stringResource(CoreR.string.common_try_again)) }
        }
    }
}
