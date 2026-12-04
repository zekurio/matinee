package dev.matinee.proto

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.core.app.NotificationCompat
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.ApiError
import dev.matinee.core.AppText
import dev.matinee.core.Artwork
import dev.matinee.core.MediaItem
import dev.matinee.core.PROFILE_LOCKED
import dev.matinee.core.Segment
import dev.matinee.core.Server
import dev.matinee.core.ServerAccount
import dev.matinee.core.signedAs
import dev.matinee.core.ServerText
import dev.matinee.core.episodeCode
import dev.matinee.core.formatBytes
import dev.matinee.core.load
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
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
import java.util.UUID
import java.util.concurrent.TimeUnit

/**
 * One thing kept on the phone: an episode or a film, the bytes of it, and where the transfer is.
 *
 * [kind] is "original" for the file as it is on the server, fetched with byte ranges, or "device"
 * for a version the server makes from [spec], fetched as `init.mp4` and numbered segments.
 * [segment] is the next segment to fetch (-1 until `init.mp4` is in) and [bytes] how much of the
 * file is safely written, so a transfer that stops picks up where it was. [estimatedBytes] is the
 * server's estimate for a device version and the real size for an original.
 *
 * A download belongs to the account and profile that started it ([accountId], [profileId]), and
 * only that profile sees it: see [DownloadStore.owns]. Two profiles can each keep the same item, so
 * an entry is known by its [key], not its [itemId].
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
    val accountId: String? = null,
    /** The profile it downloads as, so a switch while it runs doesn't change whose it is. */
    val profileId: String? = null,
    val kind: String = "device",
    val spec: JsonObject? = null,
    /** What was picked, for the list: "1080p · 10 Mbps", "Original", "For this device". */
    val quality: String? = null,
    /** Which file of the title, when it has several: "4K · Dolby Vision". */
    val version: String? = null,
    val segment: Int = -1,
    val wifiOnly: Boolean = false,
    /** Where an episode sits in its show, so the list can sort and group it. Older entries lack them. */
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeName: String? = null,
    /** The title's own picture, for the row that stands for the whole show. */
    val titleArt: Artwork? = null,
    /** This download's own id. Null for one from before profiles, whose key is its item id. */
    val id: String? = null,
    /** About how long a device version's segments are, from the server's plan. Older entries lack it. */
    val segmentSeconds: Double? = null,
) {
    /** What the store knows this download by. */
    val key: String get() = id ?: itemId

    /**
     * How far along the transfer is, from 0 and short of 1 until it's done. A device version counts
     * its segments against the runtime, since the server's size for it is a guess from bit rates and
     * the bytes can run past it. Anything else counts bytes. Null with nothing to measure against.
     */
    val fraction: Float?
        get() {
            val seconds = segmentSeconds?.takeIf { it > 0 }
            val runtime = durationSeconds?.takeIf { it > 0 }
            val done = when {
                seconds != null && runtime != null -> segment.coerceAtLeast(0) * seconds / runtime
                estimatedBytes > 0 -> bytes.toDouble() / estimatedBytes
                else -> return null
            }
            return done.toFloat().coerceIn(0f, MAX_FRACTION)
        }

    /**
     * The whole size to show: the server's guess while the bytes stay under it, then what the
     * segments so far point to. Null once the bytes pass a guess with no segments to go by.
     */
    val expectedBytes: Long?
        get() {
            if (bytes <= estimatedBytes) return estimatedBytes.takeIf { it > 0 }
            if (segmentSeconds == null) return null
            val done = fraction?.takeIf { it > 0f } ?: return null
            return (bytes / done).toLong()
        }

    private companion object {
        /** Where the bar waits for the last piece, so it never reads 100 % with a transfer still going. */
        const val MAX_FRACTION = 0.99f
    }
}

/** What the download sheet hands over: which file, and what to make of it. */
class DownloadRequest(
    val item: MediaItem,
    val kind: String,
    val spec: JsonObject?,
    val estimatedBytes: Long,
    val quality: String,
    val version: String?,
)

