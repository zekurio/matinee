package io.github.zekurio.matinee.system

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Process
import android.os.ext.SdkExtensions
import android.provider.MediaStore
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.HapticFeedbackConstants
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.ui.graphics.Color
import io.github.zekurio.matinee.platform.BrowserAuth
import io.github.zekurio.matinee.platform.CameraAnswer
import io.github.zekurio.matinee.platform.DisplayNameKind
import io.github.zekurio.matinee.platform.KeyValueStore
import io.github.zekurio.matinee.platform.LanDiscoveryPlatform
import io.github.zekurio.matinee.platform.LinkOpener
import io.github.zekurio.matinee.platform.LocalNetworkAccess
import io.github.zekurio.matinee.platform.NetworkMonitor
import io.github.zekurio.matinee.platform.PickedImage
import io.github.zekurio.matinee.platform.SecretStore
import io.github.zekurio.matinee.platform.SecretStoreException
import io.github.zekurio.matinee.platform.SystemTools
import io.github.zekurio.matinee.scanner.QrScannerActivity
import io.github.zekurio.matinee.ui.kit.DynamicPalettePair
import io.github.zekurio.matinee.ui.kit.matineeDark
import io.github.zekurio.matinee.ui.kit.matineeLight
import io.github.zekurio.matinee.ui.kit.withAccent
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.util.IllformedLocaleException
import java.util.Locale
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.coroutines.resume

internal class AndroidKeyValueStore(context: Context) : KeyValueStore {
    private val prefs = context.applicationContext.getSharedPreferences("matinee_prefs", Context.MODE_PRIVATE)

    override fun getString(key: String): String? = prefs.getString(key, null)

    override fun putString(key: String, value: String?) {
        prefs.edit().apply { if (value == null) remove(key) else putString(key, value) }.apply()
    }

    override fun getBoolean(key: String, default: Boolean): Boolean = prefs.getBoolean(key, default)

    override fun putBoolean(key: String, value: Boolean) {
        prefs.edit().putBoolean(key, value).apply()
    }

    override fun remove(key: String) {
        prefs.edit().remove(key).apply()
    }

    override fun keysWithPrefix(prefix: String): Set<String> =
        prefs.all.keys.filter { it.startsWith(prefix) }.toSet()
}

/**
 * AES-GCM encrypted secret storage backed by Android Keystore.
 * Never silently wipes unreadable ciphertext: throws [SecretStoreException]
 * so a transient Keystore lock does not log the user out.
 */
internal class AndroidSecretStore(context: Context) : SecretStore {
    private val prefs = context.applicationContext.getSharedPreferences("matinee_secrets", Context.MODE_PRIVATE)

    private fun getOrCreateKey(): SecretKey {
        try {
            val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            (store.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
            val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
            generator.init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build(),
            )
            return generator.generateKey()
        } catch (cause: Exception) {
            throw SecretStoreException("Unable to access Android Keystore", cause)
        }
    }

    @Synchronized
    override fun read(key: String): String? {
        val raw = prefs.getString(key, null) ?: return null
        return try {
            val bytes = Base64.decode(raw, Base64.NO_WRAP)
            if (bytes.size <= IV_BYTES) throw SecretStoreException("Corrupt secret entry for $key")
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, bytes, 0, IV_BYTES))
            String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES), Charsets.UTF_8)
        } catch (cause: SecretStoreException) {
            throw cause
        } catch (cause: GeneralSecurityException) {
            throw SecretStoreException("Failed to decrypt secret for $key", cause)
        } catch (cause: IllegalArgumentException) {
            throw SecretStoreException("Malformed secret payload for $key", cause)
        }
    }

    @Synchronized
    override fun write(key: String, value: String?) {
        if (value == null) {
            prefs.edit().remove(key).apply()
            return
        }
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val sealed = cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            prefs.edit().putString(key, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
        } catch (cause: Exception) {
            throw SecretStoreException("Failed to encrypt secret for $key", cause)
        }
    }

    private companion object {
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "matinee-secrets-v1"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
    }
}

