package dev.matinee.proto

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.ListenableWorker
import androidx.work.WorkerParameters
import dev.matinee.core.ApiError
import dev.matinee.core.ApiPaths
import dev.matinee.core.AppText
import dev.matinee.core.Device
import dev.matinee.core.PROFILE_LOCKED
import dev.matinee.core.Server
import dev.matinee.core.ServerAccount
import dev.matinee.core.ServerText
import dev.matinee.core.formatBytes
import dev.matinee.core.signedAs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit

/** Works through the download queue in the foreground; [DownloadEngine.run] does the work. */
class DownloadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        withContext(Dispatchers.Main) { DownloadStore.init(applicationContext) }
        return DownloadEngine.run(this)
    }

    override suspend fun getForegroundInfo(): ForegroundInfo = DownloadEngine.foregroundInfo(applicationContext)
}

/**
 * Background transfer engine behind [DownloadWorker]. All reads of [DownloadStore] state go
 * through thread-safe immutable snapshots (`findEntry`, `snapshotEntries`, `snapshotLeaving`);
 * all UI mutations go through `DownloadStore.replace` on `Dispatchers.Main`.
 */
internal object DownloadEngine {
    private const val CHANNEL = "transfers"
    private const val NOTIFICATION_ID = 1001
    private const val PROGRESS_MS = 250L
    private const val NOTIFY_MS = 1_000L
    private const val SAVE_MS = 2_000L
    private const val BUFFER = 64 * 1024

    /** A download that moves no bytes is tried again this many times in all, then fails. */
    private const val MAX_ATTEMPTS = 8

    /** After this many downloads in a row move nothing, the connection is the trouble: wait, then go on. */
    private const val MAX_STALLED_IN_ROW = 2

    /** The server changed its copy under us (404, 409, 416): start that many times over, then stop. */
    private const val MAX_RESTARTS = 2

    private open class Refused(message: String) : IOException(message)
    private class Stale(message: String) : Refused(message)
    private class Locked : IOException("Profile locked.")
    private class Restart : IOException("The server's copy changed.")

    private enum class Outcome { DONE, FAILED, LOCKED, STALLED, REMOVED }

    private val http by lazy {
        OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    }

    suspend fun run(worker: CoroutineWorker): ListenableWorker.Result = DownloadStore.runLock.withLock {
        withContext(Dispatchers.Main) { DownloadStore.running = true }
        try {
            val stalled = mutableSetOf<String>()
            var stalledInRow = 0
            while (true) {
                val entry = withContext(Dispatchers.Main) {
                    val next = DownloadStore.nextQueued(stalled)
                    if (next == null) {
                        DownloadStore.running = false
                        DownloadStore.currentKey = null
                    } else {
                        DownloadStore.currentKey = next.key
                    }
                    next
                } ?: break
                when (turn(worker, entry.key)) {
                    Outcome.STALLED -> {
                        stalled += entry.key
                        stalledInRow++
                        if (stalledInRow >= MAX_STALLED_IN_ROW) {
                            withContext(Dispatchers.Main) {
                                DownloadStore.running = false
                                DownloadStore.currentKey = null
                            }
                            return@withLock ListenableWorker.Result.retry()
                        }
                    }
                    else -> stalledInRow = 0
                }
            }
            if (stalled.isNotEmpty()) ListenableWorker.Result.retry() else ListenableWorker.Result.success()
        } finally {
            withContext(NonCancellable + Dispatchers.Main) {
                DownloadStore.running = false
                DownloadStore.currentKey = null
                DownloadStore.currentJob = null
            }
        }
    }

