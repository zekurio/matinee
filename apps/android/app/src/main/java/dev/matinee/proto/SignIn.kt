package dev.matinee.proto

import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.foundation.text.input.rememberTextFieldState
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
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import dev.matinee.core.ApiPaths
import dev.matinee.core.AppSession
import dev.matinee.core.AppSessionResult
import dev.matinee.core.AppText
import dev.matinee.core.AuthClient
import dev.matinee.core.AuthConfig
import dev.matinee.core.BackdropSettings
import dev.matinee.core.BackdropTile
import dev.matinee.core.DeviceCode
import dev.matinee.core.DeviceCodeOutcome
import dev.matinee.core.MatineeMark
import dev.matinee.core.R as CoreR
import dev.matinee.core.Sealer
import dev.matinee.core.Server
import dev.matinee.core.ServerCheck
import dev.matinee.core.pollDeviceCodeUntilDone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom

// ---- Signing in through the browser: the page approves this phone, then hands back a code ----

/**
 * The sign-in a browser tab does for us (RFC 8252 with PKCE), for what only a browser can do
 * here: a passkey, or the server's single sign-on. Matinee's `/authorize` page approves this
 * phone and sends the browser to [REDIRECT] with a one-time code; [MainActivity] passes it here.
 */
object BrowserSignIn {
    /** Under this build's application id, so a debug and a release build each get their own answer. */
    const val REDIRECT = "matinee://${BuildConfig.APPLICATION_ID}/auth"

    private const val PREFS = "matinee.signin"
    private const val KEY_BASE = "base"
    private const val KEY_VERIFIER = "verifier"
    private const val KEY_STATE = "state"

    private class Pending(val base: String, val verifier: String, val state: String)

    private var pending: Pending? = null

    /** The link the browser came back with, until the sign-in screen takes it. */
    var callback by mutableStateOf<Uri?>(null)

    fun accepts(uri: Uri): Boolean = uri.scheme == "matinee" && uri.host == BuildConfig.APPLICATION_ID

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun loadPending(context: Context): Pending? {
        pending?.let { return it }
        val store = prefs(context)
        val base = store.getString(KEY_BASE, null) ?: return null
        val state = store.getString(KEY_STATE, null) ?: return null
        val verifier = store.getString(KEY_VERIFIER, null)?.let(Sealer::open) ?: return null
        return Pending(base, verifier, state).also { pending = it }
    }

    private fun clearPending(context: Context) {
        pending = null
        prefs(context).edit().clear().apply()
    }

    /** The server a browser sign-in is waiting on, even after process death. */
    fun pendingBase(context: Context): String? = loadPending(context)?.base

