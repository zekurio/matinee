package dev.matinee.proto

import android.content.Context
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.snapshots.SnapshotStateList
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * One thing kept on the phone: an episode or a film, the bytes of it, and where the transfer is.
 *
 * [art] is what to draw beside it, [path] is the file that plays, and [serverId] is the server's
 * download, which `remove` tells the server to forget. [bytes] is how much is here now, across
 * [estimatedBytes], which the server worked out when it resolved the download.
 */
@Serializable
data class DownloadEntry(
    val itemId: String,
    val titleId: String,
    val name: String,
    val subtitle: String?,
    val art: Artwork?,
    val serverId: String?,
    val path: String,
    val bytes: Long,
    val estimatedBytes: Long,
    val durationSeconds: Double?,
    val state: String,
    val error: String? = null,
)

/**
 * The downloads on this phone: the index in `filesDir/downloads/index.json`, the files beside it,
 * and one transfer at a time from the queue.
 *
 * The server decides what a download holds. It resolves an item to a spec and a plan, the app
 * starts the download with that spec as it came, and then it only moves bytes: no track or quality
 * picking happens here.
 */
object DownloadStore {
    private const val QUEUED = "queued"
    private const val DOWNLOADING = "downloading"
    private const val DONE = "done"
    private const val FAILED = "failed"

    /** The list of entries, written beside the files so a restart keeps what's already here. */
    private const val INDEX_NAME = "index.json"
    private const val INDEX_TEMP = "index.json.tmp"

    /** Progress redraws often; the index is written every couple of seconds, not every read. */
    private const val PROGRESS_MS = 150L
    private const val SAVE_MS = 2_000L

    /** A 503 is the server asking us to come back; about ten minutes of it is enough. */
    private const val BUSY_TRIES = 60
    private const val MAX_WAIT_S = 30L

    private const val BUFFER = 64 * 1024

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Item ids waiting for their turn, one download at a time. */
    private val queue = Channel<String>(Channel.UNLIMITED)

    /** The transfer running for each item, so `remove` can stop it before it deletes the file. */
    private val running = ConcurrentHashMap<String, Job>()

    private var appContext: Context? = null
    private var folder: File? = null

    /** Newest first. Compose reads this; every change happens on the main thread. */
    val entries: SnapshotStateList<DownloadEntry> = mutableStateListOf()

    /**
     * Reads the index and starts the queue. Idempotent: the second call does nothing, so a screen
     * that mounts twice at once is safe. The index is a few kilobytes, so it lands on the first
     * frame rather than behind a spinner.
     */
    fun init(context: Context) {
        if (appContext != null) return
        val app = context.applicationContext
        val dir = File(app.filesDir, "downloads")
        dir.mkdirs()
        appContext = app
        folder = dir
        load(dir)
        scope.launch { work() }
    }

    /**
     * Queues [item] for download, unless it is already queued, downloading, or done. A failed
     * entry is replaced by a fresh attempt.
     */
    fun start(context: Context, item: MediaItem) {
        val dir = ensure(context)
        if (entries.any { it.itemId == item.id && it.state != FAILED }) return
        val entry = DownloadEntry(
            itemId = item.id,
            titleId = item.title.id,
            name = item.title.name,
            subtitle = subtitleFor(item),
            art = item.episode?.still ?: item.title.images.backdrop ?: item.title.images.poster,
            serverId = null, // Answered by `downloads.start`, below.
            path = File(dir, "${item.id}.mp4").absolutePath,
            bytes = 0,
            estimatedBytes = 0,
            durationSeconds = item.durationSeconds,
            state = QUEUED,
        )
        entries.removeAll { it.itemId == item.id }
        entries.add(0, entry)
        save()
        queue.trySend(item.id)
    }

    /** Tries a failed entry again from the start, asking the server to resolve it afresh. */
    fun retry(context: Context, itemId: String) {
        ensure(context)
        val entry = entries.firstOrNull { it.itemId == itemId } ?: return
        if (entry.state != FAILED) return
        mutate(entry.itemId) {
            it.copy(state = QUEUED, error = null, bytes = 0, estimatedBytes = 0, serverId = null)
        }
        save()
        queue.trySend(itemId)
    }

    /**
     * Stops the transfer if it is running, deletes the file and its part, tells the server to
     * forget its copy, and drops the entry.
     */
    fun remove(context: Context, itemId: String) {
        ensure(context)
        val entry = entries.firstOrNull { it.itemId == itemId } ?: return
        entries.removeAll { it.itemId == itemId }
        save()
        val transfer = running.remove(itemId)
        scope.launch {
            // The writer has to be done with the file before it goes.
            transfer?.cancelAndJoin()
            if (entry.path.isNotEmpty()) {
                File(entry.path).delete()
                File("${entry.path}.part").delete()
            }
            entry.serverId?.let(::forget)
        }
    }

    fun entryFor(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId }

    // ---- The index ----

    @Serializable
    private data class DownloadIndex(val entries: List<DownloadEntry> = emptyList())

