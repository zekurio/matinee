package io.github.zekurio.matinee.player

import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.os.Build

/**
 * Resolved Android audio output route for media playback.
 *
 * When [stereo] is true (Bluetooth headphones/speakers, wired headsets, phone
 * speakers, or stereo-only TVs), engines should downmix multichannel tracks to
 * stereo before handing PCM to Android's AudioTrack so AudioFlinger's
 * downmixer does not heavily attenuate dialogue and post-effect levels.
 * [spdifCodecs] lists bitstream formats the routed digital output accepts.
 */
internal data class AudioOutputRoute(
    val stereo: Boolean,
    val spdifCodecs: List<String>,
)

/**
 * Pure snapshot of an Android [AudioDeviceInfo] so routing policy can be unit
 * tested on the JVM without Robolectric.
 */
internal data class OutputDevice(
    val type: Int,
    val encodings: Set<Int>,
    val channelCounts: Set<Int>,
)

internal object AudioRouting {
    // Stable AudioDeviceInfo.TYPE_* values (kept as constants for JVM tests).
    internal const val TYPE_WIRED_HEADSET = 3
    internal const val TYPE_WIRED_HEADPHONES = 4
    internal const val TYPE_LINE_DIGITAL = 6
    internal const val TYPE_BLUETOOTH_A2DP = 8
    internal const val TYPE_HDMI = 9
    internal const val TYPE_HDMI_ARC = 10
    internal const val TYPE_USB_DEVICE = 11
    internal const val TYPE_USB_HEADSET = 22
    internal const val TYPE_HEARING_AID = 23
    internal const val TYPE_BLE_HEADSET = 26
    internal const val TYPE_BLE_SPEAKER = 27
    internal const val TYPE_HDMI_EARC = 29
    internal const val TYPE_BLE_BROADCAST = 30

    // Stable AudioFormat.ENCODING_* values.
    internal const val ENCODING_AC3 = 5
    internal const val ENCODING_E_AC3 = 6
    internal const val ENCODING_DTS = 7
    internal const val ENCODING_DTS_HD = 8
    internal const val ENCODING_DOLBY_TRUEHD = 14
    internal const val ENCODING_E_AC3_JOC = 18

    private val PERSONAL_STEREO_TYPES = setOf(
        TYPE_BLUETOOTH_A2DP,
        TYPE_BLE_HEADSET,
        TYPE_BLE_SPEAKER,
        TYPE_BLE_BROADCAST,
        TYPE_WIRED_HEADSET,
        TYPE_WIRED_HEADPHONES,
        TYPE_USB_HEADSET,
        TYPE_HEARING_AID,
    )

    private val DIGITAL_MULTICHANNEL_TYPES = setOf(
        TYPE_HDMI,
        TYPE_HDMI_ARC,
        TYPE_HDMI_EARC,
        TYPE_LINE_DIGITAL,
    )

    private val MEDIA_ATTRIBUTES: AudioAttributes by lazy {
        AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
            .build()
    }

