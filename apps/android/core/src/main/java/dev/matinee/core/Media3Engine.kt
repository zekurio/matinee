package dev.matinee.core

import android.content.Context
import android.net.Uri
import android.util.Log
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory

/** Media3 ExoPlayer implementation of [PlaybackEngine]. */
@UnstableApi
internal class Media3Engine(
    context: Context,
    private val callbacks: EngineCallbacks,
) : PlaybackEngine {
    val exoPlayer: ExoPlayer = ExoPlayer.Builder(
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

    private var activeRequest: EngineLoadRequest? = null
    private var localTrackSelectionOverridden = false

    override val isPlaying: Boolean get() = exoPlayer.isPlaying
    override val playWhenReady: Boolean get() = exoPlayer.playWhenReady
    override val buffering: Boolean get() = exoPlayer.playbackState == Player.STATE_BUFFERING
    override val ended: Boolean get() = exoPlayer.playbackState == Player.STATE_ENDED
    override val positionSeconds: Double get() = exoPlayer.currentPosition.coerceAtLeast(0L) / 1000.0
    override val bufferedSeconds: Double get() = exoPlayer.bufferedPosition.coerceAtLeast(0L) / 1000.0
    override val durationSeconds: Double get() = exoPlayer.duration.takeIf { it > 0L }?.div(1000.0) ?: 0.0
    override val playbackSpeed: Float get() = exoPlayer.playbackParameters.speed
    override val videoWidth: Int get() = exoPlayer.videoSize.width
    override val videoHeight: Int get() = exoPlayer.videoSize.height

    init {
        exoPlayer.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                callbacks.onStateChanged()
            }

            override fun onTracksChanged(tracks: Tracks) {
                applyTracks(tracks)
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.width > 0 && videoSize.height > 0) {
                    callbacks.onVideoSizeChanged(videoSize.width, videoSize.height)
                }
            }

            override fun onPlayerError(e: PlaybackException) {
                Log.w(TAG, "ExoPlayer error", e)
                callbacks.onError(e.message)
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                callbacks.onIsPlayingChanged(isPlaying)
            }
        })
    }

    override fun load(request: EngineLoadRequest) {
        activeRequest = request
        localTrackSelectionOverridden = false
        val startMs = (request.startSeconds * 1000.0).toLong().coerceAtLeast(0L)
        if (request.mediaSource != null) {
            exoPlayer.setMediaSource(request.mediaSource, startMs)
            exoPlayer.prepare()
            exoPlayer.play()
            return
        }
        val builder = androidx.media3.common.MediaItem.Builder().setUri(request.url)
        when {
            request.hls -> builder.setMimeType(MimeTypes.APPLICATION_M3U8)
            request.remux -> builder.setMimeType(MimeTypes.VIDEO_MP4)
        }
        val sidecar = request.sidecarSubtitleUrl
        if (sidecar != null) {
            builder.setSubtitleConfigurations(
                listOf(
                    androidx.media3.common.MediaItem.SubtitleConfiguration.Builder(Uri.parse(sidecar))
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLanguage(request.sidecarLanguage)
                        .setId(SIDECAR)
                        .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                        .build(),
                ),
            )
        }
        exoPlayer.setMediaItem(builder.build(), startMs)
        exoPlayer.prepare()
        exoPlayer.play()
    }

    override fun play() {
        exoPlayer.play()
    }

    override fun pause() {
        exoPlayer.pause()
    }

    override fun setPlayWhenReady(play: Boolean) {
        exoPlayer.playWhenReady = play
    }

    override fun setPlaybackSpeed(speed: Float) {
        exoPlayer.setPlaybackSpeed(speed)
    }

    override fun seekTo(seconds: Double) {
        exoPlayer.seekTo((seconds.coerceAtLeast(0.0) * 1000.0).toLong())
    }

    override fun setFill(fill: Boolean) = Unit

    override fun setSubtitleLift(lifted: Boolean) = Unit

    override fun localTracks(type: Int): List<LocalTrackOption> {
        val out = mutableListOf<LocalTrackOption>()
        exoPlayer.currentTracks.groups.forEachIndexed { groupIndex, group ->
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

    override fun selectLocalTrack(type: Int, option: LocalTrackOption?) {
        localTrackSelectionOverridden = true
        val builder = exoPlayer.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
        if (option == null) {
            if (type == C.TRACK_TYPE_TEXT) builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
        } else {
            val group = exoPlayer.currentTracks.groups.getOrNull(option.groupIndex) ?: return
            if (type == C.TRACK_TYPE_TEXT) builder.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            builder.setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, option.trackIndex))
        }
        exoPlayer.trackSelectionParameters = builder.build()
    }

    override fun stats(): PlaybackStats {
        val video = exoPlayer.videoFormat
        val audio = exoPlayer.audioFormat
        val size = exoPlayer.videoSize
        return PlaybackStats(
            videoWidth = size.width,
            videoHeight = size.height,
            fps = video?.frameRate?.takeIf { it > 0f } ?: 0f,
            videoCodec = video?.sampleMimeType,
            audioCodec = audio?.sampleMimeType,
            audioChannels = audio?.channelCount?.takeIf { it > 0 } ?: 0,
            audioSampleRate = audio?.sampleRate?.takeIf { it > 0 } ?: 0,
            videoBitrate = video?.bitrate?.takeIf { it > 0 }?.toLong() ?: 0L,
            bufferedSeconds = bufferedSeconds,
            droppedFrames = exoPlayer.videoDecoderCounters?.droppedBufferCount ?: 0,
        )
    }

    override fun release() {
        exoPlayer.release()
    }

    private fun applyTracks(tracks: Tracks) {
        val req = activeRequest ?: return
        if (localTrackSelectionOverridden) return
        // Local files without server track guidance leave ExoPlayer's own selection in place.
        if (req.audioStreamIndex == null && req.subtitleStreamIndex == null && req.sidecarSubtitleUrl == null && !req.disableSubtitles) {
            return
        }
        val next = exoPlayer.trackSelectionParameters.buildUpon().clearOverridesOfType(C.TRACK_TYPE_AUDIO)
        req.audioStreamIndex?.let { index -> findAudio(tracks, req.audioTrackIndices, index) }
            ?.let { next.setOverrideForType(it) }
        val text = when {
            req.disableSubtitles -> null
            req.subtitleStreamIndex != null -> {
                findTrack(tracks, C.TRACK_TYPE_TEXT) { it.trackNumber() == "${req.subtitleStreamIndex + 1}" }
            }
            req.sidecarSubtitleUrl != null -> {
                findTrack(tracks, C.TRACK_TYPE_TEXT) { it.id?.endsWith(SIDECAR) == true }
            }
            else -> null
        }
        next.clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, text == null)
        text?.let { next.setOverrideForType(it) }
        val built = next.build()
        if (built != exoPlayer.trackSelectionParameters) exoPlayer.trackSelectionParameters = built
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

    private fun findAudio(tracks: Tracks, trackIndices: List<Int>, index: Int): TrackSelectionOverride? {
        findTrack(tracks, C.TRACK_TYPE_AUDIO) { it.trackNumber() == "${index + 1}" }?.let { return it }
        val groups = tracks.groups.filter { it.type == C.TRACK_TYPE_AUDIO }
        val place = trackIndices.sorted().indexOf(index)
        if (place < 0 || groups.size != trackIndices.size || groups[place].length != 1) return null
        return TrackSelectionOverride(groups[place].mediaTrackGroup, 0)
    }

    private fun androidx.media3.common.Format.trackNumber() = id?.substringAfterLast(':')

    private companion object {
        const val TAG = "MatineeMedia3"
        const val SIDECAR = "matinee-sidecar"
    }
}
