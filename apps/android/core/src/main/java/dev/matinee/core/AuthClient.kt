package dev.matinee.core

import android.content.Context
import android.os.Build
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

// ---- What the server says before you're signed in ----

/** `/auth/config`: answering it at all is what makes an address a Matinee server. */
@Serializable
data class AuthConfig(
    val setup: SetupState? = null,
    val passwords: Boolean = false,
    val passkeys: Boolean = false,
    val oidc: OidcInfo? = null,
    val loginBackdrop: BackdropSettings = BackdropSettings(),
)

@Serializable
data class SetupState(val accountRequired: Boolean = false)

@Serializable
data class OidcInfo(val displayName: String? = null)

/** The wall of artwork behind the login form, as the admin set it up in Branding. */
@Serializable
data class BackdropSettings(val enabled: Boolean = false, val blur: Int = 12, val fade: Int = 70)

@Serializable
data class BackdropTiles(val tiles: List<BackdropTile> = emptyList())

@Serializable
data class BackdropTile(val artwork: Artwork, val kind: String = "poster")

/** What both ways of signing in through the server end with: a token for this device, and whose it is. */
@Serializable
data class AppSession(val token: String, val user: Me)

/** A short code to approve on a device that's signed in (RFC 8628). */
@Serializable
data class DeviceCode(
    val deviceCode: String,
    val userCode: String,
    val verificationUri: String,
    val verificationUriComplete: String? = null,
    val interval: Int = 5,
)

/** `auth.device.poll`. A server from before profiles sends no [scope], [pinnedProfileId], or [activeProfile]. */
@Serializable
data class DeviceToken(
    val status: String,
    val token: String? = null,
    val user: Me? = null,
    val scope: String? = null,
    val pinnedProfileId: String? = null,
    val activeProfile: ViewerProfile? = null,
)

/**
 * A sign-in: the token, whose it is, and how the session acts. A code sign-in says the
 * scope and profile itself; otherwise they come from [user].
 */
class AppSessionResult(
    val token: String,
    val user: Me,
    scope: String? = null,
    pinnedProfileId: String? = null,
    activeProfile: ViewerProfile? = null,
) {
    val scope: String = scope ?: user.sessionScope ?: SessionScope.FULL
    val pinnedProfileId: String? = pinnedProfileId ?: user.pinnedProfileId
    val activeProfile: ViewerProfile? = activeProfile ?: user.activeProfile
}

/** Where an address someone typed or picked stands. */
sealed interface ServerCheck {
    data object Idle : ServerCheck
    data object Checking : ServerCheck
    class Ready(val base: String, val config: AuthConfig) : ServerCheck
    class Problem(val message: String) : ServerCheck
}

/** One ask of [AuthClient.pollDeviceCode]: what to do before asking again. */
sealed interface DevicePoll {
    /** Not approved yet; ask again after the code's interval. */
    data object Waiting : DevicePoll

    /** The server asked for fewer asks: wait a second longer each time from now on. */
    data object SlowDown : DevicePoll

    /** This code ran out: start a new one. */
    data object Expired : DevicePoll

    class Approved(val result: AppSessionResult) : DevicePoll
}

/**
 * Talks to servers that aren't the active one yet: checking an address,
 * signing in with a password or a code, and keeping the sign-in. What only
 * a browser can do (a passkey, single sign-on) stays with each app.
 */
object AuthClient {
    /** No token unless one is passed, and no cookies kept. */
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build()

    class Answer(val code: Int, val text: String, val cookies: List<String>)

    suspend fun callAt(base: String, path: String, body: String? = null, token: String? = null, method: String? = null): Answer =
        withContext(Dispatchers.IO) {
            val builder = Request.Builder().url(base + path)
            // A JSON body even when empty: the server refuses a form-like POST without a session.
            val verb = method ?: if (body != null) "POST" else "GET"
            if (verb != "GET") builder.method(verb, (body ?: "{}").toRequestBody("application/json".toMediaType()))
            if (token != null) builder.header("Authorization", "Bearer $token")
            http.newCall(builder.build()).execute().use { Answer(it.code, it.body.string(), it.headers("Set-Cookie")) }
        }

    /** The server's message for a failed [answer], in the app's language, else [fallback]. */
    fun readableError(answer: Answer, fallback: String): String =
        runCatching { Server.json.decodeFromString<ApiError>(answer.text).message }.getOrNull()?.let(ServerText::translate) ?: fallback

    /** "media.example.com" or "http://10.0.0.5:8787" as a base URL, or null when it can't be one. */
    fun serverAddress(input: String): String? {
        val text = input.trim().trimEnd('/')
        if (text.isEmpty() || text.contains(' ') || !text.contains('.') && !text.contains(':')) return null
        val url = (if (text.startsWith("http://", ignoreCase = true) || text.startsWith("https://", ignoreCase = true)) text else "https://$text").toHttpUrlOrNull()
            ?: return null
        val defaultPort = if (url.scheme == "https") 443 else 80
        return buildString {
            append(url.scheme).append("://").append(url.host)
            if (url.port != defaultPort) append(':').append(url.port)
        }
    }

