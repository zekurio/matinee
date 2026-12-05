package dev.matinee.tv

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Artwork
import dev.matinee.core.Cache
import dev.matinee.core.FeaturedTitle
import dev.matinee.core.LibraryInfo
import dev.matinee.core.LibraryShelf
import dev.matinee.core.MatineePalette
import dev.matinee.core.MediaItem
import dev.matinee.core.Server
import dev.matinee.core.ShelfEntry
import dev.matinee.core.Shelves
import dev.matinee.core.TitleSummary
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.episodeCode
import dev.matinee.core.episodeRuntimeMinutes
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.timeLeft
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/** Everything Home shows, fetched together. */
private data class HomeFeed(
    val featured: List<FeaturedTitle>,
    val continueWatching: List<MediaItem>,
    val nextUp: List<MediaItem>,
    val shelves: List<LibraryShelf>,
) {
    val isEmpty: Boolean get() = featured.isEmpty() && continueWatching.isEmpty() && nextUp.isEmpty() && shelves.isEmpty()
}

/**
 * Continue watching and Next up decide whether Home loads at all; a hero or a
 * shelf that fails is left out rather than taking the page down with it.
 */
private suspend fun loadHomeFeed(): HomeFeed = coroutineScope {
    val featured = async { attempt { Api.featured() }.getOrDefault(emptyList()) }
    val resume = async { Api.continueWatching() }
    val next = async { Api.nextUp().map { it.item } }
    val shelves = async { attempt { Shelves.all() }.getOrDefault(emptyList()) }
    HomeFeed(featured.await(), resume.await(), next.await(), shelves.await())
}

/** How long a hero stays before the next one slides in, while nobody is on it. */
private const val HERO_ADVANCE_MS = 8_000L

/** About half the screen, so the hero and the whole first row show together, with the next row peeking in. */
private val HeroHeight = 268.dp

/** The Home tab: featured titles, Continue watching, Next up, and what is new in each library. */
@Composable
fun HomeScreen(
    onOpenTitle: (String) -> Unit,
    onPlay: (itemId: String, startFromBeginning: Boolean) -> Unit,
    onOpenLibrary: (LibraryInfo) -> Unit,
) {
    var attempt by remember { mutableIntStateOf(0) }
    val result by cached("home", refresh = attempt) { loadHomeFeed() }
    val feed = result?.getOrNull()

    // Back from the player or a title, what you watched has moved on: ask again
    // behind what's on screen, so Continue watching and Next up catch up.
    val active = LocalTvPageActive.current
    var wasCovered by remember { mutableStateOf(false) }
    LaunchedEffect(active) {
        if (!active) {
            wasCovered = true
        } else if (wasCovered) {
            wasCovered = false
            Cache.expire("home")
            attempt++
        }
    }

    val phase = when {
        result == null -> 0
        feed == null -> 1
        feed.isEmpty -> 2
        else -> 3
    }
    Crossfade(targetState = phase, animationSpec = tween(240), label = "home") { shown ->
        when {
            shown == 0 -> TvLoading()
            shown == 1 || feed == null -> TvErrorState(
                message = peopleMessage(result?.exceptionOrNull(), stringResource(R.string.tv_home_unreachable)),
                onRetry = { attempt++ },
            )
            shown == 2 -> TvEmptyState(
                icon = Icons.Outlined.VideoLibrary,
                title = stringResource(R.string.tv_home_empty_title),
                actionLabel = stringResource(CoreR.string.common_try_again),
                onAction = {
                    Cache.drop("home")
                    attempt++
                },
            )
            else -> HomeFeedList(feed, onOpenTitle, onPlay, onOpenLibrary)
        }
    }
}

