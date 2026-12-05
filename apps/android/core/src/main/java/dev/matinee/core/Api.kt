package dev.matinee.core

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/** The header that names the viewing profile a request acts as (`PROFILE_HEADER` in paths.ts). */
const val PROFILE_HEADER = "matinee-profile"

/** The server's message when the profile a request acts as waits for its PIN (`PROFILE_LOCKED`). */
const val PROFILE_LOCKED = "Enter this profile's PIN to switch to it."

/** The server the app shows, and the token it signs in with: the active [ServerAccount]. */
object Server {
    val baseUrl: String get() = Accounts.active?.url?.trimEnd('/').orEmpty()
    private val token: String get() = Accounts.active?.token.orEmpty()

    /** The viewing profile every request to the active server acts as; null leaves it to the server. */
    val activeProfileId: String? get() = Accounts.activeProfileId

    /**
     * Signs a request that doesn't sign itself. The active server gets its token and the
     * active profile, so the API, artwork through Coil, and streams and trickplay through
     * Media3 all act as the same profile. Another saved server gets only its own token, for
     * the avatars on the profile picker; anything else goes as it is.
     */
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val request = chain.request()
            if (request.header("Authorization") != null) return@addInterceptor chain.proceed(request)
            val active = Accounts.active
            val signedBy = when {
                active != null && sameOrigin(request.url, active.url) -> active
                else -> Accounts.all.firstOrNull { sameOrigin(request.url, it.url) }
            }
            if (signedBy == null || signedBy.token.isEmpty()) return@addInterceptor chain.proceed(request)
            val builder = request.newBuilder().header("Authorization", "Bearer ${signedBy.token}")
            val profile = signedBy.profileId
            if (signedBy.id == active?.id && profile != null && request.header(PROFILE_HEADER) == null) {
                builder.header(PROFILE_HEADER, profile)
            }
            chain.proceed(builder.build())
        }
        .build()

    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    /** The headers a player sends with a stream, for one that doesn't go through [http]'s interceptor. */
    val authHeaders: Map<String, String>
        get() = buildMap {
            if (token.isNotEmpty()) put("Authorization", "Bearer $token")
            activeProfileId?.let { put(PROFILE_HEADER, it) }
        }

    fun url(path: String): String = if (path.startsWith("http")) path else baseUrl + path

    fun artwork(id: String, size: String = "small"): String = "$baseUrl/api/artwork/$id?size=$size"

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(call(path, null))

    suspend inline fun <reified T> post(path: String, body: JsonObject = JsonObject(emptyMap())): T =
        json.decodeFromString(call(path, body.toString()))

    /** A REST call under /api/v1. Errors carry the server's message, which is written for people. */
    suspend fun call(path: String, body: String?, method: String = "POST"): String =
        send(Request.Builder().url("$baseUrl/api/v1$path"), body, method, watchLock = true)

    /**
     * A REST call to [account]'s server as that account, whether it shows or not, and as
     * no profile in particular: the session's pinned one, else the primary one. The
     * profile calls that work while a profile waits for its PIN go this way.
     */
    suspend fun callFor(account: ServerAccount, path: String, body: String?, method: String = "POST"): String =
        send(
            Request.Builder().url(account.url.trimEnd('/') + "/api/v1" + path).header("Authorization", "Bearer ${account.token}"),
            body,
            method,
            watchLock = false,
        )

    private suspend fun send(builder: Request.Builder, body: String?, method: String, watchLock: Boolean): String =
        withContext(Dispatchers.IO) {
            if (body != null) builder.method(method, body.toRequestBody("application/json".toMediaType()))
            http.newCall(builder.build()).execute().use { response ->
                val text = response.body.string()
                if (!response.isSuccessful) {
                    val error = runCatching { json.decodeFromString<ApiError>(text) }.getOrNull()
                    // The profile's PIN ran out while the app was open: the app asks for it again.
                    if (watchLock && response.code == 403 && error?.message == PROFILE_LOCKED) Account.pinRequired = true
                    val message = error?.text
                    throw ServerError(message?.let(ServerText::translate) ?: "HTTP ${response.code}", readable = message != null)
                }
                text
            }
        }

    /** Whether [url] goes to the server at [base]: the same scheme, host, and port. */
    private fun sameOrigin(url: HttpUrl, base: String): Boolean {
        val server = base.toHttpUrlOrNull() ?: return false
        return url.scheme == server.scheme && url.host == server.host && url.port == server.port
    }
}

