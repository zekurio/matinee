package io.github.zekurio.matinee.player

import android.media.audiofx.AudioEffect
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.LoudnessEnhancer
import android.os.Build
import android.util.Log

/**
 * Platform loudness normalizer for Media3 PCM tracks.
 *
 * Uses the same AudioFlinger effect and parameters as libmpv's
 * `--audiotrack-normalize`: a single full-band compressor targeting ~-14 LUFS
 * followed by a -3 dB peak limiter via [DynamicsProcessing] on API 28+, or
 * [LoudnessEnhancer] (+9 dB) on older devices or HALs without
 * DynamicsProcessing. Runs in Android's mixer at zero CPU cost to the player.
 */
internal class AudioNormalizer {
    private var effect: AudioEffect? = null
    private var attachedSession = 0
    private var attachedChannels = 0

    fun attach(sessionId: Int, channelCount: Int) {
        if (sessionId <= 0) return
        val channels = channelCount.coerceAtLeast(1)
        if (effect != null && attachedSession == sessionId && attachedChannels == channels) return
        release()
        val created = createDynamicsProcessing(sessionId, channels)
            ?: createLoudnessEnhancer(sessionId)
            ?: return
        effect = created
        attachedSession = sessionId
        attachedChannels = channels
    }

    fun release() {
        val active = effect ?: return
        effect = null
        attachedSession = 0
        attachedChannels = 0
        runCatching { active.release() }
    }

    private fun createDynamicsProcessing(sessionId: Int, channelCount: Int): AudioEffect? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
        return runCatching {
            val band = DynamicsProcessing.MbcBand(
                true,
                MBC_CUTOFF_HZ,
                MBC_ATTACK_MS,
                MBC_RELEASE_MS,
                MBC_RATIO,
                MBC_THRESHOLD_DB,
                MBC_KNEE_DB,
                MBC_NOISE_GATE_DB,
                MBC_EXPANDER_RATIO,
                0f,
                MBC_POST_GAIN_DB,
            )
            val mbc = DynamicsProcessing.Mbc(true, true, 1).apply {
                setBand(0, band)
            }
            val limiter = DynamicsProcessing.Limiter(
                true,
                true,
                0,
                LIMITER_ATTACK_MS,
                LIMITER_RELEASE_MS,
                LIMITER_RATIO,
                LIMITER_THRESHOLD_DB,
                0f,
            )
            val channel = DynamicsProcessing.Channel(0f, false, 0, true, 1, false, 0, true).apply {
                setMbc(mbc)
                setLimiter(limiter)
            }
            val config = DynamicsProcessing.Config.Builder(
                DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                channelCount,
                false,
                0,
                true,
                1,
                false,
                0,
                true,
            )
                .setPreferredFrameDuration(FRAME_DURATION_MS)
                .setAllChannelsTo(channel)
                .build()
            val dp = DynamicsProcessing(0, sessionId, config)
            if (dp.setEnabled(true) != AudioEffect.SUCCESS) {
                dp.release()
                null
            } else {
                dp
            }
        }.onFailure { failure ->
            Log.d(TAG, "DynamicsProcessing unavailable (${failure.javaClass.simpleName})")
        }.getOrNull()
    }

    private fun createLoudnessEnhancer(sessionId: Int): AudioEffect? = runCatching {
        val enhancer = LoudnessEnhancer(sessionId).apply {
            setTargetGain(LOUDNESS_ENHANCER_GAIN_MB)
        }
        if (enhancer.setEnabled(true) != AudioEffect.SUCCESS) {
            enhancer.release()
            null
        } else {
            enhancer
        }
    }.onFailure { failure ->
        Log.d(TAG, "LoudnessEnhancer unavailable (${failure.javaClass.simpleName})")
    }.getOrNull()

    private companion object {
        const val TAG = "MatineeAudioNorm"
        const val FRAME_DURATION_MS = 10.0f
        const val MBC_CUTOFF_HZ = 20000.0f
        const val MBC_ATTACK_MS = 30.0f
        const val MBC_RELEASE_MS = 300.0f
        const val MBC_RATIO = 4.0f
        const val MBC_THRESHOLD_DB = -34.0f
        const val MBC_KNEE_DB = 6.0f
        const val MBC_NOISE_GATE_DB = -90.0f
        const val MBC_EXPANDER_RATIO = 1.0f
        const val MBC_POST_GAIN_DB = 15.0f
        const val LIMITER_ATTACK_MS = 1.0f
        const val LIMITER_RELEASE_MS = 60.0f
        const val LIMITER_RATIO = 10.0f
        const val LIMITER_THRESHOLD_DB = -3.0f
        const val LOUDNESS_ENHANCER_GAIN_MB = 900
    }
}
