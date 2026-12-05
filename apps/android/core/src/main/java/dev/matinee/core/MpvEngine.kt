package dev.matinee.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.source.MediaSource
import dev.jdtech.mpv.MPVLib
import java.io.File
import java.security.KeyStore
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlin.math.roundToInt

/** Which player engine decodes and renders video on this device. */
enum class PlayerBackend(val id: String) {
    MEDIA3("media3"),
    MPV("mpv");

    companion object {
        fun fromId(id: String?): PlayerBackend = entries.firstOrNull { it.id == id } ?: MEDIA3
    }
}

/** Backend-neutral playback telemetry for overlays and picture-in-picture sizing. */
data class PlaybackStats(
    val videoWidth: Int = 0,
    val videoHeight: Int = 0,
    val fps: Float = 0f,
    val videoCodec: String? = null,
    val audioCodec: String? = null,
    val audioChannels: Int = 0,
    val audioSampleRate: Int = 0,
    val videoBitrate: Long = 0L,
    val bufferedSeconds: Double = 0.0,
    val droppedFrames: Int = 0,
)

/** Parameters handed to a [PlaybackEngine] when starting or switching a stream. */
@UnstableApi
internal data class EngineLoadRequest(
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val hls: Boolean = false,
    val remux: Boolean = false,
    val startSeconds: Double = 0.0,
    val sidecarSubtitleUrl: String? = null,
    val sidecarLanguage: String? = null,
    val mediaSource: MediaSource? = null,
    val audioStreamIndex: Int? = null,
    val audioTrackIndices: List<Int> = emptyList(),
    val subtitleStreamIndex: Int? = null,
    val disableSubtitles: Boolean = false,
)

internal interface EngineCallbacks {
    fun onStateChanged()
    fun onIsPlayingChanged(isPlaying: Boolean)
    fun onVideoSizeChanged(width: Int, height: Int)
    fun onError(message: String?)
}

/** Common interface shared by the Media3 and libmpv backends inside [PlaybackController]. */
@UnstableApi
internal interface PlaybackEngine {
    val isPlaying: Boolean
    val playWhenReady: Boolean
    val buffering: Boolean
    val ended: Boolean
    val positionSeconds: Double
    val bufferedSeconds: Double
    val durationSeconds: Double
    val playbackSpeed: Float
    val videoWidth: Int
    val videoHeight: Int

    fun load(request: EngineLoadRequest)
    fun play()
    fun pause()
    fun setPlayWhenReady(play: Boolean)
    fun setPlaybackSpeed(speed: Float)
    fun seekTo(seconds: Double)
    fun setFill(fill: Boolean)
    fun setSubtitleLift(lifted: Boolean)
    fun localTracks(type: Int): List<LocalTrackOption>
    fun selectLocalTrack(type: Int, option: LocalTrackOption?)
    fun stats(): PlaybackStats
    fun release()
}

/**
 * Embedded libmpv playback engine backed by `dev.jdtech.mpv:libmpv`.
 *
 * Uses Android's GPU OpenGL ES video output (`vo=gpu`, `gpu-context=android`),
 * MediaCodec hardware decoding with FFmpeg software fallback, AudioTrack output,
 * full libass / PGS / VobSub subtitle rendering, and Android's trusted CA store
 * exported for mbedTLS verification.
 */
