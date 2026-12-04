package dev.matinee.proto

import android.app.Application
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Hands Coil the same client as the API, so artwork goes out signed in too. */
class MatineeApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        AppText.init(this)
        Accounts.init(this)
        DownloadStore.init(this)
        DevicePrefs.init(this)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components { add(OkHttpNetworkFetcherFactory(callFactory = { Server.http })) }
            .crossfade(true)
            .build()
}

/** The server the app shows, and the token it signs in with: the active [Account]. */
object Server {
    val baseUrl: String get() = Accounts.active?.url?.trimEnd('/').orEmpty()
    private val token: String get() = Accounts.active?.token.orEmpty()

    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val request = chain.request()
            // Only the active server gets the token; artwork and anything else go without it.
            val signed = if (request.url.host == baseUrl.toHttpHost() && token.isNotEmpty() && request.header("Authorization") == null) {
                request.newBuilder().header("Authorization", "Bearer $token").build()
            } else {
                request
            }
            chain.proceed(signed)
        }
        .build()

    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    /** The headers a player sends with a stream, since it doesn't go through [http]'s interceptor. */
    val authHeaders: Map<String, String> get() = if (token.isEmpty()) emptyMap() else mapOf("Authorization" to "Bearer $token")

    fun url(path: String): String = if (path.startsWith("http")) path else baseUrl + path

    fun artwork(id: String, size: String = "small"): String = "$baseUrl/api/artwork/$id?size=$size"

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(call(path, null))

    suspend inline fun <reified T> post(path: String, body: JsonObject = JsonObject(emptyMap())): T =
        json.decodeFromString(call(path, body.toString()))

    /** A REST call under /api/v1. Errors carry the server's message, which is written for people. */
    suspend fun call(path: String, body: String?, method: String = "POST"): String = withContext(Dispatchers.IO) {
        val builder = Request.Builder().url("$baseUrl/api/v1$path")
        if (body != null) builder.method(method, body.toRequestBody("application/json".toMediaType()))
        http.newCall(builder.build()).execute().use { response ->
            val text = response.body.string()
            if (!response.isSuccessful) {
                val message = runCatching { json.decodeFromString<ApiError>(text).text }.getOrNull()
                throw ServerError(message?.let(ServerText::translate) ?: "HTTP ${response.code}", readable = message != null)
            }
            text
        }
    }

    private fun String.toHttpHost(): String = removePrefix("https://").removePrefix("http://").substringBefore('/').substringBefore(':')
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
data class ApiIssue(val path: List<kotlinx.serialization.json.JsonPrimitive>? = null, val message: String? = null)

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

@Serializable
data class Credit(val kind: String, val name: String, val role: String? = null, val photo: Artwork? = null)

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

    suspend fun me(): Me? = Server.get<SessionInfo>("/auth/session").user

    suspend fun setPlaybackPrefs(prefs: PlaybackPrefs): Me =
        Server.json.decodeFromString(Server.call("/account/playback", prefs.toJson().toString(), method = "PUT"))

    suspend fun setShowSpecials(on: Boolean): Me =
        Server.json.decodeFromString(
            Server.call("/account/library", buildJsonObject { put("showSpecials", on) }.toString(), method = "PATCH"),
        )

    suspend fun setWatched(titleId: String, watched: Boolean) {
        Server.call("/titles/$titleId/watched", buildJsonObject { put("watched", watched) }.toString(), method = "PUT")
    }

    suspend fun setFavorite(titleId: String, favorite: Boolean) {
        Server.call("/titles/$titleId/favorite", buildJsonObject { put("favorite", favorite) }.toString(), method = "PUT")
    }

    suspend fun item(id: String): MediaItem = Server.get("/media/$id")

    suspend fun setItemWatched(itemId: String, watched: Boolean) {
        Server.call("/media/$itemId/watched", buildJsonObject { put("watched", watched) }.toString(), method = "PUT")
    }

    suspend fun setItemFavorite(itemId: String, favorite: Boolean) {
        Server.call("/media/$itemId/favorite", buildJsonObject { put("favorite", favorite) }.toString(), method = "PUT")
    }
}

@Serializable
data class Me(
    val username: String,
    val displayName: String? = null,
    val avatarUrl: String? = null,
    val role: String? = null,
    val playback: PlaybackPrefs = PlaybackPrefs(),
    val library: LibraryPrefs = LibraryPrefs(),
) {
    val initial: String get() = (displayName ?: username).take(1).uppercase()
}

/** How shows list for the account, on every device; the server applies it. */
@Serializable
data class LibraryPrefs(val showSpecials: Boolean = false)

@Serializable
data class SessionInfo(val user: Me? = null)

/** The signed-in account, fetched once and shared by every screen that shows the avatar. */
object Account {
    var me by androidx.compose.runtime.mutableStateOf<Me?>(null)
    private var asked = false

    suspend fun ensure() {
        if (asked) return
        asked = true
        me = runCatching { Api.me() }.getOrNull()
    }

    /** Another server, another person: ask again next time. */
    fun forget() {
        me = null
        asked = false
    }
}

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

/** An artwork image over its average colour, so the space is never blank while it loads. */
@Composable
fun ArtImage(
    artwork: Artwork?,
    modifier: Modifier = Modifier,
    size: String = "small",
    contentScale: ContentScale = ContentScale.Crop,
    contentDescription: String? = null,
) {
    Box(modifier.background(artwork?.average ?: MaterialTheme.colorScheme.surfaceContainerHigh)) {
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
private fun blurhashAverage(hash: String): Color? {
    if (hash.length < 6) return null
    var value = 0
    for (c in hash.substring(2, 6)) {
        val digit = BASE83.indexOf(c)
        if (digit < 0) return null
        value = value * 83 + digit
    }
    return Color(0xFF000000.toInt() or value)
}
