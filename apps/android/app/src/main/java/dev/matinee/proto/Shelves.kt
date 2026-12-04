package dev.matinee.proto

import androidx.compose.foundation.clickable
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import dev.matinee.core.AppText
import dev.matinee.core.Artwork
import dev.matinee.core.LibraryInfo
import dev.matinee.core.LibraryShelf
import dev.matinee.core.R as CoreR
import dev.matinee.core.ShelfEntry
import dev.matinee.core.episodeCode
import dev.matinee.core.seasonName

/**
 * Home's row for one library: "New in Anime", its newest titles as posters.
 * The heading, chevron and all, opens the whole library.
 */
fun LazyListScope.libraryShelf(shelf: LibraryShelf, onOpenTitle: (String) -> Unit, onOpenLibrary: (LibraryInfo) -> Unit) {
    item(key = "shelf-${shelf.library.id}-header") {
        Spacer(Modifier.height(8.dp))
        SectionHeader(
            stringResource(R.string.home_new_in, shelf.library.name),
            modifier = Modifier.clickable(onClickLabel = stringResource(R.string.home_show_library)) { onOpenLibrary(shelf.library) },
            onMore = { onOpenLibrary(shelf.library) },
        )
    }
    item(key = "shelf-${shelf.library.id}-row") {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(shelf.entries, key = { it.title.id }) { entry ->
                ShelfPoster(entry, onClick = { onOpenTitle(entry.title.id) })
            }
        }
    }
}

/**
 * What a shelf's poster shows: which poster, and the line under the name,
 * longest first; the caption shows the first that fits rather than cut one.
 */
private class ShelfCard(val poster: Artwork?, val meta: List<String>)

/**
 * A movie shows its year. A show that got episodes after the rest says
 * which under its name: the episode when it's one ("S2 E10: Klassenfahrt",
 * or just "S2 E10" where the name won't fit), else how many and in which
 * season ("6 new episodes · Season 1", or "6 new episodes"), with that
 * season's poster when they all came in one. Any other show gives its count.
 */
private fun shelfCard(entry: ShelfEntry): ShelfCard {
    val title = entry.title
    if (!title.isShow) return ShelfCard(title.images.poster, listOfNotNull(title.year?.toString()))
    val added = entry.added ?: return ShelfCard(title.images.poster, listOf(episodeCount(entry.count)))
    val poster = added.season?.poster ?: title.images.poster
    if (added.count == 1) {
        val name = added.item.episode?.name ?: added.item.label?.title
        val code = episodeCode(added.item)
        val whole = if (code != null && name != null) AppText.get(R.string.home_episode_line, code, name) else null
        return ShelfCard(poster, listOfNotNull(whole, code ?: name))
    }
    val fresh = AppText.plural(R.plurals.home_new_episodes, added.count, added.count)
    val season = added.season?.let { seasonName(it.name, it.number) }
    return ShelfCard(poster, listOfNotNull(season?.let { "$fresh · $it" }, fresh))
}

private fun episodeCount(count: Int): String = AppText.plural(CoreR.plurals.title_episode_count, count, count)

/** A poster in a shelf, 2:3 like the Media grid's. */
@Composable
private fun ShelfPoster(entry: ShelfEntry, onClick: () -> Unit) {
    val card = shelfCard(entry)
    val press = remember { MutableInteractionSource() }
    Column(Modifier.width(132.dp).clickable(interactionSource = press, indication = null, onClick = onClick)) {
        Box(Modifier.size(132.dp, 198.dp).clip(RoundedCornerShape(12.dp)).indication(press, ripple())) {
            ArtImage(card.poster, Modifier.fillMaxSize())
        }
        Spacer(Modifier.height(6.dp))
        PosterCaption(entry.title.name, hasMeta = true, metaChoices = card.meta)
    }
}
