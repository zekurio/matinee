package dev.matinee.core

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.time.Instant

@Serializable
private data class OfflineProgressData(
    /** Last known resume position per `<accountId>/<profileId>/<itemId>`. */
    val positions: Map<String, Double> = emptyMap(),
    /** Queued plays waiting to sync to `POST /api/v1/playback/offline`, keyed by `<accountId>/<profileId>`. */
    val pending: Map<String, List<OfflinePlaybackPlay>> = emptyMap(),
)

/**
 * Persists local resume positions and queued watch sessions for offline downloads,
 * and uploads them to `POST /api/v1/playback/offline` when the active server answers.
 */
object OfflineProgressStore {
    private const val PREFS_NAME = "matinee_offline_progress"
    private const val KEY_DATA = "data"
    private const val MAX_QUEUED_PER_SCOPE = 200

    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))
    private var loaded = false
    private var data = OfflineProgressData()

    private fun scopeKey(accountId: String, profileId: String?): String =
        "$accountId/${profileId.orEmpty()}"

    private fun itemKey(accountId: String, profileId: String?, itemId: String): String =
        "${scopeKey(accountId, profileId)}/$itemId"

    @Synchronized
    private fun ensureLoaded() {
        if (loaded) return
        loaded = true
        val ctx = AppText.appContext ?: return
        val raw = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_DATA, null) ?: return
        data = runCatching { Server.json.decodeFromString<OfflineProgressData>(raw) }.getOrDefault(OfflineProgressData())
    }

    private fun persist(snapshot: OfflineProgressData) {
        val ctx = AppText.appContext ?: return
        ioScope.launch {
            ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_DATA, Server.json.encodeToString(snapshot))
                .apply()
        }
    }

    /** Saved local resume position for [itemId] under the active account/profile, or 0.0. */
    @Synchronized
    fun resumePosition(itemId: String): Double {
        ensureLoaded()
        val account = Accounts.active ?: return 0.0
        return data.positions[itemKey(account.id, account.profileId, itemId)] ?: 0.0
    }

    /** Records local playback progress and queues an offline play event when [closed] is true. */
    @Synchronized
    fun record(
        itemId: String,
        sessionId: String,
        startedAtIso: String,
        positionSeconds: Double,
        durationSeconds: Double?,
        playedSeconds: Double,
        closed: Boolean,
    ) {
        ensureLoaded()
        val account = Accounts.active ?: return
        val key = itemKey(account.id, account.profileId, itemId)
        val nextPositions = data.positions.toMutableMap()
        val finished = durationSeconds != null && durationSeconds > 0 && positionSeconds / durationSeconds >= 0.92
        if (finished || positionSeconds <= 1.0) {
            nextPositions.remove(key)
        } else {
            nextPositions[key] = positionSeconds
        }

        val nextPending = data.pending.toMutableMap()
        if (closed && (playedSeconds >= 1.0 || positionSeconds >= 1.0)) {
            val scope = scopeKey(account.id, account.profileId)
            val list = nextPending[scope].orEmpty().filterNot { it.sessionId == sessionId }.toMutableList()
            list += OfflinePlaybackPlay(
                sessionId = sessionId,
                itemId = itemId,
                startedAt = startedAtIso,
                endedAt = Instant.now().toString(),
                playedSeconds = playedSeconds.coerceAtLeast(0.0),
                positionSeconds = positionSeconds.coerceAtLeast(0.0),
                durationSeconds = durationSeconds?.takeIf { it > 0.0 },
            )
            nextPending[scope] = list.takeLast(MAX_QUEUED_PER_SCOPE)
        }

        data = OfflineProgressData(positions = nextPositions, pending = nextPending)
        persist(data)
    }

    /** Flushes any queued offline plays for the active account/profile to the server. */
    suspend fun syncActive() {
        val account = Accounts.active ?: return
        val scope = scopeKey(account.id, account.profileId)
        val batch = synchronized(this) {
            ensureLoaded()
            data.pending[scope].orEmpty()
        }
        if (batch.isEmpty()) return
        val result = attempt { Api.syncOfflinePlayback(batch) }
        if (result.isSuccess) {
            val uploadedIds = batch.map { it.sessionId }.toSet()
            val updated = synchronized(this) {
                val remaining = data.pending[scope].orEmpty().filterNot { it.sessionId in uploadedIds }
                val nextPending = data.pending.toMutableMap()
                if (remaining.isEmpty()) nextPending.remove(scope) else nextPending[scope] = remaining
                data = data.copy(pending = nextPending)
                data
            }
            persist(updated)
            Cache.expire("home")
            Cache.expire("title:")
        }
    }
}
