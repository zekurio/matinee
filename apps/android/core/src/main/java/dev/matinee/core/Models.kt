package dev.matinee.core

import androidx.compose.ui.graphics.Color
import kotlinx.serialization.Serializable

// ---- Domain models shared by phone and TV clients ----

@Serializable
data class Placeholder(val blurhash: String? = null, val aspectRatio: Float? = null)

@Serializable
data class Artwork(val id: String, val placeholder: Placeholder? = null) {
    /** The image's average colour, from the first part of its blurhash, for a backdrop while it loads. */
    val average: Color? get() = placeholder?.blurhash?.let(::blurhashAverage)
}

@Serializable
data class Images(val poster: Artwork? = null, val backdrop: Artwork? = null, val logo: Artwork? = null)

@Serializable
data class TitleSummary(
    val id: String,
    val kind: String,
    val name: String,
    val year: Int? = null,
    val overview: String? = null,
    val images: Images = Images(),
    val genres: List<String> = emptyList(),
    val rating: Double? = null,
    val contentRating: String? = null,
    val runtimeMinutes: Int? = null,
    val favorite: Boolean = false,
    val watched: Boolean = false,
) {
    val isShow: Boolean get() = kind == TitleKinds.SHOW
}

@Serializable
data class Progress(val positionSeconds: Double = 0.0, val completed: Boolean = false)

@Serializable
data class EpisodeInfo(
    val name: String? = null,
    val overview: String? = null,
    /** YYYY-MM-DD. */
    val airDate: String? = null,
    val runtimeMinutes: Int? = null,
    /** Out of 10: the episode's own, never its show's. */
    val rating: Double? = null,
    val still: Artwork? = null,
)

/** How the server names a file. Clients show these and never work them out from paths. */
@Serializable
data class ItemLabel(
    val showName: String? = null,
    val title: String? = null,
    val code: String? = null,
    val shortCode: String? = null,
)

@Serializable
data class VideoStream(
    val resolution: String? = null,
    val dynamicRange: String? = null,
    val dynamicRanges: List<String> = emptyList(),
    val format: String? = null,
    val hdr: String? = null,
    val hdr10Plus: Boolean = false,
    val dolbyVision: DolbyVision? = null,
)

/** What a Dolby Vision file's base layer is without it: 1 or 6 HDR10, 4 HLG, 2 SDR, 0 none. */
@Serializable
data class DolbyVision(val profile: Int? = null, val blCompatibilityId: Int? = null)

@Serializable
data class AudioStream(
    val language: String? = null,
    val layout: String? = null,
    val format: String? = null,
    val default: Boolean = false,
)

@Serializable
data class SubtitleStream(
    val language: String? = null,
    val forced: Boolean = false,
    val default: Boolean = false,
    val hearingImpaired: Boolean = false,
)

@Serializable
data class Probe(
    val video: VideoStream? = null,
    val audio: List<AudioStream> = emptyList(),
    val subtitles: List<SubtitleStream> = emptyList(),
)

@Serializable
data class MediaItem(
    val id: String,
    /** Nullable in the contract (`titles.ts`) for unlinked files. */
    val title: TitleSummary? = null,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episode: EpisodeInfo? = null,
    val durationSeconds: Double? = null,
    val progress: Progress? = null,
    val label: ItemLabel? = null,
    val probe: Probe? = null,
    /** "main" for the feature or episode itself; extras have their own. */
    val role: String? = null,
    /** Which cut, like "Director's Cut". */
    val edition: String? = null,
    val sizeBytes: Long? = null,
    val container: String? = null,
    /** For a film split into files, like CD1 and CD2. */
    val partNumber: Int? = null,
    /** An episode the viewer marked; a movie is a favorite through its title. */
    val favorite: Boolean = false,
) {
    /** How far in, 0 to 1, or null when it hasn't been started or is finished. */
    val fraction: Float?
        get() {
            val p = progress ?: return null
            val d = durationSeconds ?: return null
            if (p.completed || d <= 0 || p.positionSeconds <= 0) return null
            return (p.positionSeconds / d).toFloat().coerceIn(0f, 1f)
        }

    val minutesLeft: Int?
        get() {
            val d = durationSeconds ?: return null
            val p = progress?.takeIf { !it.completed }?.positionSeconds ?: return null
            return ((d - p) / 60).toInt().coerceAtLeast(1)
        }

    val watched: Boolean get() = progress?.completed == true
}

