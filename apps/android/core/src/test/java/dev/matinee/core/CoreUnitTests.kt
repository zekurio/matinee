package dev.matinee.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.util.concurrent.atomic.AtomicInteger

class CoreUnitTests {
    @Before
    fun clearCache() {
        Cache.drop("")
    }

    @Test
    fun generatedContractDeserializesServerInfoAndControlEvents() {
        assertTrue(ContractInfo.FINGERPRINT.length == 16)
        assertEquals("/system/info", ApiPaths.SYSTEM_INFO)
        assertTrue(ContractPermissions.MEDIA_PLAY in ContractPermissions.VALUES)

        val info = Server.json.decodeFromString<ServerInfo>(
            """{"name":"Living Room","version":"0.0.15","apiVersion":"1","contract":"${ContractInfo.FINGERPRINT}","features":{"tmdb":true,"tvdb":false,"requests":true,"watchParties":true,"trickplay":true,"transcoding":true}}""",
        )
        assertEquals("Living Room", info.name)
        assertTrue(info.features.requests)
        assertFalse(info.features.tvdb)

        val stopEvent = Server.json.decodeFromString<PlaybackControlEvent>(
            """{"kind":"stop","reason":"Server restarting"}""",
        )
        assertEquals(PlaybackControlKinds.STOP, stopEvent.kind)
        assertEquals("Server restarting", stopEvent.reason)
    }

    @Test
    fun modelsHandleNullableContractFieldsAndPermissions() {
        val season = Server.json.decodeFromString<Season>("""{"number":null,"itemCount":3}""")
        assertNull(season.number)
        assertEquals(3, season.itemCount)

        val item = Server.json.decodeFromString<MediaItem>("""{"id":"item-1","title":null,"durationSeconds":1800.0}""")
        assertNull(item.title)
        assertEquals(30, episodeRuntimeMinutes(item))

        val admin = Me(username = "admin", permissions = listOf(ContractPermissions.ALL))
        assertTrue(admin.can(ContractPermissions.MEDIA_DOWNLOAD))
        assertTrue(admin.can(ContractPermissions.REQUEST_CREATE))

        val viewer = Me(username = "viewer", permissions = listOf(ContractPermissions.MEDIA_PLAY))
        assertTrue(viewer.can(ContractPermissions.MEDIA_PLAY))
        assertFalse(viewer.can(ContractPermissions.MEDIA_DOWNLOAD))
    }

    @Test
    fun playbackStartHonorsServerUpNextAtBeforeFallback() {
        val next = MediaItem(id = "ep-2")
        val withServerUpNext = PlaybackStart(
            item = MediaItem(id = "ep-1", durationSeconds = 1200.0),
            method = PlaybackMethods.DIRECT,
            url = "/stream",
            hls = false,
            offset = 0.0,
            start = 0.0,
            position = 0.0,
            next = next,
            upNextAt = 1140.0,
            segments = listOf(Segment(MediaSegmentKinds.CREDITS, 1100.0, 1200.0)),
        )
        assertEquals(1140.0, withServerUpNext.upNextThreshold(1200.0)!!, 0.001)

        val offlineWithCredits = withServerUpNext.copy(upNextAt = null)
        assertEquals(1100.0, offlineWithCredits.upNextThreshold(1200.0)!!, 0.001)

        val noNext = withServerUpNext.copy(next = null)
        assertNull(noNext.upNextThreshold(1200.0))
    }

    @Test
    fun cacheEnforcesLruBoundAndCoalescesConcurrentFetches() = runTest {
        for (i in 0 until 300) {
            Cache.put("k:$i", i)
        }
        assertTrue("Cache size should stay bounded at <= 256", Cache.size() <= 256)
        assertFalse("Oldest entry should be evicted", Cache.has("k:0"))
        assertTrue("Newest entry should remain", Cache.has("k:299"))

        Cache.expire("k:299")
        assertFalse(Cache.fresh("k:299", maxAgeMs = 60_000))
        assertTrue(Cache.has("k:299"))

        val calls = AtomicInteger(0)
        val results = (1..5).map {
            async {
                Cache.fetchCoalesced("shared") {
                    calls.incrementAndGet()
                    delay(20)
                    "answer"
                }
            }
        }.awaitAll()
        assertEquals(1, calls.get())
        assertTrue(results.all { it.getOrNull() == "answer" })
    }

    @Test
    fun discoveryParseValidatesContractInvariants() {
        val ok = Discovery.parse("""{"version":1,"name":"  Home Server  ","url":"https://media.example.com:8443"}""")
        assertNotNull(ok)
        assertEquals("Home Server", ok?.name)

        assertNull(Discovery.parse("""{"version":2,"name":"Home","url":"https://media.example.com"}"""))
        assertNull(Discovery.parse("""{"version":1,"name":"   ","url":"https://media.example.com"}"""))
        assertNull(Discovery.parse("""{"version":1,"name":"Home","url":"https://user:pass@media.example.com"}"""))
        assertNull(Discovery.parse("not json"))
    }

    @Test
    fun formattersAndBlurhashAndAttemptBehaveConsistently() = runTest {
        assertEquals("800 kbps", formatBitrate(800_000L))
        assertEquals("4K · 20 Mbps", formatQualityLabel(2160, 20_000_000L))
        assertEquals("1080p · 4 Mbps", formatQualityLabel(1080, 4_000_000L))
        assertEquals("4:05", formatTime(245))
        assertEquals("1:02:09", formatTime(3729))
        assertEquals("-0:10", deltaText(-10))
        assertEquals("+1:30", deltaText(90))

        assertNotNull(blurhashAverage("LEHV6nWB2yk8pyo0adR*.7kCMdnj"))
        assertNull(blurhashAverage("short"))
        assertNull(blurhashAverage("!!!!!!"))

        val failed = attempt { throw IOException("boom") }
        assertTrue(failed.isFailure)

        var rethrown = false
        try {
            attempt { throw CancellationException("cancelled") }
        } catch (_: CancellationException) {
            rethrown = true
        }
        assertTrue("attempt() must rethrow CancellationException", rethrown)
    }
}