@Composable
private fun HomeFeedList(
    feed: HomeFeed,
    onOpenTitle: (String) -> Unit,
    onPlay: (String, Boolean) -> Unit,
    onOpenLibrary: (LibraryInfo) -> Unit,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = if (feed.featured.isEmpty()) TvVerticalPadding else 0.dp, bottom = TvVerticalPadding + 16.dp),
        verticalArrangement = Arrangement.spacedBy(TvSectionSpacing),
    ) {
        if (feed.featured.isNotEmpty()) {
            item(key = "hero") {
                // Focus anywhere in the hero brings the whole of it back, logo and all,
                // rather than only as much as the buttons need.
                HomeHero(
                    feed.featured,
                    onOpenTitle,
                    onPlay,
                    onFocused = { if (listState.firstVisibleItemIndex != 0 || listState.firstVisibleItemScrollOffset != 0) scope.launch { listState.animateScrollToItem(0) } },
                )
            }
        }
        if (feed.continueWatching.isNotEmpty()) {
            item(key = "continue") {
                Column {
                    TvSectionHeader(stringResource(R.string.tv_home_continue_watching))
                    HomeRow {
                        items(feed.continueWatching, key = { it.id }) { item ->
                            TvWideCard(
                                title = item.title?.name ?: item.label?.title.orEmpty(),
                                subtitle = homeContinueLine(item),
                                artwork = item.episode?.still ?: item.title?.images?.backdrop,
                                progress = item.fraction,
                                onClick = { item.title?.id?.let(onOpenTitle) ?: onPlay(item.id, false) },
                                onPlayKey = { onPlay(item.id, false) },
                            )
                        }
                    }
                }
            }
        }
        if (feed.nextUp.isNotEmpty()) {
            item(key = "next") {
                Column {
                    TvSectionHeader(stringResource(R.string.tv_home_next_up))
                    HomeRow {
                        items(feed.nextUp, key = { it.id }) { item ->
                            TvWideCard(
                                title = item.title?.name ?: item.label?.title.orEmpty(),
                                subtitle = homeNextLine(item),
                                artwork = item.episode?.still ?: item.title?.images?.backdrop,
                                progress = null,
                                onClick = { item.title?.id?.let(onOpenTitle) ?: onPlay(item.id, false) },
                                onPlayKey = { onPlay(item.id, false) },
                            )
                        }
                    }
                }
            }
        }
        feed.shelves.forEach { shelf ->
            item(key = "shelf:${shelf.library.id}") {
                Column {
                    TvSectionHeader(stringResource(R.string.tv_home_new_in, shelf.library.name))
                    HomeRow {
                        items(shelf.entries, key = { it.title.id }) { entry ->
                            val card = homeShelfCard(entry)
                            TvPosterCard(
                                title = entry.title.name,
                                subtitle = card.subtitle,
                                artwork = card.poster,
                                watched = entry.title.watched,
                                onClick = { onOpenTitle(entry.title.id) },
                                onPlayKey = { onPlay(entry.item.id, false) },
                            )
                        }
                        item(key = "view-all") { HomeViewAllCard(onClick = { onOpenLibrary(shelf.library) }) }
                    }
                }
            }
        }
    }
}

/** A shelf's row: inset to the page margin, with room above and below for a focused card to grow. */
@Composable
private fun HomeRow(content: androidx.compose.foundation.lazy.LazyListScope.() -> Unit) {
    LazyRow(
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
        content = content,
    )
}

private fun homeContinueLine(item: MediaItem): String =
    listOfNotNull(episodeCode(item), item.minutesLeft?.let(::timeLeft)).joinToString(" · ")

private fun homeNextLine(item: MediaItem): String =
    listOfNotNull(episodeCode(item), episodeRuntimeMinutes(item)?.let(::formatMinutes)).joinToString(" · ")

/** Which poster a shelf card shows, and the line under its name. */
private class HomeShelfCard(val poster: Artwork?, val subtitle: String?)

/**
 * A movie shows its year. A show that got episodes after the rest says which:
 * the episode when it's one ("S2 E10 · Klassenfahrt"), else how many and in
 * which season ("6 new episodes · Season 1"), with that season's poster when
 * they all came in one. Any other show gives its episode count.
 */
