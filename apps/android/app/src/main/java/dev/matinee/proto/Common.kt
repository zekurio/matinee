package dev.matinee.proto

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.animation.animateContentSize
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.getValue
import androidx.compose.foundation.layout.windowInsetsTopHeight
import androidx.compose.foundation.layout.statusBars
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Shared pieces every screen uses, so the screens look like one app. */

/** The Matinee mark: the sun going down behind its horizon bands. */
@Composable
fun MatineeMark(modifier: Modifier = Modifier.size(24.dp)) {
    val path = PathParser().parsePathString(
        "M2.22 15.1A10 10 0 1 1 21.78 15.1ZM2.53 16.2H21.47A10 10 0 0 1 20.77 17.8H3.23A10 10 0 0 1 2.53 16.2ZM4.15 19.2H19.85A10 10 0 0 1 18.38 20.7H5.62A10 10 0 0 1 4.15 19.2Z",
    ).toPath()
    Canvas(modifier) {
        val s = size.minDimension / 24f
        drawContext.transform.scale(s, s, androidx.compose.ui.geometry.Offset.Zero)
        drawPath(path, Brush.verticalGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon), 3f, 20.7f))
    }
}

/** Your own avatar, always in the sunny shape so it never reads as a cast member. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun Avatar(initial: String = "A", size: Dp = 36.dp, imageUrl: String? = null) {
    Box(
        Modifier.size(size).clip(MaterialShapes.Sunny.toShape())
            .background(Brush.linearGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon))),
        contentAlignment = Alignment.Center,
    ) {
        Text(initial, fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = Color(0xFF1B1030))
        if (imageUrl != null) {
            coil3.compose.AsyncImage(
                model = Server.url(imageUrl),
                contentDescription = androidx.compose.ui.res.stringResource(R.string.common_your_profile),
                contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

/** What tapping your avatar does: the shell opens your profile. */
val LocalOpenProfile = androidx.compose.runtime.staticCompositionLocalOf<(() -> Unit)?> { null }

/** Your avatar from the server: your picture when there is one, else your initial. Tapping it opens your profile. */
@Composable
fun AccountAvatar(size: Dp = 40.dp) {
    androidx.compose.runtime.LaunchedEffect(Unit) { Account.ensure() }
    val me = Account.me
    val open = LocalOpenProfile.current
    val openLabel = androidx.compose.ui.res.stringResource(R.string.common_open_profile)
    Box(
        Modifier.size(48.dp).clip(androidx.compose.foundation.shape.CircleShape)
            .then(if (open != null) Modifier.clickable(onClickLabel = openLabel, onClick = open) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        Avatar(initial = me?.initial ?: "", size = size, imageUrl = me?.avatarUrl)
    }
}

/** People (cast, party guests) are always in the 9-sided cookie shape. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun PersonFace(art: ArtKind, size: Dp) {
    Box(Modifier.size(size).clip(MaterialShapes.Cookie9Sided.toShape())) { Art(art) }
}

/**
 * A row heading, with a trailing arrow only when there's somewhere for it to go.
 * [overline] puts a small line above, so a long name like "Because you watched
 * …" keeps the name itself whole.
 */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier, overline: String? = null, onMore: (() -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp)
            .padding(start = 16.dp, end = 4.dp, top = if (overline != null) 8.dp else 0.dp, bottom = if (overline != null) 10.dp else 0.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(Modifier.weight(1f, fill = false)) {
            if (overline != null) {
                Text(
                    overline,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                )
            }
            Text(
                title,
                style = MaterialTheme.typography.titleLarge,
                maxLines = 1,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            )
        }
        if (onMore != null) IconButton(onClick = onMore) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = androidx.compose.ui.res.stringResource(R.string.common_more)) }
    }
}

/**
 * For a title's name: break it like a heading, and hyphenate a long compound
 * ("1-Million-Dollar-Pentagramm") at a syllable instead of cutting it anywhere.
 */
fun androidx.compose.ui.text.TextStyle.forNames(): androidx.compose.ui.text.TextStyle = copy(
    lineBreak = androidx.compose.ui.text.style.LineBreak.Heading,
    hyphens = androidx.compose.ui.text.style.Hyphens.Auto,
)

/**
 * A poster's caption: its whole name, then its meta line right under it.
 * Room for two lines of name is always kept, so a row of posters stays one
 * height while it scrolls. A grid, whose rows can each be their own height,
 * passes [nameLines] 3 so long names fit in its narrower cells. The meta
 * line is never cut: [metaChoices] go longest first, and the first that
 * fits is shown.
 */
