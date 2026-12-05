package dev.matinee.tv

import android.icu.text.RelativeDateTimeFormatter
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.SwitchAccount
import androidx.compose.material.icons.outlined.LocalFireDepartment
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.LiveTv
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.AppLocale
import dev.matinee.core.AppText
import dev.matinee.core.Brand
import dev.matinee.core.Cache
import dev.matinee.core.MatineePalette
import dev.matinee.core.ProfileAnswer
import dev.matinee.core.ProfileUser
import dev.matinee.core.WatchStats
import dev.matinee.core.WatchedEntry
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.episodeCode
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.TimeZone
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/*
 * Your profile from across the room: who you are on this server, the last
 * thirty days at a glance, and rows of what you watched and kept. Everything
 * comes from /profiles/{username} and its stats; the server works out the
 * numbers and the chart's scale, and this screen only draws them.
 */

/** The Profile tab: watch stats, streaks, recently watched, and favorites. */
@Composable
fun ProfileScreen(onOpenTitle: (String) -> Unit) {
    var attempt by remember { mutableIntStateOf(0) }
    var asked by remember { mutableStateOf(Account.me != null) }
    LaunchedEffect(attempt) {
        Account.ensure()
        asked = true
    }
    val username = Account.me?.username ?: Accounts.active?.userName
    when {
        username == null && !asked -> TvLoading()
        username == null -> TvErrorState(
            message = stringResource(R.string.tv_profile_load_failed),
            onRetry = {
                Account.forget()
                asked = false
                attempt++
            },
        )
        else -> ProfileContent(username, onOpenTitle)
    }
}

@Composable
private fun ProfileContent(username: String, onOpenTitle: (String) -> Unit) {
    var refresh by remember { mutableIntStateOf(0) }
    val zone = remember { TimeZone.getDefault().id }
    val profile = cached("profile:$username", refresh) { Api.profile(username) }.value
    val stats = cached("profile:$username:stats", refresh) { Api.profileStats(username, zone) }.value
    val found = profile?.getOrNull()
    when {
        // The stats card is what focus starts on, at the top of the page, so the
        // page waits for the stats to settle (or fail) before it shows. Otherwise
        // focus would start on the first row below and scroll the header away.
        profile == null || (found != null && stats == null) -> TvLoading()
        found == null -> TvErrorState(
            message = peopleMessage(profile.exceptionOrNull(), stringResource(R.string.tv_profile_load_failed)),
            onRetry = {
                Cache.drop("profile:$username")
                refresh++
            },
        )
        else -> ProfileList(found, stats?.getOrNull(), onOpenTitle)
    }
}

