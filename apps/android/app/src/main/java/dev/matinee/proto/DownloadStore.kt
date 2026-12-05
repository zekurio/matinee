package dev.matinee.proto

import android.content.Context
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.Artwork
import dev.matinee.core.MediaItem
import dev.matinee.core.Segment
import dev.matinee.core.Server
import dev.matinee.core.ServerAccount
import dev.matinee.core.VideoPreset
import dev.matinee.core.episodeCode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import java.io.File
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
    val profileId: String? = null,
    val kind: String = "device",
    val spec: JsonObject? = null,
    val resolution: String? = null,
    val version: String? = null,
    val segment: Int = -1,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val episodeName: String? = null,
    val titleArt: Artwork? = null,
    val id: String? = null,
    val segmentSeconds: Double? = null,
    val wishes: JsonObject? = null,
    val segments: List<Segment> = emptyList(),
    val queuedAt: Long = 0,
    val resolvedAt: Long = 0,
    val partNumber: Int? = null,
    val attempts: Int = 0,
) {
    /** What the store knows this download by. */
    val key: String get() = id ?: itemId

    /** How far along the transfer is, from 0 and short of 1 until it's done. */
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

    /** The whole size to show: the server's guess while bytes stay under it, then extrapolated from segments. */
    val expectedBytes: Long?
        get() {
            if (bytes <= estimatedBytes) return estimatedBytes.takeIf { it > 0 }
            if (segmentSeconds == null) return null
            val done = fraction?.takeIf { it > 0f } ?: return null
            return (bytes / done).toLong()
        }

    private companion object {
        const val MAX_FRACTION = 0.99f
    }
}

/** What a sheet hands over: which file, and what to make of it. */
class DownloadRequest(
    val item: MediaItem,
    val kind: String,
    val spec: JsonObject?,
    val estimatedBytes: Long,
    val resolution: String?,
    val version: String?,
    val wishes: JsonObject? = null,
    val offline: DownloadOfflineInfo? = null,
)

@Serializable
internal data class Resolution(
    val status: String,
    val message: String? = null,
    val originalPlays: Boolean = false,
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
    val resolution: String? = null,
)

@Serializable
internal data class ResolvedChoices(val presets: List<VideoPreset> = emptyList())

/** What the player needs offline: the marked segments, and the show's files in the order they play. */
@Serializable
data class DownloadOfflineInfo(val segments: List<Segment> = emptyList(), val episodes: List<String> = emptyList())

