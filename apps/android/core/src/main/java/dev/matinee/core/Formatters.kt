package dev.matinee.core

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle

/** Formats a video height + bitrate pair: "4K · 20 Mbps", "720p · 2.5 Mbps", "360p · 800 kbps". */
fun formatQualityLabel(height: Int, bitrate: Long): String {
    val size = if (height >= 2160) "4K" else "${height}p"
    val rate = formatBitrate(bitrate)
    return "$size · $rate"
}

/** Formats a bitrate in bps as "20 Mbps", "2.5 Mbps", or "800 kbps". */
fun formatBitrate(bitrate: Long): String =
    if (bitrate >= 1_000_000L) {
        val mbps = bitrate / 1_000_000.0
        (if (mbps % 1.0 == 0.0) "${mbps.toInt()}" else oneDecimal(mbps)) + " Mbps"
    } else {
        "${(bitrate / 1000L).coerceAtLeast(1)} kbps"
    }

/**
 * Authoritative episode runtime in minutes: prefers episode metadata runtime,
 * falls back to rounded file duration (at least 1 minute when non-zero).
 */
fun episodeRuntimeMinutes(item: MediaItem): Int? =
    item.episode?.runtimeMinutes?.takeIf { it > 0 }
        ?: item.durationSeconds?.takeIf { it > 0 }?.let(::runtimeMinutes)

/**
 * Formats an ISO `YYYY-MM-DD` date (air date, release date, birthday) in [AppLocale].
 */
fun formatIsoDate(isoDate: String?, style: FormatStyle = FormatStyle.MEDIUM): String? {
    if (isoDate.isNullOrBlank()) return null
    val parsed = runCatching { LocalDate.parse(isoDate.take(10)) }.getOrNull() ?: return null
    return parsed.format(DateTimeFormatter.ofLocalizedDate(style).withLocale(AppLocale))
}

/**
 * Formats an ISO-8601 instant in the device's local timezone and [AppLocale].
 */
fun formatInstantDate(isoInstant: String?, style: FormatStyle = FormatStyle.MEDIUM): String? {
    if (isoInstant.isNullOrBlank()) return null
    val instant = runCatching { Instant.parse(isoInstant) }.getOrNull() ?: return null
    return instant
        .atZone(ZoneId.systemDefault())
        .toLocalDate()
        .format(DateTimeFormatter.ofLocalizedDate(style).withLocale(AppLocale))
}