/**
 * The downloads on this phone: the index in `filesDir/downloads/index.json`, the files beside it,
 * and one WorkManager job per transfer.
 *
 * The server decides what a download holds. The sheet asks `downloads.resolve` and hands the spec
 * it answered to [start] as it came; this only moves bytes. Jobs run in the foreground with a
 * notification, wait for the network they're allowed (Wi-Fi only, if asked), outlive the app, and
 * pick up after a restart where the last one stopped.
 */
object DownloadStore {
    const val QUEUED = "queued"
    const val DOWNLOADING = "downloading"
    const val DONE = "done"
    const val FAILED = "failed"

    private const val INDEX_NAME = "index.json"
    private const val INDEX_TEMP = "index.json.tmp"
    /** At the default importance, so a transfer has its icon in the status bar; made silent. */
    private const val CHANNEL = "transfers"

    /** The first channel, at low importance, which put transfers among the silent notifications. */
    private const val OLD_CHANNEL = "downloads"
    private const val PROGRESS_MS = 250L
    private const val NOTIFY_MS = 1_000L
    private const val SAVE_MS = 2_000L
    private const val BUFFER = 64 * 1024

    /** A connection that drops is tried again with growing waits; this many times in all. */
    private const val MAX_ATTEMPTS = 8

    /** The server changed its copy under us (404, 409, 416): start that many times over, then stop. */
    private const val MAX_RESTARTS = 2

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var appContext: Context? = null
    private var folder: File? = null

    /**
     * Every profile's downloads, newest first. Compose reads this; every change happens on the main
     * thread. Screens read [activeEntries] instead: a profile only sees its own.
     */
    private val entries: SnapshotStateList<DownloadEntry> = mutableStateListOf()

    /** The downloads of the account and profile the app shows now, newest first. */
    val activeEntries: List<DownloadEntry> get() = entries.filter(::owns)

    /**
     * Whether [entry] belongs to the account and profile the app shows now. A download from before
     * profiles ([DownloadEntry.profileId] null) or accounts ([DownloadEntry.accountId] null) is the
     * primary profile's: no other profile sees it, a kid's least of all.
     */
    fun owns(entry: DownloadEntry): Boolean {
        val account = Accounts.active ?: return false
        if ((entry.accountId ?: account.id) != account.id) return false
        val shown = account.profileId
        val primary = account.profiles.firstOrNull { it.isPrimary }?.id
        return when (entry.profileId) {
            // An account whose profiles aren't known yet can't show it's on the primary one.
            null -> shown == null || shown == primary
            shown -> true
            // No profile picked here leaves the server on the primary one.
            else -> shown == null && entry.profileId == primary
        }
    }

    /**
     * Reads the index and hands WorkManager any transfer that wasn't finished. Idempotent: the app
     * and a job that starts first can both call it.
     */
    fun init(context: Context) {
        if (appContext != null) return
        val app = context.applicationContext
        val dir = File(app.filesDir, "downloads").apply { mkdirs() }
        appContext = app
        folder = dir
        load(dir)
        sweep(dir)
        entries.filter { it.state == QUEUED || it.state == DOWNLOADING }.forEach { enqueue(app, it, ExistingWorkPolicy.KEEP) }
    }

    /** Deletes what no entry claims: a file a crash or a removal mid-write left behind. */
    private fun sweep(dir: File) {
        val kept = entries.flatMap { listOf(File(it.path).name, File(it.path).name + ".part") }.toSet() + INDEX_NAME + INDEX_TEMP
        dir.listFiles()?.filter { it.isFile && it.name !in kept }?.forEach { it.delete() }
    }