internal class AndroidNetworkMonitor(context: Context) : NetworkMonitor {
    private val manager = context.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val _online = MutableStateFlow(checkOnline())
    override val online: StateFlow<Boolean> = _online.asStateFlow()

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            _online.value = checkOnline()
        }

        override fun onLost(network: Network) {
            _online.value = checkOnline()
        }

        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            _online.value = checkOnline()
        }
    }

    init {
        runCatching { manager?.registerDefaultNetworkCallback(callback) }
    }

    private fun checkOnline(): Boolean {
        val active = manager?.activeNetwork ?: return false
        val caps = manager.getNetworkCapabilities(active) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    fun release() {
        runCatching { manager?.unregisterNetworkCallback(callback) }
    }
}

internal class AndroidLocalNetworkAccess(private val activity: Activity) : LocalNetworkAccess {
    private val waiting = mutableListOf<(Boolean) -> Unit>()

    override fun isMissing(): Boolean =
        Build.VERSION.SDK_INT >= 37 &&
            activity.checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED

    override suspend fun request(): Boolean {
        if (!isMissing()) return true
        return suspendCancellableCoroutine { continuation ->
            waiting += { granted -> if (continuation.isActive) continuation.resume(granted) }
            if (waiting.size == 1) {
                activity.requestPermissions(arrayOf(LOCAL_NETWORK), LOCAL_NETWORK_REQUEST)
            }
        }
    }

    fun onPermissionAnswered() {
        val granted = !isMissing()
        val callbacks = waiting.toList()
        waiting.clear()
        callbacks.forEach { it(granted) }
    }

    override fun broadcastAddresses(): List<String> {
        val found = mutableSetOf<String>()
        try {
            for (network in NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()) {
                try {
                    if (!network.isUp || network.isLoopback) continue
                    for (address in network.interfaceAddresses) {
                        val broadcast = address.broadcast
                        if (broadcast is Inet4Address) broadcast.hostAddress?.let(found::add)
                    }
                } catch (_: IOException) {
                } catch (_: SecurityException) {
                }
            }
        } catch (_: IOException) {
        } catch (_: SecurityException) {
        }
        return found.toList()
    }

    companion object {
        const val LOCAL_NETWORK_REQUEST = 7421
        private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
    }
}

internal class AndroidBrowserAuth(private val activity: Activity) : BrowserAuth {
    private var launchedInProgress = false

    override suspend fun authenticate(authorizeUrl: String, callbackScheme: String): String? {
        val deferred = CompletableDeferred<String?>()
        synchronized(lock) {
            pending?.complete(null)
            pending = deferred
        }
        launchedInProgress = true
        val uri = Uri.parse(authorizeUrl)
        try {
            CustomTabsIntent.Builder().build().launchUrl(activity, uri)
        } catch (_: ActivityNotFoundException) {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
            } catch (_: ActivityNotFoundException) {
                launchedInProgress = false
                deliverCallback(null)
                return null
            }
        }
        return try {
            deferred.await()
        } finally {
            launchedInProgress = false
        }
    }

    /** If the user dismissed Custom Tabs without completing auth, resume cancels the wait. */
    fun onActivityResumed() {
        if (!launchedInProgress) return
        activity.window?.decorView?.postDelayed(
            {
                if (launchedInProgress) {
                    launchedInProgress = false
                    deliverCallback(null)
                }
            },
            350L,
        )
    }

    companion object {
        private val lock = Any()
        private var pending: CompletableDeferred<String?>? = null

        fun deliverCallback(uri: String?) {
            val current = synchronized(lock) {
                val p = pending
                pending = null
                p
            }
            current?.complete(uri)
        }
    }
}

internal class AndroidLinkOpener(private val activity: Activity) : LinkOpener {
    override fun openUrl(url: String): Boolean = try {
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        true
    } catch (_: ActivityNotFoundException) {
        false
    }
}