/**
 * Signs a request as [account] and the profile it acts as, for one sent outside the
 * active server's own calls, like a download that goes on after a switch.
 */
fun Request.Builder.signedAs(account: ServerAccount): Request.Builder = apply {
    header("Authorization", "Bearer ${account.token}")
    account.profileId?.let { header(PROFILE_HEADER, it) }
}

@Serializable
data class ApiError(val message: String? = null, val data: ApiErrorData? = null) {
    /** The message, plus which fields the server rejected, so a test build says what to fix. */
    val text: String? get() = message?.let { m ->
        val paths = data?.issues?.mapNotNull { it.path?.joinToString(".") }.orEmpty()
        if (paths.isEmpty()) m else "$m (${paths.joinToString()})"
    }
}

@Serializable
data class ApiErrorData(val issues: List<ApiIssue> = emptyList())

@Serializable
data class ApiIssue(val path: List<JsonPrimitive>? = null, val message: String? = null)

/** The server said no. [readable] when its message was written for people. */
class ServerError(message: String, val readable: Boolean) : IOException(message)

/** The server's own words when it sent some, else [fallback]; a socket's error is never shown. */
fun peopleMessage(cause: Throwable?, fallback: String): String =
    (cause as? ServerError)?.takeIf { it.readable }?.message ?: fallback

/** Like runCatching, but a cancelled coroutine stays cancelled instead of reading as a failure. */
suspend fun <T> attempt(block: suspend () -> T): Result<T> = try {
    Result.success(block())
} catch (cancelled: kotlinx.coroutines.CancellationException) {
    throw cancelled
} catch (failed: Exception) {
    Result.failure(failed)
}

// ---- What the screens read. Only the fields they use; the rest are ignored. ----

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
    val isShow: Boolean get() = kind == "show"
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
    val format: String? = null,
    val hdr: String? = null,
    val hdr10Plus: Boolean = false,
    val dolbyVision: DolbyVision? = null,
)

/** What a Dolby Vision file's base layer is without it: 1 or 6 HDR10, 4 HLG, 2 SDR, 0 none. */
@Serializable
data class DolbyVision(val profile: Int? = null, val blCompatibilityId: Int? = null)

@Serializable
data class AudioStream(val language: String? = null, val layout: String? = null, val format: String? = null, val default: Boolean = false)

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
    val title: TitleSummary,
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
    val number: Int,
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
    val isShow: Boolean get() = kind == "show"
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
private data class LibrarySearch(val titles: List<TitleSummary> = emptyList())

// ---- The account ----

@Serializable
data class Me(
    val id: String? = null,
    val username: String,
    val displayName: String? = null,
    /** The active profile's picture. */
    val avatarUrl: String? = null,
    val role: String? = null,
    val playback: PlaybackPrefs = PlaybackPrefs(),
    val library: LibraryPrefs = LibraryPrefs(),
    /** The profile this request acts as; a server from before profiles sends none. */
    val activeProfile: ViewerProfile? = null,
    /** [SessionScope.FULL] or [SessionScope.DEVICE]; a server from before profiles sends none. */
    val sessionScope: String? = null,
    /** The profile the session is pinned to, which it can't switch away from. */
    val pinnedProfileId: String? = null,
) {
    /** Who's watching: the active profile's name, else the account's. */
    val shownName: String get() = activeProfile?.name?.takeIf { it.isNotBlank() } ?: displayName ?: username

    val initial: String get() = shownName.take(1).uppercase()
}

// ---- Viewing profiles: one per person in a household, under one account ----

/** How a session may act (`SESSION_SCOPES`): everything, or only watch as its profile. */
object SessionScope {
    const val FULL = "full"
    const val DEVICE = "device"
}

