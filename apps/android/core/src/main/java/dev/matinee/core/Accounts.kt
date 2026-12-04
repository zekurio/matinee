package dev.matinee.core

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * One server this device is signed in to: where it is, who you are there, and
 * the token the app sends. [id] is this device's own name for the pair, so the
 * same server can be added twice under two accounts.
 */
@Serializable
data class ServerAccount(
    val id: String,
    val url: String,
    val token: String,
    val serverName: String? = null,
    val userName: String? = null,
    val displayName: String? = null,
) {
    /** The server's address without the scheme, as people read it. */
    val host: String get() = url.removePrefix("https://").removePrefix("http://").trimEnd('/')
}

/**
 * The servers this device is signed in to, and which one the app shows. Kept in
 * the app's private preferences. Switching changes [active], and the app
 * rebuilds itself around the new one.
 */
object Accounts {
    private const val KEY_LIST = "accounts"
    private const val KEY_ACTIVE = "accounts.active"
    private lateinit var context: Context
    private val prefs by lazy { context.getSharedPreferences("matinee", Context.MODE_PRIVATE) }

    val all = mutableStateListOf<ServerAccount>()

    var activeId by mutableStateOf<String?>(null)
        private set

    val active: ServerAccount? get() = all.firstOrNull { it.id == activeId }

    /**
     * Loads the saved accounts. [defaultUrl] and [defaultToken] are the app's
     * build settings (local.properties): with both, a fresh install starts
     * signed in to that server.
     */
    fun init(app: Context, defaultUrl: String = "", defaultToken: String = "") {
        context = app.applicationContext
        // A token that can't be opened (the key went with a restore to another phone) is a sign-in to redo.
        val saved = prefs.getString(KEY_LIST, null)?.let {
            runCatching { Server.json.decodeFromString(ListSerializer(ServerAccount.serializer()), it) }.getOrNull()
        }.orEmpty().mapNotNull { stored -> Sealer.open(stored.token)?.let { stored.copy(token = it) } }
        all.clear()
        all.addAll(saved)
        if (all.isEmpty() && defaultToken.isNotEmpty() && defaultUrl.isNotEmpty()) {
            all.add(ServerAccount(id = newId(), url = defaultUrl.trimEnd('/'), token = defaultToken))
            save()
        }
        activeId = prefs.getString(KEY_ACTIVE, null)?.takeIf { id -> all.any { it.id == id } } ?: all.firstOrNull()?.id
    }

    fun newId(): String = UUID.randomUUID().toString()

    /**
     * Adds [account], or replaces the one for the same server and user, and switches to it.
     * True when that changed the account showing; signing in again to the one showing only
     * swaps its token, so nothing on screen needs to load again.
     */
    fun add(account: ServerAccount): Boolean {
        val same = all.indexOfFirst { it.url == account.url && it.userName != null && it.userName == account.userName }
        val kept = if (same >= 0) account.copy(id = all[same].id).also { all[same] = it } else account.also { all.add(it) }
        if (kept.id == activeId) {
            save()
            return false
        }
        switchTo(kept.id)
        return true
    }

    /** Fills in what the server says about this account, once it's been asked. */
    fun update(id: String, change: (ServerAccount) -> ServerAccount) {
        val index = all.indexOfFirst { it.id == id }
        if (index < 0) return
        val next = change(all[index])
        if (next != all[index]) {
            all[index] = next
            save()
        }
    }

    fun switchTo(id: String) {
        if (all.none { it.id == id }) return
        // What was kept for the last server is wrong for this one.
        Cache.drop("")
        Account.forget()
        activeId = id
        save()
    }

    /** Forgets [id] on this device, and moves to another account if it was the one shown. */
    fun remove(id: String) {
        all.removeAll { it.id == id }
        if (activeId == id) {
            Cache.drop("")
            Account.forget()
            activeId = all.firstOrNull()?.id
        }
        save()
    }

    private fun save() {
        prefs.edit()
            .putString(KEY_LIST, Server.json.encodeToString(ListSerializer(ServerAccount.serializer()), all.map { it.copy(token = Sealer.seal(it.token)) }))
            .putString(KEY_ACTIVE, activeId)
            .apply()
    }
}

/**
 * Seals tokens with a key that never leaves the Android Keystore (AES-GCM), so
 * the preferences file alone doesn't sign anyone in.
 */
object Sealer {
    private const val ALIAS = "matinee.tokens"
    private const val TAG_BITS = 128

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build(),
        )
        return generator.generateKey()
    }

    fun seal(plain: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val sealed = cipher.iv + cipher.doFinal(plain.toByteArray())
        return Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    fun open(sealed: String): String? = runCatching {
        val bytes = Base64.decode(sealed, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(TAG_BITS, bytes, 0, 12))
        String(cipher.doFinal(bytes, 12, bytes.size - 12))
    }.getOrNull()
}
