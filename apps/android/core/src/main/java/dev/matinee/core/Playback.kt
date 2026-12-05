package dev.matinee.core

import android.content.Context
import android.graphics.Typeface
import android.hardware.display.DisplayManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecInfo.VideoCapabilities
import android.media.MediaCodecList
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
// Display alone is the heading font in this package.
import android.view.Display as Screen
import android.view.accessibility.CaptioningManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.ui.CaptionStyleCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject
import okhttp3.Request
import java.time.Instant
import java.util.Locale
import java.util.UUID
import java.util.concurrent.TimeUnit

// ---- What playback.start answers. The server picks the method, tracks and URL; the app plays it. ----

@Serializable
data class AudioTrackDetail(
    val format: String? = null,
    val layout: String? = null,
    val channels: Int? = null,
)

@Serializable
data class AudioTrack(
    val index: Int,
    val label: String,
    val language: String? = null,
    val title: String? = null,
    val codec: String? = null,
    val format: String? = null,
    val channels: Int? = null,
    val layout: String? = null,
    val detail: AudioTrackDetail? = null,
    val primary: Boolean = false,
) {
    /** Formatted detail line matching web `audioDetail`: e.g. "E-AC-3 · 5.1". */
    fun detailText(): String? {
        val d = detail ?: return null
        val speakers = d.layout?.takeIf { it.isNotBlank() }
            ?: d.channels?.let { AppText.plural(R.plurals.player_channels, it, it) }
        val parts = listOfNotNull(d.format?.takeIf { it.isNotBlank() }, speakers)
        return parts.joinToString(" · ").ifEmpty { null }
    }
}

@Serializable
data class SubtitleTrack(
    val id: String,
    val label: String,
    val language: String? = null,
    val title: String? = null,
    val forced: Boolean = false,
    val sdh: Boolean = false,
    val default: Boolean = false,
    val source: String? = null,
    val format: String? = null,
    val delivery: String? = null,
)

@Serializable
data class QualityPreset(val id: String, val width: Int = 0, val height: Int = 0, val bitrate: Long = 0) {
    val label: String get() = formatQualityLabel(height, bitrate)
}

@Serializable
data class Segment(val kind: String, val start: Double, val end: Double)

@Serializable
data class Chapter(val title: String? = null, val startSeconds: Double, val endSeconds: Double)

@Serializable
data class PlaybackStart(
    val item: MediaItem,
    val method: String,
    val url: String,
    val hls: Boolean,
    val offset: Double,
    val start: Double,
    val position: Double,
    val audio: AudioTrack? = null,
    val convertedAudio: String? = null,
    val convertedVideo: String? = null,
    val standIn: AudioTrack? = null,
    val subtitle: SubtitleTrack? = null,
    val subtitleMode: String? = null,
    val subtitleUrl: String? = null,
    val audioTracks: List<AudioTrack> = emptyList(),
    val subtitleTracks: List<SubtitleTrack> = emptyList(),
    val quality: String = PlaybackQualities.ORIGINAL,
    val qualities: List<QualityPreset> = emptyList(),
    /** False when the account's bitrate limit rules out the original file. */
    val original: Boolean = true,
    val reasons: List<String> = emptyList(),
    val notice: PlaybackNotice? = null,
    /** The file before this one in its show, for the previous-episode button. */
    val previous: MediaItem? = null,
    val next: MediaItem? = null,
    /** Server-decided timestamp (seconds) where the Up Next overlay should appear. */
    val upNextAt: Double? = null,
    val segments: List<Segment> = emptyList(),
    val chapters: List<Chapter> = emptyList(),
) {
    /** The chapter [seconds] into the file falls in, by its title. */
    fun chapterAt(seconds: Double): String? = chapters.lastOrNull { seconds >= it.startSeconds }?.title

    /** The track selection currently playing, as a [TrackChoice]. */
    fun trackChoice(): TrackChoice = TrackChoice(
        audio = audio?.index,
        subtitleId = subtitle?.id,
        subtitlesOff = subtitle == null,
        quality = quality,
    )

    /**
     * When Up Next should appear in seconds: honors the server's [upNextAt],
     * falling back to credits start or 30s before end only for offline files
     * where the server did not supply [upNextAt].
     */
    fun upNextThreshold(duration: Double): Double? {
        if (next == null || duration <= 0.0) return null
        upNextAt?.let { return it.coerceIn(0.0, duration) }
        val credits = segments.firstOrNull { it.kind == MediaSegmentKinds.CREDITS }?.start
        return credits ?: (duration - 30.0).takeIf { it > 0.0 }
    }
}

