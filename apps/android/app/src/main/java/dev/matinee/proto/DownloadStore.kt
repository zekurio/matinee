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
import androidx.work.ListenableWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.ApiError
import dev.matinee.core.AppText
import dev.matinee.core.Artwork
import dev.matinee.core.Device
import dev.matinee.core.MediaItem
import dev.matinee.core.PROFILE_LOCKED
import dev.matinee.core.Segment
import dev.matinee.core.Server
import dev.matinee.core.ServerAccount
import dev.matinee.core.ServerText
import dev.matinee.core.VideoPreset
import dev.matinee.core.episodeCode
import dev.matinee.core.formatBytes
import dev.matinee.core.signedAs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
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
import java.util.concurrent.ConcurrentHashMap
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
 * A download of a whole season starts with no [spec], only the [wishes] it was asked with: the
 * queue asks `downloads.resolve` for each when its turn comes, so the plan is fresh.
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
    /**
     * The picture's size as the server names it, "1080p" or "4K": the file's own for an original,
     * the plan's for a version it makes. Null until the server has said, and on older entries.
     */
    val resolution: String? = null,
    /** Which file of the title, when it has several: "4K · Dolby Vision". */
    val version: String? = null,
    val segment: Int = -1,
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
    /** What `downloads.resolve` is asked with, when [spec] is still to come or has gone stale. */
    val wishes: JsonObject? = null,
    /** Intro, recap, and credits as the server marked them, so the player can skip them offline. */
    val segments: List<Segment> = emptyList(),
    /** When its batch joined the queue, which runs oldest first; episodes in one batch share it. */
    val queuedAt: Long = 0,
    /** When the server last said what this download holds; 0 while it hasn't. */
    val resolvedAt: Long = 0,
    /** For a film split into files, like CD1 and CD2. */
    val partNumber: Int? = null,
    /** Tries in a row that moved no bytes; past [DownloadStore]'s limit the download fails. */
    val attempts: Int = 0,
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

/**
 * What a sheet hands over: which file, and what to make of it. A season's episodes come with no
 * [spec], only [wishes]; the queue resolves each in its turn. [offline] is what resolve said for
 * playing it offline, when the sheet asked already.
 */
class DownloadRequest(
    val item: MediaItem,
    val kind: String,
    val spec: JsonObject?,
    val estimatedBytes: Long,
    /** The server's name for the picture's size, when the sheet knows it already; else the queue learns it. */
    val resolution: String?,
    val version: String?,
    val wishes: JsonObject? = null,
    val offline: DownloadOfflineInfo? = null,
)

// ---- What `downloads.resolve` answers: only what the sheets show and the queue hands on ----

@Serializable
internal data class Resolution(
    val status: String,
    val message: String? = null,
    /** Whether this phone can play the file as it is. */
    val originalPlays: Boolean = false,
    /** Handed to the download as it came, never rebuilt here. */
    val spec: JsonObject? = null,
    val plan: ResolvedPlan? = null,
    val choices: ResolvedChoices? = null,
    val offline: DownloadOfflineInfo? = null,
)

@Serializable
internal data class ResolvedPlan(
    val estimatedBytes: Long = 0,
    val video: ResolvedVideo? = null,
    val durationSeconds: Double? = null,
    val segmentSeconds: Double? = null,
)

@Serializable
internal data class ResolvedVideo(
    val mode: String = "copy",
    val height: Int? = null,
    val bitrate: Long? = null,
    /** "1080p", "4K": the server's name for what the download will hold. */
    val resolution: String? = null,
)

/** The presets the server can make of this file: its list, cut to what fits the source. */
@Serializable
internal data class ResolvedChoices(val presets: List<VideoPreset> = emptyList())

/** What the player needs offline: the marked segments, and the show's files in the order they play. */
@Serializable
data class DownloadOfflineInfo(val segments: List<Segment> = emptyList(), val episodes: List<String> = emptyList())

/** The wishes every download asks with, at [preset]; null lets the server pick for this phone. */
internal fun wishesJson(preset: VideoPreset?): JsonObject = buildJsonObject {
    // Segments are what let a stopped download carry on; they come as MP4.
    put("container", "mp4")
    if (preset == null) {
        put("preset", JsonNull)
    } else {
        putJsonObject("preset") {
            put("height", preset.height)
            put("bitrate", preset.bitrate)
        }
    }
    put("audio", "preferred")
    put("subtitles", "used")
}

// ---- Where an episode sits ----

