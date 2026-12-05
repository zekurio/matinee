package dev.matinee.core

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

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

    /** Set when the server rejects the active session with HTTP 401 so the UI prompts to sign in again. */
    var sessionExpired by mutableStateOf(false)

    private var asked = false
    private var identifiedForAccountId: String? = null

    /** The profile the app acts as, as the server last said. */
    val activeProfile: ViewerProfile? get() = me?.activeProfile

    val pinnedProfileId: String? get() = me?.pinnedProfileId ?: Accounts.active?.pinnedProfileId

    val sessionScope: String get() = me?.sessionScope ?: Accounts.active?.sessionScope ?: SessionScope.FULL

    /** Pinned to one profile: no switching, no picker. */
    val isPinned: Boolean get() = pinnedProfileId != null

    /** The active profile waits for its PIN before anything else loads. */
    val locked: Boolean get() = pinRequired || me?.activeProfile?.unlocked == false

    /** Whether the current signed-in user holds [permission]. */
    fun can(permission: String): Boolean = me?.can(permission) == true

    suspend fun ensure() {
        if (asked) return
        asked = true
        val account = Accounts.active ?: return
        val answer = attempt { Api.me() }.getOrNull()
        me = answer
        if (answer != null) {
            sessionExpired = false
            Accounts.remember(account.id, answer)
        }
        refreshProfiles()
    }

    /**
     * Identifies this client on startup (`PUT /account/sessions/current/client`) once per
     * active account, as `contract-auth.ts` expects. Never blocks UI or throws on offline launch.
     */
    suspend fun identifyClient(context: Context, clientLabel: String) {
        val account = Accounts.active ?: return
        if (identifiedForAccountId == account.id) return
        identifiedForAccountId = account.id
        val name = "${AuthClient.deviceName(context)} · $clientLabel"
        attempt { Api.identifySession(name) }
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
        sessionExpired = false
        asked = false
        identifiedForAccountId = null
    }
}

object Shelves {
    suspend fun libraries(): List<LibraryInfo> = Server.get(ApiPaths.LIBRARIES)

    suspend fun shelf(libraryId: String, limit: Int = 20): List<ShelfEntry> =
        Server.get("${ApiPaths.LIBRARIES}/$libraryId/shelf?limit=$limit")

    /**
     * Every library's shelf, in the server's order, fetched side by side. A
     * shelf that fails to load, or has nothing on it yet, is left out rather
     * than taking Home down with it.
     */
    suspend fun all(): List<LibraryShelf> = coroutineScope {
        libraries()
            .map { library -> async { attempt { LibraryShelf(library, shelf(library.id)) }.getOrNull() } }
            .awaitAll()
            .filterNotNull()
            .filter { it.entries.isNotEmpty() }
    }
}

// ---- Core API calls ----

object Api {
    suspend fun serverInfo(): ServerInfo = Server.get(ApiPaths.SYSTEM_INFO)
    suspend fun featured(): List<FeaturedTitle> = Server.get("${ApiPaths.HOME_FEATURED}?limit=8")
    suspend fun continueWatching(): List<MediaItem> = Server.get("${ApiPaths.HOME_CONTINUE_WATCHING}?limit=20")
    suspend fun nextUp(): List<NextUpEntry> = Server.get("${ApiPaths.HOME_NEXT_UP}?limit=20")

    /**
     * A page of titles, from one library when [libraryId] names it, else from all of them.
     * [kind] is "movie", "show", or null for both; [sort] one of name, recent, year, score, runtime.
     */
    suspend fun browse(
        kind: String? = null,
        sort: String = TitleSorts.RECENT,
        watched: String? = null,
        limit: Int = 60,
        offset: Int = 0,
        libraryId: String? = null,
    ): BrowsedTitles = Server.postTyped(
        ApiPaths.TITLES_BROWSE,
        BrowseTitlesRequest(
            libraryId = libraryId,
            kind = kind,
            sort = sort,
            order = if (sort == TitleSorts.NAME) "asc" else "desc",
            limit = limit,
            offset = offset,
            filters = watched?.let { BrowseFiltersRequest(watched = it) },
        ),
    )

    suspend fun title(id: String): TitleDetail = Server.get("/titles/$id")

    /** A season's episodes, or a movie's files when [season] is null. */
    suspend fun items(titleId: String, season: Int?): List<MediaItem> =
        Server.postTyped("/titles/$titleId/items", TitleItemsRequest(season = season))

    suspend fun collections(): List<CollectionSummary> = Server.get(ApiPaths.COLLECTIONS)

    suspend fun collection(id: String): CollectionDetail = Server.get("${ApiPaths.COLLECTIONS}/$id")

    /** Titles in the libraries that match [text]. */
    suspend fun searchLibrary(text: String, limit: Int = 40): List<TitleSummary> =
        Server.get<LibrarySearch>("${ApiPaths.SEARCH}?limit=$limit&query=" + Uri.encode(text)).titles

    /** Someone and everything they're in; [tmdbId], from a credit, picks them when the name is shared. */
    suspend fun person(name: String, tmdbId: String? = null): Person =
        Server.get("/people/" + Uri.encode(name) + (tmdbId?.let { "?tmdbId=$it" } ?: ""))

