package dev.matinee.proto

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.automirrored.outlined.Login
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit

// ---- What the server says before you're signed in ----

/** `/auth/config`: answering it at all is what makes an address a Matinee server. */
@Serializable
private data class AuthConfig(
    val setup: SetupState? = null,
    val passwords: Boolean = false,
    val passkeys: Boolean = false,
    val oidc: OidcInfo? = null,
    val loginBackdrop: BackdropSettings = BackdropSettings(),
)

@Serializable
private data class SetupState(val accountRequired: Boolean = false)

@Serializable
private data class OidcInfo(val displayName: String? = null)

/** The wall of artwork behind the login form, as the admin set it up in Branding. */
@Serializable
private data class BackdropSettings(val enabled: Boolean = false, val blur: Int = 12, val fade: Int = 70)

@Serializable
private data class BackdropTiles(val tiles: List<BackdropTile> = emptyList())

@Serializable
private data class BackdropTile(val artwork: Artwork, val kind: String = "poster")

/** What both ways of signing in through the server end with: a token for this phone, and whose it is. */
@Serializable
private data class AppSession(val token: String, val user: Me)

@Serializable
private data class DeviceCode(
    val deviceCode: String,
    val userCode: String,
    val verificationUri: String,
    val verificationUriComplete: String? = null,
    val interval: Int = 5,
)

@Serializable
private data class DeviceToken(val status: String, val token: String? = null, val user: Me? = null)

/** For servers that aren't the active one yet: no token unless one is passed, and no cookies kept. */
private val signInHttp = OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(30, TimeUnit.SECONDS)
    .build()

private class Answer(val code: Int, val text: String, val cookies: List<String>)

private suspend fun callAt(base: String, path: String, body: String? = null, token: String? = null, method: String? = null): Answer =
    withContext(Dispatchers.IO) {
        val builder = Request.Builder().url(base + path)
        // A JSON body even when empty: the server refuses a form-like POST without a session.
        val verb = method ?: if (body != null) "POST" else "GET"
        if (verb != "GET") builder.method(verb, (body ?: "{}").toRequestBody("application/json".toMediaType()))
        if (token != null) builder.header("Authorization", "Bearer $token")
        signInHttp.newCall(builder.build()).execute().use { Answer(it.code, it.body.string(), it.headers("Set-Cookie")) }
    }

private fun readableError(answer: Answer, fallback: String): String =
    runCatching { Server.json.decodeFromString<ApiError>(answer.text).message }.getOrNull()?.let(ServerText::translate) ?: fallback

/** "media.example.com" or "http://10.0.0.5:8787" as a base URL, or null when it can't be one. */
internal fun serverAddress(input: String): String? {
    val text = input.trim().trimEnd('/')
    if (text.isEmpty() || text.contains(' ') || !text.contains('.') && !text.contains(':')) return null
    val url = (if (text.startsWith("http://") || text.startsWith("https://")) text else "https://$text").toHttpUrlOrNull()
        ?: return null
    val defaultPort = if (url.scheme == "https") 443 else 80
    return buildString {
        append(url.scheme).append("://").append(url.host)
        if (url.port != defaultPort) append(':').append(url.port)
    }
}

private fun String.withoutScheme(): String = removePrefix("https://").removePrefix("http://")

/** What the server's session list calls this phone. */
private fun deviceName(context: Context): String =
    runCatching { android.provider.Settings.Global.getString(context.contentResolver, "device_name") }.getOrNull()
        ?.takeIf { it.isNotBlank() } ?: Build.MODEL

class AppSessionResult(val token: String, val user: Me)

/**
 * Username and password, sent the way the web app sends them. The server answers with its
 * session cookie, and the session's token works as a bearer token too, so that's what's kept.
 */