@Composable
fun PosterCaption(
    name: String,
    meta: String? = null,
    hasMeta: Boolean = meta != null,
    nameColor: Color = MaterialTheme.colorScheme.onSurface,
    nameLines: Int = 2,
    metaChoices: List<String> = listOfNotNull(meta),
) {
    val nameStyle = MaterialTheme.typography.titleSmall
    val metaStyle = MaterialTheme.typography.bodySmall
    val room = with(androidx.compose.ui.platform.LocalDensity.current) {
        nameStyle.lineHeight.toDp() * 2 + if (hasMeta) metaStyle.lineHeight.toDp() else 0.dp
    }
    Column(Modifier.fillMaxWidth().heightIn(min = room)) {
        // No hyphens here: a column this narrow broke names at odd places ("Con-an").
        Text(
            name,
            style = nameStyle.forNames().copy(hyphens = androidx.compose.ui.text.style.Hyphens.None),
            color = nameColor,
            maxLines = nameLines,
            overflow = TextOverflow.Ellipsis,
        )
        FittingText(metaChoices.filter { it.isNotEmpty() }, metaStyle, MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * The app's words for code outside composition: WorkManager notifications,
 * labels built in objects, error fallbacks. It reads the application's
 * resources, which follow the app's language (Android 13's per-app setting,
 * else the phone's).
 */
object AppText {
    private lateinit var context: android.content.Context

    fun init(context: android.content.Context) {
        this.context = context.applicationContext
    }

    val resources: android.content.res.Resources get() = context.resources

    fun get(@androidx.annotation.StringRes id: Int, vararg args: Any): String = context.getString(id, *args)

    fun plural(@androidx.annotation.PluralsRes id: Int, count: Int, vararg args: Any): String =
        resources.getQuantityString(id, count, *args)
}

/**
 * The language the app's words are in, for dates, numbers, and language
 * names. That's the phone's (or the per-app setting's) locale, region and
 * all, when the app has its words; else the language the strings fell back
 * to, so a French phone gets English dates next to English words.
 */
val AppLocale: java.util.Locale
    get() {
        val words = AppText.get(R.string.locale_tag)
        val default = java.util.Locale.getDefault()
        return if (default.language == words) default else java.util.Locale.forLanguageTag(words)
    }

/** One way to write a length everywhere: "45m", "2h", "2h 35m" ("45 Min.", "2 Std. 35 Min." in German). */
fun formatMinutes(minutes: Int): String {
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> AppText.get(R.string.common_minutes, rest)
        rest == 0 -> AppText.get(R.string.common_hours, hours)
        else -> AppText.get(R.string.common_hours_minutes, hours, rest)
    }
}

fun timeLeft(minutes: Int): String = AppText.get(R.string.common_time_left, formatMinutes(minutes))

/** An episode's short code: "S3 E10" ("S3 F10" in German). */
fun seasonEpisode(season: Int, episode: Int): String = AppText.get(R.string.common_episode_code, season, episode)

/**
 * The first of [choices] that fits on one line, so copy too long for its
 * room drops its least important part ("6 new episodes · Season 1" becomes
 * "6 new episodes") instead of ending in "…". When none fits, the last
 * one wraps.
 */
@Composable
fun FittingText(choices: List<String>, style: TextStyle, color: Color, modifier: Modifier = Modifier) {
    if (choices.isEmpty()) return
    val measurer = rememberTextMeasurer()
    BoxWithConstraints(modifier) {
        val width = constraints.maxWidth
        val text = remember(choices, width, style) {
            choices.firstOrNull { choice ->
                !measurer.measure(choice, style, softWrap = false, maxLines = 1, constraints = Constraints(maxWidth = width)).hasVisualOverflow
            } ?: choices.last()
        }
        Text(text, style = style, color = color)
    }
}

/**
 * A season's name: the provider's own, like "Part 2", or the app's words
 * for "Season 3" when the provider only numbered it (it names them in
 * English, as the other clients assume).
 */
fun seasonName(name: String?, number: Int): String =
    name?.takeUnless { it.isBlank() || Regex("""Season\s+$number""", RegexOption.IGNORE_CASE).matches(it.trim()) }
        ?: AppText.get(R.string.common_season, number)

/**
 * A page's top row: back, then its name with a line under it, and the page's
 * own buttons at the end. With [onTitleClick] the name leads somewhere and
 * says so with a chevron.
 */
@Composable
fun BackBar(
    title: String,
    subtitle: String?,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    onTitleClick: (() -> Unit)? = null,
    titleClickLabel: String? = null,
    actions: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {},
) {
    Row(
        modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 4.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onBack) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = androidx.compose.ui.res.stringResource(R.string.common_back))
        }
        Column(
            Modifier.weight(1f)
                .clip(RoundedCornerShape(12.dp))
                .then(if (onTitleClick != null) Modifier.clickable(onClickLabel = titleClickLabel, onClick = onTitleClick) else Modifier)
                .padding(start = 4.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (onTitleClick != null) {
                    Icon(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(24.dp),
                    )
                }
            }
            if (subtitle != null) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        actions()
    }
}

