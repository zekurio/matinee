package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.AppDevice
import io.github.zekurio.matinee.api.AppSession
import io.github.zekurio.matinee.api.DeviceCode
import io.github.zekurio.matinee.api.DeviceSignInApproved
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.platform.DeviceFacts
import io.ktor.http.Url
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

object UserCode {
    const val ALPHABET: String = "BCDFGHJKLMNPQRSTVWXZ"
    private val validRegex = Regex("""^[$ALPHABET]{4}[\s-]?[$ALPHABET]{4}$""", RegexOption.IGNORE_CASE)

    fun normalize(raw: String): String? {
        val trimmed = raw.trim()
        if (!validRegex.matches(trimmed)) return null
        val letters = trimmed.uppercase().filter { it in ALPHABET }
        if (letters.length != 8) return null
        return "${letters.substring(0, 4)}-${letters.substring(4, 8)}"
    }
}

data class ScannedDeviceCode(
    val code: String,
    val server: String? = null,
)

fun scannedCode(text: String): ScannedDeviceCode? {
    val trimmed = text.trim()
    UserCode.normalize(trimmed)?.let { return ScannedDeviceCode(code = it, server = null) }
    val url = runCatching { Url(trimmed) }.getOrNull() ?: return null
    val scheme = url.protocol.name.lowercase()
    if (scheme != "http" && scheme != "https") return null
    val lastSegment = url.segments.lastOrNull { it.isNotEmpty() } ?: return null
    if (!lastSegment.equals("link", ignoreCase = true)) return null
    val rawCode = url.parameters["code"] ?: return null
    val normalized = UserCode.normalize(rawCode) ?: return null
    return ScannedDeviceCode(code = normalized, server = displayOf(url))
}

sealed class DeviceCodeEvent {
    data class Shown(val code: DeviceCode) : DeviceCodeEvent()
    data object Asking : DeviceCodeEvent()
    data object Polled : DeviceCodeEvent()
    data class Approved(val session: AppSession) : DeviceCodeEvent()
    data object Expired : DeviceCodeEvent()
    data class Failed(val error: Throwable, val fatal: Boolean) : DeviceCodeEvent()
}

fun deviceCodeSignIn(
    api: MatineeApi,
    device: DeviceFacts,
    renewExpired: Boolean,
    wait: suspend (Long) -> Unit = { delay(it) },
): Flow<DeviceCodeEvent> = flow {
    while (true) {
        val started = try {
            api.auth.device.start(
                AppDevice(
                    platform = device.platform.wire,
                    name = device.name,
                ),
            )
        } catch (cause: Throwable) {
            emit(DeviceCodeEvent.Failed(cause, fatal = true))
            return@flow
        }
        emit(DeviceCodeEvent.Shown(started))

        val intervalMs = (started.interval.coerceAtLeast(1) * 1000L)
        var expired = false
        while (!expired) {
            wait(intervalMs)
            emit(DeviceCodeEvent.Asking)
            val answer = try {
                api.auth.device.poll(started.deviceCode)
            } catch (apiError: ApiException) {
                if (apiError.status == 404) {
                    expired = true
                    null
                } else {
                    emit(DeviceCodeEvent.Failed(apiError, fatal = false))
                    null
                }
            } catch (cause: Throwable) {
                emit(DeviceCodeEvent.Failed(cause, fatal = false))
                null
            }
            if (expired) break
            if (answer == null) continue
            emit(DeviceCodeEvent.Polled)
            if (answer is DeviceSignInApproved) {
                emit(DeviceCodeEvent.Approved(AppSession(token = answer.token, user = answer.user)))
                return@flow
            }
        }

        if (!renewExpired) {
            emit(DeviceCodeEvent.Expired)
            return@flow
        }
        emit(DeviceCodeEvent.Polled)
    }
}
