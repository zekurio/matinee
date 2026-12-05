package dev.matinee.core

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * A viewing profile as this device keeps it for the picker, so "Who's watching?" draws
 * at once on a cold launch. [avatarUrl] is absolute: the picker shows several servers.
 */
@Serializable
data class CachedProfile(
    val id: String,
    val name: String,
    val avatarUrl: String? = null,
    val isPrimary: Boolean = false,
    val hasPin: Boolean = false,
)

/**
 * One server this device is signed in to: where it is, who you are there, and
 * the token the app sends. [id] is this device's own name for the pair, so the
 * same server can be added twice under two accounts. Every field after the
 * first six came with viewing profiles and has a default, so what an older
 * version saved still reads.
 */
@Serializable
data class ServerAccount(
    val id: String,
    val url: String,
    val token: String,
    val serverName: String? = null,
    val userName: String? = null,
    val displayName: String? = null,
    /** The account's own picture, absolute, for the picker before its profiles are known. */
    val avatarUrl: String? = null,
    /** The profile this device last picked for the account; null leaves it to the server. */
    val activeProfileId: String? = null,
    /** The profile the session is pinned to, which it can't switch away from. */
    val pinnedProfileId: String? = null,
    /** [SessionScope.FULL] or [SessionScope.DEVICE]. */
    val sessionScope: String = SessionScope.FULL,
    /** The account's profiles as last seen, for the picker. */
    val profiles: List<CachedProfile> = emptyList(),
) {
    /** The server's address without the scheme, as people read it. */
    val host: String get() = url.removePrefix("https://").removePrefix("http://").trimEnd('/')

    /** The profile requests act as: the pinned one, else the one picked here. */
    val profileId: String? get() = pinnedProfileId ?: activeProfileId

    /** What the account is called when no profile says otherwise. */
    val shownName: String get() = displayName ?: userName ?: host

    /** [path] from this server as an absolute URL; a full URL stays as it is. */
    fun absolute(path: String?): String? = path?.let { if (it.startsWith("http")) it else url.trimEnd('/') + it }
}

/**
 * One tile on "Who's watching?": a profile of a saved account, or the account itself
 * while its profiles aren't known yet ([profile] null).
 */
data class ProfileTile(val account: ServerAccount, val profile: CachedProfile?) {
    val key: String get() = account.id + "/" + (profile?.id ?: "")

    /** The profile to switch to; null for an account whose profiles aren't known yet. */
    val profileId: String? get() = profile?.id ?: account.pinnedProfileId

    val name: String get() = profile?.name ?: account.shownName

    val avatarUrl: String? get() = if (profile != null) profile.avatarUrl else account.avatarUrl

    val hasPin: Boolean get() = profile?.hasPin == true

    /** Whether it's the account and profile the app shows now. */
    val isActive: Boolean
        get() = account.id == Accounts.activeId &&
            (profile == null || profile.id == account.profileId || account.profileId == null && profile.isPrimary)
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
    private val saveScope = CoroutineScope(SupervisorJob() + Dispatchers.IO.limitedParallelism(1))

    val all = mutableStateListOf<ServerAccount>()

    var activeId by mutableStateOf<String?>(null)
        private set

    val active: ServerAccount? get() = all.firstOrNull { it.id == activeId }

    /** The viewing profile the app acts as on the active server; null leaves it to the server. */
    val activeProfileId: String? get() = active?.profileId