    private fun load(dir: File) {
        val saved = runCatching {
            Server.json.decodeFromString(DownloadIndex.serializer(), File(dir, INDEX_NAME).readText())
        }.getOrNull() ?: return
        val kept = saved.entries.mapNotNull { entry ->
            when {
                // A file the person deleted from a file browser has no place in the list.
                entry.state == DONE && !File(entry.path).exists() -> null
                // The app stopped taking bytes mid-way, so this one needs a person's say-so.
                entry.state == QUEUED || entry.state == DOWNLOADING ->
                    entry.copy(state = FAILED, error = "Downloading stopped when the app closed.")
                else -> entry
            }
        }
        entries.clear()
        entries.addAll(kept)
        // A part file no entry points at is left over from a crash; nothing will finish it.
        dir.listFiles { file -> file.name.endsWith(".part") }?.forEach { it.delete() }
    }

    /** Writes the index beside the downloads, through a temp file so a crash can't halve it. */
    private fun save() {
        val dir = folder ?: return
        runCatching {
            val temp = File(dir, INDEX_TEMP)
            temp.writeText(Server.json.encodeToString(DownloadIndex.serializer(), DownloadIndex(entries.toList())))
            val target = File(dir, INDEX_NAME)
            if (!temp.renameTo(target)) {
                target.delete()
                if (!temp.renameTo(target)) temp.delete()
            }
        }
    }

    private fun ensure(context: Context): File {
        init(context)
        return folder ?: File(context.applicationContext.filesDir, "downloads")
    }

    // ---- The queue ----

    private suspend fun work() {
        for (itemId in queue) {
            val entry = entries.firstOrNull { it.itemId == itemId } ?: continue
            // A second tap, or a retry queued twice, is not a second download.
            if (entry.state != QUEUED) continue
            val transfer = scope.launch {
                try {
                    transfer(itemId)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    fail(itemId, failure.message ?: "The download stopped.")
                }
            }
            running[itemId] = transfer
            transfer.join()
            running.remove(itemId)
        }
    }

    /** One download: resolve it, start it, then stream its bytes to a `.part` file. */
    private suspend fun transfer(itemId: String) {
        val resolution = resolve(itemId)
        val spec = resolution.spec
        if (resolution.status != "ready" || spec == null) {
            fail(itemId, resolution.message ?: "Matinee can't make this download.")
            return
        }

        val started = Server.post<DownloadStarted>(
            "/media/$itemId/downloads",
            buildJsonObject { put("spec", spec) },
        )
        val estimate = started.plan?.estimatedBytes ?: 0
        replace(itemId) {
            it.copy(
                serverId = started.id,
                estimatedBytes = estimate.coerceAtLeast(0),
                durationSeconds = started.plan?.durationSeconds ?: it.durationSeconds,
                bytes = 0,
                state = DOWNLOADING,
                error = null,
            )
        }
        save()

        val target = File(entries.firstOrNull { it.itemId == itemId }?.path ?: return)
        val part = File(target.parentFile, "${target.name}.part")
        target.parentFile?.mkdirs()

        val url = Server.url("/api/downloads/${started.id}/file.mp4")
        var busy = 0
        while (true) {
            currentCoroutineContext().ensureActive()
            val request = Request.Builder().url(url).build()
            val call = streamClient.newCall(request)
            // Stopping the download ends the job, and closing the socket ends a read that's waiting
            // on the server, so the file can be deleted without waiting out a timeout.
            val guard = currentCoroutineContext()[Job]?.invokeOnCompletion { call.cancel() }
            try {
                call.execute().use { response ->
                    when {
                        // No turn in the server's own queue yet: nothing was sent, so ask again later.
                        response.code == 503 -> {
                            busy++
                            if (busy > BUSY_TRIES) {
                                fail(itemId, "The server is busy with other downloads. Try again later.")
                                return
                            }
                            part.delete()
                            // Waiting moves no bytes, so the screen goes flat and says what it waits for.
                            replace(itemId) { it.copy(state = QUEUED) }
                            save()
                            val wait = (response.header("Retry-After")?.toLongOrNull() ?: 5L)
                                .coerceIn(1L, MAX_WAIT_S)
                            delay(wait * 1_000)
                            replace(itemId) { it.copy(state = DOWNLOADING) }
                            save()
                        }
                        response.code == 404 -> {
                            fail(itemId, "This download has expired. Download it again.")
                            return
                        }
                        response.code == 409 -> {
                            fail(itemId, "The server's copy changed. Download it again.")
                            return
                        }
                        response.code == 401 || response.code == 403 -> {
                            fail(itemId, "You can't download this.")
                            return
                        }
                        !response.isSuccessful -> {
                            fail(itemId, "The download failed (HTTP ${response.code}).")
                            return
                        }
                        else -> {
                            part.delete()
                            val saved = copyBytes(response.body.byteStream(), part, itemId)
                            // The server sends the file as it makes it, with no length to check
                            // against, so a stream that ends at once is the only wrong size we see.
                            if (saved <= 0) throw IOException("The server sent no data.")
                            if (!part.renameTo(target)) {
                                target.delete()
                                if (!part.renameTo(target)) {
                                    throw IOException("The phone couldn't keep the file.")
                                }
                            }
                            replace(itemId) {
                                it.copy(path = target.absolutePath, bytes = saved, state = DONE, error = null)
                            }
                            save()
                            return
                        }
                    }
                }
            } finally {
                guard?.dispose()
            }
        }
    }

