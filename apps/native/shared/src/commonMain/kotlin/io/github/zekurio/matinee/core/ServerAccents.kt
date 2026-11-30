package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.ThemeAccents
import io.github.zekurio.matinee.platform.KeyValueStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class ServerAccentColors(
    val light: String? = null,
    val dark: String? = null,
) {
    val isEmpty: Boolean get() = light.isNullOrBlank() && dark.isNullOrBlank()
}

class ServerAccentsStore(private val prefs: KeyValueStore) {
    private val _accents = MutableStateFlow<ServerAccentColors?>(null)
    val accents: StateFlow<ServerAccentColors?> = _accents.asStateFlow()

    private val _preview = MutableStateFlow<ServerAccentColors?>(null)
    val preview: StateFlow<ServerAccentColors?> = _preview.asStateFlow()

    private var currentOrigin: String? = null

    fun setPreview(colors: ServerAccentColors?) {
        _preview.value = colors
    }

    fun loadForOrigin(origin: String?) {
        val key = origin?.let(::originKey)
        if (key == currentOrigin) return
        currentOrigin = key
        if (key == null) {
            _accents.value = null
            return
        }
        val raw = prefs.getString("$PREFIX$key")
        _accents.value = decode(raw)
    }

    fun saveForOrigin(origin: String, themeAccents: ThemeAccents?) {
        val key = originKey(origin)
        val colors = ServerAccentColors(
            light = themeAccents?.light?.takeIf { it.isNotBlank() },
            dark = themeAccents?.dark?.takeIf { it.isNotBlank() },
        )
        if (colors.isEmpty) {
            prefs.remove("$PREFIX$key")
        } else {
            prefs.putString("$PREFIX$key", "${colors.light.orEmpty()}|${colors.dark.orEmpty()}")
        }
        if (currentOrigin == key || currentOrigin == null) {
            currentOrigin = key
            _accents.value = colors.takeUnless { it.isEmpty }
        }
    }

    fun clearOrigin(origin: String) {
        val key = originKey(origin)
        prefs.remove("$PREFIX$key")
        if (currentOrigin == key) {
            _accents.value = null
        }
    }

    private fun decode(raw: String?): ServerAccentColors? {
        if (raw.isNullOrBlank()) return null
        val parts = raw.split('|')
        val light = parts.getOrNull(0)?.takeIf { it.isNotBlank() }
        val dark = parts.getOrNull(1)?.takeIf { it.isNotBlank() }
        return ServerAccentColors(light, dark).takeUnless { it.isEmpty }
    }

    companion object {
        private const val PREFIX = "matinee.accents."
    }
}
