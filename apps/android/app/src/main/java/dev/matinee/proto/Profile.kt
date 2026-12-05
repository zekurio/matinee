package dev.matinee.proto

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.derivedStateOf
import androidx.compose.animation.animateColorAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.SwitchAccount
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.matinee.core.Account
import dev.matinee.core.Api
import dev.matinee.core.AppLocale
import dev.matinee.core.AppText
import dev.matinee.core.ProfileUser
import dev.matinee.core.R as CoreR
import dev.matinee.core.TitleStat
import dev.matinee.core.TitleSummary
import dev.matinee.core.WatchStats
import dev.matinee.core.WatchedEntry
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.episodeCode
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.launch

/*
 * Your profile: who you are on this server, what you've been watching, and
 * what you've kept. Everything comes from /profiles/{username} and its
 * stats; the server works out the numbers and the chart's scale, and this
 * screen only draws them.
 */

private fun hours(seconds: Double): String = formatMinutes((seconds / 60).toInt())

/** A date pattern for [skeleton] ("MMMd") in the app's language: "Dec 3", "3. Dez.". */
private fun datePattern(skeleton: String): DateTimeFormatter =
    DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(AppLocale, skeleton), AppLocale)

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun ProfileScreen(onBack: () -> Unit, onOpenSettings: () -> Unit, onOpenTitle: (String) -> Unit) {
    LaunchedEffect(Unit) { Account.ensure() }
    val scope = rememberCoroutineScope()
    val snackbar = LocalAppSnackbar.current
    var switching by remember { mutableStateOf(false) }
    if (switching) ProfileSwitchSheet(onDismiss = { switching = false })
    val username = Account.me?.username
    val zone = remember { java.util.TimeZone.getDefault().id }
    val profile by cached(username?.let { "profile:$it" } ?: "profile:none") {
        username?.let { Api.profile(it) }
    }
    val stats by cached(username?.let { "profile:$it:stats" } ?: "profile:none:stats") {
        username?.let { Api.profileStats(it, zone) }
    }
    val found = profile?.getOrNull()
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    // Past the avatar, the top row gets a surface and your name, like a collapsed app bar.
    val collapsed by remember(list) { derivedStateOf { list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > 120 } }
    val barColor by animateColorAsState(
        if (collapsed) MaterialTheme.colorScheme.surfaceContainer else MaterialTheme.colorScheme.surface.copy(alpha = 0f),
        MaterialTheme.motionScheme.defaultEffectsSpec(),
        label = "bar",
    )

    Box(Modifier.fillMaxSize()) {
        when {
            username == null || profile == null -> CenteredLoading()
            found == null -> Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center) {
                Text(peopleMessage(profile?.exceptionOrNull(), androidx.compose.ui.res.stringResource(R.string.profile_load_failed)), color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            else -> LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = 40.dp)) {
                item(key = "head") { ProfileHead(found.user) }
                stats?.getOrNull()?.let { s ->
                    item(key = "stats") { WatchStatsSection(s) }
                }
                val recent = found.recent.orEmpty()
                if (recent.isNotEmpty()) {
                    item(key = "recent-h") { SectionHeader(androidx.compose.ui.res.stringResource(R.string.profile_recently_watched)) }
                    item(key = "recent") {
                        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(recent, key = { it.item.id }) { entry ->
                                RecentCard(entry, onClick = { entry.item.title?.id?.let(onOpenTitle) })
                            }
                        }
                    }
                }
                val favorites = found.favorites.orEmpty().mapNotNull { it.title ?: it.item?.title }.distinctBy { it.id }
                if (favorites.isNotEmpty()) {
                    item(key = "fav-h") { SectionHeader(androidx.compose.ui.res.stringResource(R.string.profile_favorites)) }
                    item(key = "fav") {
                        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            items(favorites, key = { it.id }) { title -> PosterTile(title, onClick = { onOpenTitle(title.id) }) }
                        }
                    }
                }
                stats?.getOrNull()?.takeIf { it.titles.isNotEmpty() }?.let { s ->
                    item(key = "top-h") { SectionHeader(androidx.compose.ui.res.stringResource(R.string.profile_most_watched)) }
                    items(s.titles.take(5), key = { "top:" + it.title.id }) { stat ->
                        TopTitleRow(stat, onClick = { onOpenTitle(stat.title.id) })
                    }
                }
            }
        }

        Row(
            Modifier.fillMaxWidth().background(barColor).statusBarsPadding().height(64.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = androidx.compose.ui.res.stringResource(CoreR.string.common_back)) }
            androidx.compose.animation.AnimatedVisibility(
                visible = collapsed,
                modifier = Modifier.weight(1f).padding(start = 4.dp),
                enter = androidx.compose.animation.fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()),
                exit = androidx.compose.animation.fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()),
            ) {
                Text(
                    found?.user?.let { it.displayName ?: it.username }.orEmpty(),
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                )
            }
            if (!collapsed) Spacer(Modifier.weight(1f))
            val shown = Account.activeProfile
            if (shown != null && shown.hasPin && shown.unlocked) {
                IconButton(onClick = {
                    scope.launch {
                        attempt { Api.lockProfile(shown.id) }
                            .onSuccess {
                                // The profile asks for its PIN again before anything else shows.
                                Account.forget()
                                Account.pinRequired = true
                            }
                            .onFailure { snackbar.show(peopleMessage(it, AppText.get(CoreR.string.profiles_lock_failed))) }
                    }
                }) { Icon(Icons.Outlined.Lock, contentDescription = androidx.compose.ui.res.stringResource(CoreR.string.profiles_lock_profile)) }
            }
            if (PhoneProfiles.canSwitch) {
                IconButton(onClick = { switching = true }) {
                    Icon(Icons.Outlined.SwitchAccount, contentDescription = androidx.compose.ui.res.stringResource(CoreR.string.profiles_switch))
                }
            }
            IconButton(onClick = onOpenSettings) { Icon(Icons.Outlined.Settings, contentDescription = androidx.compose.ui.res.stringResource(R.string.profile_settings)) }
        }
    }
}