    /** Opens the server's sign-in page; with [singleSignOn], straight at its provider. */
    fun start(context: Context, base: String, singleSignOn: Boolean = false) {
        val verifier = randomText(64)
        val state = randomText(16)
        val challenge = Base64.encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()),
            Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP,
        )
        pending = Pending(base, verifier, state)
        // Persist across process death while the browser or a 2FA app is in front.
        runCatching { Sealer.seal(verifier) }.getOrNull()?.let { sealed ->
            prefs(context).edit()
                .putString(KEY_BASE, base)
                .putString(KEY_VERIFIER, sealed)
                .putString(KEY_STATE, state)
                .commit()
        }
        val authorize = Uri.parse("/authorize").buildUpon()
            .appendQueryParameter("redirect_uri", REDIRECT)
            .appendQueryParameter("state", state)
            .appendQueryParameter("code_challenge", challenge)
            .appendQueryParameter("code_challenge_method", "S256")
            .appendQueryParameter("platform", "android")
            .appendQueryParameter("device_name", AuthClient.deviceName(context).take(64))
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
    suspend fun finish(context: Context, uri: Uri): Pair<String, AppSessionResult> {
        val waiting = loadPending(context) ?: throw IOException(AppText.get(R.string.signin_expired))
        if (uri.getQueryParameter("state") != waiting.state) throw IOException(AppText.get(R.string.signin_wrong_phone))
        uri.getQueryParameter("error")?.let {
            clearPending(context)
            throw IOException(AppText.get(R.string.signin_cancelled))
        }
        val code = uri.getQueryParameter("code") ?: throw IOException(AppText.get(R.string.signin_no_code))
        val answer = AuthClient.callAt(
            waiting.base,
            "/api/v1${ApiPaths.AUTH_APP_TOKEN}",
            buildJsonObject {
                put("code", code)
                put("codeVerifier", waiting.verifier)
            }.toString(),
        )
        if (answer.code !in 200..299) throw IOException(AuthClient.readableError(answer, AppText.get(R.string.signin_not_accepted)))
        clearPending(context)
        val session = Server.json.decodeFromString<AppSession>(answer.text)
        return waiting.base to AppSessionResult(session.token, session.user)
    }

    private fun randomText(bytes: Int): String {
        val raw = ByteArray(bytes).also { SecureRandom().nextBytes(it) }
        return Base64.encodeToString(raw, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }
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
fun AddServerScreen(onBack: (() -> Unit)?, initialServer: String? = null, onSignedIn: (() -> Unit)? = null) {
    val context = LocalContext.current
    val focus = LocalFocusManager.current
    val scope = rememberCoroutineScope()
    var address by rememberSaveable { mutableStateOf(initialServer?.let(AuthClient::withoutScheme).orEmpty()) }
    var username by rememberSaveable { mutableStateOf("") }
    val password = rememberTextFieldState()
    var showPassword by remember { mutableStateOf(false) }
    var check by remember { mutableStateOf<ServerCheck>(ServerCheck.Idle) }
    var tiles by remember { mutableStateOf<List<BackdropTile>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var codeFor by remember { mutableStateOf<String?>(null) }

    // The address is checked once typing pauses, so the form fits the server as soon as it can.
    LaunchedEffect(address) {
        problem = null
        val candidate = AuthClient.serverAddress(address)
        if (candidate == null) {
            check = ServerCheck.Idle
            return@LaunchedEffect
        }
        if ((check as? ServerCheck.Ready)?.base == candidate) return@LaunchedEffect
        check = ServerCheck.Checking
        delay(700)
        check = AuthClient.checkServer(candidate)
    }
    val ready = check as? ServerCheck.Ready
    LaunchedEffect(ready?.base) {
        tiles = emptyList()
        val server = ready ?: return@LaunchedEffect
        if (!server.config.loginBackdrop.enabled) return@LaunchedEffect
        tiles = AuthClient.loginBackdrop(server.base)
    }

    suspend fun finishWith(base: String, result: AppSessionResult) {
        val switched = AuthClient.keepSignIn(context, base, result)
        onSignedIn?.invoke()
        // Another account fades the whole app over to it; the same one again only closes this page.
        if (!switched) onBack?.invoke()
    }

    // The browser came back: trade its code for a token. Clearing `callback`
    // must not key the effect, or Compose cancels the token request on the next frame.
    LaunchedEffect(Unit) {
        snapshotFlow { BrowserSignIn.callback }
            .filterNotNull()
            .collect { uri ->
                BrowserSignIn.callback = null
                busy = true
                problem = null
                try {
                    val (server, result) = BrowserSignIn.finish(context, uri)
                    finishWith(server, result)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (failure: Exception) {
                    problem = failure.message ?: AppText.get(R.string.signin_failed)
                } finally {
                    busy = false
                }
            }
    }

    LaunchedEffect(password) {
        var seen = password.text.toString()
        snapshotFlow { password.text.toString() }.collect { current ->
            if (current != seen) {
                seen = current
                problem = null
            }
        }
    }

    fun signIn() {
        val server = ready ?: return
        val enteredPassword = password.text.toString()
        if (username.isBlank() || enteredPassword.isEmpty()) return
        focus.clearFocus()
        scope.launch {
            busy = true
            problem = null
            try {
                finishWith(
                    server.base,
                    AuthClient.passwordSignIn(server.base, username, enteredPassword, platform = "android", name = AuthClient.deviceName(context)),
                )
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
                if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(CoreR.string.common_back)) }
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
                            OutlinedSecureTextField(
                                state = password,
                                label = { Text(stringResource(R.string.signin_password)) },
                                textObfuscationMode = if (showPassword) TextObfuscationMode.Visible else TextObfuscationMode.Hidden,
                                trailingIcon = {
                                    IconButton(onClick = { showPassword = !showPassword }) {
                                        Icon(
                                            if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                            contentDescription = stringResource(if (showPassword) R.string.signin_hide_password else R.string.signin_show_password),
                                        )
                                    }
                                },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                                onKeyboardAction = { signIn() },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(20.dp))
                            Button(
                                onClick = ::signIn,
                                enabled = !busy && username.isNotBlank() && password.text.isNotEmpty(),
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
                if (ready == null) {
                    problem?.let {
                        Spacer(Modifier.height(12.dp))
                        Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.error)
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
                        stringResource(
                            R.string.signin_signing_in_to,
                            (ready?.base ?: BrowserSignIn.pendingBase(context))?.let(AuthClient::withoutScheme)
                                ?: stringResource(R.string.signin_your_server),
                        ),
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
        val fallback = AppText.get(R.string.signin_code_failed)
        try {
            while (true) {
                val current = AuthClient.startDeviceCode(base, context, platform = "android")
                code = current
                when (val outcome = pollDeviceCodeUntilDone(base, current, fallback)) {
                    // This code ran out: start a new one.
                    DeviceCodeOutcome.Expired -> Unit
                    is DeviceCodeOutcome.Failed -> {
                        problem = outcome.message
                        return@LaunchedEffect
                    }
                    is DeviceCodeOutcome.Approved -> {
                        onSignedIn(outcome.session)
                        return@LaunchedEffect
                    }
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            problem = failure.message ?: fallback
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberExpandedSheetState(),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        val shown = code
        val page = shown?.verificationUri?.let(AuthClient::withoutScheme)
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