private fun homeShelfCard(entry: ShelfEntry): HomeShelfCard {
    val title = entry.title
    if (!title.isShow) return HomeShelfCard(title.images.poster, title.year?.toString())
    val added = entry.added
        ?: return HomeShelfCard(title.images.poster, AppText.plural(CoreR.plurals.title_episode_count, entry.count, entry.count))
    val poster = added.season?.poster ?: title.images.poster
    if (added.count == 1) {
        val name = added.item.episode?.name ?: added.item.label?.title
        return HomeShelfCard(poster, listOfNotNull(episodeCode(added.item), name).joinToString(" · ").ifEmpty { null })
    }
    val fresh = AppText.plural(R.plurals.tv_home_new_episodes, added.count, added.count)
    val season = added.season?.let { seasonName(it.name, it.number) }
    return HomeShelfCard(poster, listOfNotNull(fresh, season).joinToString(" · "))
}

/** The card at the end of a shelf that opens the whole library. */
@Composable
private fun HomeViewAllCard(onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(Modifier.width(118.dp)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f).tvFocusMemory(),
            shape = CardDefaults.shape(TvCardShape),
            colors = CardDefaults.colors(
                containerColor = MatineePalette.SurfaceContainer,
                focusedContainerColor = MatineePalette.SurfaceContainerHighest,
            ),
            scale = TvCardScale(),
            border = TvCardBorder(),
            interactionSource = interaction,
        ) {
            Column(
                Modifier.fillMaxSize().padding(12.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.size(42.dp).clip(CircleShape)
                        .background(if (focused) MaterialTheme.colorScheme.onSurface else MatineePalette.SurfaceContainerHighest),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowForward,
                        contentDescription = null,
                        tint = if (focused) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.size(22.dp),
                    )
                }
                Text(
                    stringResource(R.string.tv_home_view_all),
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }
        }
    }
}

// ---- The hero ----

/**
 * The featured titles, one at a time, across the top. Its buttons stay put
 * while the slides crossfade under them, so focus never drops. Right from
 * Details goes to the next title, and Left from Play to the one before (from
 * the first, Left opens the drawer as anywhere else). It moves on by itself
 * only while it shows and nobody is on it.
 */
