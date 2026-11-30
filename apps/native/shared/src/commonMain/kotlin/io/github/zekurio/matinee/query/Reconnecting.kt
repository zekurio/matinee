package io.github.zekurio.matinee.query

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlin.math.min

/** 1s, 2s, 4s, 8s, 16s, 30s, 30s, ... */
fun reconnectDelayMs(attempt: Int): Long {
    val shift = attempt.coerceIn(0, 5)
    return min(1000L * (1L shl shift), 30_000L)
}

sealed class LiveResult<out T> {
    data class Data<T>(val value: T) : LiveResult<T>()
    data class Error(val cause: Throwable) : LiveResult<Nothing>()
}

/**
 * Keeps a snapshot-first SSE stream alive across disconnects and server stream caps.
 * Reconnects immediately when the server closes cleanly after delivering at least one event,
 * otherwise backs off via [reconnectDelayMs].
 */
fun <T> reconnectingFlow(
    delayFn: suspend (Long) -> Unit = { delay(it) },
    open: () -> Flow<T>,
): Flow<LiveResult<T>> = flow {
    var failures = 0
    while (true) {
        var heard = false
        try {
            open().collect { item ->
                failures = 0
                heard = true
                emit(LiveResult.Data(item))
            }
            if (!heard) {
                delayFn(reconnectDelayMs(failures++))
            }
        } catch (cause: kotlinx.coroutines.CancellationException) {
            throw cause
        } catch (cause: Throwable) {
            emit(LiveResult.Error(cause))
            delayFn(reconnectDelayMs(failures++))
        }
    }
}
