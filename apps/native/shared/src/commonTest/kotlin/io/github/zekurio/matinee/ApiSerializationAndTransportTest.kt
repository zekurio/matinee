package io.github.zekurio.matinee

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.ApiTransport
import io.github.zekurio.matinee.api.DeviceSignIn
import io.github.zekurio.matinee.api.DeviceSignInApproved
import io.github.zekurio.matinee.api.DeviceSignInPending
import io.github.zekurio.matinee.api.Explicit
import io.github.zekurio.matinee.api.Paths
import io.github.zekurio.matinee.api.SessionChangedException
import io.github.zekurio.matinee.api.apiJson
import io.github.zekurio.matinee.api.readInt
import io.github.zekurio.matinee.api.readJsonObject
import io.github.zekurio.matinee.api.readString
import io.github.zekurio.matinee.core.buildOriginAuthorizer
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.Url
import io.ktor.http.headersOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ApiSerializationAndTransportTest {
    @Test
    fun explicitTriStateDistinguishesAbsentNullAndValue() {
        val absent: Explicit<String>? = null
        val explicitNull: Explicit<String> = Explicit(null)
        val explicitValue: Explicit<String> = Explicit("en")

        assertNull(absent)
        assertNull(explicitNull.value)
        assertEquals("en", explicitValue.value)
    }

    @Test
    fun deviceSignInUnionRoundTripsPendingAndApproved() {
        val pending = DeviceSignIn.fromJson(buildJsonObject { put("status", JsonPrimitive("pending")) })
        assertIs<DeviceSignInPending>(pending)

        val approvedJson = """
            {
              "status": "approved",
              "token": "tok_123",
              "user": {
                "id": "u1",
                "username": "sam",
                "displayName": "Sam",
                "role": "admin",
                "permissions": ["*"],
                "avatarUrl": null,
                "avatarSource": "initials",
                "playback": null,
                "library": { "showSpecials": true },
                "sharing": { "favorites": true, "stats": true }
              }
            }
        """.trimIndent()
        val decoded = DeviceSignIn.fromJson(apiJson.parseToJsonElement(approvedJson))
        val approved = assertIs<DeviceSignInApproved>(decoded)
        assertEquals("tok_123", approved.token)
        assertEquals("sam", approved.user.username)
        assertEquals(approved, DeviceSignIn.fromJson(approved.toJson()))
    }

    @Test
    fun originAuthorizerPinsBearerTokenToBoundOriginAndGeneration() {
        var currentGen = 1L
        val auth = buildOriginAuthorizer(
            serverOrigin = Url("https://media.example.com/"),
            userAgent = "Matinee/0.1.0",
            bearerToken = "secret-token",
            boundGeneration = 1L,
            currentGeneration = { currentGen },
        )

        val sameOriginReq = HttpRequestBuilder()
        auth(sameOriginReq, Url("https://media.example.com:443/api/v1/auth/session"))
        assertEquals("Bearer secret-token", sameOriginReq.headers[HttpHeaders.Authorization])
        assertEquals("Matinee/0.1.0", sameOriginReq.headers[HttpHeaders.UserAgent])

        val foreignReq = HttpRequestBuilder()
        foreignReq.headers.append(HttpHeaders.Authorization, "Bearer stale")
        auth(foreignReq, Url("https://evil.example.net/avatar.png"))
        assertNull(foreignReq.headers[HttpHeaders.Authorization])
        assertEquals("Matinee/0.1.0", foreignReq.headers[HttpHeaders.UserAgent])

        currentGen = 2L
        assertFailsWith<SessionChangedException> {
            auth(HttpRequestBuilder(), Url("https://media.example.com/api/v1/auth/session"))
        }
    }

    @Test
    fun transportParsesApiErrorsAndSseEvents() = runTest {
        val engine = MockEngine { request ->
            when (request.url.encodedPath) {
                "/api/v1/fail" -> respond(
                    content = """{"code":"FORBIDDEN","message":"Not allowed","data":{"reason":"policy"}}""",
                    status = HttpStatusCode.Forbidden,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                "/api/v1/stream" -> respond(
                    content = buildString {
                        append(": keep-alive\n\n")
                        append("data: {\"n\":1}\n\n")
                        append("event: message\n")
                        append("data: {\"n\":\n")
                        append("data: 2}\n\n")
                        append("event: done\n")
                        append("data: {}\n\n")
                        append("data: {\"n\":3}\n\n")
                    },
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Text.EventStream.toString()),
                )
                "/api/v1/stream-error" -> respond(
                    content = "event: error\ndata: {\"code\":\"TOO_MANY_STREAMS\",\"message\":\"Busy\"}\n\n",
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Text.EventStream.toString()),
                )
                else -> respond("{}", HttpStatusCode.OK)
            }
        }
        val transport = ApiTransport(
            paths = Paths(Url("https://media.example.com/")),
            client = HttpClient(engine),
        )

        val err = assertFailsWith<ApiException> {
            transport.call("GET", listOf("fail"), decode = { it })
        }
        assertEquals(403, err.status)
        assertEquals("FORBIDDEN", err.code)
        assertEquals("Not allowed", err.message)
        assertEquals("policy", err.dataAs { readString(readJsonObject(it)["reason"]) })

        val events = transport.events("GET", listOf("stream"), decode = { readInt(readJsonObject(it)["n"]) }).toList()
        assertEquals(listOf(1, 2), events)

        val streamErr = assertFailsWith<ApiException> {
            transport.events("GET", listOf("stream-error"), decode = { it }).toList()
        }
        assertEquals("TOO_MANY_STREAMS", streamErr.code)
        assertEquals("Busy", streamErr.message)
    }
}
