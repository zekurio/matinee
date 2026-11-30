package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.platform.currentTimeMillis
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

enum class ToastKind { MESSAGE, SUCCESS, INFO, WARNING, ERROR, LOADING }

enum class ToastResult { ACTION, DISMISSED, TIMED_OUT }

data class ToastEntry(
    val id: Long,
    val message: String,
    val description: String? = null,
    val kind: ToastKind = ToastKind.MESSAGE,
    val actionLabel: String? = null,
    val durationMs: Long? = 4000L,
    val deadlineMs: Long? = null,
)

class ToastController(private val scope: CoroutineScope) {
    private data class Queued(
        val entry: ToastEntry,
        val deferred: CompletableDeferred<ToastResult>,
    )

    private var nextId = 1L
    private val queue = ArrayDeque<Queued>()
    private var current: Queued? = null
    private var timerJob: Job? = null

    private val _active = MutableStateFlow<ToastEntry?>(null)
    val active: StateFlow<ToastEntry?> = _active.asStateFlow()

    fun show(
        message: String,
        description: String? = null,
        kind: ToastKind = ToastKind.MESSAGE,
        actionLabel: String? = null,
        durationMs: Long? = 4000L,
        withinMs: Long? = null,
    ): CompletableDeferred<ToastResult> {
        val now = currentTimeMillis()
        val entry = ToastEntry(
            id = nextId++,
            message = message,
            description = description,
            kind = kind,
            actionLabel = actionLabel,
            durationMs = durationMs,
            deadlineMs = withinMs?.let { now + it },
        )
        val deferred = CompletableDeferred<ToastResult>()
        val queued = Queued(entry, deferred)
        if (current == null) {
            present(queued)
        } else {
            queue.addLast(queued)
        }
        return deferred
    }

    fun triggerAction(id: Long) {
        val activeNow = current ?: return
        if (activeNow.entry.id != id) return
        finishCurrent(ToastResult.ACTION)
    }

    fun dismiss(id: Long? = null) {
        val activeNow = current ?: return
        if (id != null && activeNow.entry.id != id) return
        finishCurrent(ToastResult.DISMISSED)
    }

    private fun present(queued: Queued) {
        val now = currentTimeMillis()
        val deadline = queued.entry.deadlineMs
        if (deadline != null && deadline <= now) {
            queued.deferred.complete(ToastResult.TIMED_OUT)
            advance()
            return
        }
        current = queued
        _active.value = queued.entry
        timerJob?.cancel()
        val waitMs = when {
            deadline != null && queued.entry.durationMs != null ->
                minOf(queued.entry.durationMs, (deadline - now).coerceAtLeast(1L))
            deadline != null -> (deadline - now).coerceAtLeast(1L)
            else -> queued.entry.durationMs
        }
        if (waitMs != null) {
            timerJob = scope.launch {
                delay(waitMs)
                if (current?.entry?.id == queued.entry.id) {
                    finishCurrent(ToastResult.TIMED_OUT)
                }
            }
        }
    }

    private fun finishCurrent(result: ToastResult) {
        timerJob?.cancel()
        timerJob = null
        val done = current
        current = null
        _active.value = null
        done?.deferred?.complete(result)
        advance()
    }

    private fun advance() {
        while (queue.isNotEmpty()) {
            val next = queue.removeFirst()
            val deadline = next.entry.deadlineMs
            if (deadline != null && deadline <= currentTimeMillis()) {
                next.deferred.complete(ToastResult.TIMED_OUT)
                continue
            }
            present(next)
            return
        }
    }
}
