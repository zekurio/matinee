package dev.matinee.core

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** The header that names the viewing profile a request acts as (`PROFILE_HEADER` in paths.ts). */
const val PROFILE_HEADER = "matinee-profile"

/** The server's message when the profile a request acts as waits for its PIN (`PROFILE_LOCKED`). */
const val PROFILE_LOCKED = "Enter this profile's PIN to switch to it."

/** Executes an OkHttp [Call] and cancels the underlying HTTP request if the coroutine is cancelled. */
suspend fun Call.await(): Response = suspendCancellableCoroutine { cont ->
    cont.invokeOnCancellation { runCatching { cancel() } }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (cont.isActive) cont.resumeWithException(e)
        }

        override fun onResponse(call: Call, response: Response) {
            if (cont.isActive) {
                cont.resume(response)
            } else {
                response.close()
            }
        }
    })
}

/** The server the app shows, and the token it signs in with: the active [ServerAccount]. */
object Server {
    val baseUrl: String get() = Accounts.active?.url?.trimEnd('/').orEmpty()

    /** The viewing profile every request to the active server acts as; null leaves it to the server. */
    val activeProfileId: String? get() = Accounts.activeProfileId

    /**
     * Signs a request that doesn't sign itself. The active server gets its token and the
     * active profile, so the API, artwork through Coil, and streams and trickplay through
     * Media3 all act as the same profile. Another saved server gets only its own token, for
     * the avatars on the profile picker; anything else goes as it is.
     */
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val request = chain.request()
            if (request.header("Authorization") != null) return@addInterceptor chain.proceed(request)
            val active = Accounts.active
            val signedBy = when {
                active != null && sameOrigin(request.url, active.url) -> active
                else -> Accounts.all.firstOrNull { sameOrigin(request.url, it.url) }
            }
            if (signedBy == null || signedBy.token.isEmpty()) return@addInterceptor chain.proceed(request)
            val builder = request.newBuilder().header("Authorization", "Bearer ${signedBy.token}")
            val profile = signedBy.profileId
            if (signedBy.id == active?.id && profile != null && request.header(PROFILE_HEADER) == null) {
                builder.header(PROFILE_HEADER, profile)
            }
            chain.proceed(builder.build())
        }
        .build()

    val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    /** Same JSON config but keeps explicit nulls for endpoints where null clears a field (e.g. PUT /account/playback). */
    val jsonWithNulls = Json {
        ignoreUnknownKeys = true
        explicitNulls = true
        encodeDefaults = true
        coerceInputValues = true
    }

    fun url(path: String): String = if (path.startsWith("http")) path else baseUrl + path

    fun artwork(id: String, size: String = "small"): String = "$baseUrl/api/artwork/$id?size=$size"

    suspend inline fun <reified T> get(path: String): T = json.decodeFromString(call(path, null))

    suspend inline fun <reified T> post(path: String, body: JsonObject = JsonObject(emptyMap())): T =
        json.decodeFromString(call(path, body.toString()))

    suspend inline fun <reified Req, reified Res> postTyped(path: String, body: Req): Res =
        json.decodeFromString(call(path, json.encodeToString(body), method = "POST"))

    suspend inline fun <reified Req, reified Res> putTyped(path: String, body: Req, encodeNulls: Boolean = false): Res =
        json.decodeFromString(
            call(
                path,
                if (encodeNulls) jsonWithNulls.encodeToString(body) else json.encodeToString(body),
                method = "PUT",
            ),
        )

    suspend inline fun <reified Req, reified Res> patchTyped(path: String, body: Req): Res =
        json.decodeFromString(call(path, json.encodeToString(body), method = "PATCH"))

    suspend inline fun <reified Req> sendTyped(path: String, body: Req, method: String = "POST") {
        call(path, json.encodeToString(body), method = method)
    }

    /** A REST call under /api/v1. Errors carry the server's message, which is written for people. */
    suspend fun call(path: String, body: String?, method: String? = null): String =
        send(Request.Builder().url("$baseUrl/api/v1$path"), body, method, watchLock = true)

    /**
     * A REST call to [account]'s server as that account, whether it shows or not, and as
     * no profile in particular: the session's pinned one, else the primary one. The
     * profile calls that work while a profile waits for its PIN go this way.
     */
    suspend fun callFor(account: ServerAccount, path: String, body: String?, method: String? = null): String =
        send(
            Request.Builder().url(account.url.trimEnd('/') + "/api/v1" + path).header("Authorization", "Bearer ${account.token}"),
            body,
            method,
            watchLock = false,
        )

    private suspend fun send(builder: Request.Builder, body: String?, method: String?, watchLock: Boolean): String =
        withContext(Dispatchers.IO) {
            val verb = method ?: if (body != null) "POST" else "GET"
            if (verb != "GET") {
                val requestBody = body?.toRequestBody(JSON_MEDIA_TYPE)
                    ?: if (verb == "DELETE") null else "{}".toRequestBody(JSON_MEDIA_TYPE)
                builder.method(verb, requestBody)
            }
            http.newCall(builder.build()).await().use { response ->
                val text = response.body.string()
                if (!response.isSuccessful) {
                    val error = runCatching { json.decodeFromString<ApiError>(text) }.getOrNull()
                    if (watchLock && response.code == 401) {
                        withContext(Dispatchers.Main) { Account.sessionExpired = true }
                    } else if (
                        watchLock &&
                        response.code == 403 &&
                        (error?.code == "PROFILE_LOCKED" || error?.message == PROFILE_LOCKED)
                    ) {
                        withContext(Dispatchers.Main) { Account.pinRequired = true }
                    }
                    val message = error?.text
                    throw ServerError(
                        message = message?.let(ServerText::translate) ?: "HTTP ${response.code}",
                        readable = message != null,
                        statusCode = response.code,
                        code = error?.code,
                    )
                }
                text
            }
        }

    private val JSON_MEDIA_TYPE = "application/json".toMediaType()

    /** Whether [url] goes to the server at [base]: the same scheme, host, and port. */
    private fun sameOrigin(url: HttpUrl, base: String): Boolean {
        val server = base.toHttpUrlOrNull() ?: return false
        return url.scheme == server.scheme && url.host == server.host && url.port == server.port
    }
}