    /** Starts a download of [request]'s file, unless it's already here or on its way. */
    fun start(context: Context, request: DownloadRequest) {
        init(context)
        val item = request.item
        // Stamped with who asks, so only that account's profile sees it.
        val account = Accounts.active ?: return
        val mine = activeEntries.filter { it.itemId == item.id }
        if (mine.any { it.state != FAILED }) return
        val dir = folder ?: return
        // A failed try of the same item goes, files and all, for the new one.
        mine.forEach { drop(context, it) }
        val id = UUID.randomUUID().toString()
        val entry = DownloadEntry(
            itemId = item.id,
            titleId = item.title.id,
            name = item.title.name,
            subtitle = subtitleFor(item),
            art = item.episode?.still ?: item.title.images.backdrop ?: item.title.images.poster,
            serverId = null,
            path = File(dir, "$id.${if (request.kind == "original") item.container ?: "mkv" else "mp4"}").absolutePath,
            bytes = 0,
            estimatedBytes = request.estimatedBytes,
            durationSeconds = item.durationSeconds,
            state = QUEUED,
            accountId = account.id,
            profileId = account.profileId,
            kind = request.kind,
            spec = request.spec,
            quality = request.quality,
            version = request.version,
            wifiOnly = DevicePrefs.downloadWifiOnly,
            seasonNumber = item.seasonNumber,
            episodeNumber = item.episodeNumber,
            episodeName = item.episode?.name ?: item.label?.title,
            titleArt = item.title.images.backdrop ?: item.title.images.poster,
            id = id,
        )
        entries.add(0, entry)
        save()
        enqueue(context, entry, ExistingWorkPolicy.REPLACE)
    }

    /** Tries a failed download again, from where it stopped. */
    fun retry(context: Context, key: String) {
        init(context)
        val entry = entries.firstOrNull { it.key == key } ?: return
        if (entry.state != FAILED) return
        mutate(key) { it.copy(state = QUEUED, error = null) }
        save()
        enqueue(context, entry, ExistingWorkPolicy.REPLACE)
    }

    /**
     * Downloads on their way out: the list hides them while the undo snackbar shows, and they are
     * only deleted once it goes. In memory only, so a restart in between keeps them.
     */
    val leaving: SnapshotStateList<String> = mutableStateListOf()

    /** Hides the downloads [keys] names until [restore] brings them back or [remove] deletes them. */
    fun hide(keys: Collection<String>) {
        leaving.addAll(keys.filterNot { it in leaving })
    }

    fun restore(keys: Collection<String>) {
        leaving.removeAll(keys.toSet())
    }

    /** Stops the transfer, deletes the file, tells the server to forget its copy, and drops the entry. */
    fun remove(context: Context, key: String) {
        leaving.remove(key)
        init(context)
        drop(context, entries.firstOrNull { it.key == key } ?: return)
    }

    /** The active profile's download of [itemId], if it has one. */
    fun entryFor(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId && owns(it) }

    private fun drop(context: Context, entry: DownloadEntry) {
        entries.removeAll { it.key == entry.key }
        save()
        WorkManager.getInstance(context).cancelUniqueWork(work(entry.key))
        scope.launch {
            File(entry.path).delete()
            File("${entry.path}.part").delete()
            val account = accountFor(entry)
            if (entry.serverId != null && account != null) forget(account, entry.serverId)
        }
    }

    private fun work(key: String) = "download:$key"

    /** The account a download goes through, acting as the profile that started it. */
    private fun accountFor(entry: DownloadEntry): ServerAccount? =
        (Accounts.all.firstOrNull { it.id == entry.accountId } ?: Accounts.active.takeIf { entry.accountId == null })
            ?.let { account ->
                if (account.pinnedProfileId != null) account
                else {
                    val target = entry.profileId ?: account.profiles.firstOrNull { it.isPrimary }?.id
                    if (target != null) account.copy(activeProfileId = target) else account
                }
            }

    /** Re-enqueues queued downloads owned by the active profile (e.g. after unlocking its PIN). */
    fun resumeActive(context: Context) {
        entries.filter { owns(it) && it.state == QUEUED }.forEach { enqueue(context, it, ExistingWorkPolicy.KEEP) }
    }

