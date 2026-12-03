package dev.matinee.proto

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.material3.ripple
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.indication
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material3.Button
import androidx.compose.material3.ExpandedFullScreenSearchBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.ListItem
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SearchBarDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.carousel.CarouselItemScope
import androidx.compose.material3.carousel.CarouselState
import androidx.compose.material3.carousel.HorizontalCenteredHeroCarousel
import androidx.compose.material3.carousel.rememberCarouselState
import androidx.compose.material3.rememberSearchBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.animation.togetherWith
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Everything Home shows, fetched together. */
private data class HomeData(
    val featured: List<FeaturedTitle>,
    val continueWatching: List<MediaItem>,
    val nextUp: List<MediaItem>,
    val movies: List<TitleSummary>,
    val shows: List<TitleSummary>,
)

private suspend fun loadHome(): HomeData = coroutineScope {
    val featured = async { Api.featured() }
    val resume = async { Api.continueWatching() }
    val next = async { Api.nextUp().map { it.item } }
    val movies = async { Api.browse(kind = "movie", sort = "recent", limit = 20).items }
    val shows = async { Api.browse(kind = "show", sort = "recent", limit = 20).items }
    HomeData(featured.await(), resume.await(), next.await(), movies.await(), shows.await())
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(contentPadding: PaddingValues, onOpenTitle: (String) -> Unit, onPlay: (itemId: String) -> Unit, onSearch: () -> Unit) {
    var attempt by remember { mutableIntStateOf(0) }
    val result by cached("home", refresh = attempt) { loadHome() }
    val data = result?.getOrNull()

    // Loading, a problem, or the feed: each fades into the next rather than popping in.
    val phase = when {
        result == null -> 0
        data == null -> 1
        else -> 2
    }
    Box(Modifier.fillMaxSize()) {
        androidx.compose.animation.AnimatedContent(
            targetState = phase,
            transitionSpec = {
                androidx.compose.animation.fadeIn(androidx.compose.animation.core.tween(260)) togetherWith
                    androidx.compose.animation.fadeOut(androidx.compose.animation.core.tween(120))
            },
            label = "home",
        ) { shown ->
            when {
                shown == 0 -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
                shown == 1 || data == null ->
                    HomeProblem(peopleMessage(result?.exceptionOrNull(), "Couldn't reach the server."), onRetry = { attempt++ })
                else -> HomeContent(
                    data,
                    contentPadding,
                    onSearch = onSearch,
                    onOpenTitle = onOpenTitle,
                    onPlay = onPlay,
                )
            }
        }

    }
}

@Composable
private fun HomeContent(
    data: HomeData,
    contentPadding: PaddingValues,
    onSearch: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onPlay: (String) -> Unit,
) {
    val carousel = rememberCarouselState { data.featured.size }
    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    Box(Modifier.fillMaxSize()) {
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = contentPadding.calculateBottomPadding() + 24.dp),
    ) {
        item(key = "top") { TopWash(carousel, data.featured, onSearch = onSearch, onOpenTitle = onOpenTitle) }
        if (data.continueWatching.isNotEmpty()) {
            item(key = "continue-header") { SectionHeader("Continue watching") }
            item(key = "continue-row") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(data.continueWatching, key = { it.id }) { item ->
                        WideCard(item, line = continueLine(item), onClick = { onOpenTitle(item.title.id) })
                    }
                }
            }
        }
        if (data.nextUp.isNotEmpty()) {
            item(key = "next-header") {
                Spacer(Modifier.height(8.dp))
                SectionHeader("Next up")
            }
            item(key = "next-row") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(data.nextUp, key = { it.id }) { item ->
                        WideCard(item, line = nextLine(item), onClick = { onOpenTitle(item.title.id) })
                    }
                }
            }
        }
        posterRow("movies", "Recently added movies", data.movies, onOpenTitle)
        posterRow("shows", "Recently added shows", data.shows, onOpenTitle)
    }
    // Once the wash has scrolled away, the clock gets a surface behind it.
    StatusBarScrim(listState, threshold = 200)
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.posterRow(
    key: String,
    heading: String,
    titles: List<TitleSummary>,
    onOpenTitle: (String) -> Unit,
) {
    if (titles.isEmpty()) return
    item(key = "$key-header") {
        Spacer(Modifier.height(8.dp))
        SectionHeader(heading)
    }
    item(key = "$key-row") {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(titles, key = { it.id }) { SmallPoster(it, onClick = { onOpenTitle(it.id) }) }
        }
    }
}

/** "S3 E3" for an episode, from the numbers the server sends. */
private fun episodeCode(item: MediaItem): String? {
    val s = item.seasonNumber ?: return null
    val e = item.episodeNumber ?: return null
    return "S$s E$e"
}

private fun continueLine(item: MediaItem): String =
    listOfNotNull(episodeCode(item), item.minutesLeft?.let(::timeLeft)).joinToString(" · ")

private fun nextLine(item: MediaItem): String {
    val minutes = item.episode?.runtimeMinutes ?: item.durationSeconds?.let { (it / 60).toInt() }
    return listOfNotNull(episodeCode(item), minutes?.let(::formatMinutes)).joinToString(" · ")
}

