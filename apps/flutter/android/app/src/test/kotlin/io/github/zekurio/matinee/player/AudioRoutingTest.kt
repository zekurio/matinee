package io.github.zekurio.matinee.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioRoutingTest {
    @Test
    fun bluetoothHeadphonesSelectStereoWithoutSpdif() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(AudioRouting.TYPE_BLUETOOTH_A2DP, emptySet(), setOf(2)),
            ),
            exactRoute = true,
            sdkInt = 34,
        )
        assertTrue(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun bluetoothPreemptsHdmiOnPreApi33Fallback() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(
                    AudioRouting.TYPE_HDMI,
                    setOf(AudioRouting.ENCODING_AC3, AudioRouting.ENCODING_E_AC3, AudioRouting.ENCODING_DOLBY_TRUEHD),
                    setOf(2, 6, 8),
                ),
                OutputDevice(AudioRouting.TYPE_BLUETOOTH_A2DP, emptySet(), setOf(2)),
            ),
            exactRoute = false,
            sdkInt = 31,
        )
        assertTrue(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun bleHeadsetPreemptsHdmiOnPreApi33Fallback() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(AudioRouting.TYPE_HDMI_EARC, setOf(AudioRouting.ENCODING_DTS), setOf(6)),
                OutputDevice(AudioRouting.TYPE_BLE_HEADSET, emptySet(), setOf(2)),
            ),
            exactRoute = false,
            sdkInt = 32,
        )
        assertTrue(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun hdmiAvrKeepsMultichannelAndSpdifCodecs() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(
                    AudioRouting.TYPE_HDMI_EARC,
                    setOf(
                        AudioRouting.ENCODING_AC3,
                        AudioRouting.ENCODING_E_AC3_JOC,
                        AudioRouting.ENCODING_DTS,
                        AudioRouting.ENCODING_DTS_HD,
                        AudioRouting.ENCODING_DOLBY_TRUEHD,
                    ),
                    setOf(2, 6, 8),
                ),
            ),
            exactRoute = true,
            sdkInt = 34,
        )
        assertFalse(route.stereo)
        assertEquals(listOf("ac3", "eac3", "dts", "dts-hd", "truehd"), route.spdifCodecs)
    }

    @Test
    fun hdmiMultichannelPcmWithoutBitstreamKeepsMultichannel() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(AudioRouting.TYPE_HDMI, emptySet(), setOf(2, 6)),
            ),
            exactRoute = true,
            sdkInt = 34,
        )
        assertFalse(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun stereoOnlyTvOverHdmiSelectsStereoDownmix() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(AudioRouting.TYPE_HDMI, emptySet(), setOf(2)),
            ),
            exactRoute = true,
            sdkInt = 34,
        )
        assertTrue(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun phoneSpeakersSelectStereoDownmix() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(type = 2 /* TYPE_BUILTIN_SPEAKER */, encodings = emptySet(), channelCounts = setOf(2)),
            ),
            exactRoute = false,
            sdkInt = 30,
        )
        assertTrue(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }

    @Test
    fun multichannelUsbDacKeepsMultichannel() {
        val route = AudioRouting.resolveDevices(
            devices = listOf(
                OutputDevice(AudioRouting.TYPE_USB_DEVICE, emptySet(), setOf(2, 6)),
            ),
            exactRoute = true,
            sdkInt = 34,
        )
        assertFalse(route.stereo)
        assertEquals(emptyList<String>(), route.spdifCodecs)
    }
}
