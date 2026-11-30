package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.SessionChangedException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Holds `playback.presence` SSE open while playback is active so the server
 * releases the account's stream slot immediately when the player closes or rests.
 * Retries after 1s -> 2s -> 4s -> 5s, reconnects immediately after a clean close
 * once opened, and stops permanently on 4xx or [SessionChangedException].
 */
class PresenceHold(
    private val api: MatineeApi,
    private val sessionId: String,
    private val scope: CoroutineScope,
    private val onLost: () -> Unit = {},
) {
    private var holding = false
    private val _refused = MutableStateFlow(false)
    val refusedState: StateFlow<Boolean> = _refused.asStateFlow()
    private var closed = false
    private var attempt = 0
    private var job: Job? = null

    val isRefused: Boolean get() = _refused.value

    var hold: Boolean
        get() = holding
        set(value) {
            if (closed || value == holding) return
            holding = value
            if (value) {
                if (!_refused.value) startLoop()
            } else {
                stopLoop()
            }
        }

    fun close() {
        closed = true
        holding = false
        stopLoop()
    }

    private fun stopLoop() {
        attempt++
        job?.cancel()
        job = null
    }

    private fun startLoop() {
        stopLoop()
        val mine = attempt
        job = scope.launch {
            var retryMs = 0L
            while (holding && !_refused.value && !closed && attempt == mine) {
                if (retryMs > 0L) delay(retryMs)
                if (!holding || _refused.value || closed || attempt != mine) break
                var opened = false
                try {
                    api.playback.presence(sessionId).collect {
                        opened = true
                        retryMs = 0L
                    }
                    if (!opened) {
                        retryMs = nextRetry(retryMs)
                    }
                } catch (c: CancellationException) {
                    throw c
                } catch (apiError: ApiException) {
                    if (apiError.status in 400..499) {
                        _refused.value = true
                        return@launch
                    }
                    onLost()
                    retryMs = nextRetry(retryMs)
                } catch (_: SessionChangedException) {
                    _refused.value = true
                    return@launch
                } catch (_: Throwable) {
                    onLost()
                    retryMs = nextRetry(retryMs)
                }
            }
        }
    }

    companion object {
        fun nextRetry(currentMs: Long): Long = when {
            currentMs <= 0L -> 1_000L
            currentMs < 2_000L -> 2_000L
            currentMs < 4_000L -> 4_000L
            else -> 5_000L
        }
    }
}