    private suspend fun turn(worker: CoroutineWorker, key: String): Outcome {
        val entry = DownloadStore.findEntry(key) ?: return Outcome.REMOVED
        if (entry.state == DownloadStore.DONE) return Outcome.DONE
        val account = DownloadStore.accountFor(entry)
        if (account == null) {
            fail(key, AppText.get(R.string.downloads_error_sign_in))
            return Outcome.FAILED
        }
        DownloadStore.replace(key) { it.copy(state = DownloadStore.DOWNLOADING, error = null) }
        DownloadStore.saveNow()
        val notifier = Notifier(worker)
        notifier.show(force = true)
        return try {
            coroutineScope {
                val transfer = async(start = CoroutineStart.LAZY) { transfer(account, key, notifier) }
                withContext(Dispatchers.Main) {
                    DownloadStore.currentJob = transfer
                    if (!DownloadStore.exists(key)) transfer.cancel()
                }
                transfer.await()
            }
            Outcome.DONE
        } catch (_: CancellationException) {
            halt(entry)
        } catch (failure: IOException) {
            if (!currentCoroutineContext().isActive || !DownloadStore.exists(key)) return halt(entry)
            when (failure) {
                is Locked -> {
                    DownloadStore.lockedProfiles.add(DownloadStore.profileKey(entry))
                    DownloadStore.replace(key) { it.copy(state = DownloadStore.QUEUED, error = null) }
                    DownloadStore.saveNow()
                    Outcome.LOCKED
                }
                is Refused -> {
                    fail(key, failure.message ?: AppText.get(R.string.downloads_error_cant_make))
                    Outcome.FAILED
                }
                else -> {
                    val attempts = if (notifier.advanced) 0 else (DownloadStore.findEntry(key)?.attempts ?: 0) + 1
                    if (attempts >= MAX_ATTEMPTS) {
                        fail(key, AppText.get(R.string.downloads_error_connection))
                        Outcome.FAILED
                    } else {
                        DownloadStore.replace(key) { it.copy(state = DownloadStore.QUEUED, attempts = attempts) }
                        DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
                        DownloadStore.saveNow()
                        Outcome.STALLED
                    }
                }
            }
        } catch (_: Exception) {
            if (!currentCoroutineContext().isActive || !DownloadStore.exists(key)) return halt(entry)
            fail(key, AppText.get(R.string.downloads_error_server_cant_make))
            Outcome.FAILED
        } finally {
            withContext(NonCancellable + Dispatchers.Main) { DownloadStore.currentJob = null }
        }
    }

    private suspend fun halt(entry: DownloadEntry): Outcome {
        val key = entry.key
        withContext(NonCancellable) {
            DownloadStore.replace(key) { if (it.state == DownloadStore.DOWNLOADING) it.copy(state = DownloadStore.QUEUED) else it }
            DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
            DownloadStore.saveNow()
            if (!DownloadStore.exists(key)) withContext(Dispatchers.IO) { DownloadStore.deleteFiles(entry) }
        }
        currentCoroutineContext().ensureActive()
        return Outcome.REMOVED
    }

    private suspend fun transfer(account: ServerAccount, key: String, notifier: Notifier) {
        val entry = DownloadStore.findEntry(key) ?: return
        if (entry.kind == "original") {
            if (entry.resolvedAt == 0L && entry.wishes != null) {
                try {
                    resolveSingle(account, key, adoptPlan = false)
                } catch (stopped: CancellationException) {
                    throw stopped
                } catch (_: Exception) {
                }
            }
            fetchOriginal(account, key, notifier)
        } else {
            fetchSegments(account, key, notifier)
        }
        finish(account, key)
    }

    private suspend fun resolveSingle(account: ServerAccount, key: String, adoptPlan: Boolean) {
        val entry = DownloadStore.findEntry(key) ?: return
        val context = DownloadStore.appContext ?: return
        val answer = postJson<List<Resolution>>(
            account,
            "/api/v1${ApiPaths.DOWNLOADS_RESOLVE}",
            buildJsonObject {
                putJsonArray("ids") { add(entry.itemId) }
                put("device", Device.json(context, DevicePrefs.playerBackend))
                put("wishes", entry.wishes ?: wishesJson(null))
            },
        ).firstOrNull() ?: throw Refused(AppText.get(R.string.downloads_nothing_to_download))
        if (answer.status != "ready" || (adoptPlan && answer.spec == null)) {
            throw Refused(answer.message?.let(ServerText::translate) ?: AppText.get(R.string.downloads_error_server_cant_make))
        }
        val now = System.currentTimeMillis()
        DownloadStore.replace(key) {
            val plan = answer.plan
            if (adoptPlan) {
                it.copy(
                    spec = answer.spec,
                    estimatedBytes = plan?.estimatedBytes?.takeIf { b -> b > 0 } ?: it.estimatedBytes,
                    durationSeconds = plan?.durationSeconds ?: it.durationSeconds,
                    segmentSeconds = plan?.segmentSeconds?.takeIf { s -> s > 0 } ?: it.segmentSeconds,
                    resolution = plan?.video?.resolution ?: it.resolution,
                    segments = answer.offline?.segments ?: it.segments,
                    resolvedAt = now,
                )
            } else {
                it.copy(segments = answer.offline?.segments ?: it.segments, resolvedAt = now)
            }
        }
        answer.offline?.episodes?.takeIf { it.isNotEmpty() }?.let { DownloadStore.orders[DownloadStore.orderKey(entry)] = it }
        DownloadStore.saveNow()
    }

