package dev.matinee.core

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException

/**
 * Paginated browse state for library/movies/shows screens, shared by phone and TV.
 * [LibraryPagerCache] keys pagers on [Accounts.activeKey] so switching accounts or
 * profiles never leaks titles or watched badges from another profile.
 */
class LibraryPager(
    val kind: String? = null,
    val sort: String = TitleSorts.RECENT,
    val watched: String? = null,
    val libraryId: String? = null,
    private val pageSize: Int = 60,
) {
    val items = mutableStateListOf<TitleSummary>()
    var total by mutableStateOf<Int?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    val hasMore: Boolean get() = total == null || items.size < (total ?: 0)

    suspend fun loadNext(fallbackError: String) {
        if (loading || !hasMore) return
        loading = true
        error = null
        try {
            val page = Api.browse(
                kind = kind,
                sort = sort,
                watched = watched,
                limit = pageSize,
                offset = items.size,
                libraryId = libraryId,
            )
            val seen = items.map { it.id }.toHashSet()
            page.items.forEach { if (seen.add(it.id)) items.add(it) }
            total = page.total
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failed: Exception) {
            error = peopleMessage(failed, fallbackError)
        } finally {
            loading = false
        }
    }

    fun reset() {
        items.clear()
        total = null
        error = null
    }
}

/** Holds [LibraryPager] instances scoped to [Accounts.activeKey]. */
class LibraryPagerCache {
    private var owner: Pair<String, String?>? = null
    private val pagers = LinkedHashMap<String, LibraryPager>()

    fun get(
        key: String,
        kind: String? = null,
        sort: String = TitleSorts.RECENT,
        watched: String? = null,
        libraryId: String? = null,
    ): LibraryPager {
        val active = Accounts.activeKey
        if (owner != active) {
            pagers.clear()
            owner = active
        }
        return pagers.getOrPut(key) {
            LibraryPager(kind = kind, sort = sort, watched = watched, libraryId = libraryId)
        }
    }

    fun clear() {
        pagers.clear()
    }
}
