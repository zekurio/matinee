package io.github.zekurio.matinee.downloads

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.PlaybackOfflineInputPlay
import io.github.zekurio.matinee.api.apiJson
import io.github.zekurio.matinee.api.readBoolean
import io.github.zekurio.matinee.api.readDouble
import io.github.zekurio.matinee.api.readList
import io.github.zekurio.matinee.api.readLong
import io.github.zekurio.matinee.api.readNullableDouble
import io.github.zekurio.matinee.api.readString
import io.github.zekurio.matinee.core.originKey
import io.github.zekurio.matinee.platform.KeyValueStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

data class PendingReport(
    val server: String,
    val itemId: String,
    val positionSeconds: Double,
    val durationSeconds: Double?,
    val completed: Boolean,
    val updatedAtMs: Long,
) {
    fun toJson(): JsonObject = buildJsonObject {
        put("server", JsonPrimitive(server))
        put("itemId", JsonPrimitive(itemId))
        put("positionSeconds", JsonPrimitive(positionSeconds))
        put("durationSeconds", durationSeconds?.let(::JsonPrimitive) ?: JsonNull)
        put("completed", JsonPrimitive(completed))
        put("updatedAtMs", JsonPrimitive(updatedAtMs))
    }

    companion object {
        fun fromJson(obj: JsonObject): PendingReport = PendingReport(
            server = readString(obj["server"]),
            itemId = readString(obj["itemId"]),
            positionSeconds = readDouble(obj["positionSeconds"]),
            durationSeconds = readNullableDouble(obj["durationSeconds"]),
            completed = readBoolean(obj["completed"]),
            updatedAtMs = readLong(obj["updatedAtMs"]),
        )
    }
}

class PendingProgressStore(private val prefs: KeyValueStore) {
    private val reportsMap = LinkedHashMap<String, PendingReport>()
    private val playsByServer = LinkedHashMap<String, MutableList<PlaybackOfflineInputPlay>>()

    private val _reports = MutableStateFlow<Map<String, PendingReport>>(emptyMap())
    val reports: StateFlow<Map<String, PendingReport>> = _reports.asStateFlow()

    init {
        load()
    }

    private fun key(server: String, itemId: String): String = "${originKey(server)}|$itemId"

    fun reportFor(server: String, itemId: String): PendingReport? = reportsMap[key(server, itemId)]

    fun record(report: PendingReport, play: PlaybackOfflineInputPlay?) {
        val norm = originKey(report.server)
        reportsMap[key(norm, report.itemId)] = report.copy(server = norm)
        if (play != null) {
            val list = playsByServer.getOrPut(norm) { mutableListOf() }
            list.removeAll { it.sessionId == play.sessionId }
            list.add(play)
        }
        persist()
        _reports.value = reportsMap.toMap()
    }

    fun clearItem(server: String, itemId: String) {
        val norm = originKey(server)
        reportsMap.remove(key(norm, itemId))
        playsByServer[norm]?.removeAll { it.itemId == itemId }
        persist()
        _reports.value = reportsMap.toMap()
    }

    suspend fun flush(server: String, api: MatineeApi) {
        val norm = originKey(server)
        val plays = playsByServer[norm]?.toList().orEmpty()
        if (plays.isNotEmpty()) {
            try {
                api.playback.offline(plays)
                playsByServer.remove(norm)
            } catch (apiError: ApiException) {
                if (apiError.status in 400..499) {
                    playsByServer.remove(norm)
                } else {
                    return
                }
            } catch (_: Throwable) {
                return
            }
        }
        val pendingReports = reportsMap.values.filter { it.server == norm }
        for (report in pendingReports) {
            try {
                api.playback.report(
                    itemId = report.itemId,
                    positionSeconds = report.positionSeconds,
                    durationSeconds = report.durationSeconds,
                    paused = true,
                    closed = true,
                )
                reportsMap.remove(key(norm, report.itemId))
            } catch (apiError: ApiException) {
                if (apiError.status in 400..499) {
                    reportsMap.remove(key(norm, report.itemId))
                } else {
                    break
                }
            } catch (_: Throwable) {
                break
            }
        }
        persist()
        _reports.value = reportsMap.toMap()
    }

    private fun load() {
        prefs.getString(KEY_REPORTS)?.let { raw ->
            runCatching {
                val arr = apiJson.parseToJsonElement(raw) as? JsonArray ?: return@let
                for (el in arr) {
                    val obj = el as? JsonObject ?: continue
                    val r = PendingReport.fromJson(obj)
                    reportsMap[key(r.server, r.itemId)] = r
                }
            }
        }
        prefs.getString(KEY_PLAYS)?.let { raw ->
            runCatching {
                val obj = apiJson.parseToJsonElement(raw) as? JsonObject ?: return@let
                for ((server, value) in obj) {
                    val list = readList(value, PlaybackOfflineInputPlay::fromJson).toMutableList()
                    if (list.isNotEmpty()) playsByServer[server] = list
                }
            }
        }
        _reports.value = reportsMap.toMap()
    }

    private fun persist() {
        val repJson = JsonArray(reportsMap.values.map { it.toJson() })
        prefs.putString(KEY_REPORTS, apiJson.encodeToString(JsonArray.serializer(), repJson))
        val playsJson = buildJsonObject {
            for ((server, list) in playsByServer) {
                if (list.isNotEmpty()) put(server, JsonArray(list.map { it.toJson() }))
            }
        }
        prefs.putString(KEY_PLAYS, apiJson.encodeToString(JsonObject.serializer(), playsJson))
    }

    companion object {
        private const val KEY_REPORTS = "matinee.pending_reports"
        private const val KEY_PLAYS = "matinee.pending_plays"
    }
}