    /** Resolve the currently routed media output from Android's [AudioManager]. */
    fun resolve(audio: AudioManager?): AudioOutputRoute {
        if (audio == null) return AudioOutputRoute(stereo = true, spdifCodecs = emptyList())
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val routed = runCatching { audio.getAudioDevicesForAttributes(MEDIA_ATTRIBUTES) }
                .getOrNull()
                .orEmpty()
                .map(::toOutputDevice)
            if (routed.isNotEmpty()) {
                return resolveDevices(routed, exactRoute = true, sdkInt = Build.VERSION.SDK_INT)
            }
        }
        val all = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map(::toOutputDevice)
        return resolveDevices(all, exactRoute = false, sdkInt = Build.VERSION.SDK_INT)
    }

    private fun toOutputDevice(device: AudioDeviceInfo) = OutputDevice(
        type = device.type,
        encodings = device.encodings.toSet(),
        channelCounts = device.channelCounts.toSet(),
    )

    /**
     * Decide whether the active output is stereo and which IEC bitstream
     * codecs it accepts.
     *
     * When [exactRoute] is false (API 26–32), [devices] holds every connected
     * output; personal outputs such as Bluetooth headphones or wired headsets
     * preempt HDMI and built-in speakers on Android, so their presence selects
     * stereo with no bitstream passthrough.
     */
    internal fun resolveDevices(
        devices: List<OutputDevice>,
        exactRoute: Boolean,
        sdkInt: Int,
    ): AudioOutputRoute {
        if (devices.isEmpty()) return AudioOutputRoute(stereo = true, spdifCodecs = emptyList())
        if (!exactRoute && devices.any { it.type in PERSONAL_STEREO_TYPES }) {
            return AudioOutputRoute(stereo = true, spdifCodecs = emptyList())
        }

        val digital = devices.filter { it.type in DIGITAL_MULTICHANNEL_TYPES }
        val spdif = spdifCodecsFor(digital, sdkInt)
        if (spdif.isNotEmpty()) {
            return AudioOutputRoute(stereo = false, spdifCodecs = spdif)
        }

        val hasMultichannelPcm = devices.any { device ->
            when {
                device.type in PERSONAL_STEREO_TYPES -> false
                device.type in DIGITAL_MULTICHANNEL_TYPES ->
                    device.channelCounts.isEmpty() || device.channelCounts.any { it > 2 }
                device.type == TYPE_USB_DEVICE -> device.channelCounts.any { it > 2 }
                else -> false
            }
        }
        return AudioOutputRoute(stereo = !hasMultichannelPcm, spdifCodecs = emptyList())
    }

    private fun spdifCodecsFor(digitalDevices: List<OutputDevice>, sdkInt: Int): List<String> {
        if (digitalDevices.isEmpty()) return emptyList()
        val encodings = buildSet {
            for (device in digitalDevices) addAll(device.encodings)
        }
        if (encodings.isEmpty()) return emptyList()
        val codecs = mutableListOf<String>()
        if (ENCODING_AC3 in encodings) codecs.add("ac3")
        if (ENCODING_E_AC3 in encodings || (sdkInt >= 28 && ENCODING_E_AC3_JOC in encodings)) {
            codecs.add("eac3")
        }
        if (ENCODING_DTS in encodings) codecs.add("dts")
        if (ENCODING_DTS_HD in encodings) codecs.add("dts-hd")
        if (sdkInt >= 28 && ENCODING_DOLBY_TRUEHD in encodings) {
            codecs.add("truehd")
        }
        return codecs
    }

    // Compile-time check that our JVM-test constants match Android SDK values.
    @Suppress("unused")
    private fun verifyConstants() {
        check(TYPE_WIRED_HEADSET == AudioDeviceInfo.TYPE_WIRED_HEADSET)
        check(TYPE_WIRED_HEADPHONES == AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
        check(TYPE_LINE_DIGITAL == AudioDeviceInfo.TYPE_LINE_DIGITAL)
        check(TYPE_BLUETOOTH_A2DP == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP)
        check(TYPE_HDMI == AudioDeviceInfo.TYPE_HDMI)
        check(TYPE_HDMI_ARC == AudioDeviceInfo.TYPE_HDMI_ARC)
        check(TYPE_USB_DEVICE == AudioDeviceInfo.TYPE_USB_DEVICE)
        check(TYPE_USB_HEADSET == AudioDeviceInfo.TYPE_USB_HEADSET)
        check(ENCODING_AC3 == AudioFormat.ENCODING_AC3)
        check(ENCODING_E_AC3 == AudioFormat.ENCODING_E_AC3)
        check(ENCODING_DTS == AudioFormat.ENCODING_DTS)
        check(ENCODING_DTS_HD == AudioFormat.ENCODING_DTS_HD)
    }
}
