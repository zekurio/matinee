package io.github.zekurio.matinee.ui

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.v2.runComposeUiTest
import io.github.zekurio.matinee.l10n.AppStrings
import io.github.zekurio.matinee.platform.DeviceFacts
import io.github.zekurio.matinee.platform.DevicePlatform
import io.github.zekurio.matinee.platform.StubPlatformServices
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.encodeQrMatrix
import io.github.zekurio.matinee.ui.media.decodeBlurHash
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

@OptIn(ExperimentalTestApi::class)
class MatineeUiSmokeTest {
    @Test
    fun qrEncoderAndBlurHashDecoderProduceValidMatrices() {
        val qr = assertNotNull(encodeQrMatrix("https://media.example.com/link?code=BCDF-GHJK"))
        assertTrue(qr.size >= 21)
        var darkCount = 0
        for (y in 0 until qr.size) {
            for (x in 0 until qr.size) {
                if (qr.get(x, y)) darkCount++
            }
        }
        assertTrue(darkCount > 50)

        // Known valid BlurHash string
        val bh = assertNotNull(decodeBlurHash("LEHV6nWB2yk8pyo0adR*.7kCMdnj", width = 8, height = 8))
        assertEquals(64, bh.pixels.size)
    }

    @Test
    fun handsetStartsOnConnectScreenWhenNoServerSaved() = runComposeUiTest {
        val engine = MockEngine { respond("{}", HttpStatusCode.OK) }
        val graph = AppGraph(
            platform = StubPlatformServices(device = DeviceFacts.fallback.copy(platform = DevicePlatform.ANDROID)),
            httpClient = HttpClient(engine),
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
        )
        setContent {
            MatineeApp(graph = graph)
        }
        onNodeWithText(AppStrings.en.connectTitle).assertIsDisplayed()
        onNodeWithText(AppStrings.en.connectButton).assertIsDisplayed()
    }

    @Test
    fun tvStartsOnTvConnectScreenWhenNoServerSaved() = runComposeUiTest {
        val engine = MockEngine { respond("{}", HttpStatusCode.OK) }
        val graph = AppGraph(
            platform = StubPlatformServices(device = DeviceFacts.fallback.copy(platform = DevicePlatform.ANDROID_TV)),
            httpClient = HttpClient(engine),
            scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined),
        )
        setContent {
            MatineeApp(graph = graph)
        }
        onNodeWithText(AppStrings.en.tvConnectTitle).assertIsDisplayed()
        onNodeWithText(AppStrings.en.connectButton).assertIsDisplayed()
    }
}