    suspend fun profile(username: String): ProfileAnswer = Server.get("/profiles/" + Uri.encode(username))

    /** Watch statistics over [range], bucketed by day in [timeZone] (an IANA id); null when the server has none. */
    suspend fun profileStats(username: String, timeZone: String, range: String = StatsRanges.V_30D): WatchStats? =
        Server.get("/profiles/" + Uri.encode(username) + "/stats?range=$range&timeZone=" + Uri.encode(timeZone))

    suspend fun me(): Me? = Server.get<SessionInfo>(ApiPaths.AUTH_SESSION).user

    suspend fun playbackOptions(): PlaybackOptions = Server.get(ApiPaths.PLAYBACK_OPTIONS)

    suspend fun identifySession(name: String) {
        Server.sendTyped(ApiPaths.ACCOUNT_SESSION_CLIENT, SessionClientRequest(name), method = "PUT")
    }

    /** Uploads queued offline download plays to `POST /api/v1/playback/offline`. */
    suspend fun syncOfflinePlayback(plays: List<OfflinePlaybackPlay>) {
        if (plays.isEmpty()) return
        Server.sendTyped(ApiPaths.PLAYBACK_OFFLINE, OfflinePlaybackRequest(plays), method = "POST")
    }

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
        Server.callFor(account, ApiPaths.AUTH_SIGN_OUT, "{}")
    }

    /** [account]'s profiles. Works while a profile waits for its PIN, so the app can ask for it. */
    suspend fun profiles(account: ServerAccount): ProfileList =
        Server.json.decodeFromString(Server.callFor(account, ApiPaths.ACCOUNT_PROFILES, null))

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
            Server.callFor(on, "/account/profiles/$id/unlock", Server.json.encodeToString(ProfileUnlockRequest(pin))),
        )
        pendingLocks.remove(lockKey(on.id, id))
        return unlocked
    }

    /** Locks profile [id] on this session again, or every profile it unlocked with [id] left out. */
    suspend fun lockProfile(id: String? = null, account: ServerAccount? = Accounts.active) {
        val on = account ?: throw IOException("No account")
        Server.callFor(on, ApiPaths.ACCOUNT_PROFILES_LOCK, Server.json.encodeToString(ProfileLockRequest(id)))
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
     * this session's unlock runs out.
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
        Server.putTyped(ApiPaths.ACCOUNT_PLAYBACK, prefs, encodeNulls = true)

    suspend fun setShowSpecials(on: Boolean): Me =
        Server.patchTyped(ApiPaths.ACCOUNT_LIBRARY, ShowSpecialsRequest(showSpecials = on))

    suspend fun item(id: String): MediaItem = Server.get("/media/$id")

    /** Marks one file watched or not; watched counts as a play in the statistics. */
    suspend fun setItemWatched(itemId: String, watched: Boolean) {
        Server.sendTyped("/media/$itemId/watched", WatchedRequest(watched), method = "PUT")
    }

    suspend fun setItemFavorite(itemId: String, favorite: Boolean) {
        Server.sendTyped("/media/$itemId/favorite", FavoriteRequest(favorite), method = "PUT")
    }

    /** Marks every file of a title watched or not. */
    suspend fun setTitleWatched(titleId: String, watched: Boolean) {
        Server.sendTyped("/titles/$titleId/watched", WatchedRequest(watched), method = "PUT")
    }

    suspend fun setFavorite(titleId: String, favorite: Boolean) {
        Server.sendTyped("/titles/$titleId/favorite", FavoriteRequest(favorite), method = "PUT")
    }
}

// ---- Explore / Catalog / Requests ----

suspend fun exploreRails(): ExploreRails = Server.get(ApiPaths.DISCOVER_RAILS)

suspend fun exploreRequests(): ExploreRequestPage =
    Server.postTyped(ApiPaths.REQUESTS_MINE, MyRequestsBody(limit = 20))

suspend fun exploreRow(rail: ExploreRail): List<ExploreTitle> =
    Server.postTyped<DiscoverRowRequest, ExploreRow>(
        ApiPaths.DISCOVER_ROW,
        DiscoverRowRequest(id = rail.id, seed = rail.seed),
    ).items

fun catalogDetailKey(ref: ExploreRef): String = "catalog:${ref.kind}:${ref.provider}:${ref.providerId}"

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
    Server.postTyped(ApiPaths.CATALOG_DETAILS, CatalogDetailsRequest(ref = ref))

suspend fun exploreSearch(text: String): List<ExploreSummary> =
    Server.get<ExplorePage>("${ApiPaths.CATALOG_SEARCH}?query=" + Uri.encode(text)).items

/** Asks for [ref], and a show's [seasons] of it, into the library the server picks; the new request's id. */
suspend fun exploreAsk(ref: ExploreRef, seasons: List<Int>?): String =
    Server.postTyped<CreateRequestBody, ExploreAsked>(
        ApiPaths.REQUESTS,
        CreateRequestBody(ref = ref, scope = seasons?.let { ExploreScope(seasons = it) }),
    ).id

suspend fun exploreCancel(requestId: String) {
    Server.call("${ApiPaths.REQUESTS}/$requestId", null, method = "DELETE")
}