@Serializable
data class NextUpEntry(val item: MediaItem)

@Serializable
data class FeaturedTitle(val title: TitleSummary, val item: MediaItem? = null)

@Serializable
data class BrowsedTitles(val items: List<TitleSummary> = emptyList(), val total: Int = 0)

@Serializable
data class Extent(val unit: String, val count: Int)

@Serializable
data class Season(
    /** Nullable in the contract (`titles.ts`) for unnumbered episodes. */
    val number: Int? = null,
    val name: String? = null,
    val itemCount: Int = 0,
    val watchedCount: Int = 0,
    val poster: Artwork? = null,
)

/** A cast or crew credit. [tmdbId] goes with the name to [Api.person], since names alone can be shared. */
@Serializable
data class Credit(
    val kind: String,
    val name: String,
    val role: String? = null,
    val photo: Artwork? = null,
    val tmdbId: String? = null,
)

@Serializable
data class TitleDetail(
    val id: String,
    val kind: String,
    val name: String,
    val year: Int? = null,
    val overview: String? = null,
    val tagline: String? = null,
    val images: Images = Images(),
    val genres: List<String> = emptyList(),
    val rating: Double? = null,
    val contentRating: String? = null,
    val runtimeMinutes: Int? = null,
    val favorite: Boolean = false,
    val watched: Boolean = false,
    val extent: Extent? = null,
    val seasons: List<Season> = emptyList(),
    val specials: Season? = null,
    val credits: List<Credit> = emptyList(),
    /** What Resume or Play starts: the next episode, or the movie's file. */
    val next: MediaItem? = null,
) {
    val isShow: Boolean get() = kind == TitleKinds.SHOW
}

@Serializable
data class CollectionSummary(
    val id: String,
    val name: String,
    val itemCount: Int = 0,
    val poster: Artwork? = null,
    val previewPosters: List<Artwork> = emptyList(),
)

@Serializable
data class CollectionItem(val title: TitleSummary)

/** One place in the series: a title in the library, or a part TMDB knows that isn't here. */
@Serializable
data class CollectionEntry(val item: CollectionItem? = null, val missing: ExploreSummary? = null)

@Serializable
data class CollectionDetail(
    val id: String,
    val name: String,
    val overview: String? = null,
    val itemCount: Int = 0,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val previewPosters: List<Artwork> = emptyList(),
    val items: List<CollectionItem> = emptyList(),
    val entries: List<CollectionEntry> = emptyList(),
) {
    /** The series in order, missing parts included; just the titles here when there's no series. */
    val shown: List<CollectionEntry> get() = entries.ifEmpty { items.map { CollectionEntry(item = it) } }

    val missing: List<ExploreSummary> get() = entries.mapNotNull { it.missing }

    /** The art behind the header: the collection's backdrop, or its first title's. */
    val hero: Artwork? get() = backdrop ?: items.firstNotNullOfOrNull { it.title.images.backdrop }

    /** The colour behind the header when there's no backdrop at all. */
    val tint: Color?
        get() = poster?.average
            ?: previewPosters.firstNotNullOfOrNull { it.average }
            ?: items.firstNotNullOfOrNull { it.title.images.poster?.average }
}

@Serializable
internal data class LibrarySearch(val titles: List<TitleSummary> = emptyList())

// ---- Account & Viewing Profiles ----

