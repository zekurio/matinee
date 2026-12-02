package dev.matinee.proto

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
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
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.GraphicEq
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi

private val Glass = Color(0x8C121318)

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun TitleScreen(id: String, onBack: () -> Unit, onPlay: (itemId: String) -> Unit) {
    var attempt by remember(id) { mutableIntStateOf(0) }
    val loaded by load(id to attempt) { Api.title(id) }
    val scheme = MaterialTheme.colorScheme

    Box(Modifier.fillMaxSize().background(scheme.surface)) {
        val detail = loaded
        when {
            detail == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
            detail.isFailure -> TitleError(
                message = detail.exceptionOrNull()?.message ?: "Could not load this title",
                onBack = onBack,
                onRetry = { attempt++ },
            )
            else -> detail.getOrNull()?.let { TitleContent(it, onBack = onBack, onPlay = onPlay) }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun BoxScope.TitleContent(detail: TitleDetail, onBack: () -> Unit, onPlay: (String) -> Unit) {
    val listState = rememberLazyListState()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val density = LocalDensity.current
    val scrolledThreshold = remember(density) { with(density) { 360.dp.roundToPx() } }
    val scrolled by remember(listState, scrolledThreshold) {
        derivedStateOf {
            listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > scrolledThreshold
        }
    }

    val seasons = remember(detail) {
        buildList {
            detail.seasons.forEach { add(SeasonChoice(it, it.name ?: "Season ${it.number}")) }
            detail.specials?.let { add(SeasonChoice(it, "Specials")) }
        }
    }
    val initialSeason = remember(seasons) {
        val next = detail.next?.seasonNumber
        seasons.indexOfFirst { next != null && it.season.number == next }.coerceAtLeast(0)
    }
    var selectedSeason by rememberSaveable(detail.id) { mutableIntStateOf(initialSeason) }
    val season = seasons.getOrNull(selectedSeason) ?: seasons.firstOrNull()

    var episodesAttempt by remember { mutableIntStateOf(0) }
    val episodes by produceState<Result<List<MediaItem>>?>(null, detail.id, season?.season?.number, episodesAttempt) {
        value = null
        val number = season?.season?.number
        if (detail.isShow && number != null) value = runCatching { Api.items(detail.id, number) }
    }

    val cast = remember(detail) { detail.credits.filter { it.kind == "actor" }.take(15) }
    val playNext: () -> Unit = { detail.next?.let { onPlay(it.id) } }

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = navBottom + 112.dp),
    ) {
        item(key = "header") { TitleHeader(detail, onBack = onBack, onPlay = onPlay) }

        if (detail.isShow && seasons.isNotEmpty()) {
            item(key = "episodes-header") {
                EpisodesHeader(
                    seasons = seasons,
                    selected = seasons.indexOf(season).coerceAtLeast(0),
                    watched = season?.season?.watchedCount ?: 0,
                    total = season?.season?.itemCount ?: 0,
                    onSelect = { selectedSeason = it },
                )
            }
            val state = episodes
            when {
                state == null -> item(key = "episodes-loading") { EpisodeLoading() }
                state.isFailure -> item(key = "episodes-error") {
                    EpisodeError(
                        message = state.exceptionOrNull()?.message ?: "Could not load the episodes",
                        onRetry = { episodesAttempt++ },
                    )
                }
                else -> items(state.getOrNull().orEmpty(), key = { it.id }) { episode ->
                    val now = episode.id == detail.next?.id
                    EpisodeRow(
                        episode = episode,
                        now = now,
                        onPlay = { onPlay(episode.id) },
                        modifier = if (now) {
                            Modifier.fillMaxWidth()
                                .padding(horizontal = 8.dp, vertical = 6.dp)
                                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(20.dp))
                                .padding(8.dp)
                        } else {
                            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp)
                        },
                    )
                }
            }
        }

        if (cast.isNotEmpty()) {
            item(key = "cast-header") { SectionHeader("Cast") }
            item(key = "cast-row") { CastRow(cast) }
        }
    }

    // The bar that takes over once the big header has scrolled away.
    AnimatedVisibility(
        visible = scrolled,
        modifier = Modifier.align(Alignment.TopCenter),
        enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()) + slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
        exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()) + slideOutVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
    ) {
        ScrolledBar(
            name = detail.name,
            subtitle = if (detail.isShow) season?.label else null,
            onBack = onBack,
        )
    }

    // The same actions, back as a floating toolbar under the thumb.
    AnimatedVisibility(
        visible = scrolled,
        modifier = Modifier.align(Alignment.BottomCenter),
        enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()) + slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { it },
        exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()) + slideOutVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { it },
    ) {
        FloatingActions(onPlay = playNext)
    }
}