    /** What the server makes of [itemId] for this phone, in the server's own words. */
    private suspend fun resolve(itemId: String): DownloadResolution = Server.post<List<DownloadResolution>>(
        "/downloads/resolve",
        buildJsonObject {
            putJsonArray("ids") { add(itemId) }
            put("device", Device.json())
            putJsonObject("wishes") {
                put("container", "mp4")
                putJsonObject("preset") {
                    put("height", 1080)
                    put("bitrate", 8_000_000)
                }
                put("audio", "preferred")
                put("subtitles", "used")
            }
        },
    ).firstOrNull { it.id == itemId } ?: throw IOException("The server had nothing to download.")

    /**
     * Moves [stream] into [part], reporting how much arrived. Returns the bytes written.
     *
     * There is no Content-Length, so the plan's estimate stands in for the total. A broken read
     * throws, and the queue marks the entry failed with what the error said.
     */
    private suspend fun copyBytes(stream: InputStream, part: File, itemId: String): Long {
        var written = 0L
        var lastReport = 0L
        var lastSave = System.currentTimeMillis()
        val buffer = ByteArray(BUFFER)
        FileOutputStream(part).use { out ->
            while (true) {
                currentCoroutineContext().ensureActive()
                val read = stream.read(buffer)
                if (read < 0) break
                out.write(buffer, 0, read)
                written += read
                val now = System.currentTimeMillis()
                if (now - lastReport >= PROGRESS_MS) {
                    lastReport = now
                    replace(itemId) { it.copy(bytes = written) }
                }
                if (now - lastSave >= SAVE_MS) {
                    lastSave = now
                    save()
                }
            }
            out.flush()
        }
        return written
    }

    private suspend fun fail(itemId: String, message: String) {
        val entry = entries.firstOrNull { it.itemId == itemId } ?: return
        if (entry.path.isNotEmpty()) File("${entry.path}.part").delete()
        replace(itemId) { it.copy(state = FAILED, error = message) }
        save()
    }

    /** Tells the server to forget a download of its own. Best effort: the file is already gone. */
    private fun forget(downloadId: String) {
        runCatching {
            val request = Request.Builder().url(Server.url("/api/v1/downloads/$downloadId")).delete().build()
            Server.http.newCall(request).execute().close()
        }
    }

    /**
     * The stream is the server making the file as it sends it. It holds the line open between
     * segments with keepalive boxes, so a read timeout means the server really has gone; it is
     * longer than [Server.http]'s, since a segment of an encode can take a while to come.
     */
    private val streamClient by lazy {
        Server.http.newBuilder().readTimeout(60, TimeUnit.SECONDS).build()
    }

    /** Changes one entry in place. Main thread only: the queue goes through [replace]. */
    private fun mutate(itemId: String, change: (DownloadEntry) -> DownloadEntry) {
        val index = entries.indexOfFirst { it.itemId == itemId }
        if (index >= 0) entries[index] = change(entries[index])
    }

    /** Changes one entry on the main thread, so Compose sees it. */
    private suspend fun replace(itemId: String, change: (DownloadEntry) -> DownloadEntry) {
        withContext(Dispatchers.Main) { mutate(itemId, change) }
    }

    /** "S3 E3 · Low Tide" for an episode; a film has no subtitle, since its name says it all. */
    private fun subtitleFor(item: MediaItem): String? {
        if (item.seasonNumber == null && item.episodeNumber == null) return null
        val code = if (item.seasonNumber != null && item.episodeNumber != null) {
            "S${item.seasonNumber} E${item.episodeNumber}"
        } else {
            item.label?.shortCode ?: item.label?.code
        }
        return listOfNotNull(code, item.episode?.name ?: item.label?.title).joinToString(" · ")
            .takeIf { it.isNotEmpty() }
    }

    // ---- What the server answers ----

    @Serializable
    private data class DownloadPlanInfo(val estimatedBytes: Long = 0, val durationSeconds: Double? = null)

    /** `downloads.resolve` answers one of these per item: ready with a spec, or unavailable. */
    @Serializable
    private data class DownloadResolution(
        val status: String,
        val id: String? = null,
        val message: String? = null,
        /** Handed back to `downloads.start` as it came, never rebuilt here. */
        val spec: JsonObject? = null,
        val plan: DownloadPlanInfo? = null,
    )

    @Serializable
    private data class DownloadStarted(
        val id: String,
        val itemId: String? = null,
        val fileName: String? = null,
        val plan: DownloadPlanInfo? = null,
    )
}