@Serializable
data class Me(
    val id: String? = null,
    val username: String,
    val displayName: String? = null,
    /** The active profile's picture. */
    val avatarUrl: String? = null,
    val role: String? = null,
    /** Effective permissions held by this session and active profile. */
    val permissions: List<String> = emptyList(),
    val playback: PlaybackPrefs = PlaybackPrefs(),
    val library: LibraryPrefs = LibraryPrefs(),
    val activeProfile: ViewerProfile? = null,
    val sessionScope: String? = null,
    val pinnedProfileId: String? = null,
) {
    /** Who's watching: the active profile's name, else the account's. */
    val shownName: String get() = activeProfile?.name?.takeIf { it.isNotBlank() } ?: displayName ?: username

    val initial: String get() = shownName.take(1).uppercase()

    /** Mirrors web `can(user, permission)`. */
    fun can(permission: String): Boolean =
        ContractPermissions.ALL in permissions || permission in permissions
}

/** How a session may act (`SESSION_SCOPES`): everything, or only watch as its profile. */
object SessionScope {
    const val FULL = ContractSessionScopes.FULL
    const val DEVICE = ContractSessionScopes.DEVICE
}

@Serializable
data class ProfileLimits(
    val downloads: Boolean? = null,
    val transcode: Boolean? = null,
    val requests: String? = null,
    val parties: Boolean? = null,
)

@Serializable
data class ViewerProfile(
    val id: String,
    val name: String,
    val isPrimary: Boolean = false,
    val avatarUrl: String? = null,
    val hasPin: Boolean = false,
    val unlocked: Boolean = true,
    val limits: ProfileLimits? = null,
) {
    val initial: String get() = name.take(1).uppercase()
}

@Serializable
data class ProfileList(
    val profiles: List<ViewerProfile> = emptyList(),
    val activeProfileId: String? = null,
    val pinnedProfileId: String? = null,
    val maxProfiles: Int = 0,
    val canManage: Boolean = false,
)

@Serializable
data class LibraryPrefs(val showSpecials: Boolean = false)

@Serializable
data class SessionInfo(val user: Me? = null)

@Serializable
data class PlaybackPrefs(
    val audioLanguage: String? = null,
    val subtitleMode: String = SubtitleSelectionModes.DEFAULT,
    val subtitleLanguage: String? = null,
    val rememberSubtitles: Boolean = true,
    val rememberAudio: Boolean = true,
    val skipBackSeconds: Int = 10,
    val skipForwardSeconds: Int = 10,
)

@Serializable
data class PlaybackOptions(
    val qualities: List<QualityPreset> = emptyList(),
    val speeds: List<Double> = listOf(0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0),
    val maxBitrate: Long? = null,
    val watchedPercent: Int = 92,
    val downloads: Boolean = false,
    val downloadVideoPresets: List<VideoPreset> = emptyList(),
    val skipSteps: List<Int> = listOf(5, 10, 15, 20, 30, 45, 60),
    val audioLanguages: List<String> = emptyList(),
    val subtitleLanguages: List<String> = emptyList(),
)

@Serializable
data class VideoPreset(val height: Int, val bitrate: Long) {
    val id: String get() = "${height}p-$bitrate"

    /** "4K · 20 Mbps", "720p · 2.5 Mbps", "360p · 800 kbps". */
    val label: String get() = formatQualityLabel(height, bitrate)
}

@Serializable
data class DownloadScopeOption(val kind: String, val preset: VideoPreset? = null)

@Serializable
data class DownloadScopeFile(
    val item: MediaItem,
    val watched: Boolean = false,
    val probed: Boolean = true,
    val originalPlays: Boolean = true,
    val bytes: List<Long?> = emptyList(),
)

@Serializable
data class DownloadScopeSeason(
    val number: Int? = null,
    val hidden: Boolean = false,
    val files: List<DownloadScopeFile> = emptyList(),
)

@Serializable
data class DownloadScope(
    val options: List<DownloadScopeOption> = emptyList(),
    val seasons: List<DownloadScopeSeason> = emptyList(),
)

// ---- Profiles & Watch Stats ----

