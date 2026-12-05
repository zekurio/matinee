package dev.matinee.tv

import android.graphics.Bitmap
import android.view.InputDevice
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.KeyboardActionHandler
import androidx.compose.foundation.text.input.TextFieldDecorator
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.QrCode2
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.SwapHoriz
import androidx.compose.material.icons.outlined.WifiFind
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import dev.matinee.core.AppSessionResult
import dev.matinee.core.AppText
import dev.matinee.core.AuthClient
import dev.matinee.core.BackdropSettings
import dev.matinee.core.BackdropTile
import dev.matinee.core.DeviceCode
import dev.matinee.core.DeviceCodeOutcome
import dev.matinee.core.DiscoveredServer
import dev.matinee.core.Discovery
import dev.matinee.core.MatineeMark
import dev.matinee.core.MatineePalette
import dev.matinee.core.ServerCheck
import dev.matinee.core.pollDeviceCodeUntilDone
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import dev.matinee.core.R as CoreR

/*
 * Signing in from the sofa, in two steps: pick the server (one that answered
 * on the network, or an address typed with the remote), then scan the QR code
 * on a phone or computer to approve the sign-in. Once a server answers, its
 * own wall of artwork drifts behind it all.
 */

/** The platform the server's session list shows for this app. */
private const val TV_SIGN_IN_PLATFORM = "androidtv"

/**
 * Finding a server (LAN discovery or an address), then signing in with a QR
 * code. [onBack] is null when there is no account yet, so there is nowhere to
 * go back to. With [initialServer], it checks that address at once and opens
 * on its QR code, where Change server still picks another. [onSignedIn] hears
 * of a sign-in kept, whichever account it was.
 */