    /** Whether [account]'s target profile is currently locked (e.g. switched away from a PIN profile). */
    private fun isLockedProfile(account: ServerAccount): Boolean {
        val pid = account.profileId ?: return false
        val hasPin = account.profiles.firstOrNull { it.id == pid }?.hasPin
            ?: Account.profiles.firstOrNull { it.id == pid && Accounts.activeId == account.id }?.hasPin
            ?: false
        if (!hasPin) return false
        return Api.needsPinLocally(account.id, pid) ||
            account.id != Accounts.activeId ||
            pid != Accounts.activeProfileId ||
            Account.locked
    }

    private fun enqueue(context: Context, entry: DownloadEntry, policy: ExistingWorkPolicy) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (entry.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresStorageNotLow(true)
            .build()
        val request = OneTimeWorkRequestBuilder<DownloadWorker>()
            .setInputData(workDataOf(DownloadWorker.ITEM to entry.key))
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .addTag("download")
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(work(entry.key), policy, request)
    }

    // ---- The transfer, run by DownloadWorker ----

    /** Thrown when the server won't give this download at all; trying again won't help. */
    private class Refused(message: String) : IOException(message)

    /** Thrown when the download's profile is PIN-locked right now; keep queued until unlocked. */
    private class Locked : IOException("Profile locked.")

    /** Thrown when the server's copy changed or went (404, 409, 416): start the download over. */
    private class Restart : IOException("The server's copy changed.")

    /**
     * The stream holds the line open between segments, so a read timeout means the server really
     * went. Its own client: the token is the download's account's, which may not be the one showing.
     */
    private val http by lazy {
        OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    }

    internal suspend fun transfer(worker: CoroutineWorker, key: String): androidx.work.ListenableWorker.Result {
        val entry = entries.firstOrNull { it.key == key } ?: return androidx.work.ListenableWorker.Result.success()
        if (entry.state == DONE) return androidx.work.ListenableWorker.Result.success()
        val account = accountFor(entry)
        if (account == null) {
            fail(key, AppText.get(R.string.downloads_error_sign_in))
            return androidx.work.ListenableWorker.Result.failure()
        }
        replace(key) { it.copy(state = DOWNLOADING, error = null) }
        save()
        val notifier = Notifier(worker, key)
        notifier.show(force = true)
        return try {
            if (entry.kind == "original") fetchOriginal(account, key, notifier) else fetchSegments(account, key, notifier)
            finish(account, key)
            androidx.work.ListenableWorker.Result.success()
        } catch (stopped: CancellationException) {
            // Removed, or the network it may use went away: WorkManager runs it again when it can.
            withContext(NonCancellable) {
                replace(key) { if (it.state == DOWNLOADING) it.copy(state = QUEUED) else it }
                save()
                // Removed with a piece in hand: its write came after the delete and made the file again.
                val removed = withContext(Dispatchers.Main) { entries.none { it.key == key } }
                if (removed) withContext(Dispatchers.IO) {
                    File(entry.path).delete()
                    File("${entry.path}.part").delete()
                }
            }
            throw stopped
        } catch (_: Locked) {
            // The profile that started this download is locked right now: leave it queued until unlocked.
            replace(key) { it.copy(state = QUEUED, error = null) }
            save()
            androidx.work.ListenableWorker.Result.success()
        } catch (refused: Refused) {
            fail(key, refused.message ?: AppText.get(R.string.downloads_error_cant_make))
            androidx.work.ListenableWorker.Result.failure()
        } catch (failure: IOException) {
            if (worker.runAttemptCount + 1 >= MAX_ATTEMPTS) {
                fail(key, AppText.get(R.string.downloads_error_connection))
                androidx.work.ListenableWorker.Result.failure()
            } else {
                replace(key) { it.copy(state = QUEUED) }
                save()
                androidx.work.ListenableWorker.Result.retry()
            }
        }
    }

