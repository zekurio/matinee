package io.github.zekurio.matinee.query

import io.github.zekurio.matinee.api.AskScope
import io.github.zekurio.matinee.api.CatalogRef
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.RequestId
import io.github.zekurio.matinee.api.RequestItem
import io.github.zekurio.matinee.core.ToastController
import io.github.zekurio.matinee.core.ToastKind
import io.github.zekurio.matinee.core.ToastResult
import io.github.zekurio.matinee.l10n.AppStrings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Coordinates request mutations with Matinee's Undo rule:
 * - Touch devices hold Cancel / Approve / Decline / Give up for a 6-second Undo toast.
 * - TVs commit immediately (`undo = false`) because TV toasts cannot take focus.
 */
class RequestsHub(
    private val toasts: ToastController,
    private val stringsProvider: () -> AppStrings,
    private val scope: CoroutineScope,
) {
    private val _heldIds = MutableStateFlow<Set<String>>(emptySet())
    val heldIds: StateFlow<Set<String>> = _heldIds.asStateFlow()

    private val _version = MutableStateFlow(0L)
    val version: StateFlow<Long> = _version.asStateFlow()

    fun bumpVersion() {
        _version.value = _version.value + 1L
    }

    suspend fun ask(
        api: MatineeApi,
        ref: CatalogRef,
        scopeChoice: AskScope? = null,
        libraryId: String? = null,
        undo: Boolean = true,
        existingId: String? = null,
    ): RequestItem {
        val created = if (existingId != null && scopeChoice != null) {
            api.requests.addSeasons(id = existingId, scope = scopeChoice)
        } else {
            api.requests.ask(ref = ref, libraryId = libraryId, scope = scopeChoice)
        }
        bumpVersion()
        val strings = stringsProvider()
        val askedMessage = strings.webAskToastAsked(created.title.name)
        if (undo && existingId == null) {
            scope.launch {
                val res = toasts.show(
                    message = askedMessage,
                    kind = ToastKind.SUCCESS,
                    actionLabel = strings.webAskToastUndo,
                    durationMs = UNDO_WINDOW_MS,
                    withinMs = UNDO_WINDOW_MS,
                ).await()
                if (res == ToastResult.ACTION) {
                    runCatching { api.requests.cancel(RequestId(id = created.id)) }
                    bumpVersion()
                }
            }
        } else {
            toasts.show(message = askedMessage, kind = ToastKind.SUCCESS)
        }
        return created
    }

    fun holdAndRun(
        ids: Collection<String>,
        message: String,
        undo: Boolean,
        commit: suspend () -> Unit,
    ) {
        val strings = stringsProvider()
        if (!undo) {
            scope.launch {
                runCatching { commit() }
                    .onSuccess {
                        bumpVersion()
                        toasts.show(message = message, kind = ToastKind.SUCCESS)
                    }
                    .onFailure { err ->
                        toasts.show(message = err.message ?: strings.webCommonErrorUnknown, kind = ToastKind.ERROR)
                    }
            }
            return
        }
        _heldIds.value = _heldIds.value + ids
        scope.launch {
            val result = toasts.show(
                message = message,
                kind = ToastKind.INFO,
                actionLabel = strings.webRequestsToastUndo,
                durationMs = UNDO_WINDOW_MS,
                withinMs = UNDO_WINDOW_MS,
            ).await()
            if (result == ToastResult.ACTION) {
                _heldIds.value = _heldIds.value - ids.toSet()
                return@launch
            }
            runCatching { commit() }
                .onSuccess {
                    bumpVersion()
                    delay(1_000L)
                    _heldIds.value = _heldIds.value - ids.toSet()
                }
                .onFailure { err ->
                    _heldIds.value = _heldIds.value - ids.toSet()
                    toasts.show(message = err.message ?: strings.webCommonErrorUnknown, kind = ToastKind.ERROR)
                }
        }
    }

    companion object {
        const val UNDO_WINDOW_MS: Long = 6_000L
    }
}