/** What a profile narrows of its account's access; only the fields the apps show. */
@Serializable
data class ProfileLimits(
    val downloads: Boolean? = null,
    val transcode: Boolean? = null,
    val requests: String? = null,
    val parties: Boolean? = null,
)

/** A viewing profile, as the account it belongs to sees it. */
@Serializable
data class ViewerProfile(
    val id: String,
    val name: String,
    /** The account's own profile: it can't be removed or limited. */
    val isPrimary: Boolean = false,
    val avatarUrl: String? = null,
    /** Switching to it takes its PIN. */
    val hasPin: Boolean = false,
    /** Whether this session may act as it now: it has no PIN, or the PIN was entered here a while ago. */
    val unlocked: Boolean = true,
    val limits: ProfileLimits? = null,
) {
    val initial: String get() = name.take(1).uppercase()
}

/** `account.profiles.list`: the account's profiles, the primary one first. A pinned session sees its own alone. */
@Serializable
data class ProfileList(
    val profiles: List<ViewerProfile> = emptyList(),
    /** The profile the request acted as. */
    val activeProfileId: String? = null,
    /** The profile the session is pinned to; it can't switch to another. */
    val pinnedProfileId: String? = null,
    /** How many profiles the account may add besides its primary one. */
    val maxProfiles: Int = 0,
    /** Whether this session may add, change, and remove profiles. */
    val canManage: Boolean = false,
)

/** How shows list for the account, on every device; the server applies it. */
@Serializable
data class LibraryPrefs(val showSpecials: Boolean = false)

@Serializable
data class SessionInfo(val user: Me? = null)

/** The audio, subtitle, and skip choices the account syncs, as `/account/playback` takes them. */
@Serializable
data class PlaybackPrefs(
    val audioLanguage: String? = null,
    val subtitleMode: String = "default",
    val subtitleLanguage: String? = null,
    val rememberSubtitles: Boolean = true,
    val rememberAudio: Boolean = true,
    val skipBackSeconds: Int = 10,
    val skipForwardSeconds: Int = 10,
) {
    /** Every field, nulls included, since the server wants them all. */
    fun toJson(): JsonObject = buildJsonObject {
        if (audioLanguage == null) put("audioLanguage", JsonNull) else put("audioLanguage", audioLanguage)
        put("subtitleMode", subtitleMode)
        if (subtitleLanguage == null) put("subtitleLanguage", JsonNull) else put("subtitleLanguage", subtitleLanguage)
        put("rememberSubtitles", rememberSubtitles)
        put("rememberAudio", rememberAudio)
        put("skipBackSeconds", skipBackSeconds)
        put("skipForwardSeconds", skipForwardSeconds)
    }
}

/** What the server lets this account pick from. */
@Serializable
data class PlaybackOptions(
    val qualities: List<QualityPreset> = emptyList(),
    val downloads: Boolean = false,
    /** What a download can be made at; empty when this account can't have one made. */
    val downloadVideoPresets: List<VideoPreset> = emptyList(),
    val skipSteps: List<Int> = listOf(5, 10, 15, 20, 30, 45, 60),
    val audioLanguages: List<String> = emptyList(),
    val subtitleLanguages: List<String> = emptyList(),
)

/** A height and a bitrate a download can be made at, from the server's list. */
@Serializable
data class VideoPreset(val height: Int, val bitrate: Long) {
    val id: String get() = "${height}p-$bitrate"

    /** "4K · 20 Mbps", "720p · 2.5 Mbps", "360p · 800 kbps". */
    val label: String
        get() {
            val size = if (height >= 2160) "4K" else "${height}p"
            val rate = if (bitrate >= 1_000_000) {
                val mbps = bitrate / 1_000_000.0
                (if (mbps % 1.0 == 0.0) "${mbps.toInt()}" else oneDecimal(mbps)) + " Mbps"
            } else {
                "${bitrate / 1000} kbps"
            }
            return "$size · $rate"
        }
}

/** One way `titles.downloadScope` offers to download a show's episodes: "device", "preset", or "original". */
@Serializable
data class DownloadScopeOption(val kind: String, val preset: VideoPreset? = null)