private data class SeasonChoice(val season: Season, val label: String)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TitleHeader(detail: TitleDetail, onBack: () -> Unit, onPlay: (String) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    var watched by rememberSaveable(detail.id) { mutableStateOf(detail.watched) }
    var favorite by rememberSaveable(detail.id) { mutableStateOf(detail.favorite) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val leading = ButtonGroupDefaults.connectedLeadingButtonShapes()
    val middle = ButtonGroupDefaults.connectedMiddleButtonShapes()
    val trailing = ButtonGroupDefaults.connectedTrailingButtonShapes()
    val next = detail.next
    // The download button keeps what Resume plays: the next episode, or the movie.
    val download = next?.let { DownloadStore.entryFor(it.id) }?.takeIf { it.state != "failed" }

    Box(Modifier.fillMaxWidth()) {
        // The backdrop and its fade into the surface.
        Box(Modifier.fillMaxWidth().height(330.dp)) {
            ArtImage(detail.images.backdrop ?: detail.images.poster, Modifier.matchParentSize(), size = "large")
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(
                        0f to Color.Black.copy(alpha = .15f),
                        .3f to Color.Transparent,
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
                GlassButton(onClick = onBack, icon = Icons.AutoMirrored.Filled.ArrowBack, description = "Back")
                Spacer(Modifier.weight(1f))
                GlassButton(onClick = {}, icon = Icons.Outlined.Cast, description = "Cast")
                Spacer(Modifier.width(8.dp))
                GlassButton(onClick = {}, icon = Icons.Filled.MoreVert, description = "More")
            }

            Spacer(Modifier.height(110.dp))

            Column(Modifier.padding(horizontal = 16.dp)) {
                Text(
                    text = detail.name,
                    style = MaterialTheme.typography.displaySmall.copy(
                        fontFamily = Display,
                        fontWeight = FontWeight.Black,
                        fontSize = 38.sp,
                        lineHeight = 40.sp,
                    ),
                    color = Color.White,
                )
                Spacer(Modifier.height(6.dp))
                MetaRow(detail)
                Spacer(Modifier.height(16.dp))

                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Button(
                        onClick = { next?.let { onPlay(it.id) } },
                        enabled = next != null,
                        shapes = ButtonShapes(leading.shape, leading.pressedShape),
                        modifier = Modifier.weight(1f).height(56.dp),
                        // Two lines of label need the height the default padding takes.
                        contentPadding = PaddingValues(start = 20.dp, end = 24.dp),
                    ) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = null)
                        Spacer(Modifier.width(8.dp))
                        val detailLine = playDetail(detail)
                        val quiet = LocalContentColor.current.copy(alpha = .78f)
                        Text(
                            buildAnnotatedString {
                                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(playLabel(detail)) }
                                if (detailLine != null) {
                                    withStyle(SpanStyle(color = quiet)) { append("  ·  $detailLine") }
                                }
                            },
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = 17.sp),
                        )
                    }
                    ToggleButton(
                        checked = watched,
                        onCheckedChange = { watched = it },
                        buttonSize = ToggleButtonSize.Medium,
                        shapes = middle,
                        contentPadding = PaddingValues(0.dp),
                        modifier = Modifier.width(52.dp).height(56.dp),
                    ) {
                        Icon(Icons.Filled.Check, contentDescription = "Watched", modifier = Modifier.size(24.dp))
                    }
                    ToggleButton(
                        checked = favorite,
                        onCheckedChange = { favorite = it },
                        buttonSize = ToggleButtonSize.Medium,
                        shapes = middle,
                        contentPadding = PaddingValues(0.dp),
                        modifier = Modifier.width(52.dp).height(56.dp),
                    ) {
                        Icon(Icons.Filled.Favorite, contentDescription = "Favorite", modifier = Modifier.size(24.dp))
                    }
                    ToggleButton(
                        checked = download != null,
                        enabled = next != null,
                        onCheckedChange = { on ->
                            if (next != null) {
                                if (on) DownloadStore.start(context, next) else DownloadStore.remove(context, next.id)
                            }
                        },
                        buttonSize = ToggleButtonSize.Medium,
                        shapes = trailing,
                        contentPadding = PaddingValues(0.dp),
                        modifier = Modifier.width(52.dp).height(56.dp),
                    ) {
                        Icon(
                            if (download?.state == "done") Icons.Filled.DownloadDone else Icons.Filled.Download,
                            contentDescription = if (download != null) "Remove download" else "Download",
                            modifier = Modifier.size(24.dp),
                        )
                    }
                }

                if (next?.probe != null) {
                    Spacer(Modifier.height(12.dp))
                    TrackSummary(next.probe)
                }

                detail.overview?.let {
                    Spacer(Modifier.height(12.dp))
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyMedium,
                        color = scheme.onSurfaceVariant,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.height(16.dp))
            }
        }
    }
}