@Composable
private fun HomeHero(
    featured: List<FeaturedTitle>,
    onOpenTitle: (String) -> Unit,
    onPlay: (String, Boolean) -> Unit,
    onFocused: () -> Unit,
) {
    val count = featured.size
    val play = remember { FocusRequester() }
    var index by rememberSaveable { mutableIntStateOf(0) }
    val shown = index.coerceIn(0, count - 1)
    var heroFocused by remember { mutableStateOf(false) }
    var playFocused by remember { mutableStateOf(false) }
    var detailsFocused by remember { mutableStateOf(false) }
    val active = LocalTvPageActive.current

    LaunchedEffect(shown, active, heroFocused, count) {
        if (!active || heroFocused || count < 2) return@LaunchedEffect
        delay(HERO_ADVANCE_MS)
        index = (shown + 1) % count
    }

    val current = featured[shown]
    val surface = MaterialTheme.colorScheme.surface

    Box(
        Modifier.fillMaxWidth().height(HeroHeight)
            .onFocusChanged {
                if (it.hasFocus && !heroFocused) onFocused()
                heroFocused = it.hasFocus
            }
            // Coming in from anywhere (the drawer, the row below, the page's first
            // focus), Play is where focus lands. Back to Home keeps where it was.
            .focusProperties { onEnter = { play.requestFocus() } }
            .focusGroup(),
    ) {
        AnimatedContent(
            targetState = shown,
            transitionSpec = { fadeIn(tween(600)) togetherWith fadeOut(tween(600)) },
            label = "hero-art",
        ) { i ->
            // A refresh can leave fewer titles than the slide fading out had.
            val title = featured.getOrNull(i)?.title
            Box(Modifier.fillMaxSize()) {
                if (title != null) ArtImage(
                    title.images.backdrop ?: title.images.poster,
                    Modifier.fillMaxSize(),
                    size = "large",
                    fallback = MatineePalette.SurfaceContainerLow,
                )
            }
        }
        // The cinema scrims: dark from the left behind the words, and into the page at the bottom.
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(
                    0f to surface.copy(alpha = .94f),
                    .32f to surface.copy(alpha = .72f),
                    .62f to surface.copy(alpha = .12f),
                    1f to Color.Transparent,
                ),
            ),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    0f to Color.Black.copy(alpha = .35f),
                    .22f to Color.Transparent,
                    .62f to Color.Transparent,
                    .86f to surface.copy(alpha = .78f),
                    1f to surface,
                ),
            ),
        )

        Column(
            Modifier.align(Alignment.BottomStart)
                .padding(start = TvHorizontalPadding, end = TvHorizontalPadding, bottom = 18.dp)
                .widthIn(max = 520.dp),
        ) {
            AnimatedContent(
                targetState = shown,
                transitionSpec = { fadeIn(tween(420, delayMillis = 120)) togetherWith fadeOut(tween(200)) },
                label = "hero-words",
            ) { i -> featured.getOrNull(i)?.let { HomeHeroWords(it.title) } }

            Row(
                Modifier.padding(top = 12.dp).onPreviewKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown || count < 2) return@onPreviewKeyEvent false
                    when {
                        event.key == Key.DirectionRight && detailsFocused -> {
                            index = (shown + 1) % count
                            true
                        }
                        event.key == Key.DirectionLeft && playFocused && shown > 0 -> {
                            index = shown - 1
                            true
                        }
                        else -> false
                    }
                },
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val item = current.item
                val resumes = item?.fraction != null
                Button(
                    onClick = { if (item != null) onPlay(item.id, false) else onOpenTitle(current.title.id) },
                    modifier = Modifier.focusRequester(play).tvFocusMemory().onFocusChanged { playFocused = it.isFocused }.animateContentSize(),
                    contentPadding = TvButtonWithIconPadding,
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                    Text(stringResource(if (resumes) R.string.tv_home_resume else R.string.tv_home_play))
                }
                OutlinedButton(
                    onClick = { onOpenTitle(current.title.id) },
                    modifier = Modifier.tvFocusMemory().onFocusChanged { detailsFocused = it.isFocused },
                    contentPadding = TvButtonWithIconPadding,
                ) {
                    Icon(Icons.Outlined.Info, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                    Text(stringResource(R.string.tv_home_details))
                }
            }
        }

        if (count > 1) {
            HomeHeroDots(
                count = count,
                selected = shown,
                modifier = Modifier.align(Alignment.BottomEnd).padding(end = TvHorizontalPadding, bottom = 32.dp),
            )
        }
    }
}

/** The featured title's logo (or its name), facts, and the start of its overview. */
@Composable
private fun HomeHeroWords(title: TitleSummary) {
    Column {
        val logo = title.images.logo
        var logoFailed by remember(title.id) { mutableStateOf(false) }
        if (logo != null && !logoFailed) {
            AsyncImage(
                model = Server.artwork(logo.id, "medium"),
                contentDescription = title.name,
                contentScale = ContentScale.Fit,
                alignment = Alignment.BottomStart,
                onError = { logoFailed = true },
                modifier = Modifier.height(72.dp).fillMaxWidth(.72f),
            )
        } else {
            Text(
                title.name,
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        val kind = stringResource(if (title.isShow) CoreR.string.common_series else CoreR.string.common_movie)
        TvMetaLine(
            parts = listOfNotNull(
                title.year?.toString(),
                kind,
                if (title.isShow) null else title.runtimeMinutes?.takeIf { it > 0 }?.let(::formatMinutes),
                title.genres.firstOrNull(),
            ),
            contentRating = title.contentRating,
            rating = title.rating,
            modifier = Modifier.padding(top = 8.dp),
        )
        val overview = title.overview
        if (!overview.isNullOrBlank()) {
            Text(
                overview,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = .82f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

/** Which featured title shows: a long pill for it, dots for the rest. */
@Composable
private fun HomeHeroDots(count: Int, selected: Int, modifier: Modifier = Modifier) {
    Row(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(count) { i ->
            Box(
                Modifier.animateContentSize(tween(240))
                    .height(6.dp)
                    .width(if (i == selected) 24.dp else 6.dp)
                    .clip(TvPillShape)
                    .background(if (i == selected) MaterialTheme.colorScheme.onSurface else Color.White.copy(alpha = .35f)),
            )
        }
    }
}