@Composable
private fun ProfileList(profile: ProfileAnswer, stats: WatchStats?, onOpenTitle: (String) -> Unit) {
    val list = rememberLazyListState()
    val recent = profile.recent.orEmpty()
    val favorites = profile.favorites.orEmpty().mapNotNull { it.title ?: it.item?.title }.distinctBy { it.id }
    val top = stats?.titles.orEmpty()
    val watchedNothing = stats == null || (stats.totals.plays == 0 && stats.totals.watchSeconds <= 0.0)
    val nothing = watchedNothing && recent.isEmpty() && favorites.isEmpty()
    // Each row of cards leaves room for a card to grow under focus.
    val rowPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp)

    val firstRow = when {
        recent.isNotEmpty() -> "recent"
        favorites.isNotEmpty() -> "favorites"
        top.isNotEmpty() -> "top"
        else -> null
    }
    var firstRowFocused by remember { mutableStateOf(false) }
    LaunchedEffect(firstRowFocused) {
        if (firstRowFocused && (list.firstVisibleItemIndex != 0 || list.firstVisibleItemScrollOffset != 0)) {
            list.animateScrollToItem(0)
        }
    }
    val firstRowFocus = remember { FocusRequester() }
    val snapTop: (String) -> Modifier = { key ->
        if (key == firstRow) Modifier.focusRequester(firstRowFocus).onFocusChanged { firstRowFocused = it.hasFocus } else Modifier
    }

    // Who's watching, and a way to be someone else or lock this profile again.
    val scope = rememberCoroutineScope()
    val toast = LocalTvToast.current
    val lockFailed = stringResource(CoreR.string.profiles_lock_failed)
    val shownProfile = Account.activeProfile
    val onSwitch: (() -> Unit)? = if (TvProfiles.canSwitch) ({ TvProfiles.open() }) else null
    val onLock: (() -> Unit)? = if (shownProfile != null && shownProfile.hasPin && shownProfile.unlocked) {
        {
            scope.launch {
                attempt { Api.lockProfile(shownProfile.id) }
                    .onSuccess {
                        // Nothing this profile loaded stays on screen, not even under the picker, which asks who's next.
                        Accounts.active?.let { Accounts.switchTo(it.id) }
                        TvProfiles.open(keepApp = false)
                    }
                    .onFailure { toast.show(peopleMessage(it, lockFailed)) }
            }
        }
    } else {
        null
    }
    // Focus starts on the first row, as before the header had buttons; Up reaches them.
    var listFocused by remember { mutableStateOf(false) }
    var headerFocused by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        snapshotFlow { listFocused }.first { it }
        if (headerFocused && firstRow != null) runCatching { firstRowFocus.requestFocus() }
    }
    // Keep the profile header and borderless stats card visible when the first row has focus.
    val bringIntoView = remember {
        object : BringIntoViewSpec {
            override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = when {
                offset < 0f -> offset
                offset + size > containerSize -> (offset + size - containerSize).coerceAtMost(offset)
                else -> 0f
            }
        }
    }

    CompositionLocalProvider(LocalBringIntoViewSpec provides bringIntoView) {
        LazyColumn(
            modifier = Modifier.onFocusChanged { listFocused = it.hasFocus },
            state = list,
            contentPadding = PaddingValues(top = TvVerticalPadding, bottom = TvVerticalPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(TvSectionSpacing),
        ) {
        item(key = "head") {
            ProfileHeader(
                user = profile.user,
                host = Accounts.active?.host,
                profileName = shownProfile?.takeUnless { it.isPrimary }?.name,
                onSwitch = onSwitch,
                onLock = onLock,
                modifier = Modifier.onFocusChanged { headerFocused = it.hasFocus },
            )
        }
        if (stats != null) {
            item(key = "stats") { ProfileStatsCard(stats) }
        }
        if (nothing) {
            item(key = "empty") {
                Box(Modifier.fillMaxWidth().height(240.dp)) {
                    TvEmptyState(icon = Icons.Outlined.History, title = stringResource(R.string.tv_profile_no_activity))
                }
            }
        }
        if (recent.isNotEmpty()) {
            item(key = "recent") {
                Column(snapTop("recent")) {
                    TvSectionHeader(stringResource(R.string.tv_profile_recently_watched))
                    val first = remember { FocusRequester() }
                    LazyRow(
                        modifier = Modifier.tvRowFocusEntry(first),
                        contentPadding = rowPadding,
                        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                    ) {
                        itemsIndexed(recent) { i, entry ->
                            ProfileRecentCard(
                                entry,
                                onClick = { entry.item.title?.id?.let(onOpenTitle) },
                                modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
                            )
                        }
                    }
                }
            }
        }
        if (favorites.isNotEmpty()) {
            item(key = "favorites") {
                Column(snapTop("favorites")) {
                    TvSectionHeader(stringResource(R.string.tv_profile_favorites))
                    val first = remember { FocusRequester() }
                    LazyRow(
                        modifier = Modifier.tvRowFocusEntry(first),
                        contentPadding = rowPadding,
                        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                    ) {
                        itemsIndexed(favorites, key = { _, it -> it.id }) { i, title ->
                            TvPosterCard(
                                modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
                                title = title.name,
                                subtitle = listOfNotNull(
                                    title.year?.toString(),
                                    stringResource(if (title.isShow) CoreR.string.common_series else CoreR.string.common_movie),
                                ).joinToString(" · "),
                                artwork = title.images.poster,
                                watched = title.watched,
                                onClick = { onOpenTitle(title.id) },
                            )
                        }
                    }
                }
            }
        }
        if (top.isNotEmpty()) {
            item(key = "top") {
                Column(snapTop("top")) {
                    TvSectionHeader(stringResource(R.string.tv_profile_most_watched))
                    val first = remember { FocusRequester() }
                    LazyRow(
                        modifier = Modifier.tvRowFocusEntry(first),
                        contentPadding = rowPadding,
                        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                    ) {
                        itemsIndexed(top, key = { _, it -> "top:" + it.title.id }) { i, stat ->
                            TvPosterCard(
                                modifier = if (i == 0) Modifier.focusRequester(first) else Modifier,
                                title = stat.title.name,
                                subtitle = profileHours(stat.watchSeconds) + " · " +
                                    pluralStringResource(R.plurals.tv_profile_plays, stat.plays, stat.plays),
                                artwork = stat.title.images.poster,
                                watched = stat.title.watched,
                                onClick = { onOpenTitle(stat.title.id) },
                            )
                        }
                    }
                }
            }
        }
    }
    }
}