@Composable
private fun ProfileHead(user: ProfileUser) {
    val joined = user.createdAt?.let {
        runCatching { OffsetDateTime.parse(it).toLocalDate().format(datePattern("MMMMyyyy")) }.getOrNull()
    }
    Column(
        Modifier.fillMaxWidth().statusBarsPadding().padding(top = 56.dp, bottom = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Avatar(initial = (user.displayName ?: user.username).take(1).uppercase(), size = 104.dp, imageUrl = user.avatarUrl)
        Spacer(Modifier.height(16.dp))
        Text(user.displayName ?: user.username, style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(4.dp))
        Text(
            listOfNotNull("@${user.username}", joined?.let { androidx.compose.ui.res.stringResource(R.string.profile_joined, it) }).joinToString(" · "),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The month at a glance, on the page itself: time watched, a bar per day on the server's scale, and the counts. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WatchStatsSection(stats: WatchStats) {
    val scheme = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 8.dp)) {
        Text(androidx.compose.ui.res.stringResource(R.string.profile_last_30_days), style = MaterialTheme.typography.labelLarge, color = scheme.onSurfaceVariant)
        Spacer(Modifier.height(4.dp))
        Text(hours(stats.totals.watchSeconds), style = MaterialTheme.typography.displaySmall)
        Spacer(Modifier.height(16.dp))
        val bars = stats.buckets
        val primary = scheme.primary
        val track = scheme.surfaceContainerHighest
        val top = stats.scaleTop.takeIf { it > 0.0 } ?: 1.0
        Canvas(Modifier.fillMaxWidth().height(72.dp)) {
            if (bars.isEmpty()) return@Canvas
            val gap = 3.dp.toPx()
            val w = (size.width - gap * (bars.size - 1)) / bars.size
            bars.forEachIndexed { i, b ->
                val x = i * (w + gap)
                val h = (b.watchSeconds / top).toFloat().coerceIn(0f, 1f) * size.height
                val radius = CornerRadius(w / 2, w / 2)
                drawRoundRect(track, Offset(x, size.height - 4.dp.toPx()), Size(w, 4.dp.toPx()), radius)
                if (h > 0f) drawRoundRect(primary, Offset(x, size.height - h.coerceAtLeast(w)), Size(w, h.coerceAtLeast(w)), radius)
            }
        }
        // Which end is today.
        Row(Modifier.fillMaxWidth().padding(top = 6.dp)) {
            Text(androidx.compose.ui.res.stringResource(R.string.profile_30_days_ago), style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant, modifier = Modifier.weight(1f))
            Text(androidx.compose.ui.res.stringResource(R.string.profile_today), style = MaterialTheme.typography.labelSmall, color = scheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(14.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            StatChip(androidx.compose.ui.res.pluralStringResource(R.plurals.profile_movies, stats.totals.movies, stats.totals.movies))
            StatChip(androidx.compose.ui.res.pluralStringResource(R.plurals.profile_episodes, stats.totals.episodes, stats.totals.episodes))
            if (stats.currentStreak > 1) StatChip(androidx.compose.ui.res.pluralStringResource(R.plurals.profile_streak, stats.currentStreak, stats.currentStreak))
            stats.genres.take(2).forEach { StatChip(it.name, outlined = true) }
        }
    }
}

@Composable
private fun StatChip(text: String, outlined: Boolean = false) {
    // Counts are filled; genres are outlined, so the numbers read first.
    val scheme = MaterialTheme.colorScheme
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (outlined) Color.Transparent else scheme.secondaryContainer,
        border = if (outlined) androidx.compose.foundation.BorderStroke(1.dp, scheme.outlineVariant) else null,
    ) {
        Text(
            text,
            style = MaterialTheme.typography.labelLarge,
            color = if (outlined) scheme.onSurfaceVariant else scheme.onSecondaryContainer,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
        )
    }
}

@Composable
private fun RecentCard(entry: WatchedEntry, onClick: () -> Unit) {
    val item = entry.item
    val when_ = entry.watchedAt?.let {
        runCatching {
            val day = OffsetDateTime.parse(it).atZoneSameInstant(java.time.ZoneId.systemDefault()).toLocalDate()
            val today = LocalDate.now()
            when (day) {
                today -> AppText.get(R.string.profile_today)
                today.minusDays(1) -> AppText.get(R.string.profile_yesterday)
                else -> day.format(datePattern(if (day.year == today.year) "MMMd" else "yMMMd"))
            }
        }.getOrNull()
    }
    val code = episodeCode(item)
    Column(Modifier.width(220.dp).clickable(onClick = onClick)) {
        ArtImage(item.episode?.still ?: item.title?.images?.backdrop, Modifier.size(220.dp, 124.dp).clip(RoundedCornerShape(16.dp)))
        Spacer(Modifier.height(8.dp))
        Text(item.title?.name ?: item.label?.title.orEmpty(), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            listOfNotNull(code, when_).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

@Composable
private fun PosterTile(title: TitleSummary, onClick: () -> Unit) {
    Column(Modifier.width(112.dp).clickable(onClick = onClick)) {
        ArtImage(title.images.poster, Modifier.size(112.dp, 168.dp).clip(RoundedCornerShape(12.dp)))
        Spacer(Modifier.height(6.dp))
        PosterCaption(title.name)
    }
}

@Composable
private fun TopTitleRow(stat: TitleStat, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtImage(stat.title.images.poster, Modifier.size(44.dp, 66.dp).clip(RoundedCornerShape(8.dp)), size = "thumb")
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(stat.title.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                listOf(hours(stat.watchSeconds), androidx.compose.ui.res.pluralStringResource(R.plurals.profile_plays, stat.plays, stat.plays)).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