internal class AndroidLanDiscovery : LanDiscoveryPlatform {
    override fun probe(
        addresses: List<String>,
        port: Int,
        payload: ByteArray,
        timeoutMs: Long,
    ): Flow<ByteArray> = flow {
        val socket = DatagramSocket()
        try {
            socket.broadcast = true
            socket.soTimeout = 250
            val targets = (addresses + "255.255.255.255").distinct()
            for (host in targets) {
                runCatching {
                    val addr = InetAddress.getByName(host)
                    socket.send(DatagramPacket(payload, payload.size, addr, port))
                }
            }
            val deadline = System.currentTimeMillis() + timeoutMs
            val buf = ByteArray(2048)
            while (System.currentTimeMillis() < deadline) {
                val packet = DatagramPacket(buf, buf.size)
                try {
                    socket.receive(packet)
                    emit(packet.data.copyOf(packet.length))
                } catch (_: SocketTimeoutException) {
                    // Continue until deadline.
                }
            }
        } catch (_: IOException) {
            // Network unavailable or socket error.
        } catch (_: SecurityException) {
            // Missing local network permission.
        } finally {
            runCatching { socket.close() }
        }
    }.flowOn(Dispatchers.IO)
}

internal class AndroidSystemTools(private val activity: Activity) : SystemTools {
    private var picking: ((Uri?) -> Unit)? = null
    private var scanning: ((String?) -> Unit)? = null
    private val cameraWaiting = mutableListOf<(Boolean) -> Unit>()