private suspend fun passwordSignIn(base: String, username: String, password: String): AppSessionResult {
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

// ---- Signing in through the browser: the page approves this phone, then hands back a code ----

/**
 * The sign-in a browser tab does for us (RFC 8252 with PKCE), for what only a browser can do
 * here: a passkey, or the server's single sign-on. Matinee's `/authorize` page approves this
 * phone and sends the browser to [REDIRECT] with a one-time code; [MainActivity] passes it here.
 */
object BrowserSignIn {
    /** Under this build's application id, so a debug and a release build each get their own answer. */
    const val REDIRECT = "matinee://${BuildConfig.APPLICATION_ID}/auth"

    private class Pending(val base: String, val verifier: String, val state: String)

    private var pending: Pending? = null

    /** The link the browser came back with, until the sign-in screen takes it. */
    var callback by mutableStateOf<Uri?>(null)

    fun accepts(uri: Uri): Boolean = uri.scheme == "matinee" && uri.host == BuildConfig.APPLICATION_ID

    /** Opens the server's sign-in page; with [singleSignOn], straight at its provider. */
    fun start(context: Context, base: String, singleSignOn: Boolean = false) {
        val verifier = randomText(64)
        val state = randomText(16)
        val challenge = Base64.encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()),
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP,
        )
        pending = Pending(base, verifier, state)
        val authorize = Uri.parse("/authorize").buildUpon()
            .appendQueryParameter("redirect_uri", REDIRECT)
            .appendQueryParameter("state", state)
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("platform", "android")
            .appendQueryParameter("device_name", deviceName(context))
            .build()
            .toString()
        val page = if (singleSignOn) {
            Uri.parse("$base/api/auth/oidc/start").buildUpon()
                .appendQueryParameter("mode", "sign-in")
                .appendQueryParameter("redirect", authorize)
                .build()
        } else {
            Uri.parse(base + authorize)
        }
        CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(context, page)
    }

    /** Trades the code in [uri] for this phone's token, after checking it answers our own request. */
    suspend fun finish(uri: Uri): Pair<String, AppSessionResult> {
        val waiting = pending ?: throw IOException(AppText.get(R.string.signin_expired))
        if (uri.getQueryParameter("state") != waiting.state) throw IOException(AppText.get(R.string.signin_wrong_phone))
        uri.getQueryParameter("error")?.let { throw IOException(AppText.get(R.string.signin_cancelled)) }
        val code = uri.getQueryParameter("code") ?: throw IOException(AppText.get(R.string.signin_no_code))
        val answer = callAt(
            waiting.base,
            "/api/v1/auth/app/token",
            buildJsonObject {
                put("code", code)
                put("codeVerifier", waiting.verifier)
            }.toString(),
        )
        if (answer.code !in 200..299) throw IOException(readableError(answer, AppText.get(R.string.signin_not_accepted)))
        pending = null
        val session = Server.json.decodeFromString<AppSession>(answer.text)
        return waiting.base to AppSessionResult(session.token, session.user)
    }

    private fun randomText(bytes: Int): String {
        val raw = ByteArray(bytes).also { SecureRandom().nextBytes(it) }
        return Base64.encodeToString(raw, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }
}

/**
 * Saves the new sign-in, names this phone in the server's session list, and switches to it.
 * True when the app now shows another account.
 */
private suspend fun keepSignIn(context: Context, base: String, result: AppSessionResult): Boolean {
    runCatching {
        callAt(
            base,
            "/api/v1/account/sessions/current/client",
            buildJsonObject { put("name", deviceName(context)) }.toString(),
            token = result.token,
            method = "PUT",
        )
    }
    return Accounts.add(
        ServerAccount(
            id = Accounts.newId(),
            url = base,
            token = result.token,
            userName = result.user.username,
            displayName = result.user.displayName,
        ),
    )
}

// ---- The screen ----

/** Where the address in the field stands. */
private sealed interface ServerCheck {
    data object Idle : ServerCheck
    data object Checking : ServerCheck
    class Ready(val base: String, val config: AuthConfig) : ServerCheck
    class Problem(val message: String) : ServerCheck
}

private suspend fun checkServer(base: String): ServerCheck = try {
    val answer = callAt(base, "/api/v1/auth/config")
    val config = if (answer.code == 200) runCatching { Server.json.decodeFromString<AuthConfig>(answer.text) }.getOrNull() else null
    when {
        config == null -> ServerCheck.Problem(AppText.get(R.string.signin_no_server_at, base.withoutScheme()))
        config.setup?.accountRequired == true -> ServerCheck.Problem(AppText.get(R.string.signin_not_set_up))
        else -> ServerCheck.Ready(base, config)
    }
} catch (cancelled: CancellationException) {
    throw cancelled
} catch (failure: Exception) {
    ServerCheck.Problem(AppText.get(R.string.signin_unreachable, base.withoutScheme()))
}