@UnstableApi
internal class MpvEngine(
    context: Context,
    private val callbacks: EngineCallbacks,
) : PlaybackEngine, MPVLib.EventObserver, MPVLib.LogObserver {
    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val lock = Any()
    private val mpv: MPVLib = checkNotNull(MPVLib.create(appContext)) { "Failed to create libmpv instance" }
    private val audioManager = appContext.getSystemService(AudioManager::class.java)
    private val focusRequest: AudioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                .build(),
        )
        .setOnAudioFocusChangeListener { change ->
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS,
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT,
                -> pause()
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> withMpv { setPropertyDouble("volume", 30.0) }
                AudioManager.AUDIOFOCUS_GAIN -> withMpv { setPropertyDouble("volume", 100.0) }
            }
        }
        .build()

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                pause()
            }
        }
    }
    private var noisyRegistered = false

    @Volatile private var destroyed = false
    @Volatile private var surfaceAttached = false
    @Volatile private var hasActiveLoad = false
    @Volatile private var fileLoaded = false
    @Volatile private var paused = true
    @Volatile private var pausedForCache = false
    @Volatile private var coreIdle = true
    @Volatile private var eofReached = false
    @Volatile private var seeking = false
    @Volatile private var lastReportedPlaying = false
    @Volatile private var pendingRequest: EngineLoadRequest? = null
    @Volatile private var activeRequest: EngineLoadRequest? = null
    @Volatile private var ignoreNextEndFile = false
    @Volatile private var lastErrorMessage: String? = null
    @Volatile private var fillCrop = false
    @Volatile private var subtitleLifted = false

    @Volatile override var positionSeconds: Double = 0.0
        private set
    @Volatile override var bufferedSeconds: Double = 0.0
        private set
    @Volatile override var durationSeconds: Double = 0.0
        private set
    @Volatile override var playbackSpeed: Float = 1f
        private set
    @Volatile override var videoWidth: Int = 0
        private set
    @Volatile override var videoHeight: Int = 0
        private set

    override val ended: Boolean get() = eofReached
    override val playWhenReady: Boolean get() = !paused && !eofReached
    override val buffering: Boolean get() = !eofReached && (pausedForCache || seeking || (hasActiveLoad && !fileLoaded))
    override val isPlaying: Boolean get() = fileLoaded && !paused && !pausedForCache && !coreIdle && !eofReached

    private var boundHolder: SurfaceHolder? = null
    private val surfaceCallback = object : SurfaceHolder.Callback {
        override fun surfaceCreated(holder: SurfaceHolder) {
            attachSurfaceInternal(holder)
        }

        override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
            if (width <= 0 || height <= 0) return
            withMpv {
                setPropertyString("android-surface-size", "${width}x${height}")
            }
        }

        override fun surfaceDestroyed(holder: SurfaceHolder) {
            detachSurfaceInternal()
        }
    }

    init {
        configureOptions()
        mpv.init()
        mpv.addObserver(this)
        mpv.addLogObserver(this)
        observeProperties()
        val noisyFilter = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            appContext.registerReceiver(noisyReceiver, noisyFilter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            appContext.registerReceiver(noisyReceiver, noisyFilter)
        }
        noisyRegistered = true
    }

    private fun configureOptions() {
        mpv.setOptionString("profile", "fast")
        mpv.setOptionString("vo", "null")
        mpv.setOptionString("gpu-context", "android")
        mpv.setOptionString("opengl-es", "yes")
        mpv.setOptionString("hwdec", "mediacodec,mediacodec-copy")
        mpv.setOptionString("hwdec-codecs", "h264,hevc,mpeg4,mpeg2video,vp8,vp9,av1")
        mpv.setOptionString("ao", "audiotrack,opensles")
        mpv.setOptionString("keep-open", "yes")
        mpv.setOptionString("save-position-on-quit", "no")
        mpv.setOptionString("force-window", "no")
        mpv.setOptionString("sub-auto", "no")
        mpv.setOptionString("sub-font-provider", "none")
        mpv.setOptionString("embeddedfonts", "yes")
        ensureFontsDir(appContext)?.let { dir ->
            mpv.setOptionString("sub-fonts-dir", dir)
            mpv.setOptionString("sub-font", "Roboto")
        }
        mpv.setOptionString("sub-ass-force-margins", "no")
        mpv.setOptionString("sub-pos", SUB_POS_REST.toString())
        mpv.setOptionString("cache", "yes")
        mpv.setOptionString("demuxer-max-bytes", "67108864")
        mpv.setOptionString("demuxer-max-back-bytes", "33554432")
        mpv.setOptionString("network-timeout", "30")
        mpv.setOptionString("msg-level", "all=warn")
        ensureCaBundle(appContext)?.let { caPath ->
            mpv.setOptionString("tls-verify", "yes")
            mpv.setOptionString("tls-ca-file", caPath)
        }
    }

    private fun observeProperties() {
        mpv.observeProperty("time-pos", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        mpv.observeProperty("duration", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        mpv.observeProperty("demuxer-cache-time", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        mpv.observeProperty("pause", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        mpv.observeProperty("paused-for-cache", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        mpv.observeProperty("core-idle", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        mpv.observeProperty("eof-reached", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        mpv.observeProperty("seeking", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
        mpv.observeProperty("speed", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        mpv.observeProperty("video-params/w", MPVLib.MpvFormat.MPV_FORMAT_INT64)
        mpv.observeProperty("video-params/h", MPVLib.MpvFormat.MPV_FORMAT_INT64)
    }

    fun bindSurfaceView(view: SurfaceView) {
        val holder = view.holder
        if (boundHolder === holder) return
        boundHolder?.removeCallback(surfaceCallback)
        boundHolder = holder
        holder.addCallback(surfaceCallback)
        if (holder.surface?.isValid == true) {
            attachSurfaceInternal(holder)
            if (view.width > 0 && view.height > 0) {
                withMpv { setPropertyString("android-surface-size", "${view.width}x${view.height}") }
            }
        }
    }

    fun unbindSurfaceView(view: SurfaceView) {
        if (boundHolder === view.holder) {
            view.holder.removeCallback(surfaceCallback)
            boundHolder = null
            detachSurfaceInternal()
        }
    }

    private fun attachSurfaceInternal(holder: SurfaceHolder) {
        synchronized(lock) {
            if (destroyed) return
            mpv.attachSurface(holder.surface)
            surfaceAttached = true
            mpv.setOptionString("force-window", "yes")
            mpv.setPropertyString("vo", "gpu")
            mpv.setPropertyDouble("panscan", if (fillCrop) 1.0 else 0.0)
            mpv.setPropertyInt("sub-pos", if (subtitleLifted) SUB_POS_LIFTED else SUB_POS_REST)
            val queued = pendingRequest
            if (queued != null) {
                pendingRequest = null
                loadLocked(queued)
            }
        }
    }

    private fun detachSurfaceInternal() {
        synchronized(lock) {
            if (destroyed || !surfaceAttached) return
            surfaceAttached = false
            mpv.setPropertyString("vo", "null")
            mpv.setOptionString("force-window", "no")
            mpv.detachSurface()
        }
    }

    override fun load(request: EngineLoadRequest) {
        synchronized(lock) {
            if (destroyed) return
            activeRequest = request
            hasActiveLoad = true
            fileLoaded = false
            eofReached = false
            lastErrorMessage = null
            positionSeconds = request.startSeconds
            bufferedSeconds = request.startSeconds
            if (!surfaceAttached) {
                pendingRequest = request
                notifyState()
                return
            }
            loadLocked(request)
        }
    }

    private fun loadLocked(request: EngineLoadRequest) {
        if (fileLoaded) {
            ignoreNextEndFile = true
        }
        val target = if (request.url.startsWith("file:")) {
            Uri.parse(request.url).path ?: request.url
        } else {
            request.url
        }
        val headerList = if (target.startsWith("http://") || target.startsWith("https://")) {
            request.headers.entries.joinToString(",") { (k, v) ->
                "${k.replace('\r', ' ').replace('\n', ' ')}: ${v.replace('\r', ' ').replace('\n', ' ')}"
            }
        } else {
            ""
        }
        mpv.setOptionString("http-header-fields", headerList)
        mpv.setOptionString("start", if (request.startSeconds > 0.0) request.startSeconds.toString() else "none")
        mpv.setOptionString("sid", "no")
        mpv.setPropertyBoolean("pause", false)
        paused = false
        requestAudioFocus()
        mpv.command(arrayOf("loadfile", target, "replace"))
        notifyState()
    }

    override fun play() = setPlayWhenReady(true)

    override fun pause() = setPlayWhenReady(false)

    override fun setPlayWhenReady(play: Boolean) {
        withMpv {
            if (play && eofReached) {
                mpv.command(arrayOf("seek", "0", "absolute"))
                eofReached = false
            }
            mpv.setPropertyBoolean("pause", !play)
            paused = !play
            if (play) requestAudioFocus() else abandonAudioFocus()
            notifyState()
        }
    }

    override fun setPlaybackSpeed(speed: Float) {
        val clamped = speed.coerceIn(0.25f, 4f)
        playbackSpeed = clamped
        withMpv {
            mpv.setPropertyDouble("speed", clamped.toDouble())
            notifyState()
        }
    }

    override fun seekTo(seconds: Double) {
        val target = seconds.coerceAtLeast(0.0)
        positionSeconds = target
        withMpv {
            if (eofReached) eofReached = false
            mpv.command(arrayOf("seek", target.toString(), "absolute"))
            notifyState()
        }
    }

    override fun setFill(fill: Boolean) {
        fillCrop = fill
        withMpv {
            if (surfaceAttached) {
                mpv.setPropertyDouble("panscan", if (fill) 1.0 else 0.0)
            }
        }
    }

    override fun setSubtitleLift(lifted: Boolean) {
        subtitleLifted = lifted
        withMpv {
            mpv.setPropertyInt("sub-pos", if (lifted) SUB_POS_LIFTED else SUB_POS_REST)
        }
    }

    override fun localTracks(type: Int): List<LocalTrackOption> {
        val mpvType = when (type) {
            C.TRACK_TYPE_AUDIO -> "audio"
            C.TRACK_TYPE_TEXT -> "sub"
            else -> return emptyList()
        }
        return synchronized(lock) {
            if (destroyed || !fileLoaded) return emptyList()
            val count = mpv.getPropertyInt("track-list/count") ?: 0
            val out = mutableListOf<LocalTrackOption>()
            for (i in 0 until count) {
                if (mpv.getPropertyString("track-list/$i/type") != mpvType) continue
                val id = mpv.getPropertyInt("track-list/$i/id") ?: continue
                val title = mpv.getPropertyString("track-list/$i/title")?.takeIf { it.isNotBlank() }
                val lang = isoLanguageName(mpv.getPropertyString("track-list/$i/lang"))
                val selected = mpv.getPropertyBoolean("track-list/$i/selected") == true
                val label = listOfNotNull(title, lang).distinct().joinToString(" · ")
                    .ifEmpty { "#${out.size + 1}" }
                out += LocalTrackOption(
                    groupIndex = id,
                    trackIndex = i,
                    label = label,
                    selected = selected,
                )
            }
            out
        }
    }

    override fun selectLocalTrack(type: Int, option: LocalTrackOption?) {
        withMpv {
            when (type) {
                C.TRACK_TYPE_AUDIO -> {
                    if (option != null) mpv.setPropertyInt("aid", option.groupIndex)
                }
                C.TRACK_TYPE_TEXT -> {
                    if (option == null) mpv.setPropertyString("sid", "no")
                    else mpv.setPropertyInt("sid", option.groupIndex)
                }
            }
            notifyState()
        }
    }

    override fun stats(): PlaybackStats = synchronized(lock) {
        if (destroyed || !fileLoaded) {
            return PlaybackStats(
                videoWidth = videoWidth,
                videoHeight = videoHeight,
                bufferedSeconds = bufferedSeconds,
            )
        }
        val fps = (mpv.getPropertyDouble("estimated-vf-fps") ?: mpv.getPropertyDouble("container-fps") ?: 0.0).toFloat()
        val videoCodec = mpv.getPropertyString("video-codec-name")
            ?: mpv.getPropertyString("video-codec")
        val audioCodec = mpv.getPropertyString("audio-codec-name")
            ?: mpv.getPropertyString("audio-codec")
        val channels = mpv.getPropertyInt("audio-params/channel-count") ?: 0
        val sampleRate = mpv.getPropertyInt("audio-params/samplerate") ?: 0
        val bitrate = (mpv.getPropertyDouble("video-bitrate") ?: 0.0).roundToInt().toLong().coerceAtLeast(0L)
        val dropped = mpv.getPropertyInt("frame-drop-count") ?: 0
        PlaybackStats(
            videoWidth = videoWidth,
            videoHeight = videoHeight,
            fps = fps,
            videoCodec = videoCodec,
            audioCodec = audioCodec,
            audioChannels = channels,
            audioSampleRate = sampleRate,
            videoBitrate = bitrate,
            bufferedSeconds = bufferedSeconds,
            droppedFrames = dropped,
        )
    }

    override fun release() {
        synchronized(lock) {
            if (destroyed) return
            destroyed = true
            pendingRequest = null
            boundHolder?.removeCallback(surfaceCallback)
            boundHolder = null
            if (surfaceAttached) {
                surfaceAttached = false
                runCatching { mpv.setPropertyString("vo", "null") }
                runCatching { mpv.detachSurface() }
            }
            runCatching { mpv.removeObserver(this) }
            runCatching { mpv.removeLogObserver(this) }
            runCatching { mpv.destroy() }
        }
        abandonAudioFocus()
        if (noisyRegistered) {
            noisyRegistered = false
            runCatching { appContext.unregisterReceiver(noisyReceiver) }
        }
    }

    override fun eventProperty(property: String) = Unit

    override fun eventProperty(property: String, value: Long) {
        when (property) {
            "video-params/w" -> {
                videoWidth = value.toInt().coerceAtLeast(0)
                notifyVideoSize()
            }
            "video-params/h" -> {
                videoHeight = value.toInt().coerceAtLeast(0)
                notifyVideoSize()
            }
        }
    }

    override fun eventProperty(property: String, value: Double) {
        when (property) {
            "time-pos" -> if (value.isFinite() && value >= 0.0) positionSeconds = value
            "duration" -> if (value.isFinite() && value > 0.0) durationSeconds = value
            "demuxer-cache-time" -> if (value.isFinite() && value >= 0.0) bufferedSeconds = value
            "speed" -> if (value.isFinite() && value > 0.0) playbackSpeed = value.toFloat()
        }
    }

    override fun eventProperty(property: String, value: Boolean) {
        when (property) {
            "pause" -> paused = value
            "paused-for-cache" -> pausedForCache = value
            "core-idle" -> coreIdle = value
            "eof-reached" -> eofReached = value
            "seeking" -> seeking = value
            else -> return
        }
        notifyState()
        checkPlayingTransition()
    }

    override fun eventProperty(property: String, value: String) = Unit

    override fun event(eventId: Int) {
        when (eventId) {
            MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED -> {
                fileLoaded = true
                applyServerTracks()
                notifyState()
                checkPlayingTransition()
            }
            MPVLib.MpvEvent.MPV_EVENT_PLAYBACK_RESTART -> {
                notifyState()
                checkPlayingTransition()
            }
            MPVLib.MpvEvent.MPV_EVENT_END_FILE -> {
                val replaced = ignoreNextEndFile
                ignoreNextEndFile = false
                if (replaced || destroyed) return
                if (eofReached) {
                    notifyState()
                    checkPlayingTransition()
                } else if (hasActiveLoad) {
                    val msg = lastErrorMessage
                    Log.w(TAG, "mpv ended file unexpectedly (fileLoaded=$fileLoaded, msg=$msg)")
                    mainHandler.post { callbacks.onError(msg) }
                }
            }
        }
    }

    override fun logMessage(prefix: String, level: Int, text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        if (level <= MPVLib.MpvLogLevel.MPV_LOG_LEVEL_ERROR) {
            lastErrorMessage = "$prefix: $trimmed"
            Log.e(TAG, "[$prefix] $trimmed")
        } else if (level <= MPVLib.MpvLogLevel.MPV_LOG_LEVEL_WARN) {
            Log.w(TAG, "[$prefix] $trimmed")
        }
    }

    private fun applyServerTracks() {
        val req = activeRequest ?: return
        synchronized(lock) {
            if (destroyed) return
            val count = mpv.getPropertyInt("track-list/count") ?: 0
            val audioTracks = mutableListOf<Pair<Int, Int>>() // (mpvId, ffIndex)
            val subTracks = mutableListOf<Pair<Int, Int>>()
            for (i in 0 until count) {
                val type = mpv.getPropertyString("track-list/$i/type") ?: continue
                val id = mpv.getPropertyInt("track-list/$i/id") ?: continue
                val ffIndex = mpv.getPropertyInt("track-list/$i/ff-index") ?: -1
                when (type) {
                    "audio" -> audioTracks += id to ffIndex
                    "sub" -> subTracks += id to ffIndex
                }
            }

            req.audioStreamIndex?.let { wanted ->
                val byIndex = audioTracks.firstOrNull { it.second == wanted }?.first
                val byOrder = if (byIndex == null) {
                    val place = req.audioTrackIndices.sorted().indexOf(wanted)
                    if (place in audioTracks.indices && audioTracks.size == req.audioTrackIndices.size) {
                        audioTracks[place].first
                    } else {
                        null
                    }
                } else {
                    null
                }
                (byIndex ?: byOrder)?.let { mpv.setPropertyInt("aid", it) }
            }

            when {
                req.disableSubtitles -> mpv.setPropertyString("sid", "no")
                req.sidecarSubtitleUrl != null -> {
                    mpv.command(arrayOf("sub-add", req.sidecarSubtitleUrl, "select"))
                }
                req.subtitleStreamIndex != null -> {
                    val matched = subTracks.firstOrNull { it.second == req.subtitleStreamIndex }?.first
                    if (matched != null) mpv.setPropertyInt("sid", matched)
                    else mpv.setPropertyString("sid", "no")
                }
            }
        }
    }

    private fun checkPlayingTransition() {
        val nowPlaying = isPlaying
        if (nowPlaying != lastReportedPlaying) {
            lastReportedPlaying = nowPlaying
            mainHandler.post { callbacks.onIsPlayingChanged(nowPlaying) }
        }
    }

    private fun notifyState() {
        mainHandler.post { callbacks.onStateChanged() }
    }

    private fun notifyVideoSize() {
        val w = videoWidth
        val h = videoHeight
        if (w > 0 && h > 0) {
            mainHandler.post { callbacks.onVideoSizeChanged(w, h) }
        }
    }

    private fun requestAudioFocus() {
        audioManager?.requestAudioFocus(focusRequest)
    }

    private fun abandonAudioFocus() {
        audioManager?.abandonAudioFocusRequest(focusRequest)
    }

    private inline fun withMpv(block: MPVLib.() -> Unit) {
        synchronized(lock) {
            if (!destroyed) mpv.block()
        }
    }

    companion object {
        private const val TAG = "MatineeMpv"
        private const val SUB_POS_REST = 95
        private const val SUB_POS_LIFTED = 82

        @Volatile private var cachedCaPath: String? = null
        @Volatile private var cachedFontsDir: String? = null

        /**
         * Provides a small directory with Android's Roboto system fonts so libass
         * can render plain SRT/WebVTT and unembedded ASS subtitles without scanning
         * the entire `/system/fonts` tree.
         */
        private fun ensureFontsDir(context: Context): String? {
            cachedFontsDir?.takeIf { File(it).isDirectory }?.let { return it }
            return runCatching {
                val dir = File(context.cacheDir, "mpv-fonts").apply { mkdirs() }
                val candidates = listOf(
                    "Roboto-Regular.ttf",
                    "Roboto-Bold.ttf",
                    "Roboto-Italic.ttf",
                    "Roboto-BoldItalic.ttf",
                    "Roboto-Medium.ttf",
                    "RobotoStatic-Regular.ttf",
                    "DroidSans.ttf",
                )
                var linked = 0
                for (name in candidates) {
                    val src = File("/system/fonts", name)
                    if (!src.isFile) continue
                    val dst = File(dir, name)
                    if (!dst.exists()) src.copyTo(dst, overwrite = false)
                    linked++
                }
                if (linked > 0) dir.absolutePath.also { cachedFontsDir = it } else "/system/fonts"
            }.getOrDefault("/system/fonts")
        }

        /**
         * Exports Android's trusted CA certificates (system + user) into a PEM file
         * so mbedTLS inside libmpv verifies HTTPS servers against the device's store.
         */
        private fun ensureCaBundle(context: Context): String? {
            cachedCaPath?.takeIf { File(it).length() > 0L }?.let { return it }
            return runCatching {
                val tmf = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
                tmf.init(null as KeyStore?)
                val certs = tmf.trustManagers
                    .filterIsInstance<X509TrustManager>()
                    .flatMap { it.acceptedIssuers.toList() }
                if (certs.isEmpty()) return null
                val out = File(context.cacheDir, "mpv-ca-bundle.pem")
                out.bufferedWriter().use { writer ->
                    for (cert in certs) {
                        writer.write("-----BEGIN CERTIFICATE-----\n")
                        writer.write(Base64.encodeToString(cert.encoded, Base64.DEFAULT))
                        writer.write("-----END CERTIFICATE-----\n")
                    }
                }
                out.absolutePath.also { cachedCaPath = it }
            }.onFailure { cause ->
                Log.w(TAG, "Failed to export Android CA bundle for mpv", cause)
            }.getOrNull()
        }
    }
}