private fun heroMeta(title: TitleSummary): String = listOfNotNull(
    if (title.isShow) "Series" else "Movie",
    title.year?.toString(),
    if (title.isShow) title.genres.firstOrNull() else title.runtimeMinutes?.let(::formatMinutes),
).joinToString(" · ")

/** The search pill and the hero carousel, over the wash that takes the hero's colour. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TopWash(
    carousel: CarouselState,
    featured: List<FeaturedTitle>,
    onSearch: () -> Unit,
    onOpenTitle: (String) -> Unit,
) {
    val current = featured.getOrNull(carousel.currentItem)?.title
    val heroColor by animateColorAsState(
        targetValue = current?.images?.backdrop?.average ?: MaterialTheme.colorScheme.surface,
        animationSpec = MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "wash",
    )
    val wash = Brush.verticalGradient(listOf(heroColor.copy(alpha = .5f), Color.Transparent))

    Box(Modifier.fillMaxWidth().heightIn(min = 380.dp).background(wash)) {
        Column(Modifier.statusBarsPadding().padding(top = 8.dp)) {
            SearchPill(onClick = onSearch)
            Spacer(Modifier.height(8.dp))
            if (featured.isNotEmpty()) {
                HorizontalCenteredHeroCarousel(
                    state = carousel,
                    modifier = Modifier.fillMaxWidth().height(240.dp),
                    itemSpacing = 8.dp,
                    contentPadding = PaddingValues(horizontal = 12.dp),
                ) { index ->
                    val title = featured[index].title
                    HeroItem(title, onOpenTitle = { onOpenTitle(title.id) })
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SearchPill(onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(56.dp),
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, end = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MatineeMark(Modifier.size(32.dp))
            Spacer(Modifier.width(12.dp))
            Text(
                "Search Matinee",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            AccountAvatar()
        }
    }
}

/**
 * One hero: backdrop, a bottom scrim, and the title's name, written out in the app's own type
 * rather than its logo, only while it is the large centred item. Tapping it opens the title.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CarouselItemScope.HeroItem(title: TitleSummary, onOpenTitle: () -> Unit) {
    val info = carouselItemDrawInfo
    val span = (info.maxSize - info.minSize).coerceAtLeast(1f)
    val isLarge = (info.size - info.minSize) / span > 0.9f

    Box(
        Modifier.fillMaxSize()
            .maskClip(MaterialTheme.shapes.extraLarge)
            .clickable(onClickLabel = "Open details", onClick = onOpenTitle)
    ) {
        ArtImage(title.images.backdrop ?: title.images.poster, Modifier.fillMaxSize(), size = "medium")
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(0f to Color.Transparent, .4f to Color.Transparent, 1f to Color(0xD9000000)),
            ),
        )
        AnimatedVisibility(
            visible = isLarge,
            modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth(),
            enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()),
            exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()),
        ) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Text(
                    title.name,
                    style = MaterialTheme.typography.headlineLarge.forNames().copy(
                        fontFamily = Display,
                        fontWeight = FontWeight.Black,
                        fontSize = 28.sp,
                        lineHeight = 32.sp,
                    ),
                    color = Color.White,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    heroMeta(title),
                    style = MaterialTheme.typography.bodySmall,
                    color = Color.White.copy(alpha = .82f),
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
        }
    }
}

/** A 16:9 still: the episode's own when there is one, else the title's backdrop. */
@Composable
private fun WideCard(item: MediaItem, line: String, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    Column(Modifier.width(264.dp).clickable(interactionSource = press, indication = null, onClick = onClick)) {
        Box(Modifier.size(264.dp, 148.dp).clip(RoundedCornerShape(16.dp)).indication(press, ripple())) {
            ArtImage(item.episode?.still ?: item.title.images.backdrop, Modifier.fillMaxSize())
            item.fraction?.let {
                // A dark tail under the bar, so it reads on a bright still.
                Box(
                    Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(56.dp)
                        .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .55f)))),
                )
                WatchProgress(it, Modifier.align(Alignment.BottomCenter).padding(10.dp))
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            item.title.name,
            style = MaterialTheme.typography.titleSmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            line,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

/** A poster in a row, 2:3 like the Media grid's. */
@Composable
private fun SmallPoster(title: TitleSummary, onClick: () -> Unit) {
    val press = remember { MutableInteractionSource() }
    Column(Modifier.width(132.dp).clickable(interactionSource = press, indication = null, onClick = onClick)) {
        Box(Modifier.size(132.dp, 198.dp).clip(RoundedCornerShape(12.dp)).indication(press, ripple())) {
            ArtImage(title.images.poster, Modifier.fillMaxSize())
        }
        Spacer(Modifier.height(6.dp))
        PosterCaption(title.name)
    }
}

/** What went wrong, in the server's words, and a way to try again. */
@Composable
private fun HomeProblem(message: String?, onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            message ?: "Couldn't reach the server.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(16.dp))
        Button(onClick = onRetry) { Text("Try again") }
    }
}
