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
import java.util.Locale
import java.util.UUID

// ---- What playback.start answers. The server picks the method, tracks and URL; the app plays it. ----

@Serializable
data class AudioTrack(val index: Int, val label: String, val language: String? = null, val primary: Boolean = false)

@Serializable
data class SubtitleTrack(
    val id: String,
    val label: String,
    val language: String? = null,
    val forced: Boolean = false,
    val source: String? = null,
    val format: String? = null,
    val delivery: String? = null,
)

@Serializable
data class QualityPreset(val id: String, val width: Int = 0, val height: Int = 0, val bitrate: Long = 0)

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
    val subtitle: SubtitleTrack? = null,
    val subtitleMode: String? = null,
    val subtitleUrl: String? = null,
    val audioTracks: List<AudioTrack> = emptyList(),
    val subtitleTracks: List<SubtitleTrack> = emptyList(),
    val quality: String = "original",
    val qualities: List<QualityPreset> = emptyList(),
    /** The file before this one in its show, for the previous-episode button. */
    val previous: MediaItem? = null,
    val next: MediaItem? = null,
    val segments: List<Segment> = emptyList(),
    val chapters: List<Chapter> = emptyList(),
) {
    /** The chapter [seconds] into the file falls in, by its title. */
    fun chapterAt(seconds: Double): String? = chapters.lastOrNull { seconds >= it.startSeconds }?.title
}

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

    /** Outputs that carry more than stereo when the receiver behind them takes it. */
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

    /**
     * How many channels to ask for: 6 when the device decodes AC-3 or E-AC-3, else 2, and up
     * to 8 when an HDMI output (a TV's, or a receiver on ARC) says it takes them. Asked each
     * time, since a receiver can be switched on or plugged in between plays.
     */
    fun maxAudioChannels(context: Context): Int {
        val decoded = if ("ac3" in audio || "eac3" in audio) 6 else 2
        val manager = context.getSystemService(AudioManager::class.java) ?: return decoded
        // An empty channelCounts means "any", which says nothing about the receiver, so it doesn't count.
        val hdmi = runCatching {
            manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
                .filter { it.type in surroundOutputs }
                .maxOfOrNull { info -> info.channelCounts.maxOrNull() ?: 0 } ?: 0
        }.getOrDefault(0)
        return maxOf(decoded, hdmi.coerceAtMost(8))
    }

    /**
     * The HDR formats the screen shows, as the contract names them: the panel's on a phone, and
     * on a TV box what the television behind it says it takes. Empty for an SDR screen, and null
     * when the device doesn't say, which leaves it out of the report. Asked each time, since a
     * television can be switched or swapped between plays.
     */
    fun screenHdr(context: Context): List<String>? {
        val types = runCatching {
            val display = context.getSystemService(DisplayManager::class.java)?.getDisplay(Screen.DEFAULT_DISPLAY)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) display?.mode?.supportedHdrTypes
            else @Suppress("DEPRECATION") display?.hdrCapabilities?.supportedHdrTypes
        }.getOrNull() ?: return null
        return types.toList().mapNotNull { type ->
            when (type) {
                Screen.HdrCapabilities.HDR_TYPE_DOLBY_VISION -> "dolby-vision"
                // HDR10+ is HDR10 with more metadata, so a screen that shows it shows HDR10.
                Screen.HdrCapabilities.HDR_TYPE_HDR10, Screen.HdrCapabilities.HDR_TYPE_HDR10_PLUS -> "hdr10"
                Screen.HdrCapabilities.HDR_TYPE_HLG -> "hlg"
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
                    // Every key is required, the unknown ones as null.
                    put("profiles", JsonNull)
                    put("maxLevel", JsonNull)
                    // What it plays from a file, on any screen. What the screen shows is screenHdr.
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
            (listOf("h264") + encodable.filter { c -> video.any { it.codec == c } }).distinct().forEach { add(it) }
        }
        screenHdr(context)?.let { formats -> putJsonArray("screenHdr") { formats.forEach { add(it) } } }
        put("hls", true)
        put("selectAudio", true)
        putJsonArray("subtitles") { add("webvtt") }
        putJsonArray("sidecarSubtitles") {}
        putJsonArray("embeddedSubtitles") { listOf("PGS", "VobSub", "DVB").forEach { add(it) } }
        put("language", Locale.getDefault().language.ifEmpty { "en" })
    }
}