/**
 * Your picture, your name, and a line of who you are where, with the profile's
 * own name when it isn't the account's. [onSwitch] and [onLock], when given,
 * are borderless pills at the end of the row.
 */
@Composable
private fun ProfileHeader(
    user: ProfileUser,
    host: String?,
    profileName: String?,
    onSwitch: (() -> Unit)?,
    onLock: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val name = profileName ?: user.displayName ?: user.username
    val meta = listOfNotNull("@${user.username}", host).joinToString("  ·  ")
    Row(modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding), verticalAlignment = Alignment.CenterVertically) {
        TvAvatar(initial = name.take(1).uppercase(), size = 48.dp, imageUrl = Account.me?.avatarUrl ?: user.avatarUrl)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(
                name,
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                meta,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (onSwitch != null || onLock != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                if (onSwitch != null) ProfileHeaderAction(stringResource(CoreR.string.profiles_switch), Icons.Outlined.SwitchAccount, onSwitch)
                if (onLock != null) ProfileHeaderAction(stringResource(CoreR.string.profiles_lock), Icons.Outlined.Lock, onLock)
            }
        }
    }
}

/** A soft filled pill with no border, solid near-white under focus, like the app's chips. */
@Composable
private fun ProfileHeaderAction(label: String, icon: ImageVector, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Button(
        onClick = onClick,
        modifier = Modifier.tvFocusMemory(),
        contentPadding = TvButtonWithIconPadding,
        scale = ButtonDefaults.scale(focusedScale = 1.04f),
        colors = ButtonDefaults.colors(
            containerColor = MatineePalette.SurfaceContainerHigh,
            contentColor = scheme.onSurfaceVariant,
            focusedContainerColor = scheme.onSurface,
            focusedContentColor = scheme.surface,
            pressedContainerColor = scheme.onSurface,
            pressedContentColor = scheme.surface,
        ),
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
        Text(label, style = MaterialTheme.typography.labelLarge, maxLines = 1)
    }
}

