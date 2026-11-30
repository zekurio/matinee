package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.AudioTrack
import io.github.zekurio.matinee.api.DEFAULT_PLAYBACK_PREFERENCES
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.MediaSegment
import io.github.zekurio.matinee.api.PLAYBACK_ERROR_RESTRICTED
import io.github.zekurio.matinee.api.PLAYBACK_ERROR_TOO_MANY_STREAMS
import io.github.zekurio.matinee.api.PLAYBACK_ERROR_UNPLAYABLE
import io.github.zekurio.matinee.api.PlaybackMethod
import io.github.zekurio.matinee.api.PlaybackOfflineInputPlay
import io.github.zekurio.matinee.api.PlaybackOptions
import io.github.zekurio.matinee.api.PlaybackQualityPreset
import io.github.zekurio.matinee.api.PlaybackSeekInput
import io.github.zekurio.matinee.api.PlaybackSnap
import io.github.zekurio.matinee.api.PlaybackStart
import io.github.zekurio.matinee.api.PlaybackStartInput
import io.github.zekurio.matinee.api.SubtitleDelivery
import io.github.zekurio.matinee.api.SubtitlePick
import io.github.zekurio.matinee.api.SubtitleTrack
import io.github.zekurio.matinee.api.Trickplay
import io.github.zekurio.matinee.api.TrickplayStatusReady
import io.github.zekurio.matinee.core.SessionController
import io.github.zekurio.matinee.core.isDisconnectError
import io.github.zekurio.matinee.downloads.DecodedDownload
import io.github.zekurio.matinee.downloads.DownloadsController
import io.github.zekurio.matinee.downloads.PendingReport
import io.github.zekurio.matinee.downloads.pickOfflineAudio
import io.github.zekurio.matinee.downloads.pickOfflineSubtitle
import io.github.zekurio.matinee.downloads.resolveDownloadNeighbours
import io.github.zekurio.matinee.platform.ErrorDiagnostics
import io.github.zekurio.matinee.platform.NativeDownloadKind
import io.github.zekurio.matinee.platform.NativePlayerHost
import io.github.zekurio.matinee.platform.PlaybackPhase
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.PlayerNativeEvent
import io.github.zekurio.matinee.platform.PlayerOpenRequest
import io.github.zekurio.matinee.platform.PlayerSourceKind
import io.github.zekurio.matinee.platform.SourceTracks
import io.github.zekurio.matinee.platform.VideoFit
import io.github.zekurio.matinee.platform.VideoViewport
import io.github.zekurio.matinee.platform.currentTimeMillis
import io.github.zekurio.matinee.platform.uuidV4
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.bodyAsText
import io.ktor.http.Url
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.roundToLong

sealed class PlayerUiError {
    data object ServerUnavailable : PlayerUiError()
    data object Unplayable : PlayerUiError()
    data object Restricted : PlayerUiError()
    data object TooManyStreams : PlayerUiError()
    data object DownloadUnplayable : PlayerUiError()
    data class Generic(val message: String?) : PlayerUiError()
}

enum class PlayerUiNotice {
    BURN_IN_FAILED,
    QUALITY_FAILED,
}

enum class SubtitleDelayLock {
    NONE,
    BURNED_IN,
    PLAYER_DRAWN,
}

data class PlayerUiState(
    val sessionId: String,
    val itemId: String,
    val item: MediaItem? = null,
    val offline: Boolean = false,
    val busy: Boolean = true,
    val phase: PlaybackPhase = PlaybackPhase.IDLE,
    val playing: Boolean = false,
    val wantsPlay: Boolean = true,
    val waitingForServer: Boolean = false,
    val positionSeconds: Double = 0.0,
    val durationSeconds: Double = 0.0,
    val bufferedSeconds: Double = 0.0,
    val rate: Double = 1.0,
    val fit: VideoFit = VideoFit.CONTAIN,
    val videoWidth: Int = 0,
    val videoHeight: Int = 0,
    val videoFrameRate: Double? = null,
    val engine: PlayerEngineKind = PlayerEngineKind.MPV,
    val method: String = PlaybackMethod.direct,
    val audioTracks: List<AudioTrack> = emptyList(),
    val activeAudio: AudioTrack? = null,
    val subtitleTracks: List<SubtitleTrack> = emptyList(),
    val activeSubtitle: SubtitleTrack? = null,
    val subtitleMode: String? = null,
    val subtitleDelayMs: Int = 0,
    val subtitleDelayLock: SubtitleDelayLock = SubtitleDelayLock.NONE,
    val webVtt: WebVtt? = null,
    val drawCaptionsInPlayer: Boolean = false,
    val quality: String = "original",
    val qualities: List<PlaybackQualityPreset> = emptyList(),
    val previousEpisode: MediaItem? = null,
    val nextEpisode: MediaItem? = null,
    val segments: List<MediaSegment> = emptyList(),
    val activeSegment: MediaSegment? = null,
    val upNextAt: Double? = null,
    val showUpNext: Boolean = false,
    val trickplay: Trickplay? = null,
    val options: PlaybackOptions? = null,
    val error: PlayerUiError? = null,
    val notice: PlayerUiNotice? = null,
)

interface PlayerSessionController {
    val state: StateFlow<PlayerUiState>
    fun togglePlayPause()
    fun play()
    fun pause()
    fun seekTo(seconds: Double)
    fun skipBy(deltaSeconds: Double)
    fun setRate(rate: Double)
    fun setVideoFit(fit: VideoFit)
    fun setViewport(viewport: VideoViewport?)
    fun selectAudio(audioIndex: Int)
    fun selectSubtitle(trackId: String?)
    fun adjustSubtitleDelay(deltaMs: Int)
    fun selectQuality(quality: String)
    fun skipActiveSegment()
    fun setDrawCaptionsInPlayer(inPlayer: Boolean)
    fun setAway(away: Boolean)
    fun retry()
    fun clearNotice()
    fun close()
}