/** A decimal with one place in the app's language: "7.5", "7,5". */
fun oneDecimal(value: Double): String = String.format(AppLocale, "%.1f", value)

/** Watch progress: flat, with the expressive gap and stop dot. Wavy is only for things in motion. */
@Composable
fun WatchProgress(progress: Float, modifier: Modifier = Modifier, onArt: Boolean = true) {
    LinearProgressIndicator(
        progress = { progress },
        modifier = modifier.fillMaxWidth().height(4.dp),
        color = MaterialTheme.colorScheme.primary,
        trackColor = if (onArt) Color.White.copy(alpha = .3f) else MaterialTheme.colorScheme.secondaryContainer,
        strokeCap = StrokeCap.Round,
        gapSize = 3.dp,
        // No dot at the track's end: on a watch bar it reads as a second, unwatched-but-done segment.
        drawStopIndicator = {},
    )
}

/**
 * Once a list has scrolled under the status bar, the bar gets the page's
 * surface behind it, fading out over a short tail, so the clock never sits on
 * a poster. [threshold] is how far the first item scrolls before it shows.
 */
@Composable
fun StatusBarScrim(list: androidx.compose.foundation.lazy.LazyListState, threshold: Int = 24) {
    val under by androidx.compose.runtime.remember(list) {
        androidx.compose.runtime.derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > threshold }
    }
    val alpha by androidx.compose.animation.core.animateFloatAsState(
        if (under) 1f else 0f,
        MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "status scrim",
    )
    val color = MaterialTheme.colorScheme.surface
    Column(Modifier.fillMaxWidth().graphicsLayer { this.alpha = alpha }) {
        Box(
            Modifier.fillMaxWidth()
                .windowInsetsTopHeight(androidx.compose.foundation.layout.WindowInsets.statusBars)
                .background(color),
        )
        Box(
            Modifier.fillMaxWidth().height(20.dp)
                .background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(color, Color.Transparent))),
        )
    }
}

/** Three lines of the overview, and a "More" that opens the rest in place. */
@Composable
fun Overview(text: String, key: String, lines: Int = 3) {
    val scheme = MaterialTheme.colorScheme
    var expanded by rememberSaveable(key) { mutableStateOf(false) }
    var overflows by remember(key) { mutableStateOf(false) }
    val showLess = androidx.compose.ui.res.stringResource(R.string.common_show_less)
    val showAll = androidx.compose.ui.res.stringResource(R.string.common_show_overview)
    Column(
        Modifier.fillMaxWidth()
            .animateContentSize(MaterialTheme.motionScheme.defaultSpatialSpec())
            .clickable(
                enabled = overflows || expanded,
                onClickLabel = if (expanded) showLess else showAll,
            ) { expanded = !expanded },
    ) {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = scheme.onSurfaceVariant,
            maxLines = if (expanded) Int.MAX_VALUE else lines,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { if (!expanded) overflows = it.hasVisualOverflow },
        )
        if (overflows || expanded) {
            Text(
                androidx.compose.ui.res.stringResource(if (expanded) R.string.common_less else R.string.common_more),
                style = MaterialTheme.typography.labelLarge,
                color = scheme.primary,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
    }
}

/**
 * [FittingText] for styled text over more than one line: the first of
 * [choices] that fits in [maxLines], so a long list can end in "+3 more"
 * instead of "…". When none fits, the last one wraps as far as it needs.
 */
@Composable
fun FittingRichText(
    choices: List<androidx.compose.ui.text.AnnotatedString>,
    style: TextStyle,
    color: Color,
    maxLines: Int,
    modifier: Modifier = Modifier,
) {
    if (choices.isEmpty()) return
    val measurer = rememberTextMeasurer()
    BoxWithConstraints(modifier) {
        val width = constraints.maxWidth
        val text = remember(choices, width, style, maxLines) {
            choices.firstOrNull { choice ->
                !measurer.measure(choice, style, maxLines = maxLines, constraints = Constraints(maxWidth = width)).hasVisualOverflow
            } ?: choices.last()
        }
        Text(text, style = style, color = color)
    }
}
