package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.User
import io.github.zekurio.matinee.api.apiJson
import io.github.zekurio.matinee.api.readNullableString
import io.github.zekurio.matinee.api.readString
import io.github.zekurio.matinee.platform.KeyValueStore
import io.github.zekurio.matinee.platform.SecretStore
import io.github.zekurio.matinee.platform.SecretStoreException
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

class SessionStore(
    private val prefs: KeyValueStore,
    private val secrets: SecretStore,
) {
    private val serversList = mutableListOf<SavedServer>()
    private val tokens = LinkedHashMap<String, String>()
    private val unreadableSet = LinkedHashSet<String>()

    var activeOrigin: String? = null
        private set
    var lastOrigin: String? = null
        private set
    var offlineMode: Boolean = false
        private set

    val servers: List<SavedServer> get() = serversList.toList()

    init {
        load()
    }

    private fun load() {
        val rawServers = prefs.getString(KEY_SERVERS)
        val parsed = mutableListOf<SavedServer>()
        if (!rawServers.isNullOrBlank()) {
            val arr = runCatching { apiJson.parseToJsonElement(rawServers) }.getOrNull() as? JsonArray
            if (arr != null) {
                for (el in arr) {
                    val obj = el as? JsonObject ?: continue
                    val rawOrigin = runCatching { readString(obj["origin"]) }.getOrNull() ?: continue
                    val normalized = parseOrigin(rawOrigin)?.let(::originKey) ?: continue
                    val userStr = runCatching { readNullableString(obj["user"]) }.getOrNull()
                    val user = userStr?.let {
                        runCatching { User.fromJson(apiJson.parseToJsonElement(it)) }.getOrNull()
                    }
                    val name = runCatching { readNullableString(obj["name"]) }.getOrNull()
                    parsed.add(SavedServer(origin = normalized, user = user, name = name))
                }
            }
        }

        // Read every server's token without wiping secrets on keystore decryption failure.
        for (server in parsed) {
            try {
                val tok = secrets.read(tokenKey(server.origin))
                if (!tok.isNullOrEmpty()) tokens[server.origin] = tok
            } catch (_: SecretStoreException) {
                unreadableSet.add(server.origin)
            }
        }

        // Deduplicate by originKey, preferring entries with a token.
        val deduped = LinkedHashMap<String, SavedServer>()
        for (server in parsed) {
            val existing = deduped[server.origin]
            if (existing == null) {
                deduped[server.origin] = server
            } else if (existing.user == null && server.user != null) {
                deduped[server.origin] = server
            }
        }
        serversList.clear()
        serversList.addAll(deduped.values)

        val savedActive = prefs.getString(KEY_ACTIVE)?.let(::parseOrigin)?.let(::originKey)
        activeOrigin = savedActive?.takeIf { key -> serversList.any { it.origin == key } }
            ?: serversList.firstOrNull()?.origin
        lastOrigin = prefs.getString(KEY_LAST)?.let(::parseOrigin)?.let(::originKey)
        offlineMode = prefs.getBoolean(KEY_OFFLINE, false)
    }

    fun tokenOf(origin: String): String? = tokens[originKey(origin)]

    fun isUnreadable(origin: String): Boolean = unreadableSet.contains(originKey(origin))

    fun serverOf(origin: String): SavedServer? {
        val key = originKey(origin)
        return serversList.firstOrNull { it.origin == key }
    }

    fun retryReadSecret(origin: String): String? {
        val key = originKey(origin)
        val tok = secrets.read(tokenKey(key))
        unreadableSet.remove(key)
        if (!tok.isNullOrEmpty()) {
            tokens[key] = tok
        } else {
            tokens.remove(key)
        }
        return tok
    }

    /** Clears only the in-memory unreadable flag; stored secret remains until overwritten. */
    fun giveUpOnUnreadable(origin: String) {
        unreadableSet.remove(originKey(origin))
    }

    fun upsertServer(origin: String, name: String? = null, user: User? = null, preserveUser: Boolean = true) {
        val key = originKey(origin)
        val idx = serversList.indexOfFirst { it.origin == key }
        val existing = if (idx >= 0) serversList[idx] else null
        val updated = SavedServer(
            origin = key,
            user = user ?: if (preserveUser) existing?.user else null,
            name = name ?: existing?.name,
        )
        if (idx >= 0) serversList[idx] = updated else serversList.add(updated)
        persistServers()
    }

    fun setActive(origin: String?) {
        val key = origin?.let(::originKey)
        activeOrigin = key
        if (key != null) {
            lastOrigin = key
            prefs.putString(KEY_ACTIVE, key)
            prefs.putString(KEY_LAST, key)
        } else {
            prefs.remove(KEY_ACTIVE)
        }
    }

    fun setToken(origin: String, token: String?) {
        val key = originKey(origin)
        unreadableSet.remove(key)
        if (token.isNullOrEmpty()) {
            tokens.remove(key)
            runCatching { secrets.write(tokenKey(key), null) }
        } else {
            tokens[key] = token
            secrets.write(tokenKey(key), token)
        }
    }

    fun clearUser(origin: String) {
        val key = originKey(origin)
        val idx = serversList.indexOfFirst { it.origin == key }
        if (idx >= 0) {
            serversList[idx] = serversList[idx].copy(user = null)
            persistServers()
        }
    }

    fun removeServer(origin: String) {
        val key = originKey(origin)
        serversList.removeAll { it.origin == key }
        tokens.remove(key)
        unreadableSet.remove(key)
        runCatching { secrets.write(tokenKey(key), null) }
        persistServers()
        if (activeOrigin == key) {
            setActive(serversList.firstOrNull()?.origin)
        }
    }

    fun setOfflineMode(on: Boolean) {
        offlineMode = on
        prefs.putBoolean(KEY_OFFLINE, on)
    }

    private fun persistServers() {
        val encoded = JsonArray(
            serversList.map { server ->
                buildJsonObject {
                    put("origin", JsonPrimitive(server.origin))
                    server.user?.let {
                        put("user", JsonPrimitive(apiJson.encodeToString(JsonObject.serializer(), it.toJson())))
                    }
                    server.name?.let { put("name", JsonPrimitive(it)) }
                }
            },
        )
        prefs.putString(KEY_SERVERS, apiJson.encodeToString(JsonArray.serializer(), encoded))
    }

    companion object {
        private const val KEY_SERVERS = "servers"
        private const val KEY_ACTIVE = "active_server"
        private const val KEY_LAST = "last_server"
        private const val KEY_OFFLINE = "offline_mode"

        fun tokenKey(origin: String): String = "token:${originKey(origin)}"
    }
}