@Serializable
data class ProfileUser(
    val username: String,
    val displayName: String? = null,
    val role: String? = null,
    val avatarUrl: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class WatchedEntry(val item: MediaItem, val watchedAt: String? = null, val completed: Boolean = false)

@Serializable
data class FavoriteEntry(val kind: String, val title: TitleSummary? = null, val item: MediaItem? = null)

@Serializable
data class ProfileAnswer(
    val user: ProfileUser,
    val favorites: List<FavoriteEntry>? = null,
    val recent: List<WatchedEntry>? = null,
)

@Serializable
data class WatchTotals(
    val watchSeconds: Double = 0.0,
    val plays: Int = 0,
    val movies: Int = 0,
    val episodes: Int = 0,
    val shows: Int = 0,
)

@Serializable
data class StatsBucket(val start: String, val watchSeconds: Double = 0.0)

@Serializable
data class GenreStat(val name: String, val watchSeconds: Double = 0.0)

@Serializable
data class TitleStat(val title: TitleSummary, val watchSeconds: Double = 0.0, val plays: Int = 0)

@Serializable
data class WatchStats(
    val totals: WatchTotals = WatchTotals(),
    val buckets: List<StatsBucket> = emptyList(),
    val scaleTop: Double = 1.0,
    val genres: List<GenreStat> = emptyList(),
    val titles: List<TitleStat> = emptyList(),
    val currentStreak: Int = 0,
)

// ---- People ----

@Serializable
data class PersonProfile(
    val tmdbId: String,
    val knownFor: String? = null,
    val birthday: String? = null,
    val deathday: String? = null,
    val biography: String? = null,
)

@Serializable
data class PersonCredit(val title: TitleSummary, val kind: String, val role: String? = null)

@Serializable
data class PersonCatalogCredit(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val role: String? = null,
)

@Serializable
data class Person(
    val name: String,
    val photo: Artwork? = null,
    val kind: String,
    val titleCount: Int = 0,
    val id: String? = null,
    val photoUploaded: Boolean = false,
    val credits: List<PersonCredit> = emptyList(),
    val profile: PersonProfile? = null,
    val catalog: List<PersonCatalogCredit> = emptyList(),
    val stale: Boolean = false,
)

// ---- Libraries & Shelves ----

@Serializable
data class LibraryInfo(
    val id: String,
    val name: String,
    val kind: String,
    val titleCount: Int = 0,
    val scanning: Boolean = false,
)

@Serializable
data class ShelfAdditions(val count: Int, val item: MediaItem, val season: Season? = null)

@Serializable
data class ShelfEntry(
    val title: TitleSummary,
    val item: MediaItem,
    val count: Int = 1,
    val addedAt: String? = null,
    val added: ShelfAdditions? = null,
)

data class LibraryShelf(val library: LibraryInfo, val entries: List<ShelfEntry>)

// ---- Explore / Requests / Catalog ----

@Serializable
data class ExploreRails(
    val enabled: Boolean = false,
    val requests: String? = null,
    val rails: List<ExploreRail> = emptyList(),
)

@Serializable
data class ExploreRail(
    val id: String,
    val seed: ExploreSeed? = null,
)

@Serializable
data class ExploreSeed(val ref: ExploreRef, val name: String)

@Serializable
data class ExploreRef(val kind: String, val provider: String, val providerId: String)

@Serializable
data class ExploreRow(
    val items: List<ExploreTitle> = emptyList(),
    val stale: Boolean = false,
    val detail: String? = null,
)

@Serializable
data class ExploreTitle(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val title: TitleSummary? = null,
    val score: Double? = null,
    val releaseDate: String? = null,
)

@Serializable
data class ExploreAvailability(
    val state: String = "none",
    val action: String? = null,
    val progress: Double? = null,
    val etaSeconds: Long? = null,
    val releaseDate: String? = null,
    val stillLooking: Boolean = false,
    val reason: ExploreReason? = null,
    val askedBySelf: Boolean = false,
    val requestId: String? = null,
    val limit: ExploreLimit? = null,
    val libraryTitleId: String? = null,
    val disabledReason: String? = null,
    val episodesAired: Int = 0,
) {
    val askable: Boolean get() = action == "ask" || action == "add"
}

@Serializable
data class ExploreReason(val kind: String = "declined", val note: String? = null)

@Serializable
data class ExploreLimit(val left: Int = 0, val resetsAt: String? = null)

@Serializable
data class ExploreRequestPage(val items: List<ExploreRequest> = emptyList())

@Serializable
data class ExploreRequest(
    val id: String,
    val title: ExploreSummary,
    val backdrop: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val scope: ExploreScope? = null,
    val season: ExploreSeason? = null,
    val state: String = RequestStates.WAITING,
    val createdAt: String? = null,
    val arrivedAt: String? = null,
)

@Serializable
data class ExploreScope(val seasons: List<Int> = emptyList())

@Serializable
data class ExploreSeason(
    val number: Int = 0,
    val episodesHere: Int = 0,
    val episodesAired: Int = 0,
    val progress: Double? = null,
    val etaSeconds: Long? = null,
    val releaseDate: String? = null,
    val stillLooking: Boolean = false,
    val reason: ExploreReason? = null,
)

@Serializable
data class ExploreSummary(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
)

/** A catalog title picked from a row, with what the row already knew, so its sheet opens with it. */
data class CatalogPick(val ref: ExploreRef, val name: String, val year: Int?, val poster: Artwork?)

@Serializable
data class ExplorePage(val items: List<ExploreSummary> = emptyList(), val nextPage: Int? = null)

@Serializable
data class ExploreDetail(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val overview: String? = null,
    val runtimeMinutes: Int? = null,
    val rating: Double? = null,
    val contentRating: String? = null,
    val credits: List<Credit> = emptyList(),
    val seasons: List<ExploreDetailSeason> = emptyList(),
)

@Serializable
data class ExploreDetailSeason(
    val number: Int,
    val episodeCount: Int? = null,
    val airDate: String? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val selected: Boolean = false,
)

@Serializable
data class ExploreAsked(val id: String)

// ---- Typed Request Bodies (replacing untyped buildJsonObject) ----

@Serializable
data class OfflinePlaybackPlay(
    val sessionId: String,
    val itemId: String,
    val startedAt: String,
    val endedAt: String,
    val playedSeconds: Double,
    val positionSeconds: Double,
    val durationSeconds: Double? = null,
)

@Serializable
data class OfflinePlaybackRequest(val plays: List<OfflinePlaybackPlay>)

@Serializable
internal data class BrowseFiltersRequest(val watched: String? = null)

@Serializable
internal data class BrowseTitlesRequest(
    val libraryId: String? = null,
    val kind: String? = null,
    val sort: String = TitleSorts.RECENT,
    val order: String = "desc",
    val limit: Int = 60,
    val offset: Int = 0,
    val filters: BrowseFiltersRequest? = null,
)

@Serializable
internal data class TitleItemsRequest(val season: Int? = null)

@Serializable
internal data class WatchedRequest(val watched: Boolean)

@Serializable
internal data class FavoriteRequest(val favorite: Boolean)

@Serializable
internal data class ShowSpecialsRequest(val showSpecials: Boolean)

@Serializable
internal data class ProfileUnlockRequest(val pin: String)

@Serializable
internal data class ProfileLockRequest(val id: String? = null)

@Serializable
internal data class SessionClientRequest(val name: String)

@Serializable
internal data class CatalogDetailsRequest(val ref: ExploreRef)

@Serializable
internal data class CreateRequestBody(val ref: ExploreRef, val scope: ExploreScope? = null)

@Serializable
internal data class MyRequestsBody(val limit: Int = 20)

@Serializable
internal data class DiscoverRowRequest(val id: String, val seed: ExploreSeed? = null)

@Serializable
internal data class PlaybackProgressRequest(
    val positionSeconds: Double,
    val durationSeconds: Double? = null,
    val sessionId: String,
    val playedSeconds: Double,
    val paused: Boolean,
    val closed: Boolean? = null,
)

@Serializable
internal data class PlaybackSeekRequest(
    val itemId: String,
    val sessionId: String,
    val audio: Int,
    val position: Double,
    val audioCodecs: List<String>,
    val maxAudioChannels: Int? = null,
)

@Serializable
internal data class SubtitleTrackPick(val trackId: String? = null)

@Serializable
internal data class PlaybackTrackPickRequest(
    val audio: Int? = null,
    val subtitle: SubtitleTrackPick? = null,
)