/** The button's second line: time left when part way in, else the episode's name. */
private fun playDetail(detail: TitleDetail): String? {
    val next = detail.next ?: return null
    if (next.fraction != null) return next.minutesLeft?.let { "$it min left" }
    return if (detail.isShow) next.episode?.name else null
}

/** "Resume S3 E3" for a show that's part way in, "Play S3 E3" for one that isn't, or just Resume / Play. */
private fun playLabel(detail: TitleDetail): String {
    val next = detail.next ?: return "Play"
    val resumed = next.fraction != null
    if (!detail.isShow) return if (resumed) "Resume" else "Play"
    val code = if (next.seasonNumber != null && next.episodeNumber != null) {
        "S${next.seasonNumber} E${next.episodeNumber}"
    } else {
        next.label?.code.orEmpty()
    }
    val prefix = if (resumed) "Resume" else "Play"
    return if (code.isEmpty()) prefix else "$prefix $code"
}

@Composable
private fun GlassButton(onClick: () -> Unit, icon: ImageVector, description: String) {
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
    val scheme = MaterialTheme.colorScheme
    val length = if (detail.isShow) {
        detail.extent?.let { "${it.count} ${it.unit}" } ?: detail.runtimeMinutes?.let(::durationText)
    } else {
        detail.runtimeMinutes?.let(::durationText)
    }
    Row(
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        detail.year?.let { Text(it.toString(), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant) }
        length?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant) }
        detail.contentRating?.let { rating ->
            Box(
                Modifier.border(1.dp, scheme.outline, RoundedCornerShape(4.dp)).padding(horizontal = 4.dp),
            ) {
                Text(
                    rating,
                    style = MaterialTheme.typography.labelSmall.copy(fontSize = 12.sp, lineHeight = 18.sp),
                    color = scheme.onSurfaceVariant,
                )
            }
        }
        detail.rating?.let { rating ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Star, contentDescription = null, modifier = Modifier.size(18.dp), tint = Brand.Sun)
                Spacer(Modifier.width(4.dp))
                Text(
                    String.format(Locale.US, "%.1f", rating),
                    style = MaterialTheme.typography.bodyMedium.copy(fontWeight = FontWeight.Bold),
                    color = Brand.Sun,
                )
            }
        }
    }
}

/** 141 becomes "2 h 21 min", 41 becomes "41 min". */
private fun durationText(minutes: Int): String {
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> "$rest min"
        rest == 0 -> "$hours h"
        else -> "$hours h $rest min"
    }
}

/** ISO 639-2/T codes ("deu") to the two-letter ones Locale names, built once. */
private val iso3Languages: Map<String, String> by lazy {
    Locale.getISOLanguages().associateBy { runCatching { Locale.forLanguageTag(it).isO3Language }.getOrDefault("") }
}

/** The bibliographic 639-2 codes some files carry, mapped to the terminology ones. */
private val bibliographicLanguages = mapOf(
    "ger" to "deu", "fre" to "fra", "chi" to "zho", "dut" to "nld", "cze" to "ces", "gre" to "ell",
    "per" to "fas", "rum" to "ron", "slo" to "slk", "ice" to "isl", "arm" to "hye", "baq" to "eus",
    "bur" to "mya", "geo" to "kat", "mac" to "mkd", "mao" to "mri", "may" to "msa", "tib" to "bod",
    "wel" to "cym", "alb" to "sqi",
)