/**
 * One file a season holds, for the season and show download sheet. [bytes] matches
 * [DownloadScope.options] index for index, null where that way can't make it. A file the
 * server hasn't probed yet ([probed] false) has no sizes but the original's.
 */
@Serializable
data class DownloadScopeFile(
    val item: MediaItem,
    val watched: Boolean = false,
    val probed: Boolean = true,
    val originalPlays: Boolean = true,
    val bytes: List<Long?> = emptyList(),
)

@Serializable
data class DownloadScopeSeason(val number: Int? = null, val hidden: Boolean = false, val files: List<DownloadScopeFile> = emptyList())

/** What the server would download of a show for this device, season by season. */
@Serializable
data class DownloadScope(val options: List<DownloadScopeOption> = emptyList(), val seasons: List<DownloadScopeSeason> = emptyList())

/**
 * The signed-in account, fetched once and shared by every screen that shows the avatar,
 * with its viewing profiles and how this session may act.
 */
object Account {
    var me by mutableStateOf<Me?>(null)

    /** The active account's profiles, once asked; a pinned session sees its own alone. */
    var profiles by mutableStateOf<List<ViewerProfile>>(emptyList())
        private set

    /** Whether this session may add, change, and remove profiles. */
    var canManageProfiles by mutableStateOf(false)
        private set

    /** Set when a request was refused for the profile's PIN, which may run out while the app is open. */
    var pinRequired by mutableStateOf(false)

    private var asked = false

    /** The profile the app acts as, as the server last said. */
    val activeProfile: ViewerProfile? get() = me?.activeProfile

    val pinnedProfileId: String? get() = me?.pinnedProfileId ?: Accounts.active?.pinnedProfileId

    val sessionScope: String get() = me?.sessionScope ?: Accounts.active?.sessionScope ?: SessionScope.FULL

    /** Pinned to one profile: no switching, no picker. */
    val isPinned: Boolean get() = pinnedProfileId != null

    /** The active profile waits for its PIN before anything else loads. */
    val locked: Boolean get() = pinRequired || me?.activeProfile?.unlocked == false

    suspend fun ensure() {
        if (asked) return
        asked = true
        val account = Accounts.active ?: return
        val answer = attempt { Api.me() }.getOrNull()
        me = answer
        if (answer != null) Accounts.remember(account.id, answer)
        refreshProfiles()
    }

    /** Asks the active server for its profiles again, and keeps their tiles for the picker. */
    suspend fun refreshProfiles(): ProfileList? {
        val account = Accounts.active ?: return null
        val list = attempt { Api.profiles(account) }.getOrNull() ?: return null
        if (Accounts.activeId != account.id) return list
        profiles = list.profiles
        canManageProfiles = list.canManage
        Accounts.updateProfiles(account.id, list)
        return list
    }

    /** Freshens the picker's tiles for every saved account, so profiles added elsewhere show up. */
    suspend fun refreshSaved() {
        Accounts.all.toList().forEach { account ->
            attempt { Api.profiles(account) }.getOrNull()?.let { Accounts.updateProfiles(account.id, it) }
        }
    }

    /** Another server, another person: ask again next time. */
    fun forget() {
        me = null
        profiles = emptyList()
        canManageProfiles = false
        pinRequired = false
        asked = false
    }
}

// ---- Profiles: who someone is on this server, what they watched, and the server's numbers for it ----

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

// ---- People: someone and everything they're in (packages/contracts/src/people.ts) ----

/** What TMDB says about someone. [knownFor] is a department ("acting", "directing", ...), null for one TMDB adds later. */
@Serializable
data class PersonProfile(
    val tmdbId: String,
    val knownFor: String? = null,
    /** `YYYY-MM-DD`. */
    val birthday: String? = null,
    val deathday: String? = null,
    val biography: String? = null,
)

/** A title someone is credited on in the libraries, once for each kind of credit. */
@Serializable
data class PersonCredit(val title: TitleSummary, val kind: String, val role: String? = null)

