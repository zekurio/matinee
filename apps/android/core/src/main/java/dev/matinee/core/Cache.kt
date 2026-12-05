package dev.matinee.core

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import kotlinx.coroutines.CompletableDeferred
import java.util.concurrent.ConcurrentHashMap

/** Loads [block] once per [key]: null while loading, then the result. Cancellation propagates cleanly. */
@Composable
fun <T> load(key: Any?, block: suspend () -> T): State<Result<T>?> =
    produceState<Result<T>?>(initialValue = null, key) { value = attempt { block() } }

/**
 * Bounded LRU response cache with in-flight request deduplication, so coming back to a tab
 * or page shows what it showed at once without growing unboundedly or duplicating concurrent
 * fetches. Keys are request names ("home", "title:<id>"), and [drop] forgets every key under
 * a prefix after a change invalidates them.
 */
object Cache {
    private const val MAX_ENTRIES = 256

    private class Entry(val value: Any?, val at: Long)

    private val entries = object : LinkedHashMap<String, Entry>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Entry>?): Boolean =
            size > MAX_ENTRIES
    }

    private val inflight = ConcurrentHashMap<String, CompletableDeferred<Result<Any?>>>()

    @Synchronized
    fun has(key: String): Boolean = entries.containsKey(key)

    @Suppress("UNCHECKED_CAST")
    @Synchronized
    fun <T> peekOrNull(key: String): Result<T>? =
        if (entries.containsKey(key)) Result.success(entries[key]?.value as T) else null

    @Suppress("UNCHECKED_CAST")
    @Synchronized
    fun <T> peek(key: String): T = entries.getValue(key).value as T

    @Synchronized
    fun fresh(key: String, maxAgeMs: Long): Boolean =
        entries[key]?.let { System.currentTimeMillis() - it.at < maxAgeMs } == true

    @Synchronized
    fun put(key: String, value: Any?) {
        entries[key] = Entry(value, System.currentTimeMillis())
    }

    @Synchronized
    fun drop(prefix: String) {
        if (prefix.isEmpty()) {
            entries.clear()
            return
        }
        val iter = entries.keys.iterator()
        while (iter.hasNext()) {
            if (iter.next().startsWith(prefix)) iter.remove()
        }
    }

    /** Keeps every answer under [prefix] to show, but marks it stale so the next view revalidates it. */
    @Synchronized
    fun expire(prefix: String) {
        entries.replaceAll { key, entry -> if (key.startsWith(prefix)) Entry(entry.value, 0L) else entry }
    }

    /** Coalesces concurrent fetches for the same [key] into one network call. */
    @Suppress("UNCHECKED_CAST")
    suspend fun <T> fetchCoalesced(key: String, block: suspend () -> T): Result<T> {
        val existing = inflight[key]
        if (existing != null) return existing.await() as Result<T>
        val created = CompletableDeferred<Result<Any?>>()
        val winner = inflight.putIfAbsent(key, created)
        if (winner != null) return winner.await() as Result<T>
        return try {
            val result = attempt { block() }
            result.onSuccess { put(key, it) }
            created.complete(result as Result<Any?>)
            result
        } finally {
            inflight.remove(key, created)
        }
    }

    @Synchronized
    internal fun size(): Int = entries.size
}

/**
 * Like [load], but through [Cache]: a kept answer shows immediately with zero stale-key flash
 * when [key] changes, and an entry older than [maxAgeMs] revalidates in the background. A failed
 * refresh keeps the cached answer on screen; only a first load surfaces the failure.
 */
@Composable
fun <T> cached(
    key: String,
    refresh: Any? = null,
    maxAgeMs: Long = 5 * 60_000L,
    block: suspend () -> T,
): State<Result<T>?> {
    // Re-keyed on `key` so changing keys immediately seeds from the new key's cache entry
    // instead of flashing the previous key's value for one frame.
    val state = remember(key) { mutableStateOf(Cache.peekOrNull<T>(key)) }
    LaunchedEffect(key, refresh) {
        val kept = Cache.peekOrNull<T>(key)
        state.value = kept
        if (kept != null && Cache.fresh(key, maxAgeMs)) return@LaunchedEffect
        val fetched = Cache.fetchCoalesced(key, block)
        if (fetched.isSuccess || kept == null) state.value = fetched
    }
    return state
}
