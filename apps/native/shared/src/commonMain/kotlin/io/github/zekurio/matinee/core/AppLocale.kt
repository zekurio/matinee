package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.l10n.AppLanguage
import io.github.zekurio.matinee.l10n.AppStrings
import io.github.zekurio.matinee.platform.KeyValueStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class AppLocaleStore(
    private val store: KeyValueStore,
    private val systemLanguageTag: () -> String,
) {
    private val _override = MutableStateFlow(AppLanguage.fromTag(store.getString(STORAGE_KEY)))
    val override: StateFlow<AppLanguage?> = _override.asStateFlow()

    val resolvedLanguage: AppLanguage
        get() = _override.value ?: AppLanguage.fromTag(systemLanguageTag()) ?: AppLanguage.EN

    val strings: AppStrings
        get() = AppStrings.forLanguage(resolvedLanguage)

    fun set(language: AppLanguage?) {
        if (language == null) {
            store.remove(STORAGE_KEY)
        } else {
            store.putString(STORAGE_KEY, language.tag)
        }
        _override.value = language
    }

    companion object {
        const val STORAGE_KEY: String = "matinee.locale"
    }
}