/** A title of theirs at TMDB that no library the viewer sees has. */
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
    /** What they're credited as most often. */
    val kind: String,
    val titleCount: Int = 0,
    /** Null for someone only the catalog knows. */
    val id: String? = null,
    val photoUploaded: Boolean = false,
    /** In the libraries, newest first. */
    val credits: List<PersonCredit> = emptyList(),
    /** Null without a match at TMDB, or for a viewer with nowhere to request into. */
    val profile: PersonProfile? = null,
    val catalog: List<PersonCatalogCredit> = emptyList(),
    /** TMDB's answer is from an expired cache entry. */
    val stale: Boolean = false,
)

// ---- Libraries and their shelves ----

/** A library, as much of it as Home needs to name its shelf. */
@Serializable
data class LibraryInfo(
    val id: String,
    val name: String,
    val kind: String,
    val titleCount: Int = 0,
    val scanning: Boolean = false,
)

/** What a show got last: how many files, the first of them, and the season when they share one. */
@Serializable
data class ShelfAdditions(val count: Int, val item: MediaItem, val season: Season? = null)

/** A title on a library's shelf, newest first. */
@Serializable
data class ShelfEntry(
    val title: TitleSummary,
    val item: MediaItem,
    val count: Int = 1,
    val addedAt: String? = null,
    val added: ShelfAdditions? = null,
)

/** One library and its newest titles. */
data class LibraryShelf(val library: LibraryInfo, val entries: List<ShelfEntry>)

object Shelves {
    suspend fun libraries(): List<LibraryInfo> = Server.get("/libraries")

    suspend fun shelf(libraryId: String, limit: Int = 20): List<ShelfEntry> = Server.get("/libraries/$libraryId/shelf?limit=$limit")

    /**
     * Every library's shelf, in the server's order, fetched side by side. A
     * shelf that fails to load, or has nothing on it yet, is left out rather
     * than taking Home down with it.
     */
    suspend fun all(): List<LibraryShelf> = coroutineScope {
        libraries()
            .map { library -> async { runCatching { LibraryShelf(library, shelf(library.id)) }.getOrNull() } }
            .awaitAll()
            .filterNotNull()
            .filter { it.entries.isNotEmpty() }
    }
}

// ---- Calls ----

object Api {
    suspend fun featured(): List<FeaturedTitle> = Server.get("/home/featured?limit=8")
    suspend fun continueWatching(): List<MediaItem> = Server.get("/home/continue-watching?limit=20")
    suspend fun nextUp(): List<NextUpEntry> = Server.get("/home/next-up?limit=20")

    /**
     * A page of titles, from one library when [libraryId] names it, else from all of them.
     * [kind] is "movie", "show", or null for both; [sort] one of name, recent, year, score, runtime.
     */
    suspend fun browse(
        kind: String? = null,
        sort: String = "recent",
        watched: String? = null,
        limit: Int = 60,
        offset: Int = 0,
        libraryId: String? = null,
    ): BrowsedTitles =
        Server.post(
            "/titles/browse",
            buildJsonObject {
                if (libraryId != null) put("libraryId", libraryId)
                if (kind != null) put("kind", kind)
                put("sort", sort)
                put("order", if (sort == "name") "asc" else "desc")
                put("limit", limit)
                put("offset", offset)
                if (watched != null) put("filters", buildJsonObject { put("watched", watched) })
            },
        )

    suspend fun title(id: String): TitleDetail = Server.get("/titles/$id")

    /** A season's episodes, or a movie's files when [season] is null. */
    suspend fun items(titleId: String, season: Int?): List<MediaItem> =
        Server.post("/titles/$titleId/items", buildJsonObject { if (season != null) put("season", season) })

    suspend fun collections(): List<CollectionSummary> = Server.get("/collections")

    suspend fun collection(id: String): CollectionDetail = Server.get("/collections/$id")

    /** Titles in the libraries that match [text]. */
    suspend fun searchLibrary(text: String, limit: Int = 40): List<TitleSummary> =
        Server.get<LibrarySearch>("/search?limit=$limit&query=" + Uri.encode(text)).titles

    /** Someone and everything they're in; [tmdbId], from a credit, picks them when the name is shared. */
    suspend fun person(name: String, tmdbId: String? = null): Person =
        Server.get("/people/" + Uri.encode(name) + (tmdbId?.let { "?tmdbId=$it" } ?: ""))