    /**
     * What the app shows: the account and the profile. An app keys its content on it, so a
     * switch of either rebuilds everything under it.
     */
    val activeKey: Pair<String, String?>? get() = active?.let { it.id to it.profileId }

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
        val before = all.getOrNull(same)
        val kept = if (before != null) {
            account.copy(
                id = before.id,
                avatarUrl = account.avatarUrl ?: before.avatarUrl,
                profiles = account.profiles.ifEmpty { before.profiles },
            ).also { all[same] = it }
        } else {
            account.also { all.add(it) }
        }
        if (kept.id == activeId) {
            if (before != null && before.profileId != kept.profileId) dropShown()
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

    /** Keeps what `auth.session` said about account [id]: whose it is and how its session acts. */
    fun remember(id: String, me: Me) = update(id) { account ->
        val shown = me.activeProfile
        // A profile picked here that the server no longer acts as (removed, or now out of
        // reach) is forgotten, so requests stop naming it.
        val stale = account.activeProfileId != null && shown != null && shown.id != account.activeProfileId
        if (stale) Cache.drop("")
        account.copy(
            userName = me.username,
            displayName = me.displayName,
            avatarUrl = if (shown == null || shown.isPrimary) account.absolute(me.avatarUrl) else account.avatarUrl,
            sessionScope = me.sessionScope ?: account.sessionScope,
            pinnedProfileId = if (me.sessionScope != null) me.pinnedProfileId else account.pinnedProfileId,
            activeProfileId = if (stale) null else account.activeProfileId,
        )
    }

    /** Keeps account [id]'s profiles, so the picker shows their names, pictures, and locks on the next launch. */
    fun updateProfiles(id: String, list: ProfileList) = update(id) { account ->
        val known = list.profiles.map { it.id }.toSet()
        val gone = account.activeProfileId != null && list.profiles.isNotEmpty() && account.activeProfileId !in known
        if (gone && id == activeId) dropShown()
        val primary = list.profiles.firstOrNull { it.isPrimary }
        account.copy(
            profiles = list.profiles.map {
                CachedProfile(id = it.id, name = it.name, avatarUrl = account.absolute(it.avatarUrl), isPrimary = it.isPrimary, hasPin = it.hasPin)
            },
            pinnedProfileId = list.pinnedProfileId,
            activeProfileId = if (gone) null else account.activeProfileId,
            avatarUrl = if (primary != null) account.absolute(primary.avatarUrl) else account.avatarUrl,
        )
    }

    /**
     * Every tile "Who's watching?" shows, account by account: each profile of an account,
     * only its own for a pinned session, or the account alone while its profiles aren't known.
     */
    fun tiles(): List<ProfileTile> = all.flatMap { account ->
        val pinned = account.pinnedProfileId
        val profiles = if (pinned != null) account.profiles.filter { it.id == pinned } else account.profiles
        if (profiles.isEmpty()) listOf(ProfileTile(account, null)) else profiles.map { ProfileTile(account, it) }
    }

    /** Shows account [id], as profile [profileId] when given, else the one it last showed. */
    fun switchTo(id: String, profileId: String? = null) {
        val index = all.indexOfFirst { it.id == id }
        if (index < 0) return
        // What was kept for the last server or profile is wrong for this one.
        dropShown()
        if (profileId != null && all[index].pinnedProfileId == null) all[index] = all[index].copy(activeProfileId = profileId)
        activeId = id
        save()
    }

    /** Forgets [id] on this device, and moves to another account if it was the one shown. */
    fun remove(id: String) {
        all.removeAll { it.id == id }
        if (activeId == id) {
            dropShown()
            activeId = all.firstOrNull()?.id
        }
        save()
    }

    /** What the app keeps for the account and profile showing, which another one mustn't see. */
    private fun dropShown() {
        Cache.drop("")
        Account.forget()
    }

    private fun save() {
        // Snapshot Compose state on the caller's thread, then perform Keystore AES-GCM
        // encryption and SharedPreferences commit serially on IO so UI frames never block.
        val snapshot = all.toList()
        val currentActiveId = activeId
        saveScope.launch {
            val encoded = Server.json.encodeToString(
                ListSerializer(ServerAccount.serializer()),
                snapshot.map { it.copy(token = Sealer.seal(it.token)) },
            )
            prefs.edit()
                .putString(KEY_LIST, encoded)
                .putString(KEY_ACTIVE, currentActiveId)
                .apply()
        }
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
