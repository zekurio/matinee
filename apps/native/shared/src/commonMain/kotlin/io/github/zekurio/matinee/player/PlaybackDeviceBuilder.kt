package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.api.PlaybackDecoder
import io.github.zekurio.matinee.api.PlaybackDevice
import io.github.zekurio.matinee.api.SubtitleDelivery
import io.github.zekurio.matinee.platform.CodecCapabilities
import io.github.zekurio.matinee.platform.PlayerEngineKind

private val MEDIA3_CONTAINERS = listOf("mp4", "mkv", "webm", "ts", "m2ts", "mov", "ogg", "flv", "avi")
private val MPV_AUDIO_FALLBACK = listOf("aac", "mp3", "opus", "vorbis", "flac", "alac", "ac3", "eac3", "dts", "truehd", "pcm_*")

fun buildPlaybackDevice(
    engine: PlayerEngineKind,
    capabilities: CodecCapabilities,
    preferences: PlayerPreferences,
    languageTag: String,
): PlaybackDevice {
    val encodeVideo = buildList {
        preferences.preferredVideoCodec?.let { add(it) }
        if ("h264" !in this) add("h264")
        if (capabilities.video.any { it.codec == "hevc" } && "hevc" !in this) add("hevc")
        if (capabilities.video.any { it.codec == "av1" } && "av1" !in this) add("av1")
    }
    val streamAudio = buildList {
        preferences.preferredAudioCodec?.let { add(it) }
        if ("aac" !in this) add("aac")
        if ("opus" !in this) add("opus")
    }

    if (engine == PlayerEngineKind.MPV) {
        val audio = if (preferences.passthroughCodecs.isNotEmpty()) {
            (MPV_AUDIO_FALLBACK + preferences.passthroughCodecs).distinct()
        } else {
            listOf("*")
        }
        return PlaybackDevice(
            containers = listOf("*"),
            video = listOf(
                PlaybackDecoder(
                    codec = "*",
                    maxWidth = null,
                    maxHeight = null,
                    maxBitDepth = null,
                    profiles = null,
                    maxLevel = null,
                    hdr = null,
                    dolbyVisionProfiles = if (capabilities.dolbyVision) null else emptyList(),
                ),
            ),
            audio = audio,
            streamAudio = streamAudio,
            encodeVideo = encodeVideo,
            hls = true,
            selectAudio = true,
            subtitles = listOf(SubtitleDelivery.webvtt, SubtitleDelivery.ass, SubtitleDelivery.pgs),
            sidecarSubtitles = listOf(SubtitleDelivery.pgs, SubtitleDelivery.ass),
            embeddedSubtitles = listOf("pgs", "vobsub", "dvb", "ass", "ssa"),
            language = languageTag,
        )
    }

    val decoders = capabilities.video.map { cap ->
        PlaybackDecoder(
            codec = cap.codec,
            maxWidth = cap.widest?.width?.toDouble(),
            maxHeight = cap.tallest?.height?.toDouble(),
            maxBitDepth = if (cap.tenBit) 10.0 else 8.0,
            profiles = null,
            maxLevel = null,
            hdr = if (cap.tenBit) listOf("sdr", "hdr10", "hlg") else listOf("sdr"),
            dolbyVisionProfiles = if (capabilities.dolbyVision) listOf(5, 8) else emptyList(),
        )
    }.ifEmpty {
        listOf(
            PlaybackDecoder(
                codec = "h264",
                maxWidth = 1920.0,
                maxHeight = 1080.0,
                maxBitDepth = 8.0,
                profiles = null,
                maxLevel = null,
                hdr = listOf("sdr"),
                dolbyVisionProfiles = emptyList(),
            ),
        )
    }

    return PlaybackDevice(
        containers = MEDIA3_CONTAINERS,
        video = decoders,
        audio = (capabilities.audio + "pcm_*").distinct(),
        streamAudio = streamAudio,
        encodeVideo = encodeVideo,
        hls = true,
        selectAudio = true,
        subtitles = listOf(SubtitleDelivery.webvtt),
        sidecarSubtitles = emptyList(),
        embeddedSubtitles = listOf("pgs", "vobsub", "dvb"),
        language = languageTag,
    )
}