/** The wishes every download asks with, at [preset]; null lets the server pick for this phone. */
internal fun wishesJson(preset: VideoPreset?): JsonObject = buildJsonObject {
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

private val CODE = Regex("S(\\d+)[\\s\u00A0]+[EF](\\d+)")

internal val DownloadEntry.season: Int?
    get() = seasonNumber ?: subtitle?.let { CODE.find(it) }?.groupValues?.get(1)?.toIntOrNull()

internal val DownloadEntry.episode: Int?
    get() = episodeNumber ?: subtitle?.let { CODE.find(it) }?.groupValues?.get(2)?.toIntOrNull()

/** S3 E10 after S3 E9; specials (season 0) first. */
internal val EpisodeOrder = compareBy<DownloadEntry>({ it.season ?: Int.MAX_VALUE }, { it.episode ?: Int.MAX_VALUE })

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
 * and one WorkManager job ([DownloadWorker]) that works through the queue one transfer at a time.
 *
 * UI state lives in [entries] and [leaving] (Main thread only); background threads read the
 * immutable volatile snapshots ([findEntry], [snapshotEntries], [snapshotLeaving]) and write
 * through [replace] and [save]/[saveNow] on a single-threaded IO dispatcher.
 */
object DownloadStore {
    const val QUEUED = "queued"
    const val DOWNLOADING = "downloading"
    const val DONE = "done"
    const val FAILED = "failed"

    private const val INDEX_NAME = "index.json"
    private const val INDEX_TEMP = "index.json.tmp"
    internal const val AT = ".at"
    private const val WORK = "downloads"

    private val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val persistDispatcher = Dispatchers.IO.limitedParallelism(1)
    private val persistScope = CoroutineScope(SupervisorJob() + persistDispatcher)

    @Volatile
    internal var appContext: Context? = null
        private set

    @Volatile
    private var folder: File? = null

    /** Every profile's downloads, newest first. Compose reads this on Main. */
    private val entries: SnapshotStateList<DownloadEntry> = mutableStateListOf()

    /** Immutable snapshots published on every mutation so worker threads never touch Compose state. */
    @Volatile
    private var entriesSnapshot: List<DownloadEntry> = emptyList()

    @Volatile
    private var leavingSnapshot: Set<String> = emptySet()

    /** Each show's files in the order they play, keyed by [orderKey]. */
    internal val orders = ConcurrentHashMap<String, List<String>>()

    /** One queue at a time: a replaced job finishes stopping before the next one starts. */
    internal val runLock = Mutex()

    @Volatile
    internal var running = false

    @Volatile
    internal var currentKey: String? = null

    @Volatile
    internal var currentJob: Job? = null

    /** Profiles whose PIN locked a download this run; cleared by [resumeActive]. */
    internal val lockedProfiles: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** Downloads hidden while the undo snackbar shows. Main thread. */
    val leaving: SnapshotStateList<String> = mutableStateListOf()

    /** The downloads of the account and profile the app shows now, newest first. */
    val activeEntries: List<DownloadEntry> get() = entries.filter(::owns)

    /** Whether the queue is moving a download now, any profile's. */
    val transferring: Boolean get() = entries.any { it.state == DOWNLOADING }

    private fun syncSnapshots() {
        entriesSnapshot = entries.toList()
        leavingSnapshot = leaving.toSet()
    }

    internal fun findEntry(key: String): DownloadEntry? = entriesSnapshot.firstOrNull { it.key == key }
    internal fun snapshotEntries(): List<DownloadEntry> = entriesSnapshot
    internal fun snapshotLeaving(): Set<String> = leavingSnapshot
    internal fun exists(key: String): Boolean = entriesSnapshot.any { it.key == key }

    /**
     * Whether [entry] belongs to the account and profile the app shows now.
     * Entries without a matching [DownloadEntry.accountId] are never shown to other accounts.
     */
    fun owns(entry: DownloadEntry): Boolean {
        val account = Accounts.active ?: return false
        if (entry.accountId != account.id) return false
        val shown = account.profileId
        val primary = account.profiles.firstOrNull { it.isPrimary }?.id
        return when (entry.profileId) {
            null -> shown == null || shown == primary
            shown -> true
            else -> shown == null && entry.profileId == primary
        }
    }

    internal fun orderKey(entry: DownloadEntry): String = "${entry.accountId.orEmpty()}/${entry.profileId.orEmpty()}/${entry.titleId}"
    internal fun profileKey(entry: DownloadEntry): String = "${entry.accountId}/${entry.profileId}"

    /** Reads the index and hands WorkManager the queue if anything waits. Idempotent. Main thread. */
    fun init(context: Context) {
        if (appContext != null) return
        val app = context.applicationContext
        val dir = File(app.filesDir, "downloads").apply { mkdirs() }
        appContext = app
        folder = dir
        load(dir)
        sweep(dir)
        entries.indices.forEach { i -> if (entries[i].state == DOWNLOADING) entries[i] = entries[i].copy(state = QUEUED) }
        syncSnapshots()
        if (entries.any { it.state == QUEUED }) kick(app, ExistingWorkPolicy.KEEP)
    }

    private fun sweep(dir: File) {
        val kept = entries.flatMap {
            val name = File(it.path).name
            listOf(name, "$name.part", "$name$AT")
        }.toSet() + INDEX_NAME + INDEX_TEMP
        dir.listFiles()?.filter { it.isFile && it.name !in kept }?.forEach { it.delete() }
    }

    fun start(context: Context, request: DownloadRequest) = startAll(context, listOf(request))

    /** Queues every one of [requests], skipping episodes the active profile already has or is fetching. Main thread. */
    fun startAll(context: Context, requests: List<DownloadRequest>) {
        init(context)
        val account = Accounts.active ?: return
        val dir = folder ?: return
        val now = System.currentTimeMillis()
        val mine = activeEntries
        val created = mutableListOf<DownloadEntry>()
        val replaced = mutableListOf<DownloadEntry>()
        requests.forEach { request ->
            val item = request.item
            val titleId = item.title?.id ?: item.id
            val titleName = item.title?.name ?: item.label?.title.orEmpty()
            val episode = item.episodeKey
            val same = mine.filter { it.titleId == titleId && (it.itemId == item.id || it.episodeKey == episode) }
            if (same.any { it.state != FAILED && it.key !in leaving }) return@forEach
            if (created.any { it.titleId == titleId && it.episodeKey == episode }) return@forEach
            replaced += same
            val id = UUID.randomUUID().toString()
            val entry = DownloadEntry(
                itemId = item.id,
                titleId = titleId,
                name = titleName,
                subtitle = subtitleFor(item),
                art = item.episode?.still ?: item.title?.images?.backdrop ?: item.title?.images?.poster,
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
                titleArt = item.title?.images?.backdrop ?: item.title?.images?.poster,
                id = id,
                wishes = request.wishes,
                segments = request.offline?.segments.orEmpty(),
                queuedAt = now,
                resolvedAt = if (request.spec != null || request.offline != null) now else 0L,
                partNumber = item.partNumber,
            )
            created += entry
            request.offline?.episodes?.takeIf { it.isNotEmpty() }?.let { orders[orderKey(entry)] = it }
        }
        if (created.isEmpty()) return
        discard(replaced)
        leaving.removeAll(replaced.map { it.key }.toSet())
        entries.addAll(0, created.reversed())
        syncSnapshots()
        save()
        nudge(context)
    }

    fun retry(context: Context, key: String) = retry(context, listOf(key))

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
        syncSnapshots()
        save()
        nudge(context)
    }

    fun hide(keys: Collection<String>) {
        leaving.addAll(keys.filterNot { it in leaving })
        syncSnapshots()
    }

    fun restore(keys: Collection<String>) {
        leaving.removeAll(keys.toSet())
        syncSnapshots()
        val context = appContext ?: return
        if (entries.any { it.key in keys && it.state == QUEUED }) nudge(context)
    }

    fun remove(context: Context, key: String) = remove(context, listOf(key))

    fun remove(context: Context, keys: Collection<String>) {
        val set = keys.toSet()
        leaving.removeAll(set)
        init(context)
        val gone = entries.filter { it.key in set }
        if (gone.isEmpty()) {
            syncSnapshots()
            return
        }
        discard(gone)
        syncSnapshots()
        save()
    }

    fun entryFor(itemId: String): DownloadEntry? = entries.firstOrNull { it.itemId == itemId && owns(it) }

    fun heldFor(item: MediaItem): DownloadEntry? {
        val titleId = item.title?.id
        val held = entries.filter { (titleId == null || it.titleId == titleId) && it.state != FAILED && it.key !in leaving && owns(it) }
        return held.firstOrNull { it.itemId == item.id } ?: held.firstOrNull { it.episodeKey == item.episodeKey }
    }

    private fun discard(gone: List<DownloadEntry>) {
        if (gone.isEmpty()) return
        val keys = gone.map { it.key }.toSet()
        entries.removeAll { it.key in keys }
        if (currentKey in keys) currentJob?.cancel()
        gone.map(::orderKey).distinct().filter { order -> entries.none { orderKey(it) == order } }.forEach { orders.remove(it) }
        ioScope.launch {
            gone.forEach { entry ->
                deleteFiles(entry)
                val account = accountFor(entry)
                if (entry.serverId != null && account != null) DownloadEngine.forget(account, entry.serverId)
            }
        }
    }

    internal fun deleteFiles(entry: DownloadEntry) {
        File(entry.path).delete()
        File("${entry.path}.part").delete()
        File("${entry.path}$AT").delete()
    }

    /** The account a download belongs to, acting as the profile that started it. */
    internal fun accountFor(entry: DownloadEntry): ServerAccount? =
        Accounts.all.firstOrNull { it.id == entry.accountId }
            ?.let { account ->
                if (account.pinnedProfileId != null) account
                else {
                    val target = entry.profileId ?: account.profiles.firstOrNull { it.isPrimary }?.id
                    if (target != null) account.copy(activeProfileId = target) else account
                }
            }

    fun resumeActive(context: Context) {
        lockedProfiles.clear()
        if (entries.any { it.state == QUEUED }) nudge(context)
    }

    fun onWifiPreferenceChanged(context: Context) {
        init(context)
        if (entries.any { it.state == QUEUED || it.state == DOWNLOADING }) kick(context, ExistingWorkPolicy.REPLACE)
    }

    internal fun isLockedProfile(account: ServerAccount): Boolean {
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

    private fun nudge(context: Context) {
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

    /** The next download to run: queued, not leaving, not stalled, its profile unlocked. */
    internal fun nextQueued(stalled: Set<String>): DownloadEntry? {
        val leavingSet = leavingSnapshot
        return entriesSnapshot.withIndex()
            .filter { (_, e) -> e.state == QUEUED && e.key !in leavingSet && e.key !in stalled && profileKey(e) !in lockedProfiles }
            .minWithOrNull(compareBy<IndexedValue<DownloadEntry>> { it.value.queuedAt }.thenByDescending { it.index })
            ?.value
    }

    /** The download [step] files after [entry] in its show (-1 for the one before) that's here to play. */
    fun neighbour(entry: DownloadEntry, step: Int): DownloadEntry? {
        val here = entriesSnapshot.filter { it.titleId == entry.titleId && it.state == DONE && owns(it) && File(it.path).exists() }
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
        val kept = saved.entries.filterNot { it.state == DONE && !File(it.path).exists() }.map(::adoptProgress)
        entries.clear()
        entries.addAll(kept)
        orders.clear()
        orders.putAll(saved.orders)
        syncSnapshots()
        val parts = kept.map { "${it.path}.part" }.toSet()
        dir.listFiles { file -> file.name.endsWith(".part") }?.filter { it.absolutePath !in parts }?.forEach { it.delete() }
    }

    private fun adoptProgress(entry: DownloadEntry): DownloadEntry {
        if (entry.state == DONE) return entry
        val at = runCatching { File("${entry.path}$AT").readText().trim().split(' ') }.getOrNull() ?: return entry
        val segment = at.getOrNull(0)?.toIntOrNull() ?: return entry
        val bytes = at.getOrNull(1)?.toLongOrNull() ?: return entry
        val part = File("${entry.path}.part")
        if (!part.exists() || bytes > part.length() || bytes <= entry.bytes) return entry
        return entry.copy(segment = segment, bytes = bytes)
    }

    internal fun writeAt(entry: DownloadEntry) {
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

    private fun writeIndex(dir: File, index: DownloadIndex) {
        runCatching {
            val temp = File(dir, INDEX_TEMP)
            temp.writeText(Server.json.encodeToString(DownloadIndex.serializer(), index))
            val target = File(dir, INDEX_NAME)
            if (!temp.renameTo(target)) {
                target.delete()
                if (!temp.renameTo(target)) temp.delete()
            }
        }
    }

    /** Queues an atomic index write off the Main thread. */
    internal fun save() {
        val dir = folder ?: return
        val index = DownloadIndex(entriesSnapshot, orders.toMap())
        persistScope.launch { writeIndex(dir, index) }
    }

    /** Writes the index on the single-threaded persistence dispatcher and waits until flushed. */
    internal suspend fun saveNow() {
        val dir = folder ?: return
        val index = DownloadIndex(entriesSnapshot, orders.toMap())
        withContext(persistDispatcher) { writeIndex(dir, index) }
    }

    /** Changes one entry on the main thread, publishing an immutable snapshot immediately. */
    internal suspend fun replace(key: String, change: (DownloadEntry) -> DownloadEntry) {
        withContext(Dispatchers.Main) {
            val index = entries.indexOfFirst { it.key == key }
            if (index >= 0) {
                entries[index] = change(entries[index])
                syncSnapshots()
            }
        }
    }

    private fun subtitleFor(item: MediaItem): String? {
        if (item.seasonNumber == null && item.episodeNumber == null) return null
        val code = episodeCode(item) ?: item.label?.shortCode ?: item.label?.code
        return listOfNotNull(code, item.episode?.name ?: item.label?.title).joinToString(" · ").takeIf { it.isNotEmpty() }
    }
}