/**
 * A file on the device that plays without the server, like a phone's download.
 * :core knows only what it shows and where it is; the app that made it says how
 * to read it.
 */
@UnstableApi
interface LocalMediaSource {
    /** What the player shows for it, as much as the device knows offline. */
    val item: MediaItem

    /** The file, played as it is unless [prepare] gives a source of its own. */
    val uri: Uri

    /** A source for a file the default extractors can't read, made ready to play; null plays [uri]. */
    suspend fun prepare(context: Context): MediaSource? = null

    /** Intro and credits, as the server marked them when the file was downloaded, for the skip buttons. */
    val segments: List<Segment> get() = emptyList()

    /** The file before this one in its show that's also on the device, for the previous-episode button. */
    fun previous(): LocalMediaSource? = null

    /** The file after this one in its show that's also on the device, for the next-episode button. */
    fun next(): LocalMediaSource? = null
}

/**
 * One sitting with a file: asks the server how to play it, plays that in ExoPlayer, keeps the
 * file's own time (the source's time plus `offset`), and reports progress so Continue watching
 * and the watch statistics stay right. [streamingQuality] is the app's quality for the network
 * it's on now (null for the original); [startFromBeginning] starts the first file at 0 instead
 * of where it was left.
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

    /** The file on the device that plays now, when it's one; the next episode can be another. */
    private var local: LocalMediaSource? = localSource
    private val appContext: Context = context.applicationContext
    private var sessionId = UUID.randomUUID().toString()
    private var itemId = firstItemId
    private var failed = mutableListOf<String>()
    private var choice = TrackChoice()
    private var reporter: Job? = null

    /** Time spent playing this session, without pauses and buffering, for the server's statistics. */
    private var playedMs = 0L
    private var playingSince: Long? = null

    val player: ExoPlayer = ExoPlayer.Builder(
        context,
        DefaultRenderersFactory(context).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON),
    ).setMediaSourceFactory(
        // Streams, subtitles, and HLS segments go through the signed-in client, which sends the
        // token and the active profile (Matinee-Profile); a local file plays from disk.
        DefaultMediaSourceFactory(context).setDataSourceFactory(
            DefaultDataSource.Factory(context, OkHttpDataSource.Factory(Server.http)),
        ),
    )
        // A film: pause for a call, duck for a notification, stop when the headphones come out.
        .setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
            true,
        )
        .setHandleAudioBecomingNoisy(true)
        .build()

    /** The server's answer for what plays now; null until the first one. */
    var start by mutableStateOf<PlaybackStart?>(null)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    /** The track the server picked the first time, marked in the sheet. */
    var serverSubtitle by mutableStateOf<String?>(null)
        private set
    var serverAudio by mutableStateOf<Int?>(null)
        private set
    var trickplay by mutableStateOf<TrickplayImages?>(null)
        private set

    private var offset = 0.0

    init {
        player.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) = applyTracks(tracks)
            override fun onPlayerError(e: PlaybackException) {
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
        reporter = scope.launch {
            while (isActive) {
                delay(10_000)
                if (player.isPlaying) report(paused = false)
            }
        }
    }

    /** Seconds into the file. */
    val filePosition: Double get() = offset + player.currentPosition.coerceAtLeast(0) / 1000.0

    val duration: Double get() = start?.item?.durationSeconds ?: (player.duration.takeIf { it > 0 }?.div(1000.0) ?: 0.0)

    /** Seconds spent playing in this session so far. */
    val playedSeconds: Double
        get() = (playedMs + (playingSince?.let { SystemClock.elapsedRealtime() - it } ?: 0L)) / 1000.0

    private fun begin() {
        val source = local
        if (source != null) playLocal(source) else load(position = if (startFromBeginning) 0.0 else null)
    }

    /** A file on the device: no server needed to play it. */
    private fun playLocal(source: LocalMediaSource) {
        local = source
        itemId = source.item.id
        error = null
        failed.clear()
        val answer = PlaybackStart(
            item = source.item, method = "direct", url = source.uri.toString(),
            hls = false, offset = 0.0, start = 0.0, position = 0.0,
            // The episodes either side that are on the device too, so offline plays on through a season.
            previous = source.previous()?.item,
            next = source.next()?.item,
            segments = source.segments,
        )
        start = answer
        // Undispatched, so a file that needs no preparing starts at once.
        scope.launch(start = CoroutineStart.UNDISPATCHED) {
            val prepared = source.prepare(appContext)
            if (prepared == null) {
                play(answer.url, false, 0.0, 0.0, answer)
                return@launch
            }
            offset = 0.0
            player.setMediaSource(prepared)
            player.prepare()
            player.play()
        }
    }

    fun choose(next: TrackChoice) {
        if (local != null) return
        start?.let { rememberPicks(it, next) }
        choice = next
        load(position = filePosition)
    }

    /** Keeps what the viewer changed, as the web player does, so the next episode starts with it. */
    private fun rememberPicks(current: PlaybackStart, next: TrackChoice) {
        val audio = next.audio?.takeIf { it != current.audio?.index }
        val subtitleChanged = next.subtitleId != current.subtitle?.id || (next.subtitlesOff && current.subtitle != null)
        if (audio == null && !subtitleChanged) return
        val body = buildJsonObject {
            audio?.let { put("audio", it) }
            if (subtitleChanged) putJsonObject("subtitle") { put("trackId", next.subtitleId) }
        }
        val id = current.item.id
        scope.launch { runCatching { Server.call("/media/$id/tracks", body.toString(), method = "PUT") } }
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

    /** Another file on the device, from the start: a new sitting, as [playItem] starts one. */
    private fun switchLocal(target: LocalMediaSource) {
        report(paused = true, closed = true)
        sessionId = UUID.randomUUID().toString()
        playedMs = 0
        playingSince = if (player.isPlaying) SystemClock.elapsedRealtime() else null
        playLocal(target)
    }

    /** Plays any item of this title from the start, the way [playNext] does the one after this. */
    fun playItem(id: String) {
        if (local != null || id == itemId) return
        report(paused = true, closed = true)
        // Another file is another sitting, for the statistics.
        sessionId = UUID.randomUUID().toString()
        playedMs = 0
        playingSince = if (player.isPlaying) SystemClock.elapsedRealtime() else null
        itemId = id
        choice = TrackChoice()
        failed.clear()
        trickplay = null
        load(position = null)
    }

    /** After [error]: tries again from where it was, or from the start when nothing played yet. */
    fun retry() {
        error = null
        failed.clear()
        val source = local
        when {
            // The file that plays now, which may be an episode after the one it opened with.
            source != null -> playLocal(source)
            start == null -> begin()
            else -> load(position = filePosition)
        }
    }

    /** The chapter [seconds] into the file falls in, by its title. */
    fun chapterAt(seconds: Double): String? = start?.chapterAt(seconds)

    private fun load(position: Double?) {
        scope.launch {
            val body = buildJsonObject {
                put("itemId", itemId)
                put("sessionId", sessionId)
                put("device", Device.json(appContext))
                choice.audio?.let { put("audio", it) }
                // An explicit pick, never `subtitlesOn`: the server lets that one win and picks by language.
                when {
                    choice.subtitleId != null -> putJsonObject("subtitle") { put("trackId", choice.subtitleId) }
                    choice.subtitlesOff -> putJsonObject("subtitle") { put("trackId", JsonNull) }
                }
                // A pick in the player wins; else the quality the app has for this network.
                (choice.quality ?: streamingQuality())?.let { put("quality", it) }
                position?.let { put("position", it) }
                put("failed", buildJsonArray { failed.forEach { add(it) } })
            }
            val answer = runCatching { Server.post<PlaybackStart>("/playback/start", body) }
                .getOrElse { error = it.message; return@launch }
            if (start == null || start?.item?.id != answer.item.id) {
                serverSubtitle = answer.subtitle?.id
                serverAudio = answer.audio?.index
                loadTrickplay(answer.item.id)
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
            answer.method == "remux" -> builder.setMimeType(MimeTypes.VIDEO_MP4)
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

    /** Seeks to [seconds] into the file. A remuxed stream has no byte ranges, so it asks for a new one there. */
    fun seekTo(seconds: Double) {
        val s = start ?: return
        val target = seconds.coerceIn(0.0, duration.takeIf { it > 0 } ?: Double.MAX_VALUE)
        if (s.method == "remux" && !s.hls) {
            scope.launch {
                val channels = Device.maxAudioChannels(appContext)
                val body = buildJsonObject {
                    put("itemId", itemId)
                    put("sessionId", sessionId)
                    put("audio", s.audio?.index ?: 0)
                    put("position", target)
                    putJsonArray("audioCodecs") { Device.streamAudio.forEach { add(it) } }
                    if (channels > 2) put("maxAudioChannels", channels)
                }
                val seek = runCatching { Server.post<PlaybackSeek>("/playback/seek", body) }.getOrNull() ?: return@launch
                play(seek.url, false, seek.offset, 0.0, s)
            }
        } else if (target < offset) {
            load(position = target)
        } else {
            player.seekTo(((target - offset) * 1000).toLong())
        }
    }

    fun skip(by: Double) = seekTo(filePosition + by)

    /**
     * Plays the server's audio and subtitle picks. A stream index is one below the track number
     * Media3 uses as the format id, which a sidecar subtitle prefixes with its source, as `0:2`.
     */
    private fun applyTracks(tracks: Tracks) {
        val s = start ?: return
        val next = player.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO)
        // A stream or an encode carries only the server's audio track, so there's nothing to pick.
        if (s.method == "direct") {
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

    /**
     * The audio track at stream [index]: by track number, else by its place among the audio
     * tracks, for a file whose track numbers don't follow its stream order.
     */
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
        scope.launch(Dispatchers.IO) {
            val request = Request.Builder().url("${Server.baseUrl}/api/v1/media/$id/trickplay").build()
            val images = runCatching {
                Server.http.newCall(request).execute().use { response ->
                    val source = response.body.source()
                    var found: TrickplayImages? = null
                    var lines = 0
                    while (found == null && lines < 200) {
                        val line = source.readUtf8Line() ?: break
                        lines++
                        if (!line.startsWith("data:")) continue
                        val status = Server.json.decodeFromString<TrickplayStatus>(line.removePrefix("data:").trim())
                        if (status.status == "ready") found = status.images
                        else if (status.status != "queued" && status.status != "generating") break
                    }
                    found
                }
            }.getOrNull()
            withContext(Dispatchers.Main) { trickplay = images }
        }
    }

    private fun report(paused: Boolean, closed: Boolean = false) {
        val s = start ?: return
        val position = filePosition
        val length = duration
        val id = s.item.id
        // Read now: playing another file changes both before this runs.
        val session = sessionId
        val played = playedSeconds
        scope.launch(if (closed) NonCancellable else Dispatchers.Main) {
            runCatching {
                Server.call(
                    "/media/$id/progress",
                    buildJsonObject {
                        put("positionSeconds", position)
                        if (length > 0) put("durationSeconds", length)
                        put("sessionId", session)
                        put("playedSeconds", played)
                        put("paused", paused)
                        if (closed) put("closed", true)
                    }.toString(),
                )
            }
        }
    }

    fun release() {
        report(paused = true, closed = true)
        reporter?.cancel()
        player.release()
        // Let the closing report finish before the scope goes.
        CoroutineScope(Dispatchers.IO).launch { delay(3_000); scope.cancel() }
    }

    private companion object {
        const val SIDECAR = "matinee-sidecar"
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
