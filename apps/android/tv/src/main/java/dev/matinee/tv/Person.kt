package dev.matinee.tv

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Movie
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import dev.matinee.core.Api
import dev.matinee.core.AppLocale
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Artwork
import dev.matinee.core.CatalogPick
import dev.matinee.core.MatineePalette
import dev.matinee.core.Person
import dev.matinee.core.PersonCredit
import dev.matinee.core.PersonProfile
import dev.matinee.core.TitleSummary
import dev.matinee.core.cached
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.android.awaitFrame
import java.time.LocalDate
import java.time.Period
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** A person: their profile, what of theirs is in your library, and what else they are known for. */
@Composable
fun PersonScreen(
    name: String,
    tmdbId: Int?,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    var reload by remember(name, tmdbId) { mutableIntStateOf(0) }
    val loaded by cached("person:$name:${tmdbId ?: ""}", refresh = reload) { Api.person(name, tmdbId?.toString()) }
    val result = loaded
    when {
        result == null -> TvLoading()
        result.isFailure -> TvErrorState(
            message = peopleMessage(result.exceptionOrNull(), stringResource(R.string.tv_title_person_load_failed)),
            onRetry = { reload++ },
        )
        else -> result.getOrNull()?.let { PersonContent(it, onBack, onOpenTitle, onOpenCatalog) }
    }
}

/** A title of theirs in the library, once, with every way they're credited on it. */
private class PersonLibraryCredit(val title: TitleSummary, val credits: List<PersonCredit>)

@Composable
private fun PersonContent(
    person: Person,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val library = remember(person) {
        person.credits.groupBy { it.title.id }.map { (_, credits) -> PersonLibraryCredit(credits.first().title, credits) }
    }
    val catalog = person.catalog
    val backdrop = remember(person) { person.credits.firstNotNullOfOrNull { it.title.images.backdrop } }

    // Focus starts once on their first title, not on Back, with the page still at
    // its top so the portrait, name, and biography stay in view. Up reaches Back.
    val libraryFirst = remember { FocusRequester() }
    val catalogFirst = remember { FocusRequester() }
    val active = LocalTvPageActive.current
    val memory = LocalTvFocusMemory.current
    var focusedOnce by rememberSaveable(person.name) { mutableStateOf(false) }
    LaunchedEffect(active) {
        if (!active || focusedOnce || (library.isEmpty() && catalog.isEmpty())) return@LaunchedEffect
        val first = if (library.isNotEmpty()) libraryFirst else catalogFirst
        // The shell focuses a new page through its memory; point that at the first
        // title too, so a page focus that lands before ours doesn't settle on Back.
        memory?.last = first
        repeat(10) {
            awaitFrame()
            if (first.requestFocusSafely()) {
                focusedOnce = true
                awaitFrame()
                listState.scrollToItem(0)
                return@LaunchedEffect
            }
        }
    }

    Box(Modifier.fillMaxSize()) {
        // Their best known work in the library sets the mood, quietly.
        DetailBackdrop(backdrop, dimmed = true)
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(top = TvVerticalPadding, bottom = TvVerticalPadding + 24.dp),
        ) {
            item(key = "header") {
                Column(Modifier.fillMaxWidth().detailSnapOnFocus(listState, 0, scope)) {
                    DetailBackButton(onBack, Modifier.padding(start = TvHorizontalPadding - 8.dp))
                    PersonHeader(person, Modifier.padding(start = TvHorizontalPadding, end = TvHorizontalPadding, top = 4.dp))
                }
            }

            if (library.isNotEmpty()) {
                item(key = "library") {
                    Column(Modifier.padding(top = TvSectionSpacing)) {
                        TvSectionHeader(stringResource(R.string.tv_title_person_in_library))
                        LazyRow(
                            modifier = Modifier.tvRowFocusEntry(libraryFirst),
                            contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                        ) {
                            itemsIndexed(library, key = { _, it -> it.title.id }) { i, entry ->
                                val roles = entry.credits.mapNotNull { personCreditWord(it.kind, it.role) }.distinct().joinToString(", ")
                                TvPosterCard(
                                    focusRequester = if (i == 0) libraryFirst else null,
                                    title = entry.title.name,
                                    subtitle = listOfNotNull(roles.ifBlank { null }, entry.title.year?.toString()).joinToString("  ·  ").ifEmpty { null },
                                    artwork = entry.title.images.poster,
                                    onClick = { onOpenTitle(entry.title.id) },
                                    watched = entry.title.watched,
                                )
                            }
                        }
                    }
                }
            }

            if (catalog.isNotEmpty()) {
                item(key = "catalog") {
                    Column(Modifier.padding(top = TvSectionSpacing)) {
                        TvSectionHeader(stringResource(R.string.tv_title_person_also_known_for))
                        LazyRow(
                            modifier = Modifier.tvRowFocusEntry(catalogFirst),
                            contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                        ) {
                            itemsIndexed(catalog, key = { _, it -> it.ref.provider + ":" + it.ref.providerId }) { i, credit ->
                                val inLibrary = credit.availability.libraryTitleId
                                TvPosterCard(
                                    focusRequester = if (i == 0) catalogFirst else null,
                                    title = credit.name,
                                    subtitle = listOfNotNull(credit.role?.takeIf { it.isNotBlank() }, credit.year?.toString()).joinToString("  ·  ").ifEmpty { null },
                                    artwork = credit.poster,
                                    onClick = {
                                        if (inLibrary != null) {
                                            onOpenTitle(inLibrary)
                                        } else {
                                            onOpenCatalog(CatalogPick(credit.ref, credit.name, credit.year, credit.poster))
                                        }
                                    },
                                    badge = exploreAvailabilityBadge(credit.availability),
                                    badgeStrong = credit.availability.state == "here",
                                )
                            }
                        }
                    }
                }
            }

            if (library.isEmpty() && catalog.isEmpty()) {
                item(key = "empty") {
                    Box(Modifier.fillMaxWidth().height(220.dp)) {
                        TvEmptyState(icon = Icons.Outlined.Movie, title = stringResource(R.string.tv_title_person_no_credits))
                    }
                }
            }
        }
    }
}