private const val STALL_NOTICE_MS = 10_000L
private const val STALL_LIMIT_MS = 60_000L
private const val REPORT_PLAYING_MS = 10_000L
private const val REPORT_PAUSED_MS = 30_000L
private const val TICK_MS = 250L

private var nextNativeSessionId = 1

class OnlinePlaybackSession(
    private val itemId: String,
    private val initialStartAt: Double?,
    private val api: MatineeApi,
    private val httpClient: HttpClient,
    private val sessionController: SessionController,
    private val playerHost: NativePlayerHost,
    private val preferencesStore: PlayerPreferencesStore,
    private val reportStore: PlaybackReportStore,
    private val languageTag: String,
    private val scope: CoroutineScope,
    private val onProgressCommitted: () -> Unit = {},
) : PlayerSessionController {

    private val sessionId = uuidV4()
    private val relay = PlaybackRelay()
    private val presence = PresenceHold(api, sessionId, scope, onLost = { enqueueReport(closed = false) })
    private val failedMethods = LinkedHashSet<String>()
    private val skippedSegments = LinkedHashSet<Triple<String, Double, Double>>()

    private var currentNativeId: Int? = null
    private var nativeEventsJob: Job? = null
    private var tickJob: Job? = null
    private var trickplayJob: Job? = null
    private var captionFetchJob: Job? = null
    private var requestSeq = 0
    private var plan: PlaybackStart? = null
    private var offsetSeconds = 0.0
    private var rawPositionSeconds = 0.0
    private var rawBufferedSeconds = 0.0
    private var rawDurationSeconds = 0.0
    private var hasTimeline = false
    private var opened = false
    private var closed = false
    private var away = false
    private var resting = false
    private var viewport: VideoViewport? = null
    private var playedSeconds = 0.0
    private var lastReportAtMs = 0L
    private var stallSinceMs: Long? = null
    private var lastStallPos = -1.0
    private var lastStallBuf = -1.0
    private var activeWebVttUrl: String? = null
    private var lastSubtitleTrackId: String? = null
    private var selectedAudioIndex: Int? = null
    private var selectedSubtitleId: String? = null
    private var subtitlesExplicitOff = false
    private var selectedQuality: String = preferencesStore.state.value.quality

    private var reportSending = false
    private var queuedReport: Boolean? = null

    private val _state = MutableStateFlow(
        PlayerUiState(
            sessionId = sessionId,
            itemId = itemId,
            engine = effectiveEngine(),
            fit = preferencesStore.state.value.defaultFit,
            quality = selectedQuality,
        ),
    )
    override val state: StateFlow<PlayerUiState> = _state.asStateFlow()

    init {
        reportStore.setDevice(playerHost.deviceDiagnostics())
        presence.hold = true
        startTickLoop()
        scope.launch {
            runCatching { api.playback.options() }.getOrNull()?.let { opts ->
                _state.value = _state.value.copy(options = opts)
            }
        }
        trickplayJob = scope.launch {
            runCatching {
                api.trickplayUntilSettled(itemId).collect { status ->
                    if (status is TrickplayStatusReady) {
                        _state.value = _state.value.copy(trickplay = status.images)
                    }
                }
            }
        }
        scope.launch {
            askStart(at = initialStartAt, forceReload = true, reason = "initial")
        }
    }

    private fun effectiveEngine(): PlayerEngineKind {
        val pref = preferencesStore.state.value.engine
        return if (pref == PlayerEngineKind.MEDIA3 && !playerHost.supportsMedia3) PlayerEngineKind.MPV else pref
    }

    private fun startTickLoop() {
        tickJob?.cancel()
        tickJob = scope.launch {
            while (isActive && !closed) {
                delay(TICK_MS)
                val st = _state.value
                if (st.playing && st.phase == PlaybackPhase.READY) {
                    playedSeconds += TICK_MS / 1000.0
                }
                checkStall()
                updateOverlays()
                if (!resting && opened && st.error == null) {
                    val now = currentTimeMillis()
                    val interval = if (st.playing) REPORT_PLAYING_MS else REPORT_PAUSED_MS
                    if (now - lastReportAtMs >= interval) {
                        enqueueReport(closed = false)
                    }
                }
            }
        }
    }

    private fun checkStall() {
        val st = _state.value
        val stalledCandidate = opened && hasTimeline && !closed && !st.busy && st.error == null &&
            st.phase == PlaybackPhase.BUFFERING && st.wantsPlay
        if (!stalledCandidate) {
            stallSinceMs = null
            if (st.waitingForServer) _state.value = st.copy(waitingForServer = false)
            return
        }
        val now = currentTimeMillis()
        if (rawPositionSeconds != lastStallPos || rawBufferedSeconds != lastStallBuf) {
            lastStallPos = rawPositionSeconds
            lastStallBuf = rawBufferedSeconds
            stallSinceMs = now
            if (st.waitingForServer) _state.value = st.copy(waitingForServer = false)
            return
        }
        val since = stallSinceMs ?: run {
            stallSinceMs = now
            return
        }
        val elapsed = now - since
        if (elapsed >= STALL_LIMIT_MS) {
            requestSeq++
            reportStore.updateLastError(ErrorDiagnostics(code = -1, name = "STALL_TIMEOUT"))
            currentNativeId?.let { playerHost.pause(it) }
            _state.value = st.copy(
                waitingForServer = false,
                playing = false,
                wantsPlay = false,
                error = PlayerUiError.ServerUnavailable,
            )
            enqueueReport(closed = false)
        } else if (elapsed >= STALL_NOTICE_MS && !st.waitingForServer) {
            _state.value = st.copy(waitingForServer = true)
        }
    }

    private fun updateOverlays() {
        val st = _state.value
        val pos = st.positionSeconds
        val seg = st.segments.firstOrNull { s ->
            Triple(s.kind, s.start, s.end) !in skippedSegments && pos >= s.start && pos < s.end - 1.0
        }
        val upNext = st.nextEpisode != null && (
            st.phase == PlaybackPhase.ENDED || (st.upNextAt != null && pos >= st.upNextAt)
            )
        if (seg != st.activeSegment || upNext != st.showUpNext) {
            _state.value = st.copy(activeSegment = seg, showUpNext = upNext)
        }
    }

    private suspend fun askStart(
        at: Double?,
        nearest: Boolean = false,
        forceReload: Boolean = false,
        reason: String,
    ) {
        val seq = ++requestSeq
        val previous = plan
        val engine = effectiveEngine()
        val prefs = preferencesStore.state.value
        val device = buildPlaybackDevice(engine, playerHost.codecs(), prefs, languageTag)
        _state.value = _state.value.copy(busy = true, error = null, waitingForServer = false)

        val answer = try {
            api.playback.start(
                PlaybackStartInput(
                    itemId = itemId,
                    sessionId = sessionId,
                    device = device,
                    audio = selectedAudioIndex,
                    subtitlesOn = if (subtitlesExplicitOff) false else selectedSubtitleId?.let { true },
                    subtitle = when {
                        subtitlesExplicitOff -> SubtitlePick(trackId = null)
                        selectedSubtitleId != null -> SubtitlePick(trackId = selectedSubtitleId)
                        else -> null
                    },
                    quality = selectedQuality,
                    position = at,
                    snap = if (nearest) PlaybackSnap.nearest else null,
                    failed = failedMethods.takeIf { it.isNotEmpty() }?.toList(),
                ),
            )
        } catch (c: CancellationException) {
            throw c
        } catch (apiError: ApiException) {
            if (seq != requestSeq || closed) return
            val mapped = when (apiError.code) {
                PLAYBACK_ERROR_UNPLAYABLE -> PlayerUiError.Unplayable
                PLAYBACK_ERROR_RESTRICTED -> PlayerUiError.Restricted
                PLAYBACK_ERROR_TOO_MANY_STREAMS -> PlayerUiError.TooManyStreams
                else -> if (apiError.status in listOf(502, 503, 504)) {
                    PlayerUiError.ServerUnavailable
                } else {
                    PlayerUiError.Generic(apiError.message)
                }
            }
            _state.value = _state.value.copy(busy = false, error = mapped)
            return
        } catch (cause: Throwable) {
            if (seq != requestSeq || closed) return
            val mapped = if (isDisconnectError(cause)) PlayerUiError.ServerUnavailable else PlayerUiError.Generic(cause.message)
            _state.value = _state.value.copy(busy = false, error = mapped)
            return
        }
        if (seq != requestSeq || closed) return

        var notice: PlayerUiNotice? = _state.value.notice
        if (selectedSubtitleId != null && answer.subtitle == null) {
            selectedSubtitleId = null
            notice = PlayerUiNotice.BURN_IN_FAILED
        }
        if (selectedQuality != "original" && answer.quality == "original" && answer.original) {
            selectedQuality = "original"
            notice = PlayerUiNotice.QUALITY_FAILED
        }

        val reuse = !forceReload && previous != null && sameSource(previous, answer)
        plan = answer
        if (!reuse) {
            offsetSeconds = answer.offset
        }
        val activeSub = answer.subtitle
        if (activeSub != null) lastSubtitleTrackId = activeSub.id

        val delayLock = when {
            activeSub == null -> SubtitleDelayLock.NONE
            answer.subtitleMode == SubtitleDelivery.burnIn -> SubtitleDelayLock.BURNED_IN
            engine == PlayerEngineKind.MEDIA3 && answer.subtitleMode != SubtitleDelivery.webvtt -> SubtitleDelayLock.PLAYER_DRAWN
            else -> SubtitleDelayLock.NONE
        }

        _state.value = _state.value.copy(
            item = answer.item,
            busy = false,
            engine = engine,
            method = answer.method,
            audioTracks = answer.audioTracks,
            activeAudio = answer.audio,
            subtitleTracks = answer.subtitleTracks,
            activeSubtitle = activeSub,
            subtitleMode = answer.subtitleMode,
            subtitleDelayLock = delayLock,
            quality = answer.quality,
            qualities = answer.qualities,
            previousEpisode = answer.previous,
            nextEpisode = answer.next,
            segments = answer.segments,
            upNextAt = answer.upNextAt,
            durationSeconds = answer.item.durationSeconds ?: _state.value.durationSeconds,
            positionSeconds = if (reuse) _state.value.positionSeconds else answer.position,
            notice = notice,
        )

        loadCaptionsIfWebVtt(answer)

        val tracks = buildSourceTracks(answer, engine)
        if (reuse) {
            currentNativeId?.let { playerHost.setSourceTracks(it, tracks) }
        } else {
            reportStore.recordAttempt(
                PlaybackAttemptRecord(
                    engine = engine,
                    method = answer.method,
                    hls = answer.hls,
                    quality = answer.quality,
                    reason = reason,
                ),
            )
            openNative(answer, engine, tracks)
        }
    }

    private fun sameSource(a: PlaybackStart, b: PlaybackStart): Boolean {
        if (a.method != b.method || a.hls != b.hls) return false
        if (a.method == PlaybackMethod.direct) return true
        val burnA = if (a.subtitleMode == SubtitleDelivery.burnIn) a.subtitle?.id else null
        val burnB = if (b.subtitleMode == SubtitleDelivery.burnIn) b.subtitle?.id else null
        return a.audio?.index == b.audio?.index &&
            a.quality == b.quality &&
            a.convertedAudio == b.convertedAudio &&
            a.convertedVideo == b.convertedVideo &&
            burnA == burnB
    }

    private fun buildSourceTracks(answer: PlaybackStart, engine: PlayerEngineKind): SourceTracks {
        val audioOrdinal = answer.audio?.let { active ->
            answer.audioTracks.indexOfFirst { it.index == active.index }.takeIf { it >= 0 }
        }
        val subtitleUrl = when {
            answer.subtitleUrl == null -> null
            answer.subtitleMode == SubtitleDelivery.webvtt && !_state.value.drawCaptionsInPlayer -> null
            else -> prepareMediaUrl(api.paths.server(answer.subtitleUrl), engine)
        }
        val embeddedSubIndex = if (answer.subtitleMode == null && answer.subtitle != null && answer.subtitle.source == "embedded") {
            answer.subtitle.id.toIntOrNull()
        } else {
            null
        }
        return SourceTracks(
            audioIndex = answer.audio?.index,
            audioOrdinal = audioOrdinal,
            subtitleIndex = embeddedSubIndex,
            subtitleUrl = subtitleUrl,
            subtitleOffsetSeconds = offsetSeconds - _state.value.subtitleDelayMs / 1000.0,
        )
    }

    private fun prepareMediaUrl(url: Url, engine: PlayerEngineKind): String {
        val headers = sessionController.authHeadersFor(url)
        return if (engine == PlayerEngineKind.MPV && headers.isNotEmpty()) {
            relay.register(url.toString(), headers)
        } else {
            url.toString()
        }
    }

    private fun openNative(answer: PlaybackStart, engine: PlayerEngineKind, tracks: SourceTracks) {
        disposeNative()
        val nativeId = nextNativeSessionId++
        currentNativeId = nativeId
        opened = true
        hasTimeline = false
        stallSinceMs = null
        val resolvedUrl = api.paths.server(answer.url)
        val headers = sessionController.authHeadersFor(resolvedUrl)
        val playUrl = if (engine == PlayerEngineKind.MPV && headers.isNotEmpty()) {
            relay.register(resolvedUrl.toString(), headers)
        } else {
            resolvedUrl.toString()
        }
        val prefs = preferencesStore.state.value
        val sourceKind = when {
            answer.hls -> PlayerSourceKind.HLS
            answer.method == PlaybackMethod.direct -> PlayerSourceKind.FILE
            else -> PlayerSourceKind.MP4
        }
        val request = PlayerOpenRequest(
            url = playUrl,
            headers = if (engine == PlayerEngineKind.MPV) emptyMap() else headers,
            startMs = (answer.start * 1000.0).roundToLong().coerceAtLeast(0L),
            engine = engine,
            fit = _state.value.fit,
            viewport = viewport,
            sourceKind = sourceKind,
            tracks = tracks,
            autoplay = _state.value.wantsPlay,
            softwareDecoders = prefs.softwareDecoders,
            subtitleScale = prefs.subtitleScale,
            systemSubtitleScale = prefs.useSystemCaptions,
            subtitleColorArgb = prefs.subtitleColor.argb,
            subtitleBackgroundArgb = prefs.subtitleBackground.argb,
            subtitleEdge = prefs.subtitleEdge,
        )
        nativeEventsJob = scope.launch {
            playerHost.open(nativeId, request).collect { event ->
                if (currentNativeId != nativeId || closed) return@collect
                handleNativeEvent(event)
            }
        }
    }

    private fun handleNativeEvent(event: PlayerNativeEvent) {
        when (event) {
            is PlayerNativeEvent.State -> {
                val normalizedWantsPlay = event.wantsPlay &&
                    (event.phase == PlaybackPhase.BUFFERING || event.phase == PlaybackPhase.READY)
                _state.value = _state.value.copy(
                    phase = event.phase,
                    playing = event.playing,
                    wantsPlay = normalizedWantsPlay,
                )
                syncRest()
                if (event.phase == PlaybackPhase.ERROR) {
                    handlePlaybackError(event.serverUnavailable, event.message)
                }
            }
            is PlayerNativeEvent.Timeline -> {
                hasTimeline = true
                rawPositionSeconds = event.positionMs / 1000.0
                rawBufferedSeconds = (event.bufferedMs ?: event.positionMs) / 1000.0
                if (event.durationMs != null && event.durationMs > 0L) {
                    rawDurationSeconds = event.durationMs / 1000.0
                }
                val duration = plan?.item?.durationSeconds ?: (offsetSeconds + rawDurationSeconds)
                _state.value = _state.value.copy(
                    positionSeconds = (offsetSeconds + rawPositionSeconds).coerceAtLeast(0.0),
                    bufferedSeconds = (offsetSeconds + rawBufferedSeconds).coerceAtLeast(0.0),
                    durationSeconds = duration.coerceAtLeast(0.0),
                )
            }
            is PlayerNativeEvent.Video -> {
                _state.value = _state.value.copy(
                    videoWidth = event.width,
                    videoHeight = event.height,
                    videoFrameRate = event.frameRate,
                )
            }
            is PlayerNativeEvent.ActiveEngine -> {
                _state.value = _state.value.copy(engine = event.engine)
            }
            is PlayerNativeEvent.Diagnostics -> {
                event.tracks?.let(reportStore::updateLastTracks)
                event.decoder?.let { reportStore.updateLastDecoder(event.decoderKind, it) }
                event.error?.let(reportStore::updateLastError)
            }
            is PlayerNativeEvent.Tracks -> Unit
        }
    }

    private fun handlePlaybackError(serverUnavailable: Boolean, message: String?) {
        if (serverUnavailable) {
            _state.value = _state.value.copy(error = PlayerUiError.ServerUnavailable)
            return
        }
        val lost = plan
        if (lost != null && lost.method !in failedMethods) {
            failedMethods.add(lost.method)
            scope.launch {
                askStart(at = _state.value.positionSeconds, forceReload = true, reason = "fallback")
            }
        } else {
            _state.value = _state.value.copy(error = PlayerUiError.Generic(message))
        }
    }

    private fun loadCaptionsIfWebVtt(answer: PlaybackStart) {
        captionFetchJob?.cancel()
        val url = answer.subtitleUrl
        if (answer.subtitleMode != SubtitleDelivery.webvtt || url.isNullOrBlank()) {
            activeWebVttUrl = null
            _state.value = _state.value.copy(webVtt = null)
            return
        }
        val fullUrl = api.paths.server(url)
        activeWebVttUrl = fullUrl.toString()
        captionFetchJob = scope.launch {
            runCatching {
                val headers = sessionController.authHeadersFor(fullUrl)
                val res = httpClient.get(fullUrl) {
                    for ((k, v) in headers) header(k, v)
                }
                if (res.status.value in 200..299) {
                    val vtt = WebVtt.parse(res.bodyAsText())
                    if (activeWebVttUrl == fullUrl.toString()) {
                        _state.value = _state.value.copy(webVtt = vtt)
                    }
                }
            }
        }
    }

    override fun togglePlayPause() {
        if (_state.value.wantsPlay) pause() else play()
    }

    override fun play() {
        _state.value = _state.value.copy(wantsPlay = true)
        syncRest()
        currentNativeId?.let { playerHost.play(it) }
    }

    override fun pause() {
        _state.value = _state.value.copy(wantsPlay = false)
        syncRest()
        currentNativeId?.let { playerHost.pause(it) }
    }

    override fun seekTo(seconds: Double) {
        val duration = _state.value.durationSeconds
        val target = seconds.coerceIn(0.0, max(0.0, duration - 1.0))
        skippedSegments.clear()
        val current = plan ?: return
        if (current.method == PlaybackMethod.direct || current.hls) {
            val localMs = (max(0.0, target - offsetSeconds) * 1000.0).roundToLong()
            _state.value = _state.value.copy(positionSeconds = target)
            currentNativeId?.let { playerHost.seekTo(it, localMs) }
            return
        }
        if (current.method == PlaybackMethod.remux && current.audio != null) {
            val seq = ++requestSeq
            scope.launch {
                try {
                    val seek = api.playback.seek(
                        PlaybackSeekInput(
                            itemId = itemId,
                            sessionId = sessionId,
                            audio = current.audio.index,
                            position = target,
                            snap = PlaybackSnap.nearest,
                            audioCodecs = listOf("aac", "opus"),
                        ),
                    )
                    if (seq != requestSeq || closed) return@launch
                    offsetSeconds = seek.offset
                    val updated = current.copy(url = seek.url, offset = seek.offset, start = 0.0)
                    plan = updated
                    openNative(updated, _state.value.engine, buildSourceTracks(updated, _state.value.engine))
                } catch (_: Throwable) {
                    askStart(at = target, nearest = true, forceReload = true, reason = "seek")
                }
            }
            return
        }
        scope.launch {
            askStart(at = target, nearest = true, forceReload = true, reason = "seek")
        }
    }

    override fun skipBy(deltaSeconds: Double) {
        seekTo(_state.value.positionSeconds + deltaSeconds)
    }

    override fun setRate(rate: Double) {
        _state.value = _state.value.copy(rate = rate)
        currentNativeId?.let { playerHost.setRate(it, rate) }
    }

    override fun setVideoFit(fit: VideoFit) {
        _state.value = _state.value.copy(fit = fit)
        currentNativeId?.let { playerHost.setVideoFit(it, fit) }
    }

    override fun setViewport(viewport: VideoViewport?) {
        this.viewport = viewport
        currentNativeId?.let { playerHost.setViewport(it, viewport) }
    }

    override fun selectAudio(audioIndex: Int) {
        selectedAudioIndex = audioIndex
        scope.launch {
            runCatching { api.playback.pickTracks(itemId = itemId, audio = audioIndex) }
            askStart(at = _state.value.positionSeconds, forceReload = false, reason = "audio")
        }
    }

    override fun selectSubtitle(trackId: String?) {
        if (trackId == null) {
            subtitlesExplicitOff = true
            selectedSubtitleId = null
        } else {
            subtitlesExplicitOff = false
            selectedSubtitleId = trackId
            failedMethods.remove(PlaybackMethod.transcode)
        }
        scope.launch {
            runCatching { api.playback.pickTracks(itemId = itemId, subtitle = SubtitlePick(trackId = trackId)) }
            askStart(at = _state.value.positionSeconds, forceReload = false, reason = "subtitle")
        }
    }

    override fun adjustSubtitleDelay(deltaMs: Int) {
        if (_state.value.subtitleDelayLock != SubtitleDelayLock.NONE) return
        val next = (_state.value.subtitleDelayMs + deltaMs).coerceIn(-10_000, 10_000)
        _state.value = _state.value.copy(subtitleDelayMs = next)
        plan?.let { p ->
            currentNativeId?.let { id -> playerHost.setSourceTracks(id, buildSourceTracks(p, _state.value.engine)) }
        }
    }

    override fun selectQuality(quality: String) {
        selectedQuality = quality
        if (quality != "original") {
            failedMethods.remove(PlaybackMethod.transcode)
        }
        scope.launch {
            askStart(at = _state.value.positionSeconds, forceReload = false, reason = "quality")
        }
    }

    override fun skipActiveSegment() {
        val seg = _state.value.activeSegment ?: return
        skippedSegments.add(Triple(seg.kind, seg.start, seg.end))
        _state.value = _state.value.copy(activeSegment = null)
        seekTo(seg.end)
    }

    override fun setDrawCaptionsInPlayer(inPlayer: Boolean) {
        if (_state.value.drawCaptionsInPlayer == inPlayer) return
        _state.value = _state.value.copy(drawCaptionsInPlayer = inPlayer)
        val p = plan ?: return
        if (p.subtitleMode == SubtitleDelivery.webvtt && p.subtitleUrl != null) {
            val url = if (inPlayer) prepareMediaUrl(api.paths.server(p.subtitleUrl), _state.value.engine) else null
            currentNativeId?.let { playerHost.setSubtitleUrl(it, url) }
        }
    }

    override fun setAway(away: Boolean) {
        this.away = away
        syncRest()
    }

    private fun syncRest() {
        val nextRest = away && !_state.value.wantsPlay
        if (nextRest == resting) return
        resting = nextRest
        if (resting) {
            presence.hold = false
            enqueueReport(closed = true)
        } else {
            presence.hold = true
            enqueueReport(closed = false)
        }
    }

    override fun retry() {
        failedMethods.clear()
        scope.launch {
            askStart(at = _state.value.positionSeconds, forceReload = true, reason = "retry")
        }
    }

    override fun clearNotice() {
        _state.value = _state.value.copy(notice = null)
    }

    override fun close() {
        if (closed) return
        closed = true
        tickJob?.cancel()
        trickplayJob?.cancel()
        captionFetchJob?.cancel()
        disposeNative()
        presence.close()
        relay.close()
        scope.launch {
            sendReportNow(closed = true)
            onProgressCommitted()
        }
    }

    private fun disposeNative() {
        nativeEventsJob?.cancel()
        nativeEventsJob = null
        currentNativeId?.let { playerHost.dispose(it) }
        currentNativeId = null
    }

    private fun enqueueReport(closed: Boolean) {
        queuedReport = (queuedReport == true) || closed
        if (reportSending) return
        reportSending = true
        scope.launch {
            try {
                while (true) {
                    val isClose = queuedReport ?: break
                    queuedReport = null
                    sendReportNow(closed = isClose)
                }
            } finally {
                reportSending = false
            }
        }
    }

    private suspend fun sendReportNow(closed: Boolean) {
        if (!opened) return
        val st = _state.value
        val played = playedSeconds
        playedSeconds = 0.0
        lastReportAtMs = currentTimeMillis()
        runCatching {
            api.playback.report(
                itemId = itemId,
                positionSeconds = st.positionSeconds,
                durationSeconds = st.durationSeconds.takeIf { it > 0.0 },
                sessionId = sessionId,
                playedSeconds = played.takeIf { it > 0.0 },
                paused = !st.playing,
                closed = closed,
            )
        }
    }
}