/**
 * Signs a request as [account] and the profile it acts as, for one sent outside the
 * active server's own calls, like a download that goes on after a switch.
 */
fun Request.Builder.signedAs(account: ServerAccount): Request.Builder = apply {
    header("Authorization", "Bearer ${account.token}")
    account.profileId?.let { header(PROFILE_HEADER, it) }
}

@Serializable
data class ApiError(val code: String? = null, val message: String? = null, val data: ApiErrorData? = null) {
    /** The message, plus which fields the server rejected, so a test build says what to fix. */
    val text: String?
        get() = message?.let { m ->
            val paths = data?.issues?.mapNotNull { it.path?.joinToString(".") }.orEmpty()
            if (paths.isEmpty()) m else "$m (${paths.joinToString()})"
        }
}

@Serializable
data class ApiErrorData(val issues: List<ApiIssue> = emptyList())

@Serializable
data class ApiIssue(val path: List<JsonPrimitive>? = null, val message: String? = null)

/** The server said no. [readable] when its message was written for people. */
class ServerError(
    message: String,
    val readable: Boolean,
    val statusCode: Int = 0,
    val code: String? = null,
) : IOException(message)

/** The server's own words when it sent some, else [fallback]; a socket's error is never shown. */
fun peopleMessage(cause: Throwable?, fallback: String): String =
    (cause as? ServerError)?.takeIf { it.readable }?.message ?: fallback

/** Like runCatching, but a cancelled coroutine stays cancelled instead of reading as a failure. */
suspend fun <T> attempt(block: suspend () -> T): Result<T> = try {
    Result.success(block())
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (failed: Exception) {
    Result.failure(failed)
}
