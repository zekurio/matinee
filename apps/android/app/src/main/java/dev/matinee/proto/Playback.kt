package dev.matinee.proto

import android.content.Context
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecInfo.VideoCapabilities
import android.media.MediaCodecList
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import kotlinx.coroutines.CoroutineScope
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
import kotlinx.serialization.json.encodeToJsonElement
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

/** What this phone decodes, in the contract's PlaybackDevice shape. */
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

    private fun decodersFor(mime: String) = decoders.filter { info -> info.supportedTypes.any { it.equals(mime, true) } }

    val audio: List<String> by lazy {
        audioMimes.filter { (_, mime) ->
            decodersFor(mime).isNotEmpty() || (FfmpegLibrary.isAvailable() && FfmpegLibrary.supportsFormat(mime))
        }.keys.toList()
    }

    val streamAudio: List<String> by lazy { streamAudioOrder.filter { it == "aac" || it in audio } }

    private val dolbyVision by lazy { decodersFor("video/dolby-vision").isNotEmpty() }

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

    fun json(): JsonObject = buildJsonObject {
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
                    put("hdr", JsonNull)
                    if (dolbyVision) put("dolbyVisionProfiles", JsonNull)
                    else putJsonArray("dolbyVisionProfiles") { listOf(0, 1, 2, 3, 4, 6, 7, 8, 9, 10).forEach { add(it) } }
                })
            }
        }
        putJsonArray("audio") { (audio + "pcm_*").forEach { add(it) } }
        putJsonArray("streamAudio") { streamAudio.forEach { add(it) } }
        put("maxAudioChannels", if ("ac3" in audio || "eac3" in audio) 6 else 2)
        putJsonArray("encodeVideo") {
            (listOf("h264") + encodable.filter { c -> video.any { it.codec == c } }).distinct().forEach { add(it) }
        }
        put("hls", true)
        put("selectAudio", true)
        putJsonArray("subtitles") { add("webvtt") }
        putJsonArray("sidecarSubtitles") {}
        putJsonArray("embeddedSubtitles") { listOf("PGS", "VobSub", "DVB").forEach { add(it) } }
        put("language", Locale.getDefault().language.ifEmpty { "en" })
    }
}

/**
 * One sitting with a file: asks the server how to play it, plays that in ExoPlayer, keeps the
 * file's own time (the source's time plus `offset`), and reports progress so Continue watching
 * stays right.
 */
@UnstableApi
class PlaybackController(context: Context, firstItemId: String, private val local: DownloadEntry? = null) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val appContext: Context = context.applicationContext
    private val sessionId = UUID.randomUUID().toString()
    private var itemId = firstItemId
    private var failed = mutableListOf<String>()
    private var choice = TrackChoice()
    private var reporter: Job? = null

    val player: ExoPlayer = ExoPlayer.Builder(
        context,
        DefaultRenderersFactory(context).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON),
    ).setMediaSourceFactory(
        // Streams go through the signed-in client; a download plays from its file.
        DefaultMediaSourceFactory(context).setDataSourceFactory(
            androidx.media3.datasource.DefaultDataSource.Factory(context, OkHttpDataSource.Factory(Server.http)),
        ),
    )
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
                if (!isPlaying) report(paused = true)
            }
        })
        if (local != null) playLocal(local) else load(position = null)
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

    /** A finished download: the file on the phone, no server needed to play it. */
    private fun playLocal(entry: DownloadEntry) {
        val episode = entry.subtitle?.let { EpisodeInfo(name = it) }
        val item = MediaItem(
            id = entry.itemId,
            title = TitleSummary(id = entry.titleId, kind = if (entry.subtitle != null) "show" else "movie", name = entry.name),
            episode = episode,
            durationSeconds = entry.durationSeconds,
        )
        val answer = PlaybackStart(
            item = item, method = "direct", url = Uri.fromFile(java.io.File(entry.path)).toString(),
            hls = false, offset = 0.0, start = 0.0, position = 0.0,
        )
        start = answer
        if (entry.kind == "original") {
            play(answer.url, false, 0.0, 0.0, answer)
            return
        }
        // A version made for this phone is init.mp4 and its segments, one after another.
        val file = java.io.File(entry.path)
        scope.launch {
            withContext(Dispatchers.IO) { runCatching { clampNegativeDecodeTimes(file) } }
            offset = 0.0
            val source = androidx.media3.exoplayer.source.ProgressiveMediaSource.Factory(
                androidx.media3.datasource.DefaultDataSource.Factory(appContext),
                IndexedFragmentsExtractor.factory(file),
            ).createMediaSource(androidx.media3.common.MediaItem.fromUri(Uri.fromFile(file)))
            player.setMediaSource(source)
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
        val next = start?.next ?: return
        playItem(next.id)
    }

    fun playPrevious() {
        val previous = start?.previous ?: return
        playItem(previous.id)
    }

    /** Plays any item of this title from the start, the way [playNext] does the one after this. */
    fun playItem(id: String) {
        if (local != null || id == itemId) return
        report(paused = true, closed = true)
        itemId = id
        choice = TrackChoice()
        failed.clear()
        trickplay = null
        load(position = null)
    }

    private fun load(position: Double?) {
        scope.launch {
            val body = buildJsonObject {
                put("itemId", itemId)
                put("sessionId", sessionId)
                put("device", Device.json())
                choice.audio?.let { put("audio", it) }
                // An explicit pick, never `subtitlesOn`: the server lets that one win and picks by language.
                when {
                    choice.subtitleId != null -> putJsonObject("subtitle") { put("trackId", choice.subtitleId) }
                    choice.subtitlesOff -> putJsonObject("subtitle") { put("trackId", JsonNull) }
                }
                // A pick in the player wins; else the quality Settings has for this network.
                (choice.quality ?: DevicePrefs.streamingQuality())?.let { put("quality", it) }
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
                val body = buildJsonObject {
                    put("itemId", itemId)
                    put("sessionId", sessionId)
                    put("audio", s.audio?.index ?: 0)
                    put("position", target)
                    putJsonArray("audioCodecs") { Device.streamAudio.forEach { add(it) } }
                    if ("ac3" in Device.audio || "eac3" in Device.audio) put("maxAudioChannels", 6)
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
        scope.launch(if (closed) NonCancellable else Dispatchers.Main) {
            runCatching {
                Server.call(
                    "/media/$id/progress",
                    buildJsonObject {
                        put("positionSeconds", position)
                        if (length > 0) put("durationSeconds", length)
                        put("sessionId", sessionId)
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