    private suspend fun fetchOriginal(account: ServerAccount, key: String, notifier: Notifier) {
        val entry = DownloadStore.findEntry(key) ?: return
        val part = File("${entry.path}.part")
        val have = if (part.exists()) part.length() else 0L
        val request = Request.Builder().url("${account.url}/api/media/${entry.itemId}/stream").signedAs(account)
        if (have > 0) request.header("Range", "bytes=$have-")
        execute(request.build()).use { response ->
            when (response.code) {
                200, 206 -> {
                    val append = response.code == 206
                    val start = if (append) have else 0L
                    val length = response.body.contentLength()
                    if (length > 0) DownloadStore.replace(key) { it.copy(estimatedBytes = start + length) }
                    copy(response.body.byteStream(), part, append, start, key, notifier)
                }
                416 -> if (have <= 0) throw IOException("The server sent nothing.")
                401, 403 -> if (DownloadStore.isLockedProfile(account)) throw Locked() else throw Refused(AppText.get(R.string.downloads_error_not_allowed))
                404 -> throw Refused(AppText.get(R.string.downloads_error_gone))
                else -> throw IOException("HTTP ${response.code}")
            }
        }
    }

    private suspend fun fetchSegments(account: ServerAccount, key: String, notifier: Notifier) {
        var restarts = 0
        var resolvedAgain = false
        while (true) {
            var entry = DownloadStore.findEntry(key) ?: return
            val part = File("${entry.path}.part")
            try {
                if (entry.serverId == null) {
                    if (entry.spec == null) {
                        if (entry.wishes == null) throw Refused(AppText.get(R.string.downloads_error_no_spec))
                        resolveSingle(account, key, adoptPlan = true)
                        entry = DownloadStore.findEntry(key) ?: return
                    }
                    val spec = entry.spec ?: throw Refused(AppText.get(R.string.downloads_error_no_spec))
                    val started = postJson<DownloadStarted>(account, "/api/v1/media/${entry.itemId}/downloads", buildJsonObject { put("spec", spec) })
                    part.delete()
                    DownloadStore.replace(key) {
                        it.copy(
                            serverId = started.id,
                            segment = -1,
                            bytes = 0,
                            estimatedBytes = started.plan?.estimatedBytes?.takeIf { b -> b > 0 } ?: it.estimatedBytes,
                            durationSeconds = started.plan?.durationSeconds ?: it.durationSeconds,
                            segmentSeconds = started.plan?.segmentSeconds?.takeIf { s -> s > 0 } ?: it.segmentSeconds,
                            resolution = started.plan?.video?.resolution ?: it.resolution,
                        )
                    }
                    DownloadStore.saveNow()
                    entry = DownloadStore.findEntry(key) ?: return
                }
                val serverId = entry.serverId ?: return
                if (part.exists() && part.length() != entry.bytes) RandomAccessFile(part, "rw").use { it.setLength(entry.bytes) }
                if (entry.segment < 0) {
                    val bytes = fetchPiece(account, "/api/downloads/$serverId/init.mp4", notifier) ?: throw IOException("No init segment.")
                    writePiece(part, bytes, append = false)
                    DownloadStore.replace(key) { it.copy(segment = 0, bytes = bytes.size.toLong()) }
                    notifier.advanced = true
                    DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
                }
                while (true) {
                    val current = DownloadStore.findEntry(key) ?: return
                    val response = fetchSegment(account, "/api/downloads/$serverId/${current.segment}.m4s", notifier) ?: return
                    writePiece(part, response.bytes, append = true)
                    DownloadStore.replace(key) { it.copy(segment = it.segment + 1, bytes = it.bytes + response.bytes.size) }
                    notifier.advanced = true
                    DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
                    notifier.show()
                    if (response.last) return
                }
            } catch (stale: Stale) {
                val current = DownloadStore.findEntry(key) ?: return
                if (current.wishes == null || resolvedAgain || current.serverId != null) throw stale
                resolvedAgain = true
                DownloadStore.replace(key) { it.copy(spec = null) }
                DownloadStore.saveNow()
            } catch (_: Restart) {
                restarts++
                if (restarts > MAX_RESTARTS) throw Refused(AppText.get(R.string.downloads_error_keeps_changing))
                DownloadStore.replace(key) { it.copy(serverId = null, segment = -1, bytes = 0, spec = if (it.wishes != null) null else it.spec) }
                File("${entry.path}${DownloadStore.AT}").delete()
                DownloadStore.saveNow()
            }
        }
    }