@Serializable
data class PlaybackPresence(
    val graceSeconds: Int = 0,
    val control: PlaybackControlEvent? = null,
)

@Serializable
data class PlaybackSeek(val url: String, val offset: Double)

@Serializable
data class TrickplayImages(
    val key: String,
    val width: Int,
    val height: Int,
    val columns: Int,
    val rows: Int,
    val count: Int,
    val intervalSeconds: Double,
) {
    fun tileUrl(itemId: String, tile: Int) = "${Server.baseUrl}/api/media/$itemId/trickplay/$key/$tile.jpg"
}

@Serializable
private data class TrickplayStatus(val status: String, val images: TrickplayImages? = null)

/** What the viewer changed in the player, sent with the next start. Null fields leave it to the server. */
data class TrackChoice(val audio: Int? = null, val subtitleId: String? = null, val subtitlesOff: Boolean = false, val quality: String? = null)

/** A track exposed directly by ExoPlayer for offline downloaded playback. */
data class LocalTrackOption(
    val groupIndex: Int,
    val trackIndex: Int,
    val label: String,
    val selected: Boolean,
)

/** What this device decodes, in the contract's PlaybackDevice shape. */
@UnstableApi
object Device {
    private val decoders by lazy { MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder } }

    private val videoMimes = mapOf(
        "h264" to "video/avc", "hevc" to "video/hevc", "av1" to "video/av01", "vp9" to "video/x-vnd.on2.vp9",
        "vp8" to "video/x-vnd.on2.vp8", "mpeg2video" to "video/mpeg2", "mpeg4" to "video/mp4v-es",
    )
    private val audioMimes = mapOf(
        "aac" to "audio/mp4a-latm", "mp3" to "audio/mpeg", "mp2" to "audio/mpeg-L2", "opus" to "audio/opus",
        "vorbis" to "audio/vorbis", "flac" to "audio/flac", "alac" to "audio/alac", "ac3" to "audio/ac3",
        "eac3" to "audio/eac3", "ac4" to "audio/ac4", "dts" to "audio/vnd.dts", "truehd" to "audio/true-hd",
    )
    private val streamAudioOrder = listOf("opus", "aac", "mp3", "flac", "alac", "ac3", "eac3")
    private val encodable = listOf("av1", "hevc", "h264")

    private val surroundOutputs = setOf(
        AudioDeviceInfo.TYPE_HDMI,
        AudioDeviceInfo.TYPE_HDMI_ARC,
        AudioDeviceInfo.TYPE_HDMI_EARC,
    )

    private fun decodersFor(mime: String) = decoders.filter { info -> info.supportedTypes.any { it.equals(mime, true) } }

    val audio: List<String> by lazy {
        audioMimes.filter { (_, mime) ->
            decodersFor(mime).isNotEmpty() || (FfmpegLibrary.isAvailable() && FfmpegLibrary.supportsFormat(mime))
        }.keys.toList()
    }

    val streamAudio: List<String> by lazy { streamAudioOrder.filter { it == "aac" || it in audio } }

    private val dolbyVision by lazy { decodersFor("video/dolby-vision").isNotEmpty() }

    fun maxAudioChannels(context: Context): Int {
        val decoded = if ("ac3" in audio || "eac3" in audio) 6 else 2
        val manager = context.getSystemService(AudioManager::class.java) ?: return decoded
        val hdmi = runCatching {
            manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
                .filter { it.type in surroundOutputs }
                .maxOfOrNull { info -> info.channelCounts.maxOrNull() ?: 0 } ?: 0
        }.getOrDefault(0)
        return maxOf(decoded, hdmi.coerceAtMost(8))
    }

    fun screenHdr(context: Context): List<String>? {
        val types = runCatching {
            val display = context.getSystemService(DisplayManager::class.java)?.getDisplay(Screen.DEFAULT_DISPLAY)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) display?.mode?.supportedHdrTypes
            else @Suppress("DEPRECATION") display?.hdrCapabilities?.supportedHdrTypes
        }.getOrNull() ?: return null
        return types.toList().mapNotNull { type ->
            when (type) {
                Screen.HdrCapabilities.HDR_TYPE_DOLBY_VISION -> HdrFormats.DOLBY_VISION
                Screen.HdrCapabilities.HDR_TYPE_HDR10, Screen.HdrCapabilities.HDR_TYPE_HDR10_PLUS -> HdrFormats.HDR10
                Screen.HdrCapabilities.HDR_TYPE_HLG -> HdrFormats.HLG
                else -> null
            }
        }.distinct()
    }

    private fun tenBit(codec: String): Set<Int> = when (codec) {
        "hevc" -> setOf(CodecProfileLevel.HEVCProfileMain10, CodecProfileLevel.HEVCProfileMain10HDR10, CodecProfileLevel.HEVCProfileMain10HDR10Plus)
        "av1" -> setOf(CodecProfileLevel.AV1ProfileMain10, CodecProfileLevel.AV1ProfileMain10HDR10, CodecProfileLevel.AV1ProfileMain10HDR10Plus)
        "vp9" -> setOf(CodecProfileLevel.VP9Profile2, CodecProfileLevel.VP9Profile2HDR, CodecProfileLevel.VP9Profile2HDR10Plus)
        else -> emptySet()
    }

    private data class Limit(val codec: String, val width: Int, val height: Int, val tenBit: Boolean)

    private val video: List<Limit> by lazy {
        videoMimes.flatMap { (codec, mime) ->
            decodersFor(mime).flatMap { info ->
                val caps = runCatching { info.getCapabilitiesForType(mime) }.getOrNull() ?: return@flatMap emptyList()
                val sizes: VideoCapabilities = caps.videoCapabilities ?: return@flatMap emptyList()
                val ten = caps.profileLevels.any { it.profile in tenBit(codec) }
                val w = sizes.supportedWidths.upper
                val wh = runCatching { sizes.getSupportedHeightsFor(w).upper }.getOrDefault(sizes.supportedHeights.upper)
                val h = sizes.supportedHeights.upper
                val hw = runCatching { sizes.getSupportedWidthsFor(h).upper }.getOrDefault(sizes.supportedWidths.upper)
                listOf(Limit(codec, w, wh, ten), Limit(codec, hw, h, ten))
            }
        }.distinct()
    }

    fun json(context: Context): JsonObject = buildJsonObject {
        putJsonArray("containers") { listOf("mkv", "webm", "mp4", "m4v", "mov", "ts", "mpegts", "flv", "ogv", "ogg", "avi").forEach { add(it) } }
        putJsonArray("video") {
            video.forEach { limit ->
                add(buildJsonObject {
                    put("codec", limit.codec)
                    put("maxWidth", limit.width)
                    put("maxHeight", limit.height)
                    put("maxBitDepth", if (limit.tenBit) 10 else 8)
                    put("profiles", JsonNull)
                    put("maxLevel", JsonNull)
                    put("hdr", JsonNull)
                    if (dolbyVision) put("dolbyVisionProfiles", JsonNull)
                    else putJsonArray("dolbyVisionProfiles") { listOf(0, 1, 2, 3, 4, 6, 7, 8, 9, 10).forEach { add(it) } }
                })
            }
        }
        putJsonArray("audio") { (audio + "pcm_*").forEach { add(it) } }
        putJsonArray("streamAudio") { streamAudio.forEach { add(it) } }
        put("maxAudioChannels", maxAudioChannels(context))
        putJsonArray("encodeVideo") {
            (encodable.filter { c -> video.any { it.codec == c } } + listOf("h264")).distinct().forEach { add(it) }
        }
        screenHdr(context)?.let { formats -> putJsonArray("screenHdr") { formats.forEach { add(it) } } }
        put("hls", true)
        put("selectAudio", true)
        putJsonArray("subtitles") { add("webvtt") }
        putJsonArray("sidecarSubtitles") {}
        putJsonArray("embeddedSubtitles") { listOf("PGS", "VobSub", "DVB").forEach { add(it) } }
        put("language", Locale.getDefault().toLanguageTag().ifEmpty { "en" })
    }
}