/**
 * The code in a subtitle from before the entry kept its numbers: "S3 E10", or
 * "S3 F10" in German, with the no-break space the app puts between the halves.
 */
private val CODE = Regex("S(\\d+)[\\s ]+[EF](\\d+)")

internal val DownloadEntry.season: Int?
    get() = seasonNumber ?: subtitle?.let { CODE.find(it) }?.groupValues?.get(1)?.toIntOrNull()

internal val DownloadEntry.episode: Int?
    get() = episodeNumber ?: subtitle?.let { CODE.find(it) }?.groupValues?.get(2)?.toIntOrNull()

/** S3 E10 after S3 E9, which a compare of the text gets wrong; specials (season 0) first. */
internal val EpisodeOrder = compareBy<DownloadEntry>({ it.season ?: Int.MAX_VALUE }, { it.episode ?: Int.MAX_VALUE })

/**
 * Which episode of its show a file is, as the server's `episodeOf` has it, so its versions share
 * one: its numbers, or the file itself without them. Only ever compared within one title.
 */
internal fun episodeKey(itemId: String, season: Int?, episode: Int?, part: Int?): String = when {
    season == null || episode == null -> "file:$itemId"
    part != null -> "${season}x$episode:p$part"
    else -> "${season}x$episode"
}

internal val DownloadEntry.episodeKey: String get() = episodeKey(itemId, season, episode, partNumber)

internal val MediaItem.episodeKey: String
    get() = if (role == null || role == "main") episodeKey(id, seasonNumber, episodeNumber, partNumber) else "file:$id"

/**
 * The downloads on this phone: the index in `filesDir/downloads/index.json`, the files beside it,
 * and one WorkManager job that works through the queue, one transfer at a time.
 *
 * The server decides what a download holds. A sheet hands over the spec `downloads.resolve`
 * answered, or for a season only the wishes, which the queue resolves in each download's turn;
 * this only moves bytes. The job runs in the foreground with one notification, waits for the
 * network it's allowed (Wi-Fi only, if asked), outlives the app, and picks up after a restart
 * where the last transfer stopped.
 */
object DownloadStore {
    const val QUEUED = "queued"
    const val DOWNLOADING = "downloading"
    const val DONE = "done"
    const val FAILED = "failed"

    private const val INDEX_NAME = "index.json"
    private const val INDEX_TEMP = "index.json.tmp"

    /** Beside a download's file: how far it got, written after each piece instead of the whole index. */
    private const val AT = ".at"

    /** At the default importance, so a transfer has its icon in the status bar; made silent. */
    private const val CHANNEL = "transfers"

    /** The first channel, at low importance, which put transfers among the silent notifications. */
    private const val OLD_CHANNEL = "downloads"

    /** The one queue job's name and tag. */
    private const val WORK = "downloads"

    /** The tag of the one-job-per-download work older versions queued. */
    private const val OLD_WORK_TAG = "download"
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

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var appContext: Context? = null
    private var folder: File? = null

    /**
     * Every profile's downloads, newest first. Compose reads this; every change happens on the main
     * thread. Screens read [activeEntries] instead: a profile only sees its own.
     */
    private val entries: SnapshotStateList<DownloadEntry> = mutableStateListOf()

    /**
     * Each show's files in the order they play, as resolve last said, keyed by [orderKey]: what the
     * player steps through offline. Kept once per show rather than on every episode.
     */
    private val orders = ConcurrentHashMap<String, List<String>>()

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

    private fun orderKey(entry: DownloadEntry): String = "${entry.accountId.orEmpty()}/${entry.profileId.orEmpty()}/${entry.titleId}"

    private fun profileKey(entry: DownloadEntry): String = "${entry.accountId}/${entry.profileId}"

    /**
     * Reads the index and hands WorkManager the queue, if anything waits in it. Idempotent: the app
     * and a job that starts first can both call it. Main thread.
     */
    fun init(context: Context) {
        if (appContext != null) return
        val app = context.applicationContext
        val dir = File(app.filesDir, "downloads").apply { mkdirs() }
        appContext = app
        folder = dir
        load(dir)
        sweep(dir)
        // A new process has no queue running yet, so nothing is mid-transfer.
        entries.indices.forEach { i -> if (entries[i].state == DOWNLOADING) entries[i] = entries[i].copy(state = QUEUED) }
        val work = WorkManager.getInstance(app)
        // An older version queued a job per download; the one queue job does their work now.
        work.cancelAllWorkByTag(OLD_WORK_TAG)
        if (entries.any { it.state == QUEUED }) kick(app, ExistingWorkPolicy.KEEP)
    }