/**
 * Matinee's login, as the web app shows it, with the server's address first:
 * the server's wall of artwork behind it, username and password, and the
 * ways only a browser can sign in (a passkey, single sign-on) under them,
 * shown when the server allows them. With no server yet it's the whole app;
 * from Settings, [onBack] closes it. Signing in switches to the new server,
 * which rebuilds the app around it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun AddServerScreen(onBack: (() -> Unit)?) {
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    var address by rememberSaveable { mutableStateOf("") }
    var username by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var check by remember { mutableStateOf<ServerCheck>(ServerCheck.Idle) }
    var tiles by remember { mutableStateOf<List<BackdropTile>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var codeFor by remember { mutableStateOf<String?>(null) }

    // The address is checked once typing pauses, so the form fits the server as soon as it can.
    LaunchedEffect(address) {
        problem = null
        val candidate = serverAddress(address)
        if (candidate == null) {
            check = ServerCheck.Idle
            return@LaunchedEffect
        }
        if ((check as? ServerCheck.Ready)?.base == candidate) return@LaunchedEffect
        check = ServerCheck.Checking
        delay(700)
        check = checkServer(candidate)
    }
    val ready = check as? ServerCheck.Ready
    LaunchedEffect(ready?.base) {
        tiles = emptyList()
        val server = ready ?: return@LaunchedEffect
        if (!server.config.loginBackdrop.enabled) return@LaunchedEffect
        tiles = runCatching {
            Server.json.decodeFromString<BackdropTiles>(callAt(server.base, "/api/v1/auth/login-backdrop").text).tiles
        }.getOrDefault(emptyList())
    }

    suspend fun finishWith(base: String, result: AppSessionResult) {
        // Another account fades the whole app over to it; the same one again only closes this page.
        if (!keepSignIn(context, base, result)) onBack?.invoke()
    }

    // The browser came back: trade its code for a token.
    val returned = BrowserSignIn.callback
    LaunchedEffect(returned) {
        val uri = returned ?: return@LaunchedEffect
        BrowserSignIn.callback = null
        busy = true
        problem = null
        try {
            val (server, result) = BrowserSignIn.finish(uri)
            finishWith(server, result)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            problem = failure.message ?: AppText.get(R.string.signin_failed)
        } finally {
            busy = false
        }
    }

    fun signIn() {
        val server = ready ?: return
        if (username.isBlank() || password.isEmpty()) return
        focus.clearFocus()
        scope.launch {
            busy = true
            problem = null
            try {
                finishWith(server.base, passwordSignIn(server.base, username, password))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                problem = failure.message ?: AppText.get(R.string.signin_failed)
            } finally {
                busy = false
            }
        }
    }

    val scheme = MaterialTheme.colorScheme
    Box(Modifier.fillMaxSize().background(scheme.surface)) {
        LoginWall(ready?.base, tiles, ready?.config?.loginBackdrop)
        Column(
            Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()),
        ) {
            Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.common_back)) }
            }
            Spacer(Modifier.height(if (tiles.isEmpty()) 24.dp else 120.dp))
            Column(Modifier.padding(horizontal = 24.dp)) {
                MatineeMark(Modifier.size(48.dp))
                Spacer(Modifier.height(20.dp))
                Text(stringResource(R.string.signin_title), style = MaterialTheme.typography.headlineMedium)
                Spacer(Modifier.height(24.dp))

                OutlinedTextField(
                    value = address,
                    onValueChange = { address = it },
                    label = { Text(stringResource(R.string.signin_server)) },
                    placeholder = { Text(stringResource(R.string.signin_server_placeholder)) },
                    singleLine = true,
                    isError = check is ServerCheck.Problem,
                    supportingText = (check as? ServerCheck.Problem)?.let { failed -> { Text(failed.message) } },
                    trailingIcon = {
                        when (check) {
                            ServerCheck.Checking -> LoadingIndicator(Modifier.size(24.dp))
                            is ServerCheck.Ready -> Icon(Icons.Filled.CheckCircle, contentDescription = stringResource(R.string.signin_matinee_server), tint = scheme.primary)
                            else -> Unit
                        }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next, autoCorrectEnabled = false),
                    modifier = Modifier.fillMaxWidth(),
                )

                AnimatedVisibility(visible = ready != null, enter = fadeIn() + expandVertically(), exit = fadeOut() + shrinkVertically()) {
                    val config = ready?.config ?: AuthConfig()
                    Column {
                        if (config.passwords) {
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = username,
                                onValueChange = {
                                    username = it
                                    problem = null
                                },
                                label = { Text(stringResource(R.string.signin_username)) },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next, autoCorrectEnabled = false),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(8.dp))
                            OutlinedTextField(
                                value = password,
                                onValueChange = {
                                    password = it
                                    problem = null
                                },
                                label = { Text(stringResource(R.string.signin_password)) },
                                singleLine = true,
                                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                                trailingIcon = {
                                    IconButton(onClick = { showPassword = !showPassword }) {
                                        Icon(
                                            if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                            contentDescription = stringResource(if (showPassword) R.string.signin_hide_password else R.string.signin_show_password),
                                        )
                                    }
                                },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                                keyboardActions = KeyboardActions(onGo = { signIn() }),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(20.dp))
                            Button(
                                onClick = ::signIn,
                                enabled = !busy && username.isNotBlank() && password.isNotEmpty(),
                                modifier = Modifier.fillMaxWidth().height(56.dp),
                            ) {
                                if (busy) LoadingIndicator(Modifier.size(24.dp), color = scheme.onPrimary) else Text(stringResource(R.string.signin_sign_in))
                            }
                        }
                        if (config.passwords && (config.passkeys || config.oidc != null)) OrDivider()
                        if (!config.passwords) Spacer(Modifier.height(20.dp))
                        // Without passwords, the first way the browser offers is the main button.
                        if (config.passkeys) {
                            MethodButton(
                                primary = !config.passwords,
                                enabled = !busy,
                                icon = { Icon(Icons.Outlined.Key, contentDescription = null, modifier = Modifier.size(20.dp)) },
                                label = stringResource(R.string.signin_passkey),
                                onClick = { ready?.let { BrowserSignIn.start(context, it.base) } },
                            )
                            Spacer(Modifier.height(12.dp))
                        }
                        config.oidc?.let { provider ->
                            MethodButton(
                                primary = !config.passwords && !config.passkeys,
                                enabled = !busy,
                                icon = { Icon(Icons.AutoMirrored.Outlined.Login, contentDescription = null, modifier = Modifier.size(20.dp)) },
                                label = stringResource(R.string.signin_continue_with, provider.displayName ?: stringResource(R.string.signin_single_sign_on)),
                                onClick = { ready?.let { BrowserSignIn.start(context, it.base, singleSignOn = true) } },
                            )
                            Spacer(Modifier.height(12.dp))
                        }
                        if (!config.passwords && !config.passkeys && config.oidc == null) {
                            Text(
                                stringResource(R.string.signin_no_way),
                                style = MaterialTheme.typography.bodyMedium,
                                color = scheme.onSurfaceVariant,
                            )
                        }
                        problem?.let {
                            Spacer(Modifier.height(12.dp))
                            Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.error)
                        }
                        Spacer(Modifier.height(8.dp))
                        TextButton(onClick = { codeFor = ready?.base }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                            Text(stringResource(R.string.signin_use_code_other_device))
                        }
                    }
                }
                Spacer(Modifier.height(32.dp))
            }
        }
        // Once a way in has answered, the form steps back until the app takes over.
        AnimatedVisibility(visible = busy, enter = fadeIn(tween(150)), exit = fadeOut(tween(200))) {
            Box(
                Modifier.fillMaxSize().background(scheme.surface.copy(alpha = .86f)),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    LoadingIndicator(Modifier.size(56.dp))
                    Text(
                        stringResource(R.string.signin_signing_in_to, ready?.base?.withoutScheme() ?: stringResource(R.string.signin_your_server)),
                        style = MaterialTheme.typography.titleMedium,
                        color = scheme.onSurfaceVariant,
                    )
                }
            }
        }
    }

    codeFor?.let { base ->
        CodeSheet(
            base = base,
            onDismiss = { codeFor = null },
            onSignedIn = { result ->
                codeFor = null
                scope.launch {
                    busy = true
                    try {
                        finishWith(base, result)
                    } finally {
                        busy = false
                    }
                }
            },
        )
    }
}

@Composable
private fun MethodButton(primary: Boolean, enabled: Boolean, icon: @Composable () -> Unit, label: String, onClick: () -> Unit) {
    val content: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {
        icon()
        Spacer(Modifier.width(8.dp))
        Text(label)
    }
    // At least 56 dp, and taller when a long provider name wraps "Continue with …" to more lines.
    if (primary) {
        Button(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp), content = content)
    } else {
        OutlinedButton(onClick = onClick, enabled = enabled, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp), content = content)
    }
}

@Composable
private fun OrDivider() {
    Row(Modifier.fillMaxWidth().padding(vertical = 20.dp), verticalAlignment = Alignment.CenterVertically) {
        HorizontalDivider(Modifier.weight(1f))
        Text(
            stringResource(R.string.signin_or),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        HorizontalDivider(Modifier.weight(1f))
    }
}

/**
 * The server's own login backdrop: a sloped wall of its artwork drifting
 * slowly behind the form, blurred and faded as the admin set it, and
 * running into the page where the form starts.
 */