    fun withoutScheme(url: String): String = url.removePrefix("https://").removePrefix("http://")

    /** What the server's session list calls this device. */
    fun deviceName(context: Context): String =
        runCatching { android.provider.Settings.Global.getString(context.contentResolver, "device_name") }.getOrNull()
            ?.takeIf { it.isNotBlank() } ?: Build.MODEL

    /** Whether [base] is a Matinee server that's ready for sign-ins, and how it takes them. */
    suspend fun checkServer(base: String): ServerCheck = try {
        val answer = callAt(base, "/api/v1/auth/config")
        val config = if (answer.code == 200) runCatching { Server.json.decodeFromString<AuthConfig>(answer.text) }.getOrNull() else null
        when {
            config == null -> ServerCheck.Problem(AppText.get(R.string.signin_no_server_at, withoutScheme(base)))
            config.setup?.accountRequired == true -> ServerCheck.Problem(AppText.get(R.string.signin_not_set_up))
            else -> ServerCheck.Ready(base, config)
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (failure: Exception) {
        ServerCheck.Problem(AppText.get(R.string.signin_unreachable, withoutScheme(base)))
    }

    /** The artwork for the login wall; none when it fails, since the form works without it. */
    suspend fun loginBackdrop(base: String): List<BackdropTile> = attempt {
        Server.json.decodeFromString<BackdropTiles>(callAt(base, "/api/v1/auth/login-backdrop").text).tiles
    }.getOrDefault(emptyList())

    /**
     * Username and password, sent the way the web app sends them. The server answers with its
     * session cookie, and the session's token works as a bearer token too, so that's what's kept.
     */
    suspend fun passwordSignIn(base: String, username: String, password: String): AppSessionResult {
        val answer = callAt(
            base,
            "/api/v1/auth/password/sign-in",
            buildJsonObject {
                put("username", username.trim())
                put("password", password)
            }.toString(),
        )
        if (answer.code !in 200..299) throw IOException(readableError(answer, AppText.get(R.string.signin_wrong_password)))
        val token = answer.cookies.firstNotNullOfOrNull { cookie ->
            cookie.substringBefore(';').takeIf { it.startsWith("matinee_session=") }?.substringAfter('=')
        } ?: throw IOException(AppText.get(R.string.signin_no_session))
        return AppSessionResult(token, Server.json.decodeFromString<Me>(answer.text))
    }

    /** Starts a code sign-in. [platform] is the contract's: "android" for a phone, "androidtv" for a TV. */
    suspend fun startDeviceCode(base: String, context: Context, platform: String): DeviceCode {
        val started = callAt(
            base,
            "/api/v1/auth/device",
            buildJsonObject {
                put("name", deviceName(context))
                put("platform", platform)
            }.toString(),
        )
        if (started.code !in 200..299) throw IOException(readableError(started, AppText.get(R.string.signin_code_unavailable)))
        return Server.json.decodeFromString<DeviceCode>(started.text)
    }

    /** Asks once whether [deviceCode] has been approved. */
    suspend fun pollDeviceCode(base: String, deviceCode: String): DevicePoll {
        val polled = callAt(base, "/api/v1/auth/device/token", buildJsonObject { put("deviceCode", deviceCode) }.toString())
        return when {
            polled.code == 404 -> DevicePoll.Expired
            polled.code == 429 -> DevicePoll.SlowDown
            polled.code !in 200..299 -> throw IOException(readableError(polled, AppText.get(R.string.signin_stopped_answering)))
            else -> {
                val answer = Server.json.decodeFromString<DeviceToken>(polled.text)
                if (answer.status == "approved" && answer.token != null && answer.user != null) {
                    DevicePoll.Approved(AppSessionResult(answer.token, answer.user, answer.scope, answer.pinnedProfileId, answer.activeProfile))
                } else {
                    DevicePoll.Waiting
                }
            }
        }
    }

    /**
     * Saves the new sign-in, names this device in the server's session list, and switches to it.
     * True when the app now shows another account.
     */
    suspend fun keepSignIn(context: Context, base: String, result: AppSessionResult): Boolean {
        // Naming is a courtesy: the sign-in is kept even when it fails, or the screen goes away.
        runCatching {
            callAt(
                base,
                "/api/v1/account/sessions/current/client",
                buildJsonObject { put("name", deviceName(context)) }.toString(),
                token = result.token,
                method = "PUT",
            )
        }
        val profile = result.activeProfile
        return Accounts.add(
            ServerAccount(
                id = Accounts.newId(),
                url = base,
                token = result.token,
                userName = result.user.username,
                displayName = result.user.displayName,
                avatarUrl = result.user.avatarUrl?.let { if (it.startsWith("http")) it else base.trimEnd('/') + it }
                    ?.takeIf { profile == null || profile.isPrimary },
                // The profile it signed in as, already unlocked on this session.
                activeProfileId = profile?.id?.takeIf { result.pinnedProfileId == null },
                pinnedProfileId = result.pinnedProfileId,
                sessionScope = result.scope,
            ),
        )
    }
}