    /** Deletes what no entry claims: a file a crash or a removal mid-write left behind. */
    private fun sweep(dir: File) {
        val kept = entries.flatMap {
            val name = File(it.path).name
            listOf(name, "$name.part", "$name$AT")
        }.toSet() + INDEX_NAME + INDEX_TEMP
        dir.listFiles()?.filter { it.isFile && it.name !in kept }?.forEach { it.delete() }
    }

    /** Starts a download of [request]'s file, unless its episode is already here or on its way. */
    fun start(context: Context, request: DownloadRequest) = startAll(context, listOf(request))

    /**
     * Queues every one of [requests], in order, skipping an episode the active profile already
     * has or has on its way. A failed try of the same episode goes, files and all, for the new one,
     * and so does one waiting out its undo: asking again settles the removal. Main thread.
     */
    fun startAll(context: Context, requests: List<DownloadRequest>) {
        init(context)
        // Stamped with who asks, so only that account's profile sees it.
        val account = Accounts.active ?: return
        val dir = folder ?: return
        val now = System.currentTimeMillis()
        val mine = activeEntries
        val created = mutableListOf<DownloadEntry>()
        val replaced = mutableListOf<DownloadEntry>()
        requests.forEach { request ->
            val item = request.item
            val episode = item.episodeKey
            val same = mine.filter { it.titleId == item.title.id && (it.itemId == item.id || it.episodeKey == episode) }
            if (same.any { it.state != FAILED && it.key !in leaving }) return@forEach
            if (created.any { it.titleId == item.title.id && it.episodeKey == episode }) return@forEach
            replaced += same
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
                resolution = request.resolution,
                version = request.version,
                seasonNumber = item.seasonNumber,
                episodeNumber = item.episodeNumber,
                episodeName = item.episode?.name ?: item.label?.title,
                titleArt = item.title.images.backdrop ?: item.title.images.poster,
                id = id,
                wishes = request.wishes,
                segments = request.offline?.segments.orEmpty(),
                queuedAt = now,
                // What the sheet resolved already needn't be asked again.
                resolvedAt = if (request.spec != null || request.offline != null) now else 0L,
                partNumber = item.partNumber,
            )
            created += entry
            request.offline?.episodes?.takeIf { it.isNotEmpty() }?.let { orders[orderKey(entry)] = it }
        }
        if (created.isEmpty()) return
        discard(replaced)
        // Gone already, so the snackbar's undo or delete finds nothing of them.
        leaving.removeAll(replaced.map { it.key }.toSet())
        // Reversed so the first episode sits furthest down the list and [next] picks it first,
        // while every episode in the batch shares [queuedAt] for batch progress counts.
        entries.addAll(0, created.reversed())
        save()
        nudge(context)
    }

    /** Tries a failed download again, from where it stopped. */
    fun retry(context: Context, key: String) = retry(context, listOf(key))

    /** [retry] for many at once: one write of the index, one kick. Main thread. */
    fun retry(context: Context, keys: Collection<String>) {
        init(context)
        val set = keys.toSet()
        var changed = false
        entries.indices.forEach { i ->
            val entry = entries[i]
            if (entry.key in set && entry.state == FAILED) {
                entries[i] = entry.copy(state = QUEUED, error = null, attempts = 0)
                changed = true
            }
        }
        if (!changed) return
        save()
        nudge(context)
    }

    /**
     * Downloads on their way out: the list hides them while the undo snackbar shows, and they are
     * only deleted once it goes. In memory only, so a restart in between keeps them. The queue
     * passes over them; one already arriving carries on until it's deleted or brought back.
     */
    val leaving: SnapshotStateList<String> = mutableStateListOf()

    /** Hides the downloads [keys] names until [restore] brings them back or [remove] deletes them. */
    fun hide(keys: Collection<String>) {
        leaving.addAll(keys.filterNot { it in leaving })
    }

    fun restore(keys: Collection<String>) {
        leaving.removeAll(keys.toSet())
        // The queue may have stopped while these waited hidden.
        val context = appContext ?: return
        if (entries.any { it.key in keys && it.state == QUEUED }) nudge(context)
    }

    /** Stops the transfer, deletes the file, tells the server to forget its copy, and drops the entry. */
    fun remove(context: Context, key: String) = remove(context, listOf(key))

    /** [remove] for many at once: one write of the index, one cleanup. Main thread. */
    fun remove(context: Context, keys: Collection<String>) {
        val set = keys.toSet()
        leaving.removeAll(set)
        init(context)
        val gone = entries.filter { it.key in set }
        if (gone.isEmpty()) return
        discard(gone)
        save()
    }

    /** The active profile's download of [itemId], if it has one. */
    fun entryFor(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId && owns(it) }

    /**
     * The active profile's download of [item]'s episode that's here or on its way: of this file,
     * else of another version of it, since [startAll] keeps one version of an episode.
     */
    fun heldFor(item: MediaItem): DownloadEntry? {
        val held = entries.filter { it.titleId == item.title.id && it.state != FAILED && it.key !in leaving && owns(it) }
        return held.firstOrNull { it.itemId == item.id } ?: held.firstOrNull { it.episodeKey == item.episodeKey }
    }

    /**
     * Whether the queue is moving a download now, any profile's. The ones behind it wait their
     * turn, not for a network.
     */
    val transferring: Boolean get() = entries.any { it.state == DOWNLOADING }

    /**
     * Drops [gone] from the list, stops the one transferring if it's among them (only that
     * transfer: the queue goes on with the next), and deletes their files in the background.
     * Leaves the index for the caller to write.
     */
    private fun discard(gone: List<DownloadEntry>) {
        if (gone.isEmpty()) return
        val keys = gone.map { it.key }.toSet()
        entries.removeAll { it.key in keys }
        if (currentKey in keys) currentJob?.cancel()
        // A show with nothing left of it needs no order.
        gone.map(::orderKey).distinct().filter { order -> entries.none { orderKey(it) == order } }.forEach { orders.remove(it) }
        scope.launch {
            gone.forEach { entry ->
                deleteFiles(entry)
                val account = accountFor(entry)
                if (entry.serverId != null && account != null) forget(account, entry.serverId)
            }
        }
    }

    private fun deleteFiles(entry: DownloadEntry) {
        File(entry.path).delete()
        File("${entry.path}.part").delete()
        File("${entry.path}$AT").delete()
    }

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

    /** Starts the queue again for profiles that were locked (e.g. after unlocking a PIN). Main thread. */
    fun resumeActive(context: Context) {
        lockedProfiles.clear()
        if (entries.any { it.state == QUEUED }) nudge(context)
    }

    /**
     * Wi-Fi only was turned on or off: the queue starts again under the new rule. A transfer in
     * hand stops cleanly, back in the queue, and carries on from its last piece.
     */
    fun onWifiPreferenceChanged(context: Context) {
        init(context)
        if (entries.any { it.state == QUEUED || it.state == DOWNLOADING }) kick(context, ExistingWorkPolicy.REPLACE)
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

    /** After something someone did: runs the queue now, unless it's running and will get to it. */
    private fun nudge(context: Context) {
        // Replacing an idle job also drops a long wait between retries.
        if (!running) kick(context, ExistingWorkPolicy.REPLACE)
    }

    private fun kick(context: Context, policy: ExistingWorkPolicy) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (DevicePrefs.downloadWifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresStorageNotLow(true)
            .build()
        val request = OneTimeWorkRequestBuilder<DownloadWorker>()
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .addTag(WORK)
            .build()
        WorkManager.getInstance(context).enqueueUniqueWork(WORK, policy, request)
    }

    // ---- The queue, run by DownloadWorker ----

    /** Thrown when the server won't give this download at all; trying again won't help. */
    private open class Refused(message: String) : IOException(message)

    /** The server turned the spec down (400): it may only be stale, so resolving again can help once. */
    private class Stale(message: String) : Refused(message)

    /** Thrown when the download's profile is PIN-locked right now; keep queued until unlocked. */
    private class Locked : IOException("Profile locked.")

    /** Thrown when the server's copy changed or went (404, 409, 416): start the download over. */
    private class Restart : IOException("The server's copy changed.")

    /** How one turn of the queue ended. */
    private enum class Outcome { DONE, FAILED, LOCKED, STALLED, REMOVED }

    /** One queue at a time: a replaced job finishes stopping before the next one starts. */
    private val runLock = Mutex()

    /** Whether a job is working through the queue now. Main thread. */
    @Volatile
    private var running = false

    /** The download in hand, and its transfer, which removing it cancels on its own. Main thread. */
    @Volatile
    private var currentKey: String? = null
    private var currentJob: Job? = null

    /** Profiles whose PIN locked a download this run; the queue passes over them until [resumeActive]. */
    private val lockedProfiles = mutableSetOf<String>()

    /**
     * The stream holds the line open between segments, so a read timeout means the server really
     * went. Its own client: the token is the download's account's, which may not be the one showing.
     */
    private val http by lazy {
        OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    }

    /**
     * Works through the queue, oldest first, until nothing is left to run. A download whose
     * connection drops waits for the next pass; after two in a row, the whole queue waits for
     * WorkManager's backoff.
     */
    internal suspend fun run(worker: CoroutineWorker): ListenableWorker.Result = runLock.withLock {
        withContext(Dispatchers.Main) { running = true }
        try {
            val stalled = mutableSetOf<String>()
            var stalledInRow = 0
            while (true) {
                val entry = withContext(Dispatchers.Main) {
                    val next = next(stalled)
                    // Said in the same step as finding nothing, so a download added now kicks a new job.
                    if (next == null) {
                        running = false
                        currentKey = null
                    } else {
                        currentKey = next.key
                    }
                    next
                } ?: break
                when (turn(worker, entry.key)) {
                    Outcome.STALLED -> {
                        stalled += entry.key
                        stalledInRow++
                        if (stalledInRow >= MAX_STALLED_IN_ROW) {
                            withContext(Dispatchers.Main) {
                                running = false
                                currentKey = null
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
                running = false
                currentKey = null
                currentJob = null
            }
        }
    }

    /** The next download to run: queued, not on its way out, not stalled this pass, its profile unlocked. */
    private fun next(stalled: Set<String>): DownloadEntry? =
        entries.withIndex()
            .filter { (_, e) -> e.state == QUEUED && e.key !in leaving && e.key !in stalled && profileKey(e) !in lockedProfiles }
            // Oldest first; the list is newest first, so of two queued together the later one.
            .minWithOrNull(compareBy<IndexedValue<DownloadEntry>> { it.value.queuedAt }.thenByDescending { it.index })
            ?.value

    /** One download's turn: resolves it if it has to, moves its bytes, and says how it went. */
    private suspend fun turn(worker: CoroutineWorker, key: String): Outcome {
        val entry = entries.firstOrNull { it.key == key } ?: return Outcome.REMOVED
        if (entry.state == DONE) return Outcome.DONE
        val account = accountFor(entry)
        if (account == null) {
            fail(key, AppText.get(R.string.downloads_error_sign_in))
            return Outcome.FAILED
        }
        replace(key) { it.copy(state = DOWNLOADING, error = null) }
        save()
        val notifier = Notifier(worker)
        notifier.show(force = true)
        return try {
            coroutineScope {
                // Its own job, so removing this download stops it and not the queue.
                val transfer = async(start = CoroutineStart.LAZY) { transfer(account, key, notifier) }
                withContext(Dispatchers.Main) {
                    currentJob = transfer
                    if (entries.none { it.key == key }) transfer.cancel()
                }
                transfer.await()
            }
            Outcome.DONE
        } catch (_: CancellationException) {
            halt(entry)
        } catch (failure: IOException) {
            // Stopping closes the socket, and a closed socket throws as a dropped one would.
            if (!currentCoroutineContext().isActive || entries.none { it.key == key }) return halt(entry)
            when (failure) {
                is Locked -> {
                    // The profile that started this download is locked right now: leave it queued until unlocked.
                    withContext(Dispatchers.Main) { lockedProfiles += profileKey(entry) }
                    replace(key) { it.copy(state = QUEUED, error = null) }
                    save()
                    Outcome.LOCKED
                }
                is Refused -> {
                    fail(key, failure.message ?: AppText.get(R.string.downloads_error_cant_make))
                    Outcome.FAILED
                }
                else -> {
                    // Bytes that came in say the connection works; only tries that moved nothing count.
                    val attempts = if (notifier.advanced) 0 else (entries.firstOrNull { it.key == key }?.attempts ?: 0) + 1
                    if (attempts >= MAX_ATTEMPTS) {
                        fail(key, AppText.get(R.string.downloads_error_connection))
                        Outcome.FAILED
                    } else {
                        replace(key) { it.copy(state = QUEUED, attempts = attempts) }
                        entries.firstOrNull { it.key == key }?.let(::writeAt)
                        save()
                        Outcome.STALLED
                    }
                }
            }
        } catch (_: Exception) {
            // Anything else, like an answer that isn't the server's JSON, fails this download
            // alone, so the queue goes on. Cancellation was caught above.
            if (!currentCoroutineContext().isActive || entries.none { it.key == key }) return halt(entry)
            fail(key, AppText.get(R.string.downloads_error_server_cant_make))
            Outcome.FAILED
        } finally {
            withContext(NonCancellable + Dispatchers.Main) { currentJob = null }
        }
    }

    /**
     * A transfer that stopped part way: back in the queue, where it got to written down. When the
     * queue itself is stopping (the network it may use went, or the system's time limit came), that
     * goes on up and WorkManager runs it again; one download removed only ends its turn.
     */
    private suspend fun halt(entry: DownloadEntry): Outcome {
        val key = entry.key
        withContext(NonCancellable) {
            replace(key) { if (it.state == DOWNLOADING) it.copy(state = QUEUED) else it }
            entries.firstOrNull { it.key == key }?.let(::writeAt)
            save()
            // Removed with a piece in hand: its write came after the delete and made the file again.
            val removed = withContext(Dispatchers.Main) { entries.none { it.key == key } }
            if (removed) withContext(Dispatchers.IO) { deleteFiles(entry) }
        }
        currentCoroutineContext().ensureActive()
        return Outcome.REMOVED
    }

    private suspend fun transfer(account: ServerAccount, key: String, notifier: Notifier) {
        val entry = entries.firstOrNull { it.key == key } ?: return
        if (entry.kind == "original") {
            // Not needed to fetch the file, only to play it offline: the segments and the show's order.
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

    /**
     * Asks `downloads.resolve` what this download holds now, with the wishes it was queued with.
     * With [adoptPlan], the spec and plan become the download's; an original only keeps what
     * playing offline needs.
     */
    private suspend fun resolveSingle(account: ServerAccount, key: String, adoptPlan: Boolean) {
        val entry = entries.firstOrNull { it.key == key } ?: return
        val context = appContext ?: return
        val answer = postJson<List<Resolution>>(
            account,
            "/api/v1/downloads/resolve",
            buildJsonObject {
                putJsonArray("ids") { add(entry.itemId) }
                put("device", Device.json(context))
                put("wishes", entry.wishes ?: wishesJson(null))
            },
        ).firstOrNull() ?: throw Refused(AppText.get(R.string.downloads_nothing_to_download))
        if (answer.status != "ready" || (adoptPlan && answer.spec == null)) {
            throw Refused(answer.message?.let(ServerText::translate) ?: AppText.get(R.string.downloads_error_server_cant_make))
        }
        val now = System.currentTimeMillis()
        replace(key) {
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
        answer.offline?.episodes?.takeIf { it.isNotEmpty() }?.let { orders[orderKey(entry)] = it }
        save()
    }

    /** The file as it is: `/api/media/{id}/stream`, resumed with a byte range. */
    private suspend fun fetchOriginal(account: ServerAccount, key: String, notifier: Notifier) {
        val entry = entries.firstOrNull { it.key == key } ?: return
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
     * A version the server makes: resolve it if the queue has only its wishes, start it with the
     * spec, then `init.mp4` and each segment in order, appending. Each written segment is synced
     * and recorded before the next is asked for, since the server deletes the ones behind the
     * newest asked for.
     */
    private suspend fun fetchSegments(account: ServerAccount, key: String, notifier: Notifier) {
        var restarts = 0
        var resolvedAgain = false
        while (true) {
            var entry = entries.firstOrNull { it.key == key } ?: return
            val part = File("${entry.path}.part")
            try {
                if (entry.serverId == null) {
                    if (entry.spec == null) {
                        if (entry.wishes == null) throw Refused(AppText.get(R.string.downloads_error_no_spec))
                        resolveSingle(account, key, adoptPlan = true)
                        entry = entries.firstOrNull { it.key == key } ?: return
                    }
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
                            resolution = started.plan?.video?.resolution ?: it.resolution,
                        )
                    }
                    save()
                    entry = entries.firstOrNull { it.key == key } ?: return
                }
                val serverId = entry.serverId ?: return
                // Anything past the last recorded segment is half a segment from before: drop it.
                if (part.exists() && part.length() != entry.bytes) RandomAccessFile(part, "rw").use { it.setLength(entry.bytes) }
                if (entry.segment < 0) {
                    val bytes = fetchPiece(account, "/api/downloads/$serverId/init.mp4", notifier) ?: throw IOException("No init segment.")
                    writePiece(part, bytes, append = false)
                    replace(key) { it.copy(segment = 0, bytes = bytes.size.toLong()) }
                    notifier.advanced = true
                    entries.firstOrNull { it.key == key }?.let(::writeAt)
                }
                while (true) {
                    val current = entries.firstOrNull { it.key == key } ?: return
                    val response = fetchSegment(account, "/api/downloads/$serverId/${current.segment}.m4s", notifier) ?: return
                    writePiece(part, response.bytes, append = true)
                    replace(key) { it.copy(segment = it.segment + 1, bytes = it.bytes + response.bytes.size) }
                    notifier.advanced = true
                    // Only the sidecar: the whole index is written when the state changes.
                    entries.firstOrNull { it.key == key }?.let(::writeAt)
                    notifier.show()
                    if (response.last) return
                }
            } catch (stale: Stale) {
                // A spec from a while ago may no longer fit the server: ask once more with the wishes.
                val current = entries.firstOrNull { it.key == key } ?: return
                if (current.wishes == null || resolvedAgain || current.serverId != null) throw stale
                resolvedAgain = true
                replace(key) { it.copy(spec = null) }
                save()
            } catch (_: Restart) {
                restarts++
                if (restarts > MAX_RESTARTS) throw Refused(AppText.get(R.string.downloads_error_keeps_changing))
                // Starting over picks up what the server would make now, when there are wishes to ask with.
                replace(key) { it.copy(serverId = null, segment = -1, bytes = 0, spec = if (it.wishes != null) null else it.spec) }
                File("${entry.path}$AT").delete()
                save()
            }
        }
    }

    private class Piece(val bytes: ByteArray, val last: Boolean)

    /** One segment, waiting out the server's 503s; null past the end (204). */
    private suspend fun fetchSegment(account: ServerAccount, path: String, notifier: Notifier): Piece? {
        while (true) {
            currentCoroutineContext().ensureActive()
            val request = Request.Builder().url(account.url + path).signedAs(account).build()
            var wait = 0L
            val piece = execute(request).use { response ->
                when (response.code) {
                    200 -> Piece(response.body.bytes(), response.header("X-Matinee-Last-Segment") == "1")
                    204 -> return null
                    // No turn in the server's queue yet; nothing was sent, so ask again when it says.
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
                    if (message == PROFILE_LOCKED || isLockedProfile(account)) throw Locked()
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
                    notifier.advanced = true
                    val now = System.currentTimeMillis()
                    if (now - lastReport >= PROGRESS_MS) {
                        lastReport = now
                        replace(key) { it.copy(bytes = written) }
                        notifier.show()
                    }
                    // So the list is right after a restart; resuming goes by the part's own size.
                    if (now - lastSave >= SAVE_MS) {
                        lastSave = now
                        entries.firstOrNull { it.key == key }?.let(::writeAt)
                    }
                }
                out.flush()
                out.fd.sync()
            }
        }
        replace(key) { it.copy(bytes = written) }
        entries.firstOrNull { it.key == key }?.let(::writeAt)
    }

    private suspend fun finish(account: ServerAccount, key: String) {
        val entry = entries.firstOrNull { it.key == key } ?: return
        val part = File("${entry.path}.part")
        val target = File(entry.path)
        if (!part.renameTo(target)) {
            target.delete()
            if (!part.renameTo(target)) throw IOException("The phone couldn't keep the file.")
        }
        File("${entry.path}$AT").delete()
        replace(key) { it.copy(state = DONE, bytes = target.length(), estimatedBytes = target.length(), error = null, attempts = 0) }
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

    // ---- Offline, episode to episode ----

    /**
     * The download [step] files after [entry] in its show (-1 for the one before) that's here to
     * play: the active profile's, finished, with its file still on the phone. Goes by the show's
     * order as resolve gave it, or by season and episode when there's none yet, and steps past
     * other versions of the same episode.
     */
    fun neighbour(entry: DownloadEntry, step: Int): DownloadEntry? {
        val here = entries.filter { it.titleId == entry.titleId && it.state == DONE && owns(it) && File(it.path).exists() }
        val known = orders[orderKey(entry)]?.takeIf { entry.itemId in it }
        val order = known ?: here.sortedWith(EpisodeOrder).map { it.itemId }.distinct()
        val episode = entry.episodeKey
        var at = order.indexOf(entry.itemId)
        if (at < 0) return null
        while (true) {
            at += step
            val id = order.getOrNull(at) ?: return null
            val found = here.firstOrNull { it.itemId == id } ?: continue
            if (found.episodeKey != episode) return found
        }
    }

    // ---- The notification ----

    /**
     * The queue's foreground notification, refreshed at most once a second. Also notes whether
     * bytes came in during this transfer, which tells a dropped connection from a dead one.
     */
    private class Notifier(private val worker: CoroutineWorker) {
        private var last = 0L

        @Volatile
        var advanced = false

        suspend fun show(force: Boolean = false, waiting: Boolean = false) {
            val now = System.currentTimeMillis()
            if (!force && now - last < NOTIFY_MS) return
            last = now
            // Android 15 can refuse a foreground start after its time limit; the transfer goes on anyway.
            runCatching { worker.setForeground(foregroundInfo(worker.applicationContext, waiting)) }
        }

        suspend fun waiting() = show(force = true, waiting = true)
    }

    @Volatile
    private var channelMoved = false

    /** The one notification for the whole queue: the download in hand, and how many wait behind it. Never throws. */
    internal fun foregroundInfo(context: Context, waiting: Boolean = false): ForegroundInfo {
        val manager = context.getSystemService(NotificationManager::class.java)
        runCatching {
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
        }
        val builder = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            // Android 12 holds a foreground service's notification back for 10 seconds otherwise.
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        runCatching {
            val key = currentKey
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
            val more = entries.count { it.state == QUEUED && it.key !in leaving && it.key != key }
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

    // ---- The index ----

    @Serializable
    private data class DownloadIndex(
        val entries: List<DownloadEntry> = emptyList(),
        val orders: Map<String, List<String>> = emptyMap(),
    )

    private fun load(dir: File) {
        val saved = runCatching {
            Server.json.decodeFromString(DownloadIndex.serializer(), File(dir, INDEX_NAME).readText())
        }.getOrNull() ?: return
        // A file deleted from a file browser has no place in the list.
        val kept = saved.entries.filterNot { it.state == DONE && !File(it.path).exists() }.map(::adoptProgress)
        entries.clear()
        entries.addAll(kept)
        orders.clear()
        orders.putAll(saved.orders)
        // A part no entry points at is left from something removed mid-way.
        val parts = kept.map { "${it.path}.part" }.toSet()
        dir.listFiles { file -> file.name.endsWith(".part") }?.filter { it.absolutePath !in parts }?.forEach { it.delete() }
    }

    /** An unfinished download's sidecar is newer than the index when it says more is safely written. */
    private fun adoptProgress(entry: DownloadEntry): DownloadEntry {
        if (entry.state == DONE) return entry
        val at = runCatching { File("${entry.path}$AT").readText().trim().split(' ') }.getOrNull() ?: return entry
        val segment = at.getOrNull(0)?.toIntOrNull() ?: return entry
        val bytes = at.getOrNull(1)?.toLongOrNull() ?: return entry
        val part = File("${entry.path}.part")
        if (!part.exists() || bytes > part.length() || bytes <= entry.bytes) return entry
        return entry.copy(segment = segment, bytes = bytes)
    }

    /** Where [entry] got to, beside its file, through a temp file so a crash can't halve it. */
    private fun writeAt(entry: DownloadEntry) {
        runCatching {
            val temp = File("${entry.path}$AT.tmp")
            temp.writeText("${entry.segment} ${entry.bytes}")
            val target = File("${entry.path}$AT")
            if (!temp.renameTo(target)) {
                target.delete()
                if (!temp.renameTo(target)) temp.delete()
            }
        }
    }

    /** Writes the index beside the downloads, through a temp file so a crash can't halve it. */
    @Synchronized
    private fun save() {
        val dir = folder ?: return
        runCatching {
            val temp = File(dir, INDEX_TEMP)
            temp.writeText(Server.json.encodeToString(DownloadIndex.serializer(), DownloadIndex(entries.toList(), orders.toMap())))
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
    private data class DownloadPlanInfo(
        val estimatedBytes: Long = 0,
        val durationSeconds: Double? = null,
        val segmentSeconds: Double? = null,
        val video: ResolvedVideo? = null,
    )

    @Serializable
    private data class DownloadStarted(val id: String, val plan: DownloadPlanInfo? = null)
}

/** Works through the download queue in the foreground; [DownloadStore.run] does the work. */
class DownloadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        // A job an older version queued for one download; the queue job does its work now.
        if (inputData.getString(ITEM) != null) return Result.success()
        withContext(Dispatchers.Main) { DownloadStore.init(applicationContext) }
        return DownloadStore.run(this)
    }

    override suspend fun getForegroundInfo(): ForegroundInfo = DownloadStore.foregroundInfo(applicationContext)

    companion object {
        /** What an older version's one-download job carried: the entry's key. */
        const val ITEM = "item"
    }
}