@Composable
private fun LoginWall(base: String?, tiles: List<BackdropTile>, settings: BackdropSettings?) {
    val posters = tiles.filter { it.kind == "poster" }.ifEmpty { tiles }
    AnimatedVisibility(visible = base != null && posters.isNotEmpty() && settings != null, enter = fadeIn(tween(900)), exit = fadeOut()) {
        val drift by rememberInfiniteTransition(label = "wall").animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(tween(60_000, easing = LinearEasing), RepeatMode.Reverse),
            label = "drift",
        )
        val surface = MaterialTheme.colorScheme.surface
        val strength = (1f - (settings?.fade ?: 70) / 100f).coerceIn(.25f, 1f)
        // Enough posters that the tilted wall overfills its space, cut to it, faded into the page.
        val wall = List(32) { posters[it % posters.size] }
        Box(Modifier.fillMaxWidth().height(440.dp).clipToBounds()) {
            Row(
                Modifier.fillMaxSize()
                    .graphicsLayer {
                        rotationZ = -10f
                        scaleX = 1.5f
                        scaleY = 1.5f
                        translationY = -drift * 240f
                        alpha = strength
                    }
                    .blur(((settings?.blur ?: 12) / 2).dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                repeat(4) { column ->
                    Column(
                        Modifier.weight(1f).padding(top = (column % 2 * 60).dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        wall.drop(column).filterIndexed { index, _ -> index % 4 == 0 }.forEach { tile ->
                            AsyncImage(
                                // The server serves these without a session while the backdrop is on.
                                model = "$base/api/artwork/${tile.artwork.id}?size=small",
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(12.dp))
                                    .background(tile.artwork.average ?: Color.DarkGray),
                            )
                        }
                    }
                }
            }
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(0f to surface.copy(alpha = .3f), .5f to surface.copy(alpha = .65f), .85f to surface),
                ),
            )
        }
    }
}