    /** The file as it is: `/api/media/{id}/stream`, resumed with a byte range. */
    private suspend fun fetchOriginal(account: ServerAccount, key: String, notifier: Notifier) {
        val entry = entries.first { it.key == key }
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
                    if (length > 0) replace(key) { it.copy(estimatedBytes = start + length) }
                    copy(response.body.byteStream(), part, append, start, key, notifier)
                }
                // Asked past the end: what's here is the whole file.
                416 -> if (have <= 0) throw IOException("The server sent nothing.")
                401, 403 -> if (isLockedProfile(account)) throw Locked() else throw Refused(AppText.get(R.string.downloads_error_not_allowed))
                404 -> throw Refused(AppText.get(R.string.downloads_error_gone))
                else -> throw IOException("HTTP ${response.code}")
            }
        }
    }

    /**
     * A version the server makes: start it with the spec resolve gave, then `init.mp4` and each
     * segment in order, appending. Each written segment is synced and recorded before the next is
     * asked for, since the server deletes the ones behind the newest asked for.
     */
    private suspend fun fetchSegments(account: ServerAccount, key: String, notifier: Notifier) {
        var restarts = 0
        while (true) {
            var entry = entries.firstOrNull { it.key == key } ?: return
            val part = File("${entry.path}.part")
            try {
                if (entry.serverId == null) {
                    val spec = entry.spec ?: throw Refused(AppText.get(R.string.downloads_error_no_spec))
                    val started = postJson<DownloadStarted>(account, "/api/v1/media/${entry.itemId}/downloads", buildJsonObject { put("spec", spec) })
                    part.delete()
                    replace(key) {
                        it.copy(
                            serverId = started.id,
                            segment = -1,
                            bytes = 0,
                            estimatedBytes = started.plan?.estimatedBytes?.takeIf { b -> b > 0 } ?: it.estimatedBytes,
                            durationSeconds = started.plan?.durationSeconds ?: it.durationSeconds,
                            segmentSeconds = started.plan?.segmentSeconds?.takeIf { s -> s > 0 } ?: it.segmentSeconds,
                        )
                    }
                    save()
                    entry = entries.first { it.key == key }
                }
                val serverId = entry.serverId ?: return
                // Anything past the last recorded segment is half a segment from before: drop it.
                if (part.exists() && part.length() != entry.bytes) RandomAccessFile(part, "rw").use { it.setLength(entry.bytes) }
                if (entry.segment < 0) {
                    val bytes = fetchPiece(account, "/api/downloads/$serverId/init.mp4", notifier) ?: throw IOException("No init segment.")
                    writePiece(part, bytes, append = false)
                    replace(key) { it.copy(segment = 0, bytes = bytes.size.toLong()) }
                    save()
                }
                while (true) {
                    val current = entries.firstOrNull { it.key == key } ?: return
                    val response = fetchSegment(account, "/api/downloads/$serverId/${current.segment}.m4s", notifier) ?: return
                    writePiece(part, response.bytes, append = true)
                    replace(key) { it.copy(segment = it.segment + 1, bytes = it.bytes + response.bytes.size) }
                    save()
                    notifier.show()
                    if (response.last) return
                }
            } catch (gone: Restart) {
                restarts++
                if (restarts > MAX_RESTARTS) throw Refused(AppText.get(R.string.downloads_error_keeps_changing))
                replace(key) { it.copy(serverId = null, segment = -1, bytes = 0) }
                save()
            }
        }
    }

    private class Segment(val bytes: ByteArray, val last: Boolean)

    /** One segment, waiting out the server's 503s; null past the end (204). */
    private suspend fun fetchSegment(account: ServerAccount, path: String, notifier: Notifier): Segment? {
        while (true) {
            currentCoroutineContext().ensureActive()
            val request = Request.Builder().url(account.url + path).signedAs(account).build()
            var wait = 0L
            val segment = execute(request).use { response ->
                when (response.code) {
                    200 -> Segment(response.body.bytes(), response.header("X-Matinee-Last-Segment") == "1")
                    204 -> return null
                    // No turn in the server's queue yet; nothing was sent, so ask again when it says.
                    503 -> {
                        wait = retryAfter(response)
                        null
                    }
                    else -> refuse(account, response)
                }
            }
            if (segment != null) return segment
            notifier.waiting()
            delay(wait * 1_000L)
        }
    }

    private suspend fun fetchPiece(account: ServerAccount, path: String, notifier: Notifier): ByteArray? =
        fetchSegment(account, path, notifier)?.bytes

    private fun refuse(account: ServerAccount, response: Response): Nothing = when (response.code) {
        404, 409, 416 -> throw Restart()
        401, 403 -> if (isLockedProfile(account)) throw Locked() else throw Refused(AppText.get(R.string.downloads_error_not_allowed))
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
        // Stopping the job closes the socket, so a read waiting on the server ends at once.
        val guard = currentCoroutineContext()[kotlinx.coroutines.Job]?.invokeOnCompletion { call.cancel() }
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
                    if (message == PROFILE_LOCKED || isLockedProfile(account)) throw Locked()
                    throw Refused(AppText.get(R.string.downloads_error_not_allowed))
                }
                response.code in 400..499 -> throw Refused(
                    runCatching { Server.json.decodeFromString<ApiError>(text).message }.getOrNull()?.let(ServerText::translate)
                        ?: AppText.get(R.string.downloads_error_server_cant_make),
                )
                else -> throw IOException("HTTP ${response.code}")
            }
        }
    }

    /** Moves [stream] into [part], reporting as it goes. */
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
                    val now = System.currentTimeMillis()
                    if (now - lastReport >= PROGRESS_MS) {
                        lastReport = now
                        replace(key) { it.copy(bytes = written) }
                        notifier.show()
                    }
                    // So the list is right after a restart; resuming goes by the part's own size.
                    if (now - lastSave >= SAVE_MS) {
                        lastSave = now
                        save()
                    }
                }
                out.flush()
                out.fd.sync()
            }
        }
        replace(key) { it.copy(bytes = written) }
        save()
    }

    private suspend fun finish(account: ServerAccount, key: String) {
        val entry = entries.firstOrNull { it.key == key } ?: return
        val part = File("${entry.path}.part")
        val target = File(entry.path)
        if (!part.renameTo(target)) {
            target.delete()
            if (!part.renameTo(target)) throw IOException("The phone couldn't keep the file.")
        }
        replace(key) { it.copy(state = DONE, bytes = target.length(), estimatedBytes = target.length(), error = null) }
        save()
        // The server keeps nothing once it's here.
        entry.serverId?.let { forget(account, it) }
    }

    private suspend fun fail(key: String, message: String) {
        replace(key) { it.copy(state = FAILED, error = message) }
        save()
    }

    /** Tells the server to forget a download of its own. Best effort. */
    private fun forget(account: ServerAccount, downloadId: String) {
        runCatching {
            val request = Request.Builder()
                .url("${account.url}/api/v1/downloads/$downloadId")
                .signedAs(account)
                .delete()
                .build()
            http.newCall(request).execute().close()
        }
    }

    // ---- The notification ----

    /** The foreground notification for one transfer, refreshed at most once a second. */
    private class Notifier(private val worker: CoroutineWorker, private val key: String) {
        private var last = 0L

        suspend fun show(force: Boolean = false, waiting: Boolean = false) {
            val now = System.currentTimeMillis()
            if (!force && now - last < NOTIFY_MS) return
            last = now
            runCatching { worker.setForeground(foregroundInfo(worker.applicationContext, key, waiting)) }
        }

        suspend fun waiting() = show(force = true, waiting = true)
    }

    @Volatile
    private var channelMoved = false

    internal fun foregroundInfo(context: Context, key: String?, waiting: Boolean = false): ForegroundInfo {
        val manager = context.getSystemService(NotificationManager::class.java)
        // An app can't raise a channel's importance once it exists, so the low one goes for a new one.
        if (!channelMoved) {
            manager.deleteNotificationChannel(OLD_CHANNEL)
            channelMoved = true
        }
        // Creating it again only renames it, so its name follows the app's language.
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, AppText.get(R.string.downloads_channel), NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null, null)
                enableVibration(false)
                setShowBadge(false)
            },
        )
        val entry = key?.let { id -> entries.firstOrNull { it.key == id } }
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
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(entry?.let { e -> listOfNotNull(e.name, e.subtitle).joinToString(" · ") } ?: AppText.get(R.string.downloads_notification_downloading))
            .setContentText(text)
            .setProgress(100, percent, entry == null || waiting || fraction == null)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            // Android 12 holds a foreground service's notification back for 10 seconds otherwise.
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .setContentIntent(open)
            .build()
        val id = (key ?: "downloads").hashCode()
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(id, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(id, notification)
        }
    }

    // ---- The index ----

    @Serializable
    private data class DownloadIndex(val entries: List<DownloadEntry> = emptyList())

    private fun load(dir: File) {
        val saved = runCatching {
            Server.json.decodeFromString(DownloadIndex.serializer(), File(dir, INDEX_NAME).readText())
        }.getOrNull() ?: return
        // A file deleted from a file browser has no place in the list.
        val kept = saved.entries.filterNot { it.state == DONE && !File(it.path).exists() }
        entries.clear()
        entries.addAll(kept)
        // A part no entry points at is left from something removed mid-way.
        val parts = kept.map { "${it.path}.part" }.toSet()
        dir.listFiles { file -> file.name.endsWith(".part") }?.filter { it.absolutePath !in parts }?.forEach { it.delete() }
    }

    /** Writes the index beside the downloads, through a temp file so a crash can't halve it. */
    @Synchronized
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

    /** Changes one entry in place. Main thread only: jobs go through [replace]. */
    private fun mutate(key: String, change: (DownloadEntry) -> DownloadEntry) {
        val index = entries.indexOfFirst { it.key == key }
        if (index >= 0) entries[index] = change(entries[index])
    }

    /** Changes one entry on the main thread, so Compose sees it. */
    private suspend fun replace(key: String, change: (DownloadEntry) -> DownloadEntry) {
        withContext(Dispatchers.Main) { mutate(key, change) }
    }

    /** "S3 E3 · Low Tide" for an episode; a film has no subtitle, since its name says it all. */
    private fun subtitleFor(item: MediaItem): String? {
        if (item.seasonNumber == null && item.episodeNumber == null) return null
        val code = episodeCode(item) ?: item.label?.shortCode ?: item.label?.code
        return listOfNotNull(code, item.episode?.name ?: item.label?.title).joinToString(" · ").takeIf { it.isNotEmpty() }
    }

    @Serializable
    private data class DownloadPlanInfo(val estimatedBytes: Long = 0, val durationSeconds: Double? = null, val segmentSeconds: Double? = null)

    @Serializable
    private data class DownloadStarted(val id: String, val plan: DownloadPlanInfo? = null)
}

/** Runs one download in the foreground; [DownloadStore.transfer] does the work. */
class DownloadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val key = inputData.getString(ITEM) ?: return Result.failure()
        withContext(Dispatchers.Main) { DownloadStore.init(applicationContext) }
        return DownloadStore.transfer(this, key)
    }

    override suspend fun getForegroundInfo(): ForegroundInfo =
        DownloadStore.foregroundInfo(applicationContext, inputData.getString(ITEM))

    companion object {
        /** The entry's [DownloadEntry.key]. Still named "item": a job queued before keys holds the item id, which is its key. */
        const val ITEM = "item"
    }
}
