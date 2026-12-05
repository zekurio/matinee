package dev.matinee.tv

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.matinee.core.PlayerBackend

/**
 * What this TV keeps for itself, outside the account: how it streams, the
 * player's habits, whether it asks who's watching, and what was searched on it. Each value is Compose state,
 * so a screen that reads one redraws when it changes, and setting one saves it.
 */
object TvPrefs {
    /** The quality id that plays the file as it is; any other is a `PlaybackOptions.qualities` id. */
    const val ORIGINAL = "original"
    private const val MAX_RECENT = 8
    private const val KEY_QUALITY = "playback.quality"
    private const val KEY_AUTOPLAY = "playback.autoPlayNext"
    private const val KEY_STATS = "playback.stats"
    private const val KEY_BACKEND = "playback.backend"
    private const val KEY_RECENT = "search.recent"
    private const val KEY_ASK_PROFILE = "profiles.askOnLaunch"

    private lateinit var context: Context
    private val prefs by lazy { context.getSharedPreferences("matinee_tv", Context.MODE_PRIVATE) }

    private var quality by mutableStateOf(ORIGINAL)
    private var autoPlay by mutableStateOf(true)
    private var stats by mutableStateOf(false)
    private var backend by mutableStateOf(PlayerBackend.MEDIA3)
    private var askProfile by mutableStateOf(true)

    fun init(app: Context) {
        context = app.applicationContext
        quality = prefs.getString(KEY_QUALITY, ORIGINAL) ?: ORIGINAL
        autoPlay = prefs.getBoolean(KEY_AUTOPLAY, true)
        stats = prefs.getBoolean(KEY_STATS, false)
        backend = PlayerBackend.fromId(prefs.getString(KEY_BACKEND, null))
        askProfile = prefs.getBoolean(KEY_ASK_PROFILE, true)
        recentSearches = prefs.getString(KEY_RECENT, null)?.split('\n')?.filter { it.isNotBlank() }.orEmpty()
    }

    /** The quality to ask the server for: [ORIGINAL], or a preset's id from `PlaybackOptions.qualities`. */
    var streamingQuality: String
        get() = quality
        set(value) {
            quality = value
            prefs.edit().putString(KEY_QUALITY, value).apply()
        }

    /** Whether the next episode starts on its own when one ends. */
    var autoPlayNext: Boolean
        get() = autoPlay
        set(value) {
            autoPlay = value
            prefs.edit().putBoolean(KEY_AUTOPLAY, value).apply()
        }

    /** Whether the player shows its stats for nerds over the picture. */
    var showPlaybackStats: Boolean
        get() = stats
        set(value) {
            stats = value
            prefs.edit().putBoolean(KEY_STATS, value).apply()
        }

    /** Which video engine plays media on this TV (Media3 by default, or embedded libmpv). */
    var playerBackend: PlayerBackend
        get() = backend
        set(value) {
            backend = value
            prefs.edit().putString(KEY_BACKEND, value.id).apply()
        }

    /** Whether "Who's watching?" opens when the app starts and there's more than one profile to pick. */
    var askWhoIsWatching: Boolean
        get() = askProfile
        set(value) {
            askProfile = value
            prefs.edit().putBoolean(KEY_ASK_PROFILE, value).apply()
        }

    /** What was searched for on this TV, newest first, at most eight. */
    var recentSearches by mutableStateOf<List<String>>(emptyList())
        private set

    fun rememberSearch(query: String) {
        val text = query.trim()
        if (text.isEmpty()) return
        storeSearches(listOf(text) + recentSearches.filterNot { it.equals(text, ignoreCase = true) })
    }

    fun forgetSearch(query: String) = storeSearches(recentSearches - query)

    fun clearSearches() = storeSearches(emptyList())

    private fun storeSearches(list: List<String>) {
        recentSearches = list.take(MAX_RECENT)
        prefs.edit().putString(KEY_RECENT, recentSearches.joinToString("\n")).apply()
    }
}