/** Their portrait, their name, what they're known for and when they lived, and their biography. */
@Composable
private fun PersonHeader(person: Person, modifier: Modifier = Modifier) {
    val profile = person.profile
    val facts = profile?.let { personFacts(it) }.orEmpty()
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        PersonPortrait(person.photo, person.name, 88.dp)
        Spacer(Modifier.width(20.dp))
        Column(Modifier.weight(1f).padding(top = 4.dp)) {
            Text(
                person.name,
                style = MaterialTheme.typography.headlineLarge,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (facts.isNotEmpty()) {
                Text(
                    facts.joinToString("  ·  "),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            profile?.biography?.takeIf { it.isNotBlank() }?.let {
                DetailOverview(
                    it,
                    dialogTitle = stringResource(R.string.tv_title_person_biography),
                    maxLines = 3,
                    modifier = Modifier.padding(top = 8.dp).fillMaxWidth(.86f),
                )
            }
        }
    }
}

@Composable
private fun PersonPortrait(photo: Artwork?, name: String, size: Dp) {
    Box(
        Modifier.size(size).clip(CircleShape).background(MatineePalette.SurfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        if (photo != null) {
            ArtImage(photo, Modifier.fillMaxSize(), size = "medium", contentDescription = name)
        } else {
            Text(personInitials(name), style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

private fun personInitials(name: String): String =
    name.split(' ').filter { it.isNotBlank() }.let { words ->
        (words.firstOrNull()?.take(1).orEmpty() + (if (words.size > 1) words.last().take(1) else "")).uppercase()
    }

/** "Known for Acting", "Born March 3, 1970", "54 years old", "Died …": what TMDB knows, in order. */
private fun personFacts(profile: PersonProfile): List<String> {
    val formatter = DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(AppLocale)
    val born = profile.birthday?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    val died = profile.deathday?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    return buildList {
        profile.knownFor?.let(::departmentWord)?.let { add(AppText.get(R.string.tv_title_person_known_for, it)) }
        born?.let { add(AppText.get(R.string.tv_title_person_born_on, it.format(formatter))) }
        died?.let { add(AppText.get(R.string.tv_title_person_died_on, it.format(formatter))) }
        born?.let {
            val age = Period.between(it, died ?: LocalDate.now()).years
            if (age >= 0) add(AppText.plural(R.plurals.tv_title_person_age, age, age))
        }
    }
}

private fun departmentWord(department: String): String? = when (department) {
    "acting" -> AppText.get(R.string.tv_title_person_acting)
    "directing" -> AppText.get(R.string.tv_title_person_directing)
    "writing" -> AppText.get(R.string.tv_title_person_writing)
    else -> null
}

/** The character for an acting credit, else what they did on it. */
private fun personCreditWord(kind: String, role: String?): String? = when (kind) {
    "actor" -> role?.takeIf { it.isNotBlank() } ?: AppText.get(R.string.tv_title_person_acting)
    "director" -> AppText.get(R.string.tv_title_person_directing)
    "writer" -> AppText.get(R.string.tv_title_person_writing)
    else -> role?.takeIf { it.isNotBlank() }
}