/**
 * A short code to approve on a device that's signed in (RFC 8628). It asks
 * every few seconds whether it's been approved, and starts a new code when
 * this one runs out.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CodeSheet(base: String, onDismiss: () -> Unit, onSignedIn: (AppSessionResult) -> Unit) {
    val context = LocalContext.current
    var code by remember { mutableStateOf<DeviceCode?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }

    LaunchedEffect(base, attempt) {
        problem = null
        try {
            while (true) {
                val started = callAt(
                    base,
                    "/api/v1/auth/device",
                    buildJsonObject {
                        put("name", deviceName(context))
                        put("platform", "android")
                    }.toString(),
                )
                if (started.code !in 200..299) throw IOException(readableError(started, AppText.get(R.string.signin_code_unavailable)))
                val current = Server.json.decodeFromString<DeviceCode>(started.text)
                code = current
                var wait = current.interval.coerceAtLeast(1)
                while (true) {
                    delay(wait * 1_000L)
                    val polled = callAt(base, "/api/v1/auth/device/token", buildJsonObject { put("deviceCode", current.deviceCode) }.toString())
                    when {
                        // This code ran out: start a new one.
                        polled.code == 404 -> break
                        polled.code == 429 -> wait += 1
                        polled.code !in 200..299 -> throw IOException(readableError(polled, AppText.get(R.string.signin_stopped_answering)))
                        else -> {
                            val answer = Server.json.decodeFromString<DeviceToken>(polled.text)
                            if (answer.status == "approved" && answer.token != null && answer.user != null) {
                                onSignedIn(AppSessionResult(answer.token, answer.user))
                                return@LaunchedEffect
                            }
                        }
                    }
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            problem = failure.message ?: AppText.get(R.string.signin_code_failed)
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        val shown = code
        val page = shown?.verificationUri?.withoutScheme()
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp).padding(bottom = 32.dp)) {
            Text(stringResource(R.string.signin_code_title), style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(8.dp))
            Text(
                if (page != null) stringResource(R.string.signin_code_instructions, page) else stringResource(R.string.signin_code_getting),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(20.dp))
            Box(
                Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(24.dp)).padding(vertical = 28.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (shown == null) {
                    LoadingIndicator(Modifier.size(40.dp))
                } else {
                    Text(
                        shown.userCode,
                        style = MaterialTheme.typography.displaySmall.copy(fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, letterSpacing = 4.sp),
                        textAlign = TextAlign.Center,
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            if (problem != null) {
                Text(problem.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.signin_code_new)) }
            } else if (shown != null) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    LoadingIndicator(Modifier.size(24.dp))
                    Text(stringResource(R.string.signin_code_waiting), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                TextButton(
                    onClick = { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(shown.verificationUriComplete ?: shown.verificationUri))) },
                ) { Text(stringResource(R.string.signin_code_approve_here)) }
            }
        }
    }
}
