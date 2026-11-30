package io.github.zekurio.matinee.navigation

import io.github.zekurio.matinee.api.TitleKind
import io.github.zekurio.matinee.core.AuthState

enum class HandsetTab {
    HOME,
    MEDIA,
    DOWNLOADS,
    EXPLORE,
}

enum class TvDestination {
    PROFILE,
    SEARCH,
    HOME,
    FAVORITES,
    DISCOVER,
    MOVIES,
    SHOWS,
    SETTINGS,
}

sealed class Route {
    // Auth routes (chosen strictly by authRedirect, never pushed by hand).
    data object Connect : Route()
    data object SignIn : Route()
    data object Unreachable : Route()
    data object Connecting : Route()

    // Top-level tabs / TV drawer destinations.
    data object Home : Route()
    data class Media(val initialKind: String? = null, val initialLibraryId: String? = null, val sortNewest: Boolean = false) : Route()
    data object Downloads : Route()
    data object Explore : Route()
    data object Discover : Route()
    data object Search : Route()
    data object Favorites : Route()
    data object Recent : Route()
    data object Profile : Route()
    data object Statistics : Route()

    // Content & detail screens.
    data class TitleDetail(val titleId: String) : Route()
    data class SeasonDetail(val titleId: String, val season: Int?) : Route()
    data class EpisodeDetail(val itemId: String) : Route()
    data class Play(val itemId: String, val startAt: Double? = null) : Route()
    data class Person(val name: String, val tmdbId: String? = null) : Route()
    data class Browse(val genre: String? = null, val studio: String? = null) : Route()
    data class DownloadsShow(val titleId: String) : Route()

    // Profiles.
    data class UserProfile(val username: String) : Route()
    data class UserFavorites(val username: String) : Route()
    data class UserRecent(val username: String) : Route()

    // Catalog & Requests.
    data class CatalogDetail(
        val kind: String,
        val provider: String,
        val providerId: String,
        val libraryId: String? = null,
    ) : Route()
    data class CatalogBrowse(
        val kind: String,
        val filters: String? = null,
        val sort: String? = null,
    ) : Route()
    data class Requests(val queue: Boolean = false) : Route()

    // Metadata editors (admin).
    data class Identify(val titleId: String) : Route()
    data class Images(val titleId: String, val season: Int? = null, val episode: Int? = null) : Route()

    // Settings & Admin.
    data class Settings(val initialCategory: String? = null) : Route()
    data class SettingsPage(val pageKey: String) : Route()
    data class LicenseText(val packageName: String) : Route()
    data object LinkDevice : Route()
    data class LibraryEditor(val libraryId: String? = null) : Route()
    data class FolderPicker(val initialPath: String? = null, val existingPaths: Set<String> = emptySet()) : Route()
    data class ConnectionEditor(val connectionId: String? = null) : Route()
    data class UserAccess(val userId: String) : Route()
    data class AccessGroup(val groupId: String? = null) : Route()

    val isAuthRoute: Boolean
        get() = this is Connect || this is SignIn || this is Unreachable || this is Connecting

    companion object {
        fun movies(): Route = Media(initialKind = TitleKind.movie)
        fun shows(): Route = Media(initialKind = TitleKind.show)
    }
}

fun authTargetRoute(auth: AuthState): Route? = when (auth) {
    is AuthState.NoServer -> Route.Connect
    is AuthState.Connecting -> Route.Connecting
    is AuthState.Unreachable -> Route.Unreachable
    is AuthState.SignedOut -> Route.SignIn
    is AuthState.SignedIn, is AuthState.Offline -> null
}

fun authRedirect(auth: AuthState, current: Route): Route? {
    val target = authTargetRoute(auth)
    if (target == null) return if (current.isAuthRoute) Route.Home else null
    return if (current == target) null else target
}