    @Suppress("DEPRECATION")
    override suspend fun pickImage(maxBytes: Int): PickedImage? {
        val uri = suspendCancellableCoroutine<Uri?> { continuation ->
            picking?.invoke(null)
            picking = { chosen -> if (continuation.isActive) continuation.resume(chosen) }
            val intent = if (hasPhotoPicker()) {
                Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
            } else {
                Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, IMAGE_TYPES)
            }
            try {
                activity.startActivityForResult(intent, PICK_IMAGE_REQUEST)
            } catch (_: ActivityNotFoundException) {
                picking = null
                continuation.resume(null)
            }
        } ?: return null
        val resolver = activity.contentResolver
        val type = resolver.getType(uri)
        val limit = (maxBytes.toLong() + 1L).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        val bytes = withContext(Dispatchers.IO) {
            try {
                resolver.openInputStream(uri)?.use { it.readAtMost(limit) }
            } catch (_: IOException) {
                null
            } catch (_: SecurityException) {
                null
            }
        }
        return PickedImage(type, bytes)
    }

    override suspend fun readLog(maxLines: Int): List<String> = withContext(Dispatchers.IO) {
        try {
            val process = ProcessBuilder(
                "logcat",
                "-d",
                "-v",
                "threadtime",
                "--pid=${Process.myPid()}",
                "-t",
                "$maxLines",
            )
                .redirectErrorStream(true)
                .start()
            try {
                process.inputStream.bufferedReader().readLines().also {
                    process.waitFor(LOGCAT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
                }
            } finally {
                process.destroy()
            }
        } catch (e: IOException) {
            listOf("logcat unavailable: ${e.javaClass.simpleName}")
        }
    }

    override fun shareText(subject: String, text: String) {
        val send = Intent(Intent.ACTION_SEND)
            .setType("text/plain")
            .putExtra(Intent.EXTRA_SUBJECT, subject)
            .putExtra(Intent.EXTRA_TEXT, text)
        runCatching { activity.startActivity(Intent.createChooser(send, null)) }
    }

    override fun copyToClipboard(text: String) {
        val clipboard = activity.getSystemService(ClipboardManager::class.java) ?: return
        clipboard.setPrimaryClip(ClipData.newPlainText("Matinee", text))
    }

    override fun displayNames(codes: List<String>, kind: DisplayNameKind, language: String): Map<String, String> {
        val inLocale = Locale.forLanguageTag(language)
        val names = mutableMapOf<String, String>()
        for (code in codes) {
            val name = try {
                when (kind) {
                    DisplayNameKind.LANGUAGE -> Locale.forLanguageTag(code).getDisplayName(inLocale)
                    DisplayNameKind.REGION -> Locale.Builder().setRegion(code).build().getDisplayCountry(inLocale)
                }
            } catch (_: IllformedLocaleException) {
                null
            }
            if (name.isNullOrBlank() || name.equals(code, ignoreCase = true)) continue
            names[code] = name.replaceFirstChar { it.titlecase(inLocale) }
        }
        return names
    }

    override fun systemLanguageTag(): String = Locale.getDefault().toLanguageTag()

    override fun hasCamera(): Boolean =
        activity.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    override fun cameraAllowed(): Boolean =
        activity.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    override suspend fun requestCamera(): CameraAnswer {
        if (cameraAllowed()) return CameraAnswer.ALLOWED
        val explainedBefore = activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        val granted = suspendCancellableCoroutine { continuation ->
            cameraWaiting += { ok -> if (continuation.isActive) continuation.resume(ok) }
            if (cameraWaiting.size == 1) {
                activity.requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_REQUEST)
            }
        }
        return when {
            granted -> CameraAnswer.ALLOWED
            !explainedBefore && !activity.shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) ->
                CameraAnswer.BLOCKED
            else -> CameraAnswer.DENIED
        }
    }

    @Suppress("DEPRECATION")
    override suspend fun scanQrCode(): String? = suspendCancellableCoroutine { continuation ->
        scanning?.invoke(null)
        scanning = { raw -> if (continuation.isActive) continuation.resume(raw) }
        try {
            activity.startActivityForResult(Intent(activity, QrScannerActivity::class.java), SCAN_QR_REQUEST)
        } catch (_: ActivityNotFoundException) {
            scanning = null
            continuation.resume(null)
        }
    }

    override fun openAppSettings() {
        runCatching {
            activity.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.packageName, null)),
            )
        }
    }

    override fun hapticClick() {
        activity.window?.decorView?.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
    }

    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean = when (requestCode) {
        PICK_IMAGE_REQUEST -> {
            val cb = picking
            picking = null
            cb?.invoke(if (resultCode == Activity.RESULT_OK) data?.data else null)
            true
        }
        SCAN_QR_REQUEST -> {
            val cb = scanning
            scanning = null
            cb?.invoke(if (resultCode == Activity.RESULT_OK) data?.getStringExtra(QrScannerActivity.EXTRA_CODE) else null)
            true
        }
        else -> false
    }

    fun onRequestPermissionsResult(requestCode: Int): Boolean {
        if (requestCode != CAMERA_REQUEST) return false
        val granted = cameraAllowed()
        val callbacks = cameraWaiting.toList()
        cameraWaiting.clear()
        callbacks.forEach { it(granted) }
        return true
    }

    fun release() {
        picking?.invoke(null)
        picking = null
        scanning?.invoke(null)
        scanning = null
        onRequestPermissionsResult(CAMERA_REQUEST)
    }

    companion object {
        const val PICK_IMAGE_REQUEST = 7422
        const val CAMERA_REQUEST = 7423
        const val SCAN_QR_REQUEST = 7425
        private const val LOGCAT_TIMEOUT_SECONDS = 5L
        private val IMAGE_TYPES = arrayOf("image/jpeg", "image/png", "image/webp")

        private fun hasPhotoPicker(): Boolean = when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> true
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ->
                SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2
            else -> false
        }
    }
}

private fun InputStream.readAtMost(limit: Int): ByteArray {
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(64 * 1024)
    while (out.size() < limit) {
        val read = read(buffer, 0, minOf(buffer.size, limit - out.size()))
        if (read < 0) break
        out.write(buffer, 0, read)
    }
    return out.toByteArray()
}

/** Reads Android 12+ Material You system accent colors into WCAG-checked light/dark palettes. */
internal fun readAndroidDynamicPalette(context: Context): DynamicPalettePair? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null
    return runCatching {
        val lightSeed = Color(context.getColor(android.R.color.system_accent1_600))
        val darkSeed = Color(context.getColor(android.R.color.system_accent1_200))
        DynamicPalettePair(
            light = matineeLight.withAccent(lightSeed),
            dark = matineeDark.withAccent(darkSeed),
        )
    }.getOrNull()
}