    private class Piece(val bytes: ByteArray, val last: Boolean)

    private suspend fun fetchSegment(account: ServerAccount, path: String, notifier: Notifier): Piece? {
        while (true) {
            currentCoroutineContext().ensureActive()
            val request = Request.Builder().url(account.url + path).signedAs(account).build()
            var wait = 0L
            val piece = execute(request).use { response ->
                when (response.code) {
                    200 -> Piece(response.body.bytes(), response.header("X-Matinee-Last-Segment") == "1")
                    204 -> return null
                    503 -> {
                        wait = retryAfter(response)
                        null
                    }
                    else -> refuse(account, response)
                }
            }
            if (piece != null) return piece
            notifier.waiting()
            delay(wait * 1_000L)
        }
    }

    private suspend fun fetchPiece(account: ServerAccount, path: String, notifier: Notifier): ByteArray? =
        fetchSegment(account, path, notifier)?.bytes

    private fun refuse(account: ServerAccount, response: Response): Nothing = when (response.code) {
        404, 409, 416 -> throw Restart()
        401, 403 -> if (DownloadStore.isLockedProfile(account)) throw Locked() else throw Refused(AppText.get(R.string.downloads_error_not_allowed))
        else -> throw IOException("HTTP ${response.code}")
    }

    private fun retryAfter(response: Response): Long = (response.header("Retry-After")?.toLongOrNull() ?: 5L).coerceIn(1L, 60L)

    private fun writePiece(part: File, bytes: ByteArray, append: Boolean) {
        FileOutputStream(part, append).use { out ->
            out.write(bytes)
            out.flush()
            out.fd.sync()
        }
    }

    private suspend fun execute(request: Request): Response = withContext(Dispatchers.IO) {
        val call = http.newCall(request)
        val guard = currentCoroutineContext()[Job]?.invokeOnCompletion { call.cancel() }
        try {
            call.execute()
        } finally {
            guard?.dispose()
        }
    }

    private suspend inline fun <reified T> postJson(account: ServerAccount, path: String, body: JsonObject): T {
        val request = Request.Builder()
            .url(account.url + path)
            .signedAs(account)
            .post(body.toString().toRequestBody("application/json".toMediaType()))
            .build()
        return execute(request).use { response ->
            val text = response.body.string()
            when {
                response.isSuccessful -> Server.json.decodeFromString<T>(text)
                response.code == 401 || response.code == 403 -> {
                    val message = runCatching { Server.json.decodeFromString<ApiError>(text).message }.getOrNull()
                    if (message == PROFILE_LOCKED || DownloadStore.isLockedProfile(account)) throw Locked()
                    throw Refused(AppText.get(R.string.downloads_error_not_allowed))
                }
                response.code in 400..499 -> {
                    val message = runCatching { Server.json.decodeFromString<ApiError>(text).message }.getOrNull()?.let(ServerText::translate)
                        ?: AppText.get(R.string.downloads_error_server_cant_make)
                    if (response.code == 400) throw Stale(message) else throw Refused(message)
                }
                else -> throw IOException("HTTP ${response.code}")
            }
        }
    }

