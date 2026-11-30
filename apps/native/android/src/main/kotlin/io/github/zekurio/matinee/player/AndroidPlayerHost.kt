package io.github.zekurio.matinee.player

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.media3.common.text.Cue
import androidx.media3.common.util.UnstableApi
import io.github.zekurio.matinee.platform.CodecCapabilities
import io.github.zekurio.matinee.platform.DeviceDiagnostics
import io.github.zekurio.matinee.platform.NativePlayerHost
import io.github.zekurio.matinee.platform.PlaybackPhase
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.PlayerNativeEvent
import io.github.zekurio.matinee.platform.PlayerOpenRequest
import io.github.zekurio.matinee.platform.SourceTracks
import io.github.zekurio.matinee.platform.VideoFit
import io.github.zekurio.matinee.platform.VideoViewport
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/**
 * Android host for [NativePlayerHost]. Runs all view and engine calls on the main thread;
 * libmpv runs on its own thread inside [MpvEngine].
 */
@UnstableApi
internal class AndroidPlayerHost(private val activity: Activity) : NativePlayerHost {
    private val main = Handler(Looper.getMainLooper())
    private var foreground = false
    private var current: Session? = null
    private val fullscreen = PlayerFullscreen(activity)

    override val supportsMedia3: Boolean = true

    override fun codecs(): CodecCapabilities = Capabilities.codecs

    override fun deviceDiagnostics(): DeviceDiagnostics = deviceDiagnostics(activity)

    override fun setFullscreen(owner: Int, enabled: Boolean) = onMain {
        fullscreen.set(owner, enabled)
    }

    override fun open(session: Int, request: PlayerOpenRequest): Flow<PlayerNativeEvent> {
        require(request.url.isNotBlank()) { "A media URL is required." }
        val events = MutableSharedFlow<PlayerNativeEvent>(replay = 2, extraBufferCapacity = 64)
        onMain {
            closeCurrent(notify = true)
            val next = Session(session, events)
            current = next
            next.emit(PlayerNativeEvent.ActiveEngine(request.engine))
            next.emit(
                PlayerNativeEvent.State(
                    phase = PlaybackPhase.BUFFERING,
                    playing = false,
                    wantsPlay = request.autoplay,
                    serverUnavailable = false,
                ),
            )
            try {
                val host = PlayerSurfaceHost(activity, request.engine, next::surfacesChanged)
                next.host = host
                host.setFit(request.fit)
                host.setSubtitleLook(request)
                host.setViewport(request.viewport)
                val engine = when (request.engine) {
                    PlayerEngineKind.MPV -> MpvEngine(activity, next)
                    PlayerEngineKind.MEDIA3 -> Media3Engine(activity, next)
                }
                next.engine = engine
                engine.open(request.copy(autoplay = foreground && request.autoplay))
            } catch (failure: Exception) {
                next.failed(failure)
            } catch (failure: LinkageError) {
                next.failed(failure)
            }
        }
        return events.asSharedFlow()
    }

    override fun play(session: Int) = onMain {
        withEngine(session) { if (foreground) play() }
    }

    override fun pause(session: Int) = onMain {
        withEngine(session) { pause() }
    }

    override fun seekTo(session: Int, positionMs: Long) = onMain {
        withEngine(session) { seekTo(positionMs.coerceAtLeast(0)) }
    }

    override fun setRate(session: Int, rate: Double) = onMain {
        if (rate in 0.25..4.0) withEngine(session) { setRate(rate) }
    }

    override fun selectAudioTrack(session: Int, id: String?) = onMain {
        withEngine(session) { selectAudioTrack(id) }
    }

    override fun selectSubtitleTrack(session: Int, id: String?) = onMain {
        withEngine(session) { selectSubtitleTrack(id) }
    }

    override fun setSourceTracks(session: Int, tracks: SourceTracks) = onMain {
        withEngine(session) { setSourceTracks(tracks) }
    }

    override fun setSubtitleUrl(session: Int, url: String?) = onMain {
        withEngine(session) { setSubtitleUrl(url) }
    }

    override fun setVideoFit(session: Int, fit: VideoFit) = onMain {
        val live = current?.takeIf { it.id == session } ?: return@onMain
        live.host?.setFit(fit)
        live.engine?.setVideoFit(fit)
    }

    override fun setViewport(session: Int, viewport: VideoViewport?) = onMain {
        current?.takeIf { it.id == session }?.host?.setViewport(viewport)
    }

    override fun dispose(session: Int) = onMain {
        if (current?.id == session) closeCurrent(notify = false)
    }

    fun enterForeground() = onMain {
        foreground = true
    }

    fun allowPlayInBackground() = onMain {
        foreground = true
    }

    fun pauseForBackground() = onMain {
        foreground = false
        current?.engine?.pause()
    }

    fun release() = onMain {
        fullscreen.restore()
        closeCurrent(notify = false)
    }

    private fun closeCurrent(notify: Boolean) {
        val previous = current ?: return
        if (notify) {
            previous.emit(
                PlayerNativeEvent.State(
                    phase = PlaybackPhase.IDLE,
                    playing = false,
                    wantsPlay = false,
                    serverUnavailable = false,
                ),
            )
        }
        current = null
        try {
            previous.engine?.close()
        } finally {
            previous.host?.close()
        }
    }

    private inline fun withEngine(session: Int, command: PlaybackEngine.() -> Unit) {
        current?.takeIf { it.id == session }?.engine?.command()
    }

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }

    private inner class Session(
        val id: Int,
        private val events: MutableSharedFlow<PlayerNativeEvent>,
    ) : PlaybackOutput {
        var engine: PlaybackEngine? = null
        var host: PlayerSurfaceHost? = null

        fun surfacesChanged(surfaces: PlaybackSurfaces, retiring: Boolean) {
            if (current === this) engine?.setSurfaces(surfaces, retiring)
        }

        fun failed(failure: Throwable) {
            Log.w(TAG, "Player setup failed (${failure.javaClass.simpleName})")
            emit(
                PlayerNativeEvent.State(
                    phase = PlaybackPhase.ERROR,
                    playing = false,
                    wantsPlay = false,
                    message = "Could not start the player.",
                    serverUnavailable = false,
                ),
            )
        }

        override fun emit(event: PlayerNativeEvent) {
            if (current !== this) return
            if (event is PlayerNativeEvent.State) {
                host?.setKeepAwake(event.playing || event.phase == PlaybackPhase.BUFFERING)
            }
            events.tryEmit(event)
        }

        override fun useGpuSurface() {
            if (current === this) host?.useGpuSurface()
        }

        override fun setCues(cues: List<Cue>) {
            if (current === this) host?.setCues(cues)
        }

        override fun videoAspect(aspect: Double) {
            if (current === this) host?.setAspect(aspect)
        }
    }

    private companion object {
        const val TAG = "MatineePlayer"
    }
}