    suspend fun profile(username: String): ProfileAnswer = Server.get("/profiles/" + Uri.encode(username))

    /** Watch statistics over [range], bucketed by day in [timeZone] (an IANA id); null when the server has none. */
    suspend fun profileStats(username: String, timeZone: String, range: String = "30d"): WatchStats? =
        Server.get("/profiles/" + Uri.encode(username) + "/stats?range=$range&timeZone=" + Uri.encode(timeZone))

    suspend fun me(): Me? = Server.get<SessionInfo>("/auth/session").user

    suspend fun playbackOptions(): PlaybackOptions = Server.get("/playback/options")

    /** Every season of [titleId] and what each way of downloading it comes to on this device. */
    suspend fun downloadScope(titleId: String, device: JsonObject, wishes: JsonObject): DownloadScope =
        Server.post(
            "/titles/$titleId/download-scope",
            buildJsonObject {
                put("device", device)
                put("wishes", wishes)
            },
        )

    /** Ends [account]'s session on its own server, whichever account shows. */
    suspend fun signOut(account: ServerAccount) {
        Server.callFor(account, "/auth/sign-out", "{}")
    }

    /** [account]'s profiles. Works while a profile waits for its PIN, so the app can ask for it. */
    suspend fun profiles(account: ServerAccount): ProfileList =
        Server.json.decodeFromString(Server.callFor(account, "/account/profiles", null))

    /** The active account's profiles. */
    suspend fun profiles(): ProfileList = profiles(Accounts.active ?: throw IOException("No account"))

    /**
     * Profiles this process left while a PIN guards them whose lock call hasn't confirmed yet,
     * keyed as `accountId:profileId`. Even if the background lock failed offline, returning to
     * that profile still asks for its PIN locally.
     */
    private val pendingLocks: MutableSet<String> = ConcurrentHashMap.newKeySet()

    private fun lockKey(accountId: String, profileId: String) = "$accountId:$profileId"

    /** Whether switching back to [profileId] on [accountId] must ask for its PIN locally. */
    fun needsPinLocally(accountId: String, profileId: String): Boolean =
        pendingLocks.contains(lockKey(accountId, profileId))

    /** Lets [account]'s session act as profile [id] for a while. A wrong [pin] answers with the server's words. */
    suspend fun unlockProfile(id: String, pin: String, account: ServerAccount? = Accounts.active): ViewerProfile {
        val on = account ?: throw IOException("No account")
        val unlocked: ViewerProfile = Server.json.decodeFromString(
            Server.callFor(on, "/account/profiles/$id/unlock", buildJsonObject { put("pin", pin) }.toString()),
        )
        pendingLocks.remove(lockKey(on.id, id))
        return unlocked
    }

    /** Locks profile [id] on this session again, or every profile it unlocked with [id] left out. */
    suspend fun lockProfile(id: String? = null, account: ServerAccount? = Accounts.active) {
        val on = account ?: throw IOException("No account")
        Server.callFor(on, "/account/profiles/lock", buildJsonObject { if (id != null) put("id", id) }.toString())
        if (id != null) {
            pendingLocks.remove(lockKey(on.id, id))
        } else {
            val prefix = "${on.id}:"
            pendingLocks.removeAll { it.startsWith(prefix) }
        }
    }

    /** Outlives the screen that switched, which the switch tears down. */
    private val background = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /**
     * Locks the profile showing again as the app leaves it for [profileId] of account [accountId]
     * (null: the profile that account last showed), so its PIN guards it from now on rather than when
     * this session's unlock runs out. Only a profile with a PIN, and never when the switch stays on
     * it. Call it before [Accounts.switchTo], while the app still knows what it shows. Records a
     * local pending lock immediately so an offline failure still prompts for the PIN on return.
     */
    fun lockOnLeaving(accountId: String, profileId: String?) {
        val account = Accounts.active ?: return
        val shown = Account.activeProfile
        val leaving = shown?.id ?: account.profileId ?: return
        if (accountId == account.id && (profileId == null || profileId == leaving)) return
        val hasPin = shown?.takeIf { it.id == leaving }?.hasPin
            ?: Account.profiles.firstOrNull { it.id == leaving }?.hasPin
            ?: account.profiles.firstOrNull { it.id == leaving }?.hasPin
            ?: false
        if (!hasPin) return
        val key = lockKey(account.id, leaving)
        pendingLocks.add(key)
        background.launch {
            if (attempt { lockProfile(leaving, account) }.isSuccess) pendingLocks.remove(key)
        }
    }