/**
 * The month at a glance: time watched and the counts on the left, a bar per
 * day on the server's scale on the right. Non-interactive, so focus starts
 * directly on the first watchable row below while keeping the header in view.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProfileStatsCard(stats: WatchStats) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(16.dp)
    val totals = stats.totals
    Row(
        Modifier.padding(horizontal = TvHorizontalPadding)
            .fillMaxWidth()
            .clip(shape)
            .background(Brush.linearGradient(listOf(MatineePalette.SurfaceContainerLow, MatineePalette.SurfaceContainerLowest)))
            .padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(28.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                stringResource(R.string.tv_profile_last_30_days).uppercase(AppLocale),
                style = MaterialTheme.typography.labelSmall.copy(letterSpacing = 1.2.sp),
                color = scheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(2.dp))
            Text(profileHours(stats.totals.watchSeconds), style = MaterialTheme.typography.headlineLarge, color = scheme.onSurface)
            Spacer(Modifier.height(10.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                ProfileStatChip(pluralStringResource(R.plurals.tv_profile_movies, totals.movies, totals.movies), Icons.Outlined.Movie)
                ProfileStatChip(pluralStringResource(R.plurals.tv_profile_episodes, totals.episodes, totals.episodes), Icons.Outlined.LiveTv)
                ProfileStatChip(pluralStringResource(R.plurals.tv_profile_shows, totals.shows, totals.shows), Icons.Outlined.VideoLibrary)
                if (stats.currentStreak > 1) {
                    ProfileStatChip(
                        pluralStringResource(R.plurals.tv_profile_streak_days, stats.currentStreak, stats.currentStreak),
                        Icons.Outlined.LocalFireDepartment,
                        accent = true,
                    )
                }
            }
            val genres = stats.genres.take(3)
            if (genres.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                // One line, so the card stays short.
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    genres.forEach { ProfileStatChip(it.name, subtle = true) }
                }
            }
        }
        Column(Modifier.weight(1.15f).align(Alignment.Bottom)) {
            ProfileChart(stats, Modifier.fillMaxWidth().height(96.dp))
            Row(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                Text(stringResource(R.string.tv_profile_30_days_ago), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                Text(stringResource(R.string.tv_profile_today), style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
            }
        }
    }
}

/** A rounded bar per day on the server's scale, over a faint baseline. Days with nothing show only the line. */
@Composable
private fun ProfileChart(stats: WatchStats, modifier: Modifier = Modifier) {
    val primary = MaterialTheme.colorScheme.primary
    val track = MatineePalette.SurfaceContainerHighest
    val bars = stats.buckets
    val top = stats.scaleTop.takeIf { it > 0 } ?: 1.0
    Canvas(modifier) {
        if (bars.isEmpty()) return@Canvas
        val gap = 4.dp.toPx()
        val baseline = 3.dp.toPx()
        val width = ((size.width - gap * (bars.size - 1)) / bars.size).coerceAtLeast(1f)
        val radius = CornerRadius(width / 2, width / 2)
        drawRoundRect(track, Offset(0f, size.height - baseline), Size(size.width, baseline), CornerRadius(baseline / 2, baseline / 2))
        bars.forEachIndexed { i, bucket ->
            val fraction = (bucket.watchSeconds / top).toFloat().coerceIn(0f, 1f)
            if (fraction <= 0f) return@forEachIndexed
            val height = (fraction * size.height).coerceAtLeast(width)
            val x = i * (width + gap)
            drawRoundRect(primary, Offset(x, size.height - height), Size(width, height), radius)
        }
    }
}

/** A count or a genre; [accent] is the streak's sunny one, [subtle] tones down genres. */
@Composable
private fun ProfileStatChip(text: String, icon: ImageVector? = null, subtle: Boolean = false, accent: Boolean = false) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(8.dp)
    val content = when {
        accent -> Brand.Sun
        subtle -> scheme.onSurfaceVariant
        else -> scheme.onSurface
    }
    Row(
        Modifier.clip(shape)
            .background(
                when {
                    accent -> Brand.Sun.copy(alpha = .14f)
                    subtle -> MatineePalette.SurfaceContainerHigh
                    else -> MatineePalette.SurfaceContainerHighest
                },
            )
            .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = content, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
        }
        Text(text, style = MaterialTheme.typography.labelLarge, color = content, maxLines = 1)
    }
}

/** An episode's still, or the title's backdrop, with what and when. */
@Composable
private fun ProfileRecentCard(entry: WatchedEntry, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val item = entry.item
    TvWideCard(
        title = item.title?.name ?: item.label?.title.orEmpty(),
        subtitle = listOfNotNull(episodeCode(item), profileWatchedWhen(entry.watchedAt)).joinToString(" · ").ifEmpty { null },
        artwork = item.episode?.still ?: item.title?.images?.backdrop,
        progress = null,
        onClick = onClick,
        modifier = modifier,
    )
}

private fun profileHours(seconds: Double): String = formatMinutes((seconds / 60).toInt())

/** A date pattern for [skeleton] ("MMMd") in the app's language: "Dec 3", "3. Dez.". */
private fun profileDatePattern(skeleton: String): DateTimeFormatter =
    DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(AppLocale, skeleton), AppLocale)

/** "Today", "Yesterday", or the day, in this TV's time zone. */
private fun profileWatchedWhen(watchedAt: String?): String? = watchedAt?.let { at ->
    runCatching {
        val day = OffsetDateTime.parse(at).atZoneSameInstant(ZoneId.systemDefault()).toLocalDate()
        val today = LocalDate.now()
        when (day) {
            today -> AppText.get(R.string.tv_profile_today)
            today.minusDays(1) -> RelativeDateTimeFormatter.getInstance(AppLocale)
                .format(RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.AbsoluteUnit.DAY)
                .replaceFirstChar { it.titlecase(AppLocale) }
            else -> day.format(profileDatePattern(if (day.year == today.year) "MMMd" else "yMMMd"))
        }
    }.getOrNull()
}
