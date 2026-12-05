package dev.matinee.core

import kotlinx.coroutines.delay

/** Result of polling an RFC 8628 device-code authorization flow to completion. */
sealed interface DeviceCodeOutcome {
    class Approved(val session: AppSessionResult) : DeviceCodeOutcome
    data object Expired : DeviceCodeOutcome
    class Failed(val message: String) : DeviceCodeOutcome
}

/**
 * Polls [AuthClient.pollDeviceCode] following RFC 8628 timing (`interval`, `SlowDown` +1s backoff)
 * until approved, expired, or failed. Shared by phone and TV sign-in screens.
 */
suspend fun pollDeviceCodeUntilDone(
    base: String,
    code: DeviceCode,
    fallbackError: String,
): DeviceCodeOutcome {
    var intervalSec = code.interval.coerceAtLeast(1)
    while (true) {
        delay(intervalSec * 1_000L)
        val poll = attempt { AuthClient.pollDeviceCode(base, code.deviceCode) }
        val answer = poll.getOrElse { cause ->
            return DeviceCodeOutcome.Failed(cause.message ?: fallbackError)
        }
        when (answer) {
            DevicePoll.Waiting -> Unit
            DevicePoll.SlowDown -> intervalSec += 1
            DevicePoll.Expired -> return DeviceCodeOutcome.Expired
            is DevicePoll.Approved -> return DeviceCodeOutcome.Approved(answer.result)
        }
    }
}