class OfflinePlaybackSession(
    private val download: DecodedDownload,
    private val initialStartAt: Double?,
    private val origin: String,
    private val downloadsController: DownloadsController,
    private val playerHost: NativePlayerHost,
    private val preferencesStore: PlayerPreferencesStore,
    private val languageTag: String,
    private val scope: CoroutineScope,
    private val apiProvider: () -> MatineeApi?,
    private val onProgressCommitted: () -> Unit = {},
) : PlayerSessionController {

    private val sessionId = uuidV4()
    private val skippedSegments = LinkedHashSet<Triple<String, Double, Double>>()
    private val startedAtMs = currentTimeMillis()
    private var nativeId: Int? = null
    private var eventsJob: Job? = null
    private var tickJob: Job? = null
    private var playedSeconds = 0.0
    private var lastReportAtMs = 0L
    private var closed = false
    private var viewport: VideoViewport? = null

    private val meta = download.meta
    private val item = meta?.item
    private val audioTracks = meta?.audioTracks.orEmpty()
    private val subtitleTracks = meta?.subtitleTracks.orEmpty()
    private val segments = meta?.offline?.segments.orEmpty()
    private val upNextAt = meta?.offline?.upNextAt
    private val neighbours = if (meta != null) {
        val finishedMetas = downloadsController.finishedForServer(origin)
            .mapNotNull { (k, v) -> v.meta?.let { k to it } }
            .toMap()
        resolveDownloadNeighbours(download.entry.id, meta, finishedMetas)
    } else {
        io.github.zekurio.matinee.downloads.DownloadNeighbours()
    }

    private val _state = MutableStateFlow(
        PlayerUiState(
            sessionId = sessionId,
            itemId = download.entry.id,
            item = item,
            offline = true,
            busy = false,
            engine = effectiveEngine(),
            fit = preferencesStore.state.value.defaultFit,
            durationSeconds = item?.durationSeconds ?: 0.0,
            audioTracks = audioTracks,
            subtitleTracks = subtitleTracks,
            previousEpisode = neighbours.previous,
            nextEpisode = neighbours.next,
            segments = segments,
            upNextAt = upNextAt,
        ),
    )
    override val state: StateFlow<PlayerUiState> = _state.asStateFlow()

    init {
        val pending = downloadsController.pendingProgress.reportFor(origin, download.entry.id)
        val resumeSec = initialStartAt
            ?: pending?.takeIf { !it.completed }?.positionSeconds
            ?: item?.progress?.takeIf { !it.completed }?.positionSeconds
            ?: 0.0
        val pickedAudio = pickOfflineAudio(audioTracks, DEFAULT_PLAYBACK_PREFERENCES, item?.title?.originalLanguage)
        val pickedSub = pickOfflineSubtitle(subtitleTracks, pickedAudio, DEFAULT_PLAYBACK_PREFERENCES, languageTag)
        _state.value = _state.value.copy(
            positionSeconds = resumeSec,
            activeAudio = pickedAudio,
            activeSubtitle = pickedSub,
        )
        openFile(resumeSec, pickedAudio, pickedSub)
        tickJob = scope.launch {
            while (isActive && !closed) {
                delay(TICK_MS)
                val st = _state.value
                if (st.playing && st.phase == PlaybackPhase.READY) {
                    playedSeconds += TICK_MS / 1000.0
                }
                val pos = st.positionSeconds
                val seg = segments.firstOrNull { s ->
                    Triple(s.kind, s.start, s.end) !in skippedSegments && pos >= s.start && pos < s.end - 1.0
                }
                val upNext = st.nextEpisode != null && (
                    st.phase == PlaybackPhase.ENDED || (upNextAt != null && pos >= upNextAt)
                    )
                if (seg != st.activeSegment || upNext != st.showUpNext) {
                    _state.value = st.copy(activeSegment = seg, showUpNext = upNext)
                }
                val now = currentTimeMillis()
                val interval = if (st.playing) REPORT_PLAYING_MS else REPORT_PAUSED_MS
                if (now - lastReportAtMs >= interval) {
                    reportOffline(closed = false)
                }
            }
        }
    }

    private fun effectiveEngine(): PlayerEngineKind {
        val pref = preferencesStore.state.value.engine
        return if (pref == PlayerEngineKind.MEDIA3 && !playerHost.supportsMedia3) PlayerEngineKind.MPV else pref
    }

    private fun openFile(startSeconds: Double, audio: AudioTrack?, subtitle: SubtitleTrack?) {
        val id = nextNativeSessionId++
        nativeId = id
        val engine = effectiveEngine()
        val prefs = preferencesStore.state.value
        val sourceKind = if (download.entry.kind == NativeDownloadKind.DEVICE) PlayerSourceKind.MP4 else PlayerSourceKind.FILE
        val tracks = buildOfflineTracks(audio, subtitle)
        val fileUri = if (download.filePath.startsWith("file://")) download.filePath else "file://${download.filePath}"
        val request = PlayerOpenRequest(
            url = fileUri,
            startMs = (startSeconds * 1000.0).roundToLong().coerceAtLeast(0L),
            engine = engine,
            fit = _state.value.fit,
            viewport = viewport,
            sourceKind = sourceKind,
            tracks = tracks,
            autoplay = true,
            softwareDecoders = prefs.softwareDecoders,
            subtitleScale = prefs.subtitleScale,
            systemSubtitleScale = prefs.useSystemCaptions,
            subtitleColorArgb = prefs.subtitleColor.argb,
            subtitleBackgroundArgb = prefs.subtitleBackground.argb,
            subtitleEdge = prefs.subtitleEdge,
        )
        eventsJob = scope.launch {
            playerHost.open(id, request).collect { event ->
                if (nativeId != id || closed) return@collect
                when (event) {
                    is PlayerNativeEvent.State -> {
                        val wants = event.wantsPlay && (event.phase == PlaybackPhase.BUFFERING || event.phase == PlaybackPhase.READY)
                        _state.value = _state.value.copy(
                            phase = event.phase,
                            playing = event.playing,
                            wantsPlay = wants,
                            error = if (event.phase == PlaybackPhase.ERROR) PlayerUiError.DownloadUnplayable else _state.value.error,
                        )
                    }
                    is PlayerNativeEvent.Timeline -> {
                        val dur = event.durationMs?.takeIf { it > 0L }?.let { it / 1000.0 } ?: _state.value.durationSeconds
                        _state.value = _state.value.copy(
                            positionSeconds = event.positionMs / 1000.0,
                            bufferedSeconds = (event.bufferedMs ?: event.positionMs) / 1000.0,
                            durationSeconds = dur,
                        )
                    }
                    is PlayerNativeEvent.Video -> _state.value = _state.value.copy(
                        videoWidth = event.width,
                        videoHeight = event.height,
                        videoFrameRate = event.frameRate,
                    )
                    is PlayerNativeEvent.ActiveEngine -> _state.value = _state.value.copy(engine = event.engine)
                    else -> Unit
                }
            }
        }
    }

    private fun buildOfflineTracks(audio: AudioTrack?, subtitle: SubtitleTrack?): SourceTracks {
        val ordinal = audio?.let { a -> audioTracks.indexOfFirst { it.index == a.index }.takeIf { it >= 0 } }
        val audioIndex = when (download.entry.kind) {
            NativeDownloadKind.ORIGINAL -> audio?.index
            NativeDownloadKind.DEVICE -> ordinal?.plus(1)
        }
        val savedSub = subtitle?.let { sub ->
            download.entry.subtitles.firstOrNull { it.trackId == sub.id }
        }
        return SourceTracks(
            audioIndex = audioIndex,
            audioOrdinal = ordinal,
            subtitleUrl = savedSub?.file?.let { if (it.startsWith("file://")) it else "file://$it" },
            subtitleOffsetSeconds = -_state.value.subtitleDelayMs / 1000.0,
        )
    }

    private fun reportOffline(closed: Boolean) {
        val st = _state.value
        lastReportAtMs = currentTimeMillis()
        val duration = st.durationSeconds.takeIf { it > 0.0 }
        val completed = duration != null && st.positionSeconds >= duration * 0.9
        val api = apiProvider()
        val played = playedSeconds
        playedSeconds = 0.0
        scope.launch {
            if (api != null) {
                val ok = runCatching {
                    api.playback.report(
                        itemId = download.entry.id,
                        positionSeconds = st.positionSeconds,
                        durationSeconds = duration,
                        sessionId = sessionId,
                        playedSeconds = played.takeIf { it > 0.0 },
                        paused = !st.playing,
                        closed = closed,
                    )
                }.isSuccess
                if (ok) {
                    downloadsController.pendingProgress.clearItem(origin, download.entry.id)
                    if (closed) onProgressCommitted()
                    return@launch
                }
            }
            downloadsController.pendingProgress.record(
                report = PendingReport(
                    server = origin,
                    itemId = download.entry.id,
                    positionSeconds = st.positionSeconds,
                    durationSeconds = duration,
                    completed = completed,
                    updatedAtMs = currentTimeMillis(),
                ),
                play = if (played > 0.0) {
                    PlaybackOfflineInputPlay(
                        sessionId = sessionId,
                        itemId = download.entry.id,
                        startedAt = startedAtMs.toString(),
                        endedAt = currentTimeMillis().toString(),
                        playedSeconds = played,
                        positionSeconds = st.positionSeconds,
                        durationSeconds = duration,
                    )
                } else {
                    null
                },
            )
            if (closed) onProgressCommitted()
        }
    }

    override fun togglePlayPause() = if (_state.value.wantsPlay) pause() else play()
    override fun play() {
        _state.value = _state.value.copy(wantsPlay = true)
        nativeId?.let { playerHost.play(it) }
    }
    override fun pause() {
        _state.value = _state.value.copy(wantsPlay = false)
        nativeId?.let { playerHost.pause(it) }
    }
    override fun seekTo(seconds: Double) {
        val target = seconds.coerceIn(0.0, max(0.0, _state.value.durationSeconds - 1.0))
        skippedSegments.clear()
        _state.value = _state.value.copy(positionSeconds = target)
        nativeId?.let { playerHost.seekTo(it, (target * 1000.0).roundToLong()) }
    }
    override fun skipBy(deltaSeconds: Double) = seekTo(_state.value.positionSeconds + deltaSeconds)
    override fun setRate(rate: Double) {
        _state.value = _state.value.copy(rate = rate)
        nativeId?.let { playerHost.setRate(it, rate) }
    }
    override fun setVideoFit(fit: VideoFit) {
        _state.value = _state.value.copy(fit = fit)
        nativeId?.let { playerHost.setVideoFit(it, fit) }
    }
    override fun setViewport(viewport: VideoViewport?) {
        this.viewport = viewport
        nativeId?.let { playerHost.setViewport(it, viewport) }
    }
    override fun selectAudio(audioIndex: Int) {
        val picked = audioTracks.firstOrNull { it.index == audioIndex } ?: return
        _state.value = _state.value.copy(activeAudio = picked)
        nativeId?.let { playerHost.setSourceTracks(it, buildOfflineTracks(picked, _state.value.activeSubtitle)) }
    }
    override fun selectSubtitle(trackId: String?) {
        val picked = trackId?.let { id -> subtitleTracks.firstOrNull { it.id == id } }
        _state.value = _state.value.copy(activeSubtitle = picked)
        nativeId?.let { playerHost.setSourceTracks(it, buildOfflineTracks(_state.value.activeAudio, picked)) }
    }
    override fun adjustSubtitleDelay(deltaMs: Int) {
        val next = (_state.value.subtitleDelayMs + deltaMs).coerceIn(-10_000, 10_000)
        _state.value = _state.value.copy(subtitleDelayMs = next)
        nativeId?.let { playerHost.setSourceTracks(it, buildOfflineTracks(_state.value.activeAudio, _state.value.activeSubtitle)) }
    }
    override fun selectQuality(quality: String) {}
    override fun skipActiveSegment() {
        val seg = _state.value.activeSegment ?: return
        skippedSegments.add(Triple(seg.kind, seg.start, seg.end))
        _state.value = _state.value.copy(activeSegment = null)
        seekTo(seg.end)
    }
    override fun setDrawCaptionsInPlayer(inPlayer: Boolean) {
        _state.value = _state.value.copy(drawCaptionsInPlayer = inPlayer)
    }
    override fun setAway(away: Boolean) {}
    override fun retry() {
        openFile(_state.value.positionSeconds, _state.value.activeAudio, _state.value.activeSubtitle)
    }
    override fun clearNotice() {
        _state.value = _state.value.copy(notice = null)
    }
    override fun close() {
        if (closed) return
        closed = true
        tickJob?.cancel()
        eventsJob?.cancel()
        nativeId?.let { playerHost.dispose(it) }
        nativeId = null
        reportOffline(closed = true)
    }
}