/**
 * A file on the device that plays without the server, like a phone's download.
 * :core knows only what it shows and where it is; the app that made it says how
 * to read it.
 */
@UnstableApi
interface LocalMediaSource {
    val item: MediaItem
    val uri: Uri
    suspend fun prepare(context: Context): MediaSource? = null
    val segments: List<Segment> get() = emptyList()
    val upNextAt: Double? get() = null
    fun previous(): LocalMediaSource? = null
    fun next(): LocalMediaSource? = null
}

/**
 * One sitting with a file: asks the server how to play it, plays that in ExoPlayer, keeps the
 * file's own time (the source's time plus `offset`), reports progress (10s playing / 30s paused)
 * and offline plays, and listens for server playback control events (`stop` / `message`).
 */
@UnstableApi
class PlaybackController(
    context: Context,
    firstItemId: String,
    private val streamingQuality: () -> String? = { null },
    localSource: LocalMediaSource? = null,
    private val startFromBeginning: Boolean = false,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private var local: LocalMediaSource? = localSource
    private val appContext: Context = context.applicationContext
    private var sessionId = UUID.randomUUID().toString()
    private var sessionStartedAt = Instant.now().toString()
    private var itemId = firstItemId
    private var failed = mutableListOf<String>()
    private var choice = TrackChoice()
    private var reporter: Job? = null
    private var loadJob: Job? = null
    private var seekJob: Job? = null
    private var trickplayJob: Job? = null
    private var presenceJob: Job? = null
    private var localTrackSelectionOverridden = false
    private var released = false

    private var playedMs = 0L
    private var playingSince: Long? = null
    private var lastReportAt = 0L

    val player: ExoPlayer = ExoPlayer.Builder(
        context,
        DefaultRenderersFactory(context).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON),
    ).setMediaSourceFactory(
        DefaultMediaSourceFactory(context).setDataSourceFactory(
            DefaultDataSource.Factory(context, OkHttpDataSource.Factory(Server.http)),
        ),
    )
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
            true,
        )
        .setHandleAudioBecomingNoisy(true)
        .build()

    var start by mutableStateOf<PlaybackStart?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var adminNotice by mutableStateOf<PlaybackControlEvent?>(null)
        private set

    var serverSubtitle by mutableStateOf<String?>(null)
        private set
    var serverAudio by mutableStateOf<Int?>(null)
        private set
    var trickplay by mutableStateOf<TrickplayImages?>(null)
        private set

    /** True when playing an offline downloaded file from disk. */
    val isOffline: Boolean get() = local != null

    private var offset = 0.0

    init {
        player.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) = applyTracks(tracks)
            override fun onPlayerError(e: PlaybackException) {
                Log.w(TAG, "ExoPlayer error (method=${start?.method}, failed=$failed)", e)
                val method = start?.method
                if (local == null && method != null && method !in failed && failed.size < 2) {
                    failed += method
                    load(position = filePosition)
                } else {
                    error = e.message ?: AppText.get(R.string.player_failed)
                }
            }
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                val now = SystemClock.elapsedRealtime()
                if (isPlaying) {
                    playingSince = now
                } else {
                    playingSince?.let { playedMs += now - it }
                    playingSince = null
                    report(paused = true)
                }
            }
        })
        begin()
        // Report every 10s while playing and every 30s while paused so the server keeps
        // the playback session alive during pauses (contract-watching.ts).
        reporter = scope.launch {
            while (isActive) {
                delay(10_000)
                if (start == null) continue
                val now = SystemClock.elapsedRealtime()
                if (player.isPlaying) {
                    report(paused = false)
                } else if (now - lastReportAt >= PAUSED_HEARTBEAT_MS) {
                    report(paused = true)
                }
            }
        }
    }

    val filePosition: Double get() = offset + player.currentPosition.coerceAtLeast(0) / 1000.0

    val duration: Double get() = start?.item?.durationSeconds ?: (player.duration.takeIf { it > 0 }?.div(1000.0) ?: 0.0)

    val playedSeconds: Double
        get() = (playedMs + (playingSince?.let { SystemClock.elapsedRealtime() - it } ?: 0L)) / 1000.0

    fun dismissAdminNotice() {
        adminNotice = null
    }

    private fun begin() {
        val source = local
        if (source != null) playLocal(source) else load(position = if (startFromBeginning) 0.0 else null)
    }

    /** A file on the device: no server needed to play it, with local resume & offline progress recording. */
    private fun playLocal(source: LocalMediaSource) {
        loadJob?.cancel()
        seekJob?.cancel()
        trickplayJob?.cancel()
        presenceJob?.cancel()
        local = source
        localTrackSelectionOverridden = false
        itemId = source.item.id
        sessionStartedAt = Instant.now().toString()
        error = null
        failed.clear()
        val resume = if (startFromBeginning) 0.0 else OfflineProgressStore.resumePosition(source.item.id)
        val answer = PlaybackStart(
            item = source.item,
            method = PlaybackMethods.DIRECT,
            url = source.uri.toString(),
            hls = false,
            offset = 0.0,
            start = resume,
            position = resume,
            previous = source.previous()?.item,
            next = source.next()?.item,
            upNextAt = source.upNextAt,
            segments = source.segments,
        )
        start = answer
        loadJob = scope.launch(start = CoroutineStart.UNDISPATCHED) {
            val prepared = source.prepare(appContext)
            if (prepared == null) {
                play(answer.url, false, 0.0, resume, answer)
                return@launch
            }
            offset = 0.0
            player.setMediaSource(prepared, (resume * 1000).toLong())
            player.prepare()
            player.play()
        }
    }

    /** ExoPlayer audio tracks available during offline playback. */
    fun localAudioTracks(): List<LocalTrackOption> = localTracksOfType(C.TRACK_TYPE_AUDIO)

    /** ExoPlayer text/subtitle tracks available during offline playback. */
    fun localSubtitleTracks(): List<LocalTrackOption> = localTracksOfType(C.TRACK_TYPE_TEXT)

    private fun localTracksOfType(type: Int): List<LocalTrackOption> {
        val out = mutableListOf<LocalTrackOption>()
        player.currentTracks.groups.forEachIndexed { groupIndex, group ->
            if (group.type != type) return@forEachIndexed
            for (trackIndex in 0 until group.length) {
                val fmt = group.getTrackFormat(trackIndex)
                val lang = isoLanguageName(fmt.language)
                val name = listOfNotNull(fmt.label?.takeIf { it.isNotBlank() }, lang).distinct().joinToString(" · ")
                    .ifEmpty { "#${out.size + 1}" }
                out += LocalTrackOption(
                    groupIndex = groupIndex,
                    trackIndex = trackIndex,
                    label = name,
                    selected = group.isTrackSelected(trackIndex),
                )
            }
        }
        return out
    }

    /** Picks an audio or subtitle track directly on ExoPlayer during offline playback. */
    fun selectLocalTrack(type: Int, option: LocalTrackOption?) {
        if (local == null) return
        localTrackSelectionOverridden = true
        val builder = player.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
        if (option == null) {
            if (type == C.TRACK_TYPE_TEXT) builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        } else {
            val group = player.currentTracks.groups.getOrNull(option.groupIndex) ?: return
            if (type == C.TRACK_TYPE_TEXT) builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            builder.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, option.trackIndex))
        }
        player.trackSelectionParameters = builder.build()
    }

    fun choose(next: TrackChoice) {
        if (local != null) return
        start?.let { rememberPicks(it, next) }
        choice = next
        load(position = filePosition)
    }

    private fun rememberPicks(current: PlaybackStart, next: TrackChoice) {
        val audio = next.audio?.takeIf { it != current.audio?.index }
        val subtitleChanged = next.subtitleId != current.subtitle?.id || (next.subtitlesOff && current.subtitle != null)
        if (audio == null && !subtitleChanged) return
        val payload = buildJsonObject {
            audio?.let { put("audio", it) }
            if (subtitleChanged) {
                putJsonObject("subtitle") {
                    if (next.subtitleId != null) put("trackId", next.subtitleId) else put("trackId", JsonNull)
                }
            }
        }
        val id = current.item.id
        scope.launch {
            attempt {
                Server.call("/media/$id/tracks", payload.toString(), method = "PUT")
            }
        }
    }

    fun playNext() {
        local?.let { source ->
            source.next()?.let(::switchLocal)
            return
        }
        val next = start?.next ?: return
        playItem(next.id)
    }

    fun playPrevious() {
        local?.let { source ->
            source.previous()?.let(::switchLocal)
            return
        }
        val previous = start?.previous ?: return
        playItem(previous.id)
    }

    private fun switchLocal(target: LocalMediaSource) {
        report(paused = true, closed = true)
        sessionId = UUID.randomUUID().toString()
        sessionStartedAt = Instant.now().toString()
        playedMs = 0
        playingSince = if (player.isPlaying) SystemClock.elapsedRealtime() else null
        playLocal(target)
    }

    fun playItem(id: String) {
        if (local != null || id == itemId) return
        report(paused = true, closed = true)
        presenceJob?.cancel()
        trickplayJob?.cancel()
        sessionId = UUID.randomUUID().toString()
        sessionStartedAt = Instant.now().toString()
        playedMs = 0
        playingSince = if (player.isPlaying) SystemClock.elapsedRealtime() else null
        itemId = id
        choice = TrackChoice()
        failed.clear()
        trickplay = null
        load(position = null)
    }

    fun retry() {
        error = null
        failed.clear()
        val source = local
        when {
            source != null -> playLocal(source)
            start == null -> begin()
            else -> load(position = filePosition)
        }
    }

    fun chapterAt(seconds: Double): String? = start?.chapterAt(seconds)

    private fun load(position: Double?) {
        loadJob?.cancel()
        seekJob?.cancel()
        loadJob = scope.launch {
            val body = buildJsonObject {
                put("itemId", itemId)
                put("sessionId", sessionId)
                put("device", Device.json(appContext))
                choice.audio?.let { put("audio", it) }
                when {
                    choice.subtitleId != null -> putJsonObject("subtitle") { put("trackId", choice.subtitleId) }
                    choice.subtitlesOff -> putJsonObject("subtitle") { put("trackId", JsonNull) }
                }
                (choice.quality ?: streamingQuality())?.let { put("quality", it) }
                position?.let { put("position", it) }
                put("failed", buildJsonArray { failed.forEach { add(it) } })
            }
            val answer = attempt { Server.post<PlaybackStart>(ApiPaths.PLAYBACK_START, body) }
                .getOrElse { cause ->
                    Log.w(TAG, "playback.start failed for $itemId", cause)
                    error = peopleMessage(cause, AppText.get(R.string.player_failed))
                    return@launch
                }
            if (start == null || start?.item?.id != answer.item.id) {
                serverSubtitle = answer.subtitle?.id
                serverAudio = answer.audio?.index
                loadTrickplay(answer.item.id)
                watchPresence(sessionId)
            }
            start = answer
            error = null
            play(answer.url, answer.hls, answer.offset, answer.start, answer)
        }
    }

    private fun play(url: String, hls: Boolean, newOffset: Double, from: Double, answer: PlaybackStart) {
        offset = newOffset
        val builder = androidx.media3.common.MediaItem.Builder().setUri(if (url.startsWith("file:")) url else Server.url(url))
        when {
            hls -> builder.setMimeType(MimeTypes.APPLICATION_M3U8)
            answer.method == PlaybackMethods.REMUX -> builder.setMimeType(MimeTypes.VIDEO_MP4)
        }
        val sidecar = answer.subtitleUrl?.takeIf { answer.subtitleMode == "client" && answer.subtitle?.delivery == "webvtt" }
        if (sidecar != null) {
            builder.setSubtitleConfigurations(
                listOf(
                    androidx.media3.common.MediaItem.SubtitleConfiguration.Builder(Uri.parse(Server.url(sidecar)))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLanguage(answer.subtitle?.language)
                        .setId(SIDECAR)
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .build(),
                ),
            )
        }
        player.setMediaItem(builder.build(), (from * 1000).toLong())
        player.prepare()
        player.play()
    }

    fun seekTo(seconds: Double) {
        val s = start ?: return
        val target = seconds.coerceIn(0.0, duration.takeIf { it > 0 } ?: Double.MAX_VALUE)
        if (s.method == PlaybackMethods.REMUX && !s.hls) {
            seekJob?.cancel()
            seekJob = scope.launch {
                val channels = Device.maxAudioChannels(appContext)
                val req = PlaybackSeekRequest(
                    itemId = itemId,
                    sessionId = sessionId,
                    audio = s.audio?.index ?: 0,
                    position = target,
                    audioCodecs = Device.streamAudio,
                    maxAudioChannels = channels.takeIf { it > 2 },
                )
                val seek = attempt { Server.postTyped<PlaybackSeekRequest, PlaybackSeek>(ApiPaths.PLAYBACK_SEEK, req) }
                    .getOrNull() ?: return@launch
                play(seek.url, false, seek.offset, 0.0, s)
            }
        } else if (target < offset) {
            load(position = target)
        } else {
            player.seekTo(((target - offset) * 1000).toLong())
        }
    }

    fun skip(by: Double) = seekTo(filePosition + by)

    private fun applyTracks(tracks: Tracks) {
        // Offline playback lets the viewer pick tracks directly on ExoPlayer.
        if (local != null && localTrackSelectionOverridden) return
        val s = start ?: return
        if (local != null) return
        val next = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO)
        if (s.method == PlaybackMethods.DIRECT) {
            s.audio?.index?.let { index -> findAudio(tracks, s, index) }?.let { next.setOverrideForType(it) }
        }
        val sub = s.subtitle
        val text = when {
            sub == null -> null
            s.subtitleMode == "player" && sub.id.startsWith("stream-") -> {
                val index = sub.id.removePrefix("stream-").toIntOrNull()
                index?.let { findTrack(tracks, C.TRACK_TYPE_TEXT) { it.trackNumber() == "${index + 1}" } }
            }
            s.subtitleMode == "client" -> findTrack(tracks, C.TRACK_TYPE_TEXT) { it.id?.endsWith(SIDECAR) == true }
            else -> null
        }
        next.clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, text == null)
        text?.let { next.setOverrideForType(it) }
        val built = next.build()
        if (built != player.trackSelectionParameters) player.trackSelectionParameters = built
    }

    private fun findTrack(tracks: Tracks, type: Int, match: (androidx.media3.common.Format) -> Boolean): TrackSelectionOverride? {
        for (group in tracks.groups) {
            if (group.type != type) continue
            for (i in 0 until group.length) {
                if (match(group.getTrackFormat(i))) return TrackSelectionOverride(group.mediaTrackGroup, i)
            }
        }
        return null
    }

    private fun findAudio(tracks: Tracks, s: PlaybackStart, index: Int): TrackSelectionOverride? {
        findTrack(tracks, C.TRACK_TYPE_AUDIO) { it.trackNumber() == "${index + 1}" }?.let { return it }
        val groups = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
        val place = s.audioTracks.map { it.index }.sorted().indexOf(index)
        if (place < 0 || groups.size != s.audioTracks.size || groups[place].length != 1) return null
        return TrackSelectionOverride(groups[place].mediaTrackGroup, 0)
    }

    private fun androidx.media3.common.Format.trackNumber() = id?.substringAfterLast(':')

    /** media.trickplay is a stream of statuses; the first `ready` one has the tiles. */
    private fun loadTrickplay(id: String) {
        trickplayJob?.cancel()
        trickplayJob = scope.launch(Dispatchers.IO) {
            val request = Request.Builder().url("${Server.baseUrl}/api/v1/media/$id/trickplay").build()
            val images = attempt {
                Server.http.newCall(request).await().use { response ->
                    val source = response.body.source()
                    var found: TrickplayImages? = null
                    var lines = 0
                    while (isActive && found == null && lines < 200) {
                        val line = source.readUtf8Line() ?: break
                        lines++
                        if (!line.startsWith("data:")) continue
                        val status = Server.json.decodeFromString<TrickplayStatus>(line.removePrefix("data:").trim())
                        if (status.status == "ready") found = status.images
                        else if (status.status != "pending") break
                    }
                    found
                }
            }.getOrNull()
            withContext(Dispatchers.Main) { trickplay = images }
        }
    }

    /** Subscribes to `playback.presence` SSE so admin stop/message commands take effect immediately. */
    private fun watchPresence(activeSessionId: String) {
        presenceJob?.cancel()
        presenceJob = scope.launch(Dispatchers.IO) {
            val sseClient = Server.http.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).build()
            val request = Request.Builder()
                .url("${Server.baseUrl}/api/v1/playback/sessions/$activeSessionId/presence")
                .build()
            attempt {
                sseClient.newCall(request).await().use { response ->
                    if (!response.isSuccessful) return@attempt
                    val source = response.body.source()
                    while (isActive) {
                        val line = source.readUtf8Line() ?: break
                        if (!line.startsWith("data:")) continue
                        val payload = line.removePrefix("data:").trim()
                        if (payload.isEmpty()) continue
                        val presence = runCatching { Server.json.decodeFromString<PlaybackPresence>(payload) }.getOrNull()
                            ?: continue
                        val event = presence.control ?: continue
                        withContext(Dispatchers.Main) {
                            when (event.kind) {
                                PlaybackControlKinds.STOP -> {
                                    player.pause()
                                    adminNotice = event
                                    error = event.reason?.takeIf { it.isNotBlank() }
                                        ?: event.text?.takeIf { it.isNotBlank() }
                                        ?: AppText.get(R.string.player_failed)
                                }
                                PlaybackControlKinds.MESSAGE -> {
                                    adminNotice = event
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun report(paused: Boolean, closed: Boolean = false) {
        val s = start ?: return
        val position = filePosition
        val length = duration
        val id = s.item.id
        val session = sessionId
        val startedAt = sessionStartedAt
        val played = playedSeconds
        lastReportAt = SystemClock.elapsedRealtime()

        if (local != null) {
            OfflineProgressStore.record(
                itemId = id,
                sessionId = session,
                startedAtIso = startedAt,
                positionSeconds = position,
                durationSeconds = length.takeIf { it > 0.0 },
                playedSeconds = played,
                closed = closed,
            )
            if (closed) {
                scope.launch(NonCancellable) { OfflineProgressStore.syncActive() }
            }
            return
        }

        val payload = PlaybackProgressRequest(
            positionSeconds = position,
            durationSeconds = length.takeIf { it > 0.0 },
            sessionId = session,
            playedSeconds = played,
            paused = paused,
            closed = if (closed) true else null,
        )
        scope.launch(if (closed) NonCancellable else Dispatchers.Main) {
            val result = attempt { Server.sendTyped("/media/$id/progress", payload, method = "POST") }
            val err = result.exceptionOrNull() as? ServerError
            if (!closed && err != null && err.statusCode == 429) {
                player.pause()
                error = peopleMessage(err, AppText.get(R.string.player_failed))
            }
        }
    }

    fun release() {
        if (released) return
        released = true
        val hadStart = start != null
        val position = filePosition
        val length = duration
        val id = start?.item?.id
        val session = sessionId
        val startedAt = sessionStartedAt
        val played = playedSeconds
        val wasLocal = local != null

        reporter?.cancel()
        loadJob?.cancel()
        seekJob?.cancel()
        trickplayJob?.cancel()
        presenceJob?.cancel()
        player.release()

        if (hadStart && id != null) {
            if (wasLocal) {
                OfflineProgressStore.record(
                    itemId = id,
                    sessionId = session,
                    startedAtIso = startedAt,
                    positionSeconds = position,
                    durationSeconds = length.takeIf { it > 0.0 },
                    playedSeconds = played,
                    closed = true,
                )
                scope.launch(NonCancellable) {
                    OfflineProgressStore.syncActive()
                    scope.cancel()
                }
            } else {
                val payload = PlaybackProgressRequest(
                    positionSeconds = position,
                    durationSeconds = length.takeIf { it > 0.0 },
                    sessionId = session,
                    playedSeconds = played,
                    paused = true,
                    closed = true,
                )
                scope.launch(NonCancellable) {
                    attempt { Server.sendTyped("/media/$id/progress", payload, method = "POST") }
                    scope.cancel()
                }
            }
        } else {
            scope.cancel()
        }
    }

    private companion object {
        const val TAG = "MatineePlayback"
        const val SIDECAR = "matinee-sidecar"
        const val PAUSED_HEARTBEAT_MS = 30_000L
    }
}

/** White text with a dark outline instead of a black box, so a line reads on any frame and covers less of it. */
@UnstableApi
private val SubtitleStyle = CaptionStyleCompat(
    android.graphics.Color.WHITE,
    android.graphics.Color.TRANSPARENT,
    android.graphics.Color.TRANSPARENT,
    CaptionStyleCompat.EDGE_TYPE_OUTLINE,
    android.graphics.Color.BLACK,
    Typeface.create(Typeface.DEFAULT, 500, false),
)

/**
 * Turning captions on in Android's settings leaves every colour "unspecified" until someone picks
 * one, and Media3 reads unspecified as its black box. Only what was set overrides Matinee's style.
 */
@UnstableApi
fun subtitleStyle(captioning: CaptioningManager?): CaptionStyleCompat {
    val user = captioning?.takeIf { it.isEnabled }?.userStyle ?: return SubtitleStyle
    val base = SubtitleStyle
    return CaptionStyleCompat(
        if (user.hasForegroundColor()) user.foregroundColor else base.foregroundColor,
        if (user.hasBackgroundColor()) user.backgroundColor else base.backgroundColor,
        if (user.hasWindowColor()) user.windowColor else base.windowColor,
        if (user.hasEdgeType()) user.edgeType else base.edgeType,
        if (user.hasEdgeColor()) user.edgeColor else base.edgeColor,
        user.typeface ?: base.typeface,
    )
}
