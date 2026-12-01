package io.github.zekurio.matinee.player

import android.content.Context
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Surface
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import java.io.File
import okhttp3.OkHttpClient
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

@UnstableApi
internal class Media3Engine(private val context: Context, private val output: PlaybackOutput) :
    PlaybackEngine, Player.Listener, AnalyticsListener {
    private val main = Handler(Looper.getMainLooper())
    private val audio = context.applicationContext.getSystemService(AudioManager::class.java)
    private val normalizer = AudioNormalizer()
    private var normalizeAudio = false
    private var audioSessionId = C.AUDIO_SESSION_ID_UNSET
    private var pcmTrackChannels: Int? = null
    private var exo: ExoPlayer? = null
    private var item: MediaItem? = null
    private var surface: Surface? = null
    private var audioId: String? = null
    private var subtitleId: String? = null
    private var audioPicked = false
    private var subtitleUrl: String? = null
    private var lastState: StateMessage? = null
    private var lastTimeline: TimelineMessage? = null
    private var lastTracks: TracksMessage? = null
    private var lastVideo: VideoMessage? = null
    private var frameRate: Double? = null
    private var sourceTracks: SourceTracksMessage? = null
    private val freeze = FreezeWatch()
    private var frozen = false

    /** The source is a file on the device, a download, with nothing to fall back to. */
    private var local = false

    /** A frozen download got its one seek in place. */
    private var nudged = false

    private val ticker = object : Runnable {
        override fun run() {
            if (exo == null) return
            publishTimeline()
            val player = checkNotNull(exo)
            if (!frozen && freeze.check(SystemClock.elapsedRealtime(), player.isPlaying, surface != null && player.videoSize.width > 0)) {
                freeze.reset()
                if (local && !nudged) {
                    // A download gets one seek in place, which restarts the
                    // decoder, before it fails.
                    nudged = true
                    player.seekTo(player.currentPosition)
                    main.postDelayed(this, 250L)
                    return
                }
                frozen = true
                player.pause()
                output.emit(DiagnosticsMessage(error = frozenDiagnostics()))
                output.emit(StateMessage(PhaseMessage.ERROR, playing = false, wantsPlay = false, message = "Video frames stopped arriving.", serverUnavailable = false))
            }
            main.postDelayed(this, 250L)
        }
    }

    override fun open(request: OpenMessage) {
        // Media3 logs nested network exceptions, which can include signed URLs.
        androidx.media3.common.util.Log.setLogLevel(androidx.media3.common.util.Log.LOG_LEVEL_OFF)
        val origin = request.url.toHttpUrlOrNull()
        val client = if (origin != null && request.headers.keys.any { it.equals("Authorization", true) }) {
            httpClient.newBuilder().addNetworkInterceptor { chain ->
                val next = chain.request()
                val url = next.url
                chain.proceed(
                    if (url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port) next
                    else next.newBuilder().removeHeader("Authorization").build(),
                )
            }.build()
        } else httpClient
        val http = OkHttpDataSource.Factory(client).setDefaultRequestProperties(request.headers)
        val data = DefaultDataSource.Factory(context, http)
        val saved = Uri.parse(request.url).takeIf { it.scheme == "file" && request.sourceKind == SourceKindMessage.MP4 }?.path
        // A version made for this device is a fragmented MP4 that doesn't
        // say where its fragments are; without an index, seeks restart it.
        val sources = if (saved != null) {
            DefaultMediaSourceFactory(data, IndexedFragmentsExtractor.factory(File(saved)))
        } else DefaultMediaSourceFactory(data)
        val stereoRoute = AudioRouting.resolve(audio).stereo
        val renderers = object : DefaultRenderersFactory(context) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean,
            ): AudioSink {
                val builder = DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                if (stereoRoute) {
                    builder.setAudioProcessors(arrayOf(stereoDownmixProcessor()))
                }
                return builder.build()
            }
        }
            .setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
        if (request.softwareDecoders) {
            // Software first when settings say so; a decoder that fails to start still hands over.
            renderers.setMediaCodecSelector { mime, secure, tunneling ->
                MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling).sortedByDescending { it.softwareOnly }
            }
        }
        val player = ExoPlayer.Builder(context, renderers).setMediaSourceFactory(sources).build()
        exo = player
        normalizeAudio = request.normalizeAudio
        audioSessionId = player.audioSessionId
        pcmTrackChannels = null
        normalizer.release()
        frozen = false
        freeze.reset()
        local = request.url.startsWith("file:")
        nudged = false
        player.addListener(this)
        player.addAnalyticsListener(this)
        player.setVideoFrameMetadataListener { _, _, _, _ -> freeze.frame(SystemClock.elapsedRealtime()) }
        player.setAudioAttributes(
            AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),
            true,
        )
        player.setHandleAudioBecomingNoisy(true)
        surface?.let(player::setVideoSurface)
        val mime = when (request.sourceKind) {
            SourceKindMessage.HLS -> MimeTypes.APPLICATION_M3U8
            SourceKindMessage.MP4 -> MimeTypes.VIDEO_MP4
            else -> null
        }
        item = MediaItem.Builder().setUri(request.url).setMimeType(mime).build()
        sourceTracks = request.tracks
        applyTrackSelection(player, Tracks.EMPTY)
        player.setMediaItem(checkNotNull(item), request.startMs)
        player.prepare()
        player.playWhenReady = request.autoplay
        main.post(ticker)
    }

    override fun play() {
        exo?.let {
            if (it.playbackState == Player.STATE_ENDED) it.seekToDefaultPosition()
            it.play()
        }
    }

    override fun pause() {
        exo?.pause()
    }

    override fun seekTo(positionMs: Long) {
        exo?.seekTo(positionMs)
    }

    override fun setRate(rate: Double) {
        exo?.playbackParameters = PlaybackParameters(rate.toFloat())
    }

    override fun setNormalizeAudio(enabled: Boolean) {
        normalizeAudio = enabled
        syncNormalizer()
    }

    override fun selectAudioTrack(id: String?) {
        val player = exo ?: return
        require(id == null || tracksOf(player.currentTracks, C.TRACK_TYPE_AUDIO).any { it.id == id }) {
            "Audio track is no longer available."
        }
        audioPicked = true
        audioId = id
        applyTrackSelection(player, player.currentTracks)
    }

    override fun selectSubtitleTrack(id: String?) {
        val player = exo ?: return
        require(id == null || tracksOf(player.currentTracks, C.TRACK_TYPE_TEXT).any { it.id == id }) {
            "Subtitle track is no longer available."
        }
        subtitleId = id
        applyTrackSelection(player, player.currentTracks)
    }

    override fun setSourceTracks(tracks: SourceTracksMessage) {
        sourceTracks = tracks
        exo?.let { applyTrackSelection(it, it.currentTracks) }
    }

    override fun setSubtitleUrl(url: String?) {
        val player = exo ?: return
        val source = item ?: return
        if (url == subtitleUrl) {
            if (url != null) selectSubtitleTrack(SIDECAR_ID)
            return
        }

        subtitleUrl = url
        if (url != null || subtitleId == SIDECAR_ID) subtitleId = if (url == null) null else SIDECAR_ID
        val configuration = url?.let {
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(it))
                .setId(SIDECAR_ID)
                .setLabel("External subtitles")
                .setMimeType(subtitleMimeType(it))
                .build()
        }
        // Media3 reads sidecar configuration at prepare time. Keep the playback
        // position, play intent and selected audio across the new preparation.
        val position = player.currentPosition
        applyTrackSelection(player, Tracks.EMPTY)
        output.setCues(emptyList())
        player.setMediaItem(source.buildUpon().setSubtitleConfigurations(listOfNotNull(configuration)).build(), position)
        player.prepare()
    }

    override fun setVideoFit(fit: FitMessage) {
        // The surface host sizes the display rectangle for Media3.
    }

    override fun setSurfaces(surfaces: PlaybackSurfaces, retiring: Boolean) {
        val next = surfaces.video?.surface
        if (surface === next && !retiring) return
        surface = next
        freeze.reset()
        exo?.setVideoSurface(next)
    }

    override fun close() {
        main.removeCallbacks(ticker)
        normalizer.release()
        pcmTrackChannels = null
        audioSessionId = C.AUDIO_SESSION_ID_UNSET
        val player = exo
        exo = null
        player?.removeListener(this)
        player?.removeAnalyticsListener(this)
        player?.release()
        surface = null
    }

    override fun onAudioSessionIdChanged(eventTime: AnalyticsListener.EventTime, audioSessionId: Int) {
        this.audioSessionId = audioSessionId
        syncNormalizer()
    }

    override fun onAudioTrackInitialized(
        eventTime: AnalyticsListener.EventTime,
        audioTrackConfig: AudioSink.AudioTrackConfig,
    ) {
        pcmTrackChannels = if (Util.isEncodingLinearPcm(audioTrackConfig.encoding)) {
            Integer.bitCount(audioTrackConfig.channelConfig).coerceAtLeast(1)
        } else {
            null
        }
        syncNormalizer()
    }

    override fun onAudioTrackReleased(
        eventTime: AnalyticsListener.EventTime,
        audioTrackConfig: AudioSink.AudioTrackConfig,
    ) {
        pcmTrackChannels = null
        normalizer.release()
    }

    private fun syncNormalizer() {
        val channels = pcmTrackChannels
        if (normalizeAudio && channels != null && audioSessionId != C.AUDIO_SESSION_ID_UNSET && audioSessionId > 0) {
            normalizer.attach(audioSessionId, channels)
        } else {
            normalizer.release()
        }
    }

    // Before onEvents sends the error state, so the report has the codes when it fails over.
    override fun onPlayerError(error: PlaybackException) {
        output.emit(DiagnosticsMessage(error = errorDiagnostics(error)))
    }

    override fun onVideoDecoderInitialized(
        eventTime: AnalyticsListener.EventTime,
        decoderName: String,
        initializedTimestampMs: Long,
        initializationDurationMs: Long,
    ) = output.emit(DiagnosticsMessage(decoderKind = TrackKindMessage.VIDEO, decoder = decoderName))

    override fun onAudioDecoderInitialized(
        eventTime: AnalyticsListener.EventTime,
        decoderName: String,
        initializedTimestampMs: Long,
        initializationDurationMs: Long,
    ) = output.emit(DiagnosticsMessage(decoderKind = TrackKindMessage.AUDIO, decoder = decoderName))

    override fun onEvents(player: Player, events: Player.Events) {
        if (frozen) return
        val error = player.playerError
        val state = StateMessage(
            phase = when {
                error != null -> PhaseMessage.ERROR
                player.playbackState == Player.STATE_BUFFERING -> PhaseMessage.BUFFERING
                player.playbackState == Player.STATE_READY -> PhaseMessage.READY
                player.playbackState == Player.STATE_ENDED -> PhaseMessage.ENDED
                else -> PhaseMessage.IDLE
            },
            playing = player.isPlaying,
            // What the viewer asked for, which a stall doesn't change.
            wantsPlay = player.playWhenReady,
            message = error?.let { "Media3 playback failed (${it.errorCodeName})." },
            serverUnavailable = error != null && serverUnavailable(error),
        )
        if (state != lastState) {
            lastState = state
            output.emit(state)
        }
        publishTimeline()
        publishVideo()
    }

    override fun onVideoInputFormatChanged(
        eventTime: AnalyticsListener.EventTime,
        format: Format,
        decoderReuseEvaluation: DecoderReuseEvaluation?,
    ) {
        frameRate = format.frameRate.toDouble().takeIf { it.isFinite() && it > 0 }
        publishVideo()
    }

    override fun onTracksChanged(tracks: Tracks) {
        exo?.let { applyTrackSelection(it, tracks) }
        output.emit(DiagnosticsMessage(tracks = trackDiagnostics(tracks)))
        val next = TracksMessage(
            audio = tracksOf(tracks, C.TRACK_TYPE_AUDIO).map(Track::message),
            subtitles = tracksOf(tracks, C.TRACK_TYPE_TEXT).map(Track::message),
        )
        if (next != lastTracks) {
            lastTracks = next
            output.emit(next)
        }
    }

    override fun onCues(cueGroup: CueGroup) {
        output.setCues(cueGroup.cues)
    }

    private fun applyTrackSelection(player: ExoPlayer, tracks: Tracks) {
        val current = player.trackSelectionParameters
        val next = current.buildUpon()
        val plan = sourceTracks
        if (plan != null) {
            val audio = tracksOf(tracks, C.TRACK_TYPE_AUDIO)
            val selected = plan.audioIndex?.let { index ->
                audio.firstOrNull { it.format.id == "${index + 1}" }
                    ?: plan.audioOrdinal?.toInt()?.let(audio::getOrNull)
            }
            next.clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            selected?.let { next.setOverrideForType(it.override()) }
        } else if (audioPicked) {
            next.clearOverridesOfType(C.TRACK_TYPE_AUDIO).setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, audioId == null)
            tracksOf(tracks, C.TRACK_TYPE_AUDIO).firstOrNull { it.id == audioId }
                ?.let { next.setOverrideForType(it.override()) }
        }
        val text = tracksOf(tracks, C.TRACK_TYPE_TEXT)
        val subtitle = if (plan != null) {
            plan.subtitleIndex?.let { index -> text.firstOrNull { it.format.id == "${index + 1}" } }
        } else text.firstOrNull { it.id == subtitleId }
        next.clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, subtitle == null)
        subtitle?.let { next.setOverrideForType(it.override()) }
        val parameters = next.build()
        if (parameters != current) player.trackSelectionParameters = parameters
        if (subtitle == null) output.setCues(emptyList())
    }

    private fun publishTimeline() {
        val player = exo ?: return
        val next = TimelineMessage(
            positionMs = player.currentPosition.coerceAtLeast(0),
            durationMs = player.duration.takeIf { it >= 0 },
            bufferedMs = player.bufferedPosition.takeIf { it >= 0 },
        )
        if (next != lastTimeline) {
            lastTimeline = next
            output.emit(next)
        }
    }

    private fun publishVideo() {
        val size = exo?.videoSize ?: return
        if (size.width <= 0 || size.height <= 0) return
        val next = VideoMessage(size.width.toLong(), size.height.toLong(), frameRate)
        output.videoAspect(size.width * size.pixelWidthHeightRatio.toDouble() / size.height)
        if (next != lastVideo) {
            lastVideo = next
            output.emit(next)
        }
    }

    private data class Track(val id: String, val group: Tracks.Group, val index: Int) {
        val format: Format get() = group.getTrackFormat(index)

        fun override() = TrackSelectionOverride(group.mediaTrackGroup, index)

        fun message(): TrackMessage {
            return TrackMessage(
                id = id,
                language = format.language,
                title = format.label,
                codec = format.codecs ?: format.sampleMimeType,
                isDefault = format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0,
                isForced = format.selectionFlags and C.SELECTION_FLAG_FORCED != 0,
                selected = group.isTrackSelected(index),
            )
        }
    }

    private companion object {
        const val SIDECAR_ID = "matinee-sidecar"
        val httpClient = OkHttpClient()

        fun serverUnavailable(error: PlaybackException): Boolean = when (error.errorCode) {
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> true
            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ->
                generateSequence(error.cause) { it.cause }
                    .filterIsInstance<HttpDataSource.InvalidResponseCodeException>()
                    .firstOrNull()?.responseCode in listOf(502, 504)
            else -> false
        }

        fun tracksOf(tracks: Tracks, type: Int): List<Track> =
            tracks.groups.filter { it.type == type }.flatMapIndexed { groupIndex, group ->
                (0 until group.length).map { index ->
                    val format = group.getTrackFormat(index)
                    val id = if (type == C.TRACK_TYPE_TEXT && format.id?.endsWith(SIDECAR_ID) == true) {
                        SIDECAR_ID
                    } else {
                        "$groupIndex-$index"
                    }
                    Track(id, group, index)
                }
            }

        fun subtitleMimeType(url: String): String = when (Uri.parse(url).lastPathSegment?.substringAfterLast('.')?.lowercase()) {
            "ass", "ssa" -> MimeTypes.TEXT_SSA
            "srt" -> MimeTypes.APPLICATION_SUBRIP
            "ttml", "xml" -> MimeTypes.APPLICATION_TTML
            else -> MimeTypes.TEXT_VTT
        }

        /**
         * ITU-R BS.775 stereo downmix for multichannel PCM when the active
         * route is stereo (Bluetooth, wired headphones, phone speakers),
         * avoiding AudioFlinger's heavily attenuated downmixer.
         */
        fun stereoDownmixProcessor(): ChannelMixingAudioProcessor {
            val c = 0.70710677f
            val h = 0.5f
            return ChannelMixingAudioProcessor().apply {
                // 3.0: FL, FR, FC
                putChannelMixingMatrix(ChannelMixingMatrix(3, 2, floatArrayOf(1f, 0f, 0f, 1f, c, c)))
                // 4.0: FL, FR, BL, BR
                putChannelMixingMatrix(ChannelMixingMatrix(4, 2, floatArrayOf(1f, 0f, 0f, 1f, c, 0f, 0f, c)))
                // 5.0: FL, FR, FC, BL, BR
                putChannelMixingMatrix(ChannelMixingMatrix(5, 2, floatArrayOf(1f, 0f, 0f, 1f, c, c, c, 0f, 0f, c)))
                // 5.1: FL, FR, FC, LFE, BL, BR
                putChannelMixingMatrix(
                    ChannelMixingMatrix(6, 2, floatArrayOf(1f, 0f, 0f, 1f, c, c, 0f, 0f, c, 0f, 0f, c)),
                )
                // 6.1: FL, FR, FC, LFE, BC, SL, SR
                putChannelMixingMatrix(
                    ChannelMixingMatrix(7, 2, floatArrayOf(1f, 0f, 0f, 1f, c, c, 0f, 0f, h, h, c, 0f, 0f, c)),
                )
                // 7.1: FL, FR, FC, LFE, BL, BR, SL, SR
                putChannelMixingMatrix(
                    ChannelMixingMatrix(8, 2, floatArrayOf(1f, 0f, 0f, 1f, c, c, 0f, 0f, h, 0f, 0f, h, h, 0f, 0f, h)),
                )
            }
        }
    }
}