    suspend fun setPlaybackPrefs(prefs: PlaybackPrefs): Me =
        Server.json.decodeFromString(Server.call("/account/playback", prefs.toJson().toString(), method = "PUT"))

    suspend fun setShowSpecials(on: Boolean): Me =
        Server.json.decodeFromString(
            Server.call("/account/library", buildJsonObject { put("showSpecials", on) }.toString(), method = "PATCH"),
        )

    suspend fun item(id: String): MediaItem = Server.get("/media/$id")

    /** Marks one file watched or not; watched counts as a play in the statistics. */
    suspend fun setItemWatched(itemId: String, watched: Boolean) {
        Server.call("/media/$itemId/watched", buildJsonObject { put("watched", watched) }.toString(), method = "PUT")
    }

    suspend fun setItemFavorite(itemId: String, favorite: Boolean) {
        Server.call("/media/$itemId/favorite", buildJsonObject { put("favorite", favorite) }.toString(), method = "PUT")
    }

    /** Marks every file of a title watched or not. */
    suspend fun setTitleWatched(titleId: String, watched: Boolean) {
        Server.call("/titles/$titleId/watched", buildJsonObject { put("watched", watched) }.toString(), method = "PUT")
    }

    suspend fun setFavorite(titleId: String, favorite: Boolean) {
        Server.call("/titles/$titleId/favorite", buildJsonObject { put("favorite", favorite) }.toString(), method = "PUT")
    }
}

// ---- Explore: what /discover, /requests and /catalog answer. The server decides every state and action. ----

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
data class ExploreRow(val items: List<ExploreTitle> = emptyList(), val stale: Boolean = false)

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
    /** A season's only: how many of its episodes have aired. */
    val episodesAired: Int = 0,
) {
    /** Whether the server lets this viewer ask for it, or add it straight away. */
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
    val state: String = "waiting",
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
    /** The server's pick for a new request. */
    val selected: Boolean = false,
)

@Serializable
data class ExploreAsked(val id: String)

// The server's words for errors are for people, so callers show them as they are.

suspend fun exploreRails(): ExploreRails = Server.get("/discover/rails")

suspend fun exploreRequests(): ExploreRequestPage =
    Server.post("/requests/mine", buildJsonObject { put("limit", 20) })

suspend fun exploreRow(rail: ExploreRail): List<ExploreTitle> =
    Server.post<ExploreRow>(
        "/discover/row",
        buildJsonObject {
            put("id", rail.id)
            rail.seed?.let { put("seed", Server.json.encodeToJsonElement(it)) }
        },
    ).items

fun catalogDetailKey(ref: ExploreRef): String = "catalog:${ref.provider}:${ref.providerId}"

/**
 * After a request changes: every answer that shows where a catalog title
 * stands is out of date. They're expired rather than dropped, so a screen
 * keeps showing them until the new ones come.
 */
fun catalogChanged() {
    Cache.expire("catalog:")
    Cache.expire("catalog-search:")
    Cache.expire("requests:")
    Cache.expire("discover:row:")
    Cache.expire("collection:")
}

suspend fun exploreDetail(ref: ExploreRef): ExploreDetail =
    Server.post(
        "/catalog/details",
        buildJsonObject { put("ref", Server.json.encodeToJsonElement(ref)) },
    )

suspend fun exploreSearch(text: String): List<ExploreSummary> =
    Server.get<ExplorePage>("/catalog/search?query=" + Uri.encode(text)).items