/** "eng" or "ger" as a word in the app's language; the code itself when nothing knows it. */
private fun languageName(code: String?): String? {
    val raw = code?.trim()?.lowercase()?.takeIf { it.isNotEmpty() && it != "und" && it != "zxx" } ?: return null
    val two = if (raw.length == 2) raw else iso3Languages[bibliographicLanguages[raw] ?: raw]
    val name = two?.let { Locale.forLanguageTag(it).getDisplayLanguage(Locale.ENGLISH) }
    return name?.takeIf { it.isNotBlank() && !it.equals(two, ignoreCase = true) } ?: raw
}

/**
 * What the file plays as. Spec badges for the picture and sound, then the languages in words:
 * the default audio with its layout and format, the other audio languages, and every subtitle.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TrackSummary(probe: Probe) {
    val scheme = MaterialTheme.colorScheme
    val video = probe.video
    val audio = probe.audio.firstOrNull { it.default } ?: probe.audio.firstOrNull()
    val badges = listOfNotNull(
        video?.resolution?.let { if (it == "2160p") "4K" else it },
        video?.dynamicRange?.takeIf { !it.equals("SDR", ignoreCase = true) },
        audio?.layout,
        "SDH".takeIf { probe.subtitles.any { it.hearingImpaired } },
    )
    if (badges.isNotEmpty()) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            badges.forEach { SpecBadge(it) }
        }
    }

    val otherAudio = probe.audio.filter { it !== audio }.mapNotNull { languageName(it.language) }.distinct()
        .filter { it != languageName(audio?.language) }
    val audioLine = buildAnnotatedString {
        val name = languageName(audio?.language)
        if (audio == null) {
            append("None")
            return@buildAnnotatedString
        }
        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(name ?: "Unknown") }
        listOfNotNull(audio.layout, audio.format).forEach { append("  ·  $it") }
        if (otherAudio.isNotEmpty()) {
            withStyle(SpanStyle(color = scheme.onSurfaceVariant)) { append("  ·  also ${otherAudio.joinToString(", ")}") }
        }
    }
    // Defaults first, then forced, then the rest; SDH and forced said in words.
    val subtitles = probe.subtitles
        .sortedWith(compareByDescending<SubtitleStream> { it.default }.thenByDescending { it.forced })
        .map { track ->
            listOfNotNull(
                languageName(track.language) ?: "Unknown",
                "SDH".takeIf { track.hearingImpaired },
                "forced".takeIf { track.forced },
            ).joinToString(" ")
        }
        .distinct()
    val subtitleLine = buildAnnotatedString {
        if (subtitles.isEmpty()) {
            withStyle(SpanStyle(color = scheme.onSurfaceVariant)) { append("None") }
        } else {
            withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(subtitles.first()) }
            if (subtitles.size > 1) append(", " + subtitles.drop(1).joinToString(", "))
        }
    }

    Spacer(Modifier.height(if (badges.isNotEmpty()) 12.dp else 0.dp))
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        TrackLine(Icons.Filled.GraphicEq, "Audio", audioLine)
        TrackLine(Icons.Filled.Subtitles, "Subtitles", subtitleLine)
    }
}

/** A small outlined spec mark, like the ones on a disc case: 1080p, HDR10, 5.1. */
@Composable
private fun SpecBadge(text: String) {
    val scheme = MaterialTheme.colorScheme
    Text(
        text,
        style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = .4.sp),
        color = scheme.onSurface,
        maxLines = 1,
        modifier = Modifier
            .border(1.dp, scheme.outline, RoundedCornerShape(6.dp))
            .padding(horizontal = 8.dp, vertical = 3.dp),
    )
}