    private suspend fun copy(stream: InputStream, part: File, append: Boolean, start: Long, key: String, notifier: Notifier) {
        var written = start
        var lastReport = 0L
        var lastSave = System.currentTimeMillis()
        val buffer = ByteArray(BUFFER)
        withContext(Dispatchers.IO) {
            FileOutputStream(part, append).use { out ->
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val read = stream.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                    written += read
                    notifier.advanced = true
                    val now = System.currentTimeMillis()
                    if (now - lastReport >= PROGRESS_MS) {
                        lastReport = now
                        DownloadStore.replace(key) { it.copy(bytes = written) }
                        notifier.show()
                    }
                    if (now - lastSave >= SAVE_MS) {
                        lastSave = now
                        DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
                    }
                }
                out.flush()
                out.fd.sync()
            }
        }
        DownloadStore.replace(key) { it.copy(bytes = written) }
        DownloadStore.findEntry(key)?.let(DownloadStore::writeAt)
    }

    private suspend fun finish(account: ServerAccount, key: String) {
        val entry = DownloadStore.findEntry(key) ?: return
        val part = File("${entry.path}.part")
        val target = File(entry.path)
        if (!part.renameTo(target)) {
            target.delete()
            if (!part.renameTo(target)) throw IOException("The phone couldn't keep the file.")
        }
        File("${entry.path}${DownloadStore.AT}").delete()
        DownloadStore.replace(key) { it.copy(state = DownloadStore.DONE, bytes = target.length(), estimatedBytes = target.length(), error = null, attempts = 0) }
        DownloadStore.saveNow()
        entry.serverId?.let { forget(account, it) }
    }

    private suspend fun fail(key: String, message: String) {
        DownloadStore.replace(key) { it.copy(state = DownloadStore.FAILED, error = message) }
        DownloadStore.saveNow()
    }

    /** Tells the server to forget a download of its own. Best effort. */
    fun forget(account: ServerAccount, downloadId: String) {
        runCatching {
            val request = Request.Builder()
                .url("${account.url}/api/v1/downloads/$downloadId")
                .signedAs(account)
                .delete()
                .build()
            http.newCall(request).execute().close()
        }
    }

    private class Notifier(private val worker: CoroutineWorker) {
        private var last = 0L

        @Volatile
        var advanced = false

        suspend fun show(force: Boolean = false, waiting: Boolean = false) {
            val now = System.currentTimeMillis()
            if (!force && now - last < NOTIFY_MS) return
            last = now
            runCatching { worker.setForeground(foregroundInfo(worker.applicationContext, waiting)) }
        }

        suspend fun waiting() = show(force = true, waiting = true)
    }

    /** The one notification for the whole queue: the download in hand, and how many wait behind it. Never throws. */
    fun foregroundInfo(context: Context, waiting: Boolean = false): ForegroundInfo {
        val manager = context.getSystemService(NotificationManager::class.java)
        runCatching {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, AppText.get(R.string.downloads_channel), NotificationManager.IMPORTANCE_DEFAULT).apply {
                    setSound(null, null)
                    enableVibration(false)
                    setShowBadge(false)
                },
            )
        }
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        runCatching {
            val key = DownloadStore.currentKey
            val snapshot = DownloadStore.snapshotEntries()
            val leaving = DownloadStore.snapshotLeaving()
            val entry = key?.let { id -> snapshot.firstOrNull { it.key == id } }
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            val fraction = entry?.fraction
            val percent = ((fraction ?: 0f) * 100).toInt()
            val total = entry?.expectedBytes
            val text = when {
                entry == null -> null
                waiting -> AppText.get(R.string.downloads_waiting_for_server)
                fraction != null && total != null -> AppText.get(R.string.downloads_progress, percent, formatBytes(entry.bytes), formatBytes(total))
                fraction != null -> AppText.get(R.string.downloads_progress_size, percent, formatBytes(entry.bytes))
                else -> formatBytes(entry.bytes)
            }
            val more = snapshot.count { it.state == DownloadStore.QUEUED && it.key !in leaving && it.key != key }
            builder
                .setContentTitle(entry?.let { e -> listOfNotNull(e.name, e.subtitle).joinToString(" · ") } ?: AppText.get(R.string.downloads_notification_downloading))
                .setContentText(text)
                .setProgress(100, percent, entry == null || waiting || fraction == null)
                .setContentIntent(open)
            if (more > 0) builder.setSubText(AppText.plural(R.plurals.downloads_more_queued, more, more))
        }
        val notification = builder.build()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(NOTIFICATION_ID, notification)
        }
    }

    @Serializable
    private data class DownloadPlanInfo(
        val estimatedBytes: Long = 0,
        val durationSeconds: Double? = null,
        val segmentSeconds: Double? = null,
        val video: ResolvedVideo? = null,
    )

    @Serializable
    private data class DownloadStarted(val id: String, val plan: DownloadPlanInfo? = null)
}