/** Asks for [ref], and a show's [seasons] of it, into the library the server picks; the new request's id. */
suspend fun exploreAsk(ref: ExploreRef, seasons: List<Int>?): String =
    Server.post<ExploreAsked>(
        "/requests/ask",
        buildJsonObject {
            put("ref", Server.json.encodeToJsonElement(ref))
            seasons?.let { numbers ->
                put("scope", buildJsonObject { put("seasons", JsonArray(numbers.map { JsonPrimitive(it) })) })
            }
        },
    ).id

suspend fun exploreCancel(requestId: String) {
    Server.call("/requests/cancel", buildJsonObject { put("id", requestId) }.toString())
}

// ---- Loading in composition ----

/** Loads [block] once per [key]: null while loading, then the result. */
@Composable
fun <T> load(key: Any?, block: suspend () -> T): State<Result<T>?> =
    produceState<Result<T>?>(initialValue = null, key) { value = runCatching { block() } }

/**
 * Answers kept for as long as the app runs, so coming back to a tab or a page
 * shows what it showed at once instead of a spinner. Keys are the request's own
 * words ("home", "title:<id>"), and [drop] forgets every key under a prefix
 * after a change makes them wrong.
 */
object Cache {
    private class Entry(val value: Any?, val at: Long)

    private val entries = java.util.concurrent.ConcurrentHashMap<String, Entry>()

    fun has(key: String): Boolean = entries.containsKey(key)

    @Suppress("UNCHECKED_CAST")
    fun <T> peek(key: String): T = entries.getValue(key).value as T

    fun fresh(key: String, maxAgeMs: Long): Boolean =
        entries[key]?.let { System.currentTimeMillis() - it.at < maxAgeMs } == true

    fun put(key: String, value: Any?) {
        entries[key] = Entry(value, System.currentTimeMillis())
    }

    fun drop(prefix: String) {
        entries.keys.removeIf { it.startsWith(prefix) }
    }

    /** Keeps every answer under [prefix] to show, but as too old, so the next look fetches it again. */
    fun expire(prefix: String) {
        entries.replaceAll { key, entry -> if (key.startsWith(prefix)) Entry(entry.value, 0) else entry }
    }
}

/**
 * Like [load], but through [Cache]: a kept answer shows straight away, and one
 * older than [maxAgeMs] is fetched again behind it. A failed refresh keeps the
 * kept answer on screen; only a first load shows the failure. A new [refresh]
 * asks again; drop the key from [Cache] first to skip the kept answer.
 */
@Composable
fun <T> cached(
    key: String,
    refresh: Any? = null,
    maxAgeMs: Long = 5 * 60_000L,
    block: suspend () -> T,
): State<Result<T>?> {
    val initial: Result<T>? = if (Cache.has(key)) Result.success(Cache.peek(key)) else null
    return produceState(initialValue = initial, key, refresh) {
        val kept = Cache.has(key)
        value = if (kept) Result.success(Cache.peek(key)) else null
        if (kept && Cache.fresh(key, maxAgeMs)) return@produceState
        val fetched = runCatching { block() }
        fetched.onSuccess { Cache.put(key, it) }
        if (fetched.isSuccess || !kept) value = fetched
    }
}

/**
 * An artwork image over its average colour, so the space is never blank while it loads.
 * [fallback] fills it when there's no artwork or no blurhash; an app passes its theme's.
 */
@Composable
fun ArtImage(
    artwork: Artwork?,
    modifier: Modifier = Modifier,
    size: String = "small",
    contentScale: ContentScale = ContentScale.Crop,
    contentDescription: String? = null,
    fallback: Color = MatineePalette.SurfaceContainerHigh,
) {
    Box(modifier.background(artwork?.average ?: fallback)) {
        if (artwork != null) {
            AsyncImage(
                model = Server.artwork(artwork.id, size),
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

private const val BASE83 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#\$%*+,-.:;=?@[]^_{|}~"

/** Characters 2 to 5 of a blurhash hold the average colour as a base-83 sRGB integer. */
fun blurhashAverage(hash: String): Color? {
    if (hash.length < 6) return null
    var value = 0
    for (c in hash.substring(2, 6)) {
        val digit = BASE83.indexOf(c)
        if (digit < 0) return null
        value = value * 83 + digit
    }
    return Color(0xFF000000.toInt() or value)
}