@Composable
fun SignInScreen(onBack: (() -> Unit)?, initialServer: String? = null, onSignedIn: (() -> Unit)? = null) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var address by rememberSaveable { mutableStateOf("") }
    var check by remember { mutableStateOf<ServerCheck>(ServerCheck.Idle) }
    var checkingUrl by remember { mutableStateOf<String?>(null) }
    var checkJob by remember { mutableStateOf<Job?>(null) }
    var server by remember { mutableStateOf<ServerCheck.Ready?>(null) }
    var tiles by remember { mutableStateOf<List<BackdropTile>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }

    val ready = server
    // The admin's wall of artwork, once the server says it shows one.
    LaunchedEffect(ready?.base) {
        tiles = emptyList()
        val shown = ready ?: return@LaunchedEffect
        if (!shown.config.loginBackdrop.enabled) return@LaunchedEffect
        tiles = AuthClient.loginBackdrop(shown.base)
    }

    fun connect(base: String) {
        checkJob?.cancel()
        checkingUrl = base
        check = ServerCheck.Checking
        checkJob = scope.launch {
            val result = AuthClient.checkServer(base)
            checkingUrl = null
            if (result is ServerCheck.Ready) {
                check = ServerCheck.Idle
                server = result
            } else {
                check = result
            }
        }
    }

    LaunchedEffect(initialServer) {
        if (initialServer != null && server == null) connect(initialServer)
    }

    fun changeServer() {
        checkJob?.cancel()
        checkingUrl = null
        check = ServerCheck.Idle
        server = null
    }

    suspend fun finishWith(base: String, result: AppSessionResult) {
        busy = true
        val switched = try {
            AuthClient.keepSignIn(context, base, result)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            busy = false
            throw failure
        }
        onSignedIn?.invoke()
        // Another account fades the whole app over to it; the same one again only closes this page.
        if (!switched) {
            busy = false
            onBack?.invoke()
        }
    }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        SignInBackdrop(ready?.base, tiles, ready?.config?.loginBackdrop)
        AnimatedContent(
            targetState = ready,
            contentKey = { it?.base },
            transitionSpec = { fadeIn(tween(320, delayMillis = 80)) togetherWith fadeOut(tween(160)) },
            label = "signin-step",
        ) { shown ->
            if (shown == null) {
                SignInServerStep(
                    onBack = onBack,
                    address = address,
                    onAddressChange = {
                        address = it
                        if (check is ServerCheck.Problem) check = ServerCheck.Idle
                    },
                    check = check,
                    checkingUrl = checkingUrl,
                    onConnect = ::connect,
                    onProblem = { check = ServerCheck.Problem(it) },
                )
            } else {
                SignInAccountStep(
                    server = shown,
                    onChangeServer = ::changeServer,
                    onSignedIn = { result -> finishWith(shown.base, result) },
                )
            }
        }
        // Once a way in has answered, the page steps back until the app takes over.
        AnimatedVisibility(visible = busy, enter = fadeIn(tween(150)), exit = fadeOut(tween(200))) {
            Box(
                Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface.copy(alpha = .9f)),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    SignInSpinner(56.dp)
                    Spacer(Modifier.height(24.dp))
                    Text(
                        stringResource(R.string.tv_signin_signing_in_to, ready?.base?.let(AuthClient::withoutScheme).orEmpty()),
                        style = MaterialTheme.typography.titleLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

// ---- Step one: the server ----

/**
 * The servers that answered on this network, as big cards, and an address
 * field for one that didn't. Searching starts as the step shows.
 */
@Composable
private fun SignInServerStep(
    onBack: (() -> Unit)?,
    address: String,
    onAddressChange: (String) -> Unit,
    check: ServerCheck,
    checkingUrl: String?,
    onConnect: (String) -> Unit,
    onProblem: (String) -> Unit,
) {
    val active = LocalTvPageActive.current
    val found = remember { mutableStateListOf<DiscoveredServer>() }
    var scanning by remember { mutableStateOf(false) }
    var round by remember { mutableIntStateOf(0) }
    val addressFocus = remember { FocusRequester() }
    val firstServerFocus = remember { FocusRequester() }
    var addressFocused by remember { mutableStateOf(false) }

    LaunchedEffect(round, active) {
        if (!active) return@LaunchedEffect
        found.clear()
        scanning = true
        try {
            Discovery.scan(timeoutMs = 3_000).collect { found.add(it) }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // No network to search; the address field still works.
        } finally {
            scanning = false
        }
    }
    // The address field takes focus first; the first server that answers takes it over, until you type.
    LaunchedEffect(Unit) {
        awaitFrame()
        runCatching { addressFocus.requestFocus() }
    }
    val hasServers = found.isNotEmpty()
    LaunchedEffect(hasServers) {
        if (!hasServers || !addressFocused || address.isNotEmpty()) return@LaunchedEffect
        awaitFrame()
        runCatching { firstServerFocus.requestFocus() }
    }

    val invalid = stringResource(R.string.tv_signin_address_invalid)
    val submit: () -> Unit = {
        if (address.isNotBlank()) {
            val base = AuthClient.serverAddress(address)
            if (base == null) onProblem(invalid) else if (checkingUrl != base) onConnect(base)
        }
    }

    Row(
        Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 32.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(48.dp),
    ) {
        Column(Modifier.weight(.85f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                MatineeMark(Modifier.size(36.dp))
                Spacer(Modifier.width(12.dp))
                TvWordmark(Modifier.height(22.dp))
            }
            Spacer(Modifier.height(28.dp))
            Text(
                stringResource(if (onBack == null) R.string.tv_signin_welcome else R.string.tv_signin_add_server),
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            if (onBack != null) {
                Spacer(Modifier.height(24.dp))
                OutlinedButton(onClick = onBack, modifier = Modifier.tvFocusMemory(), contentPadding = TvButtonWithIconPadding) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                    Text(stringResource(CoreR.string.common_back))
                }
            }
        }

        Column(Modifier.weight(1.15f).verticalScroll(rememberScrollState())) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    stringResource(R.string.tv_signin_discovered),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
                // Always there and always pressable, so focus never drops while it searches.
                OutlinedButton(
                    onClick = { round++ },
                    modifier = Modifier.tvFocusMemory(),
                    contentPadding = TvButtonWithIconPadding,
                ) {
                    if (scanning) {
                        SignInSpinner(TvButtonIconSize, color = LocalContentColor.current)
                    } else {
                        Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                    }
                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                    Text(stringResource(if (scanning) R.string.tv_signin_searching else R.string.tv_signin_search_again))
                }
            }
            Spacer(Modifier.height(12.dp))
            if (found.isEmpty()) {
                SignInNoServers(scanning)
            } else {
                found.forEachIndexed { index, reply ->
                    val base = reply.url.trimEnd('/')
                    SignInServerCard(
                        server = reply,
                        checking = checkingUrl == base,
                        onClick = { if (checkingUrl != base) onConnect(base) },
                        modifier = if (index == 0) Modifier.focusRequester(firstServerFocus) else Modifier,
                    )
                    Spacer(Modifier.height(10.dp))
                }
            }

            Spacer(Modifier.height(20.dp))
            Text(
                stringResource(R.string.tv_signin_enter_address),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(12.dp))
            val addressBase = AuthClient.serverAddress(address)
            val checkingAddress = check is ServerCheck.Checking && checkingUrl != null && checkingUrl == addressBase
            val connectShape = RoundedCornerShape(10.dp)
            Row(verticalAlignment = Alignment.CenterVertically) {
                SignInTextField(
                    value = address,
                    onValueChange = onAddressChange,
                    placeholder = stringResource(R.string.tv_signin_address_placeholder),
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Uri,
                        imeAction = ImeAction.Go,
                        autoCorrectEnabled = false,
                        showKeyboardOnFocus = false,
                    ),
                    onImeAction = submit,
                    isError = check is ServerCheck.Problem,
                    focusRequester = addressFocus,
                    onFocusChange = { addressFocused = it },
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(12.dp))
                Surface(
                    onClick = submit,
                    modifier = Modifier.height(SignInFieldHeight).tvFocusMemory(),
                    shape = ClickableSurfaceDefaults.shape(connectShape),
                    colors = ClickableSurfaceDefaults.colors(
                        containerColor = MatineePalette.SurfaceContainerHighest,
                        contentColor = MaterialTheme.colorScheme.onSurface,
                        focusedContainerColor = MaterialTheme.colorScheme.onSurface,
                        focusedContentColor = MaterialTheme.colorScheme.surface,
                    ),
                    scale = TvSurfaceScale(1.04f),
                ) {
                    Row(
                        Modifier.fillMaxHeight().padding(horizontal = 22.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (checkingAddress) {
                            SignInSpinner(TvButtonIconSize, color = LocalContentColor.current)
                            Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                        }
                        Text(
                            stringResource(if (checkingAddress) R.string.tv_signin_connecting else R.string.tv_signin_connect),
                            style = MaterialTheme.typography.labelLarge,
                            maxLines = 1,
                        )
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            when (check) {
                is ServerCheck.Problem -> Text(
                    check.message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                )
                ServerCheck.Checking -> Row(verticalAlignment = Alignment.CenterVertically) {
                    SignInSpinner(16.dp)
                    Spacer(Modifier.width(10.dp))
                    Text(
                        stringResource(R.string.tv_signin_connecting),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                else -> Unit
            }
        }
    }
}

/** Where the servers will show: searching, or nothing answered. Never focusable. */
@Composable
private fun SignInNoServers(scanning: Boolean) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier.fillMaxWidth()
            .clip(shape)
            .background(MatineePalette.SurfaceContainerLow.copy(alpha = .9f))
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(36.dp).clip(CircleShape).background(MatineePalette.SurfaceContainerHigh),
            contentAlignment = Alignment.Center,
        ) {
            if (scanning) {
                SignInSpinner(18.dp)
            } else {
                Icon(Icons.Outlined.WifiFind, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
            }
        }
        Spacer(Modifier.width(12.dp))
        Text(
            stringResource(if (scanning) R.string.tv_signin_searching else R.string.tv_signin_none_found),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** One server that answered on the network: its name, where it is, and a way in. */
@Composable
private fun SignInServerCard(server: DiscoveredServer, checking: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(16.dp)
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth().tvFocusMemory(),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = MatineePalette.SurfaceContainerHigh.copy(alpha = .92f),
            contentColor = MaterialTheme.colorScheme.onSurface,
            focusedContainerColor = MaterialTheme.colorScheme.onSurface,
            focusedContentColor = MaterialTheme.colorScheme.surface,
        ),
        scale = TvSurfaceScale(1.03f),
        border = TvSurfaceBorder(shape = shape),
    ) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(40.dp).clip(CircleShape).background(LocalContentColor.current.copy(alpha = .1f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Dns, contentDescription = null, modifier = Modifier.size(20.dp))
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(server.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    AuthClient.withoutScheme(server.url).trimEnd('/'),
                    style = MaterialTheme.typography.bodySmall,
                    color = LocalContentColor.current.copy(alpha = .72f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(12.dp))
            if (checking) {
                SignInSpinner(20.dp, color = LocalContentColor.current)
            } else {
                Icon(Icons.AutoMirrored.Filled.ArrowForward, contentDescription = stringResource(R.string.tv_signin_connect), modifier = Modifier.size(20.dp))
            }
        }
    }
}

// ---- Step two: signing in ----

/**
 * Step two: scan the QR code on a phone or computer to approve sign-in.
 * Polls in the background and quietly refreshes the QR if it expires.
 */
@Composable
private fun SignInAccountStep(
    server: ServerCheck.Ready,
    onChangeServer: () -> Unit,
    onSignedIn: suspend (AppSessionResult) -> Unit,
) {
    val active = LocalTvPageActive.current
    val changeFocus = remember { FocusRequester() }
    BackHandler(enabled = active) { onChangeServer() }
    LaunchedEffect(Unit) {
        awaitFrame()
        runCatching { changeFocus.requestFocus() }
    }
    val host = AuthClient.withoutScheme(server.base)

    Column(Modifier.fillMaxSize().padding(horizontal = 48.dp, vertical = 28.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            MatineeMark(Modifier.size(30.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    stringResource(R.string.tv_signin_title),
                    style = MaterialTheme.typography.headlineSmall,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Spacer(Modifier.height(2.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.Dns, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(
                        host,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            OutlinedButton(
                onClick = onChangeServer,
                modifier = Modifier.focusRequester(changeFocus).tvFocusMemory(),
                contentPadding = TvButtonWithIconPadding,
            ) {
                Icon(Icons.Outlined.SwapHoriz, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                Text(stringResource(R.string.tv_signin_change_server))
            }
        }
        Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
            SignInQrPanel(base = server.base, onApproved = onSignedIn)
        }
    }
}

/**
 * A single QR code backed by RFC 8628 device authorization. Polls every few
 * seconds while visible and quietly fetches a fresh QR if the current one
 * expires.
 */
@Composable
private fun SignInQrPanel(
    base: String,
    onApproved: suspend (AppSessionResult) -> Unit,
) {
    val context = LocalContext.current
    val active = LocalTvPageActive.current
    var code by remember { mutableStateOf<DeviceCode?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var round by remember { mutableIntStateOf(0) }
    val retryFocus = remember { FocusRequester() }

    LaunchedEffect(base, round, active) {
        if (!active) return@LaunchedEffect
        problem = null
        code = null
        val fallback = AppText.get(R.string.tv_signin_code_failed)
        try {
            while (true) {
                val current = AuthClient.startDeviceCode(base, context, TV_SIGN_IN_PLATFORM)
                code = current
                when (val outcome = pollDeviceCodeUntilDone(base, current, fallback)) {
                    // This code ran out: quietly generate a fresh QR.
                    DeviceCodeOutcome.Expired -> Unit
                    is DeviceCodeOutcome.Failed -> {
                        code = null
                        problem = outcome.message
                        return@LaunchedEffect
                    }
                    is DeviceCodeOutcome.Approved -> {
                        onApproved(outcome.session)
                        return@LaunchedEffect
                    }
                }
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            code = null
            problem = failure.message ?: fallback
        }
    }
    LaunchedEffect(problem) {
        if (problem != null) {
            awaitFrame()
            runCatching { retryFocus.requestFocus() }
        }
    }

    val shown = code
    val qr = rememberSignInQr(shown?.let { it.verificationUriComplete ?: it.verificationUri })

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            Modifier.size(232.dp).clip(RoundedCornerShape(20.dp)).background(Color.White).padding(16.dp),
            contentAlignment = Alignment.Center,
        ) {
            when {
                qr != null -> Image(
                    bitmap = qr,
                    contentDescription = stringResource(R.string.tv_signin_scan_phone),
                    contentScale = ContentScale.Fit,
                    filterQuality = FilterQuality.None,
                    modifier = Modifier.fillMaxSize(),
                )
                problem != null -> Icon(Icons.Outlined.QrCode2, contentDescription = null, tint = Color(0x33000000), modifier = Modifier.size(80.dp))
                else -> SignInSpinner(40.dp, color = Color(0xFF1A1A1D), track = Color(0x1A000000))
            }
        }
        Spacer(Modifier.height(16.dp))
        Text(
            stringResource(R.string.tv_signin_scan_phone),
            style = MaterialTheme.typography.headlineSmall,
            color = MaterialTheme.colorScheme.onSurface,
        )
        if (shown != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                AuthClient.withoutScheme(shown.verificationUri),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                shown.userCode,
                style = MaterialTheme.typography.headlineSmall.copy(
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 3.sp,
                ),
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
            )
        }
        Spacer(Modifier.height(10.dp))
        val failed = problem
        when {
            failed != null -> {
                Text(failed, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = { round++ },
                    modifier = Modifier.focusRequester(retryFocus).tvFocusMemory(),
                    contentPadding = TvButtonWithIconPadding,
                ) {
                    Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
                    Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                    Text(stringResource(CoreR.string.common_try_again))
                }
            }
            shown != null -> SignInWaiting(stringResource(R.string.tv_signin_code_waiting))
            else -> SignInSpinner(18.dp)
        }
    }
}

/** A softly pulsing dot and a line, for a wait with nothing to press. */
@Composable
private fun SignInWaiting(text: String) {
    val pulse by rememberInfiniteTransition(label = "waiting").animateFloat(
        initialValue = .35f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "pulse",
    )
    val primary = MaterialTheme.colorScheme.primary
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(18.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(18.dp).graphicsLayer { alpha = pulse * .35f; scaleX = .6f + pulse * .4f; scaleY = .6f + pulse * .4f }.clip(CircleShape).background(primary))
            Box(Modifier.size(9.dp).clip(CircleShape).background(primary))
        }
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

// ---- Pieces ----

/** A text field's height, and the Connect button's beside it. */
private val SignInFieldHeight = 48.dp

/**
 * A text field for the remote: focus rings it without opening the keyboard,
 * so the D-pad moves past it freely, and OK (or Enter on a remote) opens the
 * keyboard to type. Up and Down leave it, as from any other element.
 */
@Composable
private fun SignInTextField(
    value: String,
    onValueChange: (String) -> Unit,
    keyboardOptions: KeyboardOptions,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    onImeAction: (() -> Unit)? = null,
    isError: Boolean = false,
    focusRequester: FocusRequester? = null,
    onFocusChange: ((Boolean) -> Unit)? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    var editing by remember { mutableStateOf(false) }
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    val scheme = MaterialTheme.colorScheme
    val borderColor by animateColorAsState(
        when {
            focused -> scheme.border
            isError -> scheme.error
            else -> MatineePalette.Outline
        },
        label = "field-border",
    )
    val shape = RoundedCornerShape(10.dp)

    // The field keeps its own text state; the caller's value stays the source of
    // truth both ways: what's typed goes out, and a value set from outside comes in.
    val state = rememberTextFieldState(value)
    val latestValue by rememberUpdatedState(value)
    val latestOnValueChange by rememberUpdatedState(onValueChange)
    LaunchedEffect(state) {
        snapshotFlow { state.text.toString() }.collect { text -> if (text != latestValue) latestOnValueChange(text) }
    }
    LaunchedEffect(value) {
        if (state.text.toString() != value) state.setTextAndPlaceCursorAtEnd(value)
    }
    val imeAction = onImeAction?.let { action -> KeyboardActionHandler { action() } }

    val fieldModifier = Modifier.fillMaxWidth()
                .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                .tvFocusMemory()
                .onFocusChanged {
                    if (!it.isFocused) editing = false
                    onFocusChange?.invoke(it.isFocused)
                }
                .onPreviewKeyEvent { event ->
                    if (signInOpensKeyboard(event)) {
                        if (event.type == KeyEventType.KeyUp) {
                            editing = true
                            keyboard?.show()
                        }
                        return@onPreviewKeyEvent true
                    }
                    if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                    when (event.key) {
                        Key.Back, Key.Escape -> if (editing) {
                            editing = false
                            keyboard?.hide()
                            true
                        } else {
                            false
                        }
                        Key.DirectionUp -> {
                            editing = false
                            keyboard?.hide()
                            focusManager.moveFocus(FocusDirection.Up)
                            true
                        }
                        Key.DirectionDown -> {
                            editing = false
                            keyboard?.hide()
                            focusManager.moveFocus(FocusDirection.Down)
                            true
                        }
                        Key.DirectionLeft -> if (!editing) {
                            focusManager.moveFocus(FocusDirection.Left)
                            true
                        } else {
                            false
                        }
                        Key.DirectionRight -> if (!editing) {
                            focusManager.moveFocus(FocusDirection.Right)
                            true
                        } else {
                            false
                        }
                        else -> false
                    }
                }
    val textStyle = MaterialTheme.typography.titleMedium.copy(color = scheme.onSurface)
    val cursor = SolidColor(scheme.primary)
    val decorator = TextFieldDecorator { inner ->
        Box(
            Modifier.fillMaxWidth()
                .height(SignInFieldHeight)
                .clip(shape)
                .background(if (focused) MatineePalette.SurfaceContainerHighest else MatineePalette.SurfaceContainerHigh.copy(alpha = .9f))
                .border(if (focused) 2.dp else 1.dp, borderColor, shape)
                .padding(horizontal = 16.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            if (state.text.isEmpty() && placeholder != null) {
                Text(placeholder, style = MaterialTheme.typography.titleMedium, color = scheme.onSurfaceVariant.copy(alpha = .55f), maxLines = 1)
            }
            inner()
        }
    }

    BasicTextField(
        state = state,
        modifier = modifier.then(fieldModifier),
        textStyle = textStyle,
        keyboardOptions = keyboardOptions,
        onKeyboardAction = imeAction,
        lineLimits = TextFieldLineLimits.SingleLine,
        interactionSource = interaction,
        cursorBrush = cursor,
        decorator = decorator,
    )
}

/**
 * OK on the remote opens the keyboard. Some remotes send Enter for OK; a
 * real keyboard's Enter is left alone, so it still runs the field's action.
 */
private fun signInOpensKeyboard(event: KeyEvent): Boolean = when (event.key) {
    Key.DirectionCenter -> true
    Key.Enter, Key.NumPadEnter -> event.nativeKeyEvent.device?.keyboardType != InputDevice.KEYBOARD_TYPE_ALPHABETIC
    else -> false
}

/** A small spinner in the brand blue, for a button or a line of status. */
@Composable
private fun SignInSpinner(
    size: Dp,
    color: Color = MaterialTheme.colorScheme.primary,
    track: Color = color.copy(alpha = .16f),
) {
    val turn by rememberInfiniteTransition(label = "spinner").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(1_000, easing = LinearEasing), RepeatMode.Restart),
        label = "turn",
    )
    Canvas(Modifier.size(size)) {
        val stroke = Stroke(width = (this.size.minDimension / 9f).coerceAtLeast(2.dp.toPx()), cap = StrokeCap.Round)
        drawArc(track, 0f, 360f, useCenter = false, style = stroke)
        drawArc(color, turn - 90f, 100f, useCenter = false, style = stroke)
    }
}

/** [text] as a QR code, drawn off the main thread; null while it draws, or when it can't be encoded. */
@Composable
private fun rememberSignInQr(text: String?): ImageBitmap? {
    val state = produceState<ImageBitmap?>(initialValue = null, text) {
        value = null
        if (text == null) return@produceState
        value = withContext(Dispatchers.Default) { runCatching { signInQrBitmap(text) }.getOrNull() }
    }
    return state.value
}

/** One pixel per module, with no margin (the white card is the quiet zone); drawn scaled up without filtering, so it stays crisp. */
private fun signInQrBitmap(text: String): ImageBitmap {
    val hints = mapOf(
        EncodeHintType.MARGIN to 0,
        EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
        EncodeHintType.CHARACTER_SET to "UTF-8",
    )
    val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints)
    val width = matrix.width
    val height = matrix.height
    val dark = 0xFF000000.toInt()
    val light = 0xFFFFFFFF.toInt()
    val pixels = IntArray(width * height) { i -> if (matrix.get(i % width, i / width)) dark else light }
    return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888).asImageBitmap()
}

/** How many columns and rows of posters the wall has; enough to overfill a tilted 16:9 screen. */
private const val SIGN_IN_WALL_COLUMNS = 8
private const val SIGN_IN_WALL_ROWS = 6

/**
 * The server's own login backdrop: a tilted wall of its posters drifting
 * slowly behind the page, faded as the admin set it and held under a dark
 * scrim, darkest on the left where the words are, so text and the QR code
 * always read. It only drifts while its page shows.
 */
@Composable
private fun SignInBackdrop(base: String?, tiles: List<BackdropTile>, settings: BackdropSettings?) {
    val posters = tiles.filter { it.kind == "poster" }.ifEmpty { tiles }
    val visible = base != null && posters.isNotEmpty() && settings != null
    // The last wall stays drawn while it fades away.
    val kept = remember { mutableStateOf<Pair<String, List<BackdropTile>>?>(null) }
    if (visible) kept.value = base to posters
    AnimatedVisibility(visible = visible, enter = fadeIn(tween(1_200)), exit = fadeOut(tween(400))) {
        val (shownBase, shownPosters) = kept.value ?: return@AnimatedVisibility
        val active = LocalTvPageActive.current
        val drift = remember { Animatable(0f) }
        LaunchedEffect(active) {
            if (!active) return@LaunchedEffect
            while (true) {
                drift.animateTo(1f, tween(70_000, easing = LinearEasing))
                drift.animateTo(0f, tween(70_000, easing = LinearEasing))
            }
        }
        val strength = (1f - (settings?.fade ?: 70) / 100f).coerceIn(.3f, .7f)
        val wall = remember(shownPosters) { List(SIGN_IN_WALL_COLUMNS * SIGN_IN_WALL_ROWS) { shownPosters[it % shownPosters.size] } }
        val surface = MaterialTheme.colorScheme.surface
        Box(Modifier.fillMaxSize().clipToBounds(), contentAlignment = Alignment.Center) {
            Row(
                Modifier.requiredSize(1_500.dp, 1_300.dp)
                    .graphicsLayer {
                        rotationZ = -12f
                        translationY = (drift.value - .5f) * 200.dp.toPx()
                        alpha = strength
                    },
                horizontalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                repeat(SIGN_IN_WALL_COLUMNS) { column ->
                    Column(
                        Modifier.weight(1f)
                            .wrapContentHeight(Alignment.Top, unbounded = true)
                            .padding(top = (column % 2 * 90).dp),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        repeat(SIGN_IN_WALL_ROWS) { row ->
                            val tile = wall[row * SIGN_IN_WALL_COLUMNS + column]
                            AsyncImage(
                                // The server serves these without a session while the backdrop is on.
                                model = "$shownBase/api/artwork/${tile.artwork.id}?size=small",
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxWidth()
                                    .aspectRatio(2f / 3f)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(tile.artwork.average ?: MatineePalette.SurfaceContainerHigh),
                            )
                        }
                    }
                }
            }
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(0f to surface.copy(alpha = .95f), .45f to surface.copy(alpha = .84f), 1f to surface.copy(alpha = .66f)),
                ),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(0f to surface.copy(alpha = .7f), .22f to Color.Transparent, .78f to Color.Transparent, 1f to surface.copy(alpha = .9f)),
                ),
            )
        }
    }
}