@Composable
private fun TrackLine(icon: ImageVector, label: String, value: AnnotatedString) {
    val scheme = MaterialTheme.colorScheme
    Row(verticalAlignment = Alignment.Top) {
        Icon(icon, contentDescription = null, modifier = Modifier.padding(top = 1.dp).size(18.dp), tint = scheme.onSurfaceVariant)
        Spacer(Modifier.width(8.dp))
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            modifier = Modifier.width(76.dp),
        )
        Text(value, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EpisodesHeader(
    seasons: List<SeasonChoice>,
    selected: Int,
    watched: Int,
    total: Int,
    onSelect: (Int) -> Unit,
) {
    Column {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp).height(40.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("Episodes", style = MaterialTheme.typography.titleLarge)
            Text(
                "$watched of $total watched",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
        ) {
            itemsIndexed(seasons, key = { _, choice -> choice.season.number }) { index, choice ->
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
private fun EpisodeRow(
    episode: MediaItem,
    now: Boolean,
    onPlay: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val progress = episode.fraction
    val minutes = episode.episode?.runtimeMinutes ?: episode.durationSeconds?.div(60)?.toInt()
    val name = episode.episode?.name ?: episode.label?.title ?: "Untitled"

    Row(modifier, verticalAlignment = Alignment.Top) {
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
                    Icon(Icons.Filled.Check, contentDescription = "Watched", modifier = Modifier.size(14.dp), tint = scheme.onPrimary)
                }
            }
            if (progress != null) {
                WatchProgress(
                    progress = progress,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(6.dp),
                    onArt = true,
                )
            }
            if (now || progress != null) {
                FilledIconButton(
                    onClick = onPlay,
                    modifier = Modifier.align(Alignment.Center).size(32.dp),
                    shape = CircleShape,
                    colors = IconButtonDefaults.filledIconButtonColors(
                        containerColor = scheme.primary,
                        contentColor = scheme.onPrimary,
                    ),
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = "Play", modifier = Modifier.size(20.dp))
                }
            }
        }

        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                text = if (episode.episodeNumber != null) "${episode.episodeNumber}. $name" else name,
                style = MaterialTheme.typography.titleSmall,
            )
            Text(
                text = if (progress != null && episode.minutesLeft != null) {
                    "${episode.minutesLeft} min left"
                } else {
                    minutes?.let { "$it min" }.orEmpty()
                },
                style = MaterialTheme.typography.bodySmall.copy(fontWeight = if (progress != null) FontWeight.SemiBold else FontWeight.Normal),
                color = if (progress != null) scheme.primary else scheme.onSurfaceVariant,
            )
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
        TextButton(onClick = onRetry) { Text("Retry") }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CastRow(cast: List<Credit>) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        items(cast) { person ->
            Column(Modifier.width(108.dp)) {
                Box(Modifier.size(108.dp).clip(MaterialShapes.Cookie9Sided.toShape())) {
                    ArtImage(person.photo, Modifier.matchParentSize())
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

@Composable
private fun ScrolledBar(name: String, subtitle: String?, onBack: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).statusBarsPadding()
            .padding(horizontal = 4.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
        }
        Column(Modifier.weight(1f)) {
            Text(
                name,
                style = MaterialTheme.typography.titleLarge,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (subtitle != null) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        IconButton(onClick = {}) { Icon(Icons.Outlined.Cast, contentDescription = "Cast") }
        IconButton(onClick = {}) { Icon(Icons.Filled.MoreVert, contentDescription = "More") }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun FloatingActions(onPlay: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 16.dp),
        contentAlignment = Alignment.Center,
    ) {
        HorizontalFloatingToolbar(
            expanded = true,
            floatingActionButton = {
                FloatingToolbarDefaults.VibrantFloatingActionButton(onClick = onPlay) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = "Play")
                }
            },
            colors = FloatingToolbarDefaults.vibrantFloatingToolbarColors(),
        ) {
            IconButton(onClick = {}) { Icon(Icons.Filled.Check, contentDescription = "Watched") }
            IconButton(onClick = {}) { Icon(Icons.Filled.Favorite, contentDescription = "Favorite") }
            IconButton(onClick = {}) { Icon(Icons.Filled.Download, contentDescription = "Download") }
            IconButton(onClick = {}) { Icon(Icons.Filled.Share, contentDescription = "Share") }
        }
    }
}

@Composable
private fun TitleError(message: String, onBack: () -> Unit, onRetry: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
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
            Button(onClick = onRetry) { Text("Retry") }
        }
    }
}
