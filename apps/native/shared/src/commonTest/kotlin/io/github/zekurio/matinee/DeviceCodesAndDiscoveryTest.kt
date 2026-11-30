package io.github.zekurio.matinee

import io.github.zekurio.matinee.api.ApiTransport
import io.github.zekurio.matinee.api.DeviceCode
import io.github.zekurio.matinee.api.LibraryPreferences
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.Paths
import io.github.zekurio.matinee.api.ProfileSharing
import io.github.zekurio.matinee.api.User
import io.github.zekurio.matinee.core.DISCOVERY_MAX_BYTES
import io.github.zekurio.matinee.core.DeviceCodeEvent
import io.github.zekurio.matinee.core.UserCode
import io.github.zekurio.matinee.core.deviceCodeSignIn
import io.github.zekurio.matinee.core.readDiscoveryReply
import io.github.zekurio.matinee.core.scannedCode
import io.github.zekurio.matinee.platform.DeviceFacts
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.Url
import io.ktor.http.headersOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class DeviceCodesAndDiscoveryTest {
    private val sampleUser = User(
        id = "u1",
        username = "morgan",
        displayName = "Morgan",
        role = "member",
        permissions = listOf("library:read"),
        avatarUrl = null,
        avatarSource = "initials",
        playback = null,
        library = LibraryPreferences(showSpecials = false),
        sharing = ProfileSharing(favorites = false, stats = false),
    )

    @Test
    fun userCodeNormalizesValidCodesAndRejectsAmbiguousLetters() {
        assertEquals("BCDF-GHJK", UserCode.normalize("bcdf ghjk"))
        assertEquals("BCDF-GHJK", UserCode.normalize("  BCDF-GHJK  "))
        assertEquals("BCDF-GHJK", UserCode.normalize("BCDFGHJK"))
        // Vowels & digits (A, E, I, O, U, 0, 1) are outside the Matinee alphabet.
        assertNull(UserCode.normalize("ABCD-EFGH"))
        assertNull(UserCode.normalize("BCDF-GHJ"))
        assertNull(UserCode.normalize("1234-5678"))
    }

    @Test
    fun scannedCodeHandlesRawCodesAndLinkUrls() {
        val raw = assertNotNull(scannedCode("bcdf-ghjk"))
        assertEquals("BCDF-GHJK", raw.code)
        assertNull(raw.server)

        val linked = assertNotNull(scannedCode("https://media.example.com:8443/link?code=bcdfghjk"))
        assertEquals("BCDF-GHJK", linked.code)
        assertEquals("https://media.example.com:8443", linked.server)

        assertNull(scannedCode("https://media.example.com/other?code=bcdf-ghjk"))
        assertNull(scannedCode("javascript:alert(1)"))
        assertNull(scannedCode("https://media.example.com/link?code=INVALID1"))
    }

    @Test
    fun deviceCodeSignInPollsRenewsOn404AndCompletesOnApproved() = runTest {
        var starts = 0
        var polls = 0
        val engine = MockEngine { req ->
            when (req.url.encodedPath) {
                "/api/v1/auth/device" -> {
                    starts++
                    val code = DeviceCode(
                        deviceCode = "dev_$starts",
                        userCode = "BCDF-GHJK",
                        verificationUri = "https://media.example.com/link",
                        verificationUriComplete = "https://media.example.com/link?code=BCDF-GHJK",
                        expiresIn = 300,
                        interval = 1,
                    )
                    respond(
                        content = code.toJson().toString(),
                        status = HttpStatusCode.OK,
                        headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                    )
                }
                "/api/v1/auth/device/token" -> {
                    polls++
                    when (polls) {
                        1 -> respond(
                            content = """{"status":"pending"}""",
                            status = HttpStatusCode.OK,
                            headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                        )
                        2 -> respond(
                            content = """{"code":"NOT_FOUND","message":"Expired"}""",
                            status = HttpStatusCode.NotFound,
                            headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                        )
                        else -> respond(
                            content = """{"status":"approved","token":"tok_final","user":${sampleUser.toJson()}}""",
                            status = HttpStatusCode.OK,
                            headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                        )
                    }
                }
                else -> respond("{}", HttpStatusCode.NotFound)
            }
        }
        val api = MatineeApi(ApiTransport(Paths(Url("https://media.example.com/")), HttpClient(engine)))
        val events = deviceCodeSignIn(
            api = api,
            device = DeviceFacts.fallback,
            renewExpired = true,
            wait = {},
        ).toList()

        assertEquals(2, starts)
        val approved = assertIs<DeviceCodeEvent.Approved>(events.last())
        assertEquals("tok_final", approved.session.token)
        assertEquals("morgan", approved.session.user.username)
    }

    @Test
    fun readDiscoveryReplyValidatesStrictPacketBoundsAndSchema() {
        val valid = """{"version":1,"name":"Living Room","url":"http://192.168.1.20:3000/extra"}"""
        val parsed = assertNotNull(readDiscoveryReply(valid.encodeToByteArray()))
        assertEquals("Living Room", parsed.name)
        assertEquals("http://192.168.1.20:3000/", parsed.url)

        // Reject oversized packet
        assertNull(readDiscoveryReply(ByteArray(DISCOVERY_MAX_BYTES + 1) { ' '.code.toByte() }))
        // Reject wrong version
        assertNull(readDiscoveryReply("""{"version":2,"name":"Box","url":"http://192.168.1.20:3000"}""".encodeToByteArray()))
        // Reject embedded credentials
        assertNull(readDiscoveryReply("""{"version":1,"name":"Box","url":"http://user:pass@192.168.1.20:3000"}""".encodeToByteArray()))
        // Reject non-http scheme
        assertNull(readDiscoveryReply("""{"version":1,"name":"Box","url":"ftp://192.168.1.20"}""".encodeToByteArray()))
        // Reject overly long server name (> 64 chars)
        val longName = "A".repeat(65)
        assertNull(readDiscoveryReply("""{"version":1,"name":"$longName","url":"http://192.168.1.20"}""".encodeToByteArray()))
    }
}
