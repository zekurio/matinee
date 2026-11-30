package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.DisplayAudioStream
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.l10n.AppLanguage
import io.github.zekurio.matinee.l10n.AppStrings
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

data class ItemNames(
    val showName: String,
    val year: String?,
    val title: String,
    val untitled: Boolean,
)

fun itemNames(item: MediaItem, strings: AppStrings): ItemNames {
    val label = item.label
    val number = label.episodeNumber
    val name = label.title ?: number?.let { strings.mediaEpisode(it) }
    return ItemNames(
        showName = label.showName.ifEmpty { item.fileTitle },
        year = label.year,
        title = if (name.isNullOrEmpty()) item.fileTitle else name,
        untitled = label.untitled,
    )
}

fun episodeCode(item: MediaItem, strings: AppStrings): String? {
    val season = item.seasonNumber ?: return null
    val number = item.episodeNumber ?: return null
    return if (season == 0) strings.mediaSpecial(number) else strings.mediaEpisodeCode(season, number)
}

fun seasonName(number: Int?, strings: AppStrings): String = when (number) {
    null -> strings.mediaOtherFiles
    0 -> strings.mediaSpecials
    else -> strings.mediaSeason(number)
}

fun progressRatio(item: MediaItem): Double? {
    val progress = item.progress ?: return null
    val duration = item.durationSeconds ?: return null
    if (progress.completed) return 1.0
    if (duration <= 0.0) return null
    return (progress.positionSeconds / duration).coerceIn(0.0, 1.0)
}

fun timeLeft(item: MediaItem, strings: AppStrings): String? {
    val progress = item.progress ?: return null
    val duration = item.durationSeconds ?: return null
    if (progress.completed) return null
    val minutes = max(1, ((duration - progress.positionSeconds) / 60.0).roundToInt())
    return strings.mediaTimeLeft(minutes)
}

fun isWatched(item: MediaItem): Boolean = item.progress?.completed == true

fun formatRuntime(minutes: Int?, strings: AppStrings): String? {
    if (minutes == null || minutes <= 0) return null
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> strings.formatMinutes(rest)
        rest == 0 -> strings.formatHours(hours)
        else -> strings.formatHoursMinutes(hours, rest)
    }
}

fun runtimeMinutes(item: MediaItem): Int? {
    item.episode?.runtimeMinutes?.let { return it }
    val seconds = item.durationSeconds ?: return null
    return (seconds / 60.0).roundToInt()
}

private val monthsEn = arrayOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
private val monthsDe = arrayOf("Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez.")

data class IsoDate(val year: Int, val month: Int, val day: Int) : Comparable<IsoDate> {
    override fun compareTo(other: IsoDate): Int =
        compareValuesBy(this, other, IsoDate::year, IsoDate::month, IsoDate::day)

    fun toIsoString(): String =
        "${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}"

    companion object {
        private val regex = Regex("""^(\d{4})-(\d{2})-(\d{2})""")

        fun parse(value: String?): IsoDate? {
            if (value == null) return null
            val m = regex.find(value.trim()) ?: return null
            val y = m.groupValues[1].toIntOrNull() ?: return null
            val mo = m.groupValues[2].toIntOrNull() ?: return null
            val d = m.groupValues[3].toIntOrNull() ?: return null
            if (mo !in 1..12 || d !in 1..31) return null
            return IsoDate(y, mo, d)
        }
    }
}

fun formatIsoDate(date: IsoDate, strings: AppStrings): String = when (strings.language) {
    AppLanguage.DE -> "${date.day}. ${monthsDe[date.month - 1]} ${date.year}"
    AppLanguage.EN -> "${monthsEn[date.month - 1]} ${date.day}, ${date.year}"
}

fun formatDay(day: String?, strings: AppStrings): String? =
    IsoDate.parse(day)?.let { formatIsoDate(it, strings) }

fun formatDayRange(days: Iterable<String?>, strings: AppStrings): String? {
    val parsed = days.mapNotNull { IsoDate.parse(it) }.sorted()
    if (parsed.isEmpty()) return null
    val first = parsed.first()
    val last = parsed.last()
    return if (first == last) {
        formatIsoDate(first, strings)
    } else {
        "${formatIsoDate(first, strings)} – ${formatIsoDate(last, strings)}"
    }
}

fun formatOneDecimal(value: Double, strings: AppStrings): String {
    val tenths = (value * 10.0).roundToLong()
    val sign = if (tenths < 0) "-" else ""
    val abs = if (tenths < 0) -tenths else tenths
    val whole = abs / 10
    val frac = abs % 10
    val sep = if (strings.language == AppLanguage.DE) "," else "."
    return "$sign$whole$sep$frac"
}

fun formatRating(rating: Double, strings: AppStrings): String = formatOneDecimal(rating, strings)

fun videoSummary(item: MediaItem): String? {
    val video = item.probe?.video ?: return null
    return listOfNotNull(video.resolution, video.format, video.dynamicRange).joinToString(" · ")
}

fun mainAudio(item: MediaItem): DisplayAudioStream? {
    val audio = item.probe?.audio.orEmpty()
    return audio.firstOrNull { it.defaultValue } ?: audio.firstOrNull()
}

fun mediaFlags(item: MediaItem): List<String> {
    val video = item.probe?.video
    return listOfNotNull(video?.resolution, video?.dynamicRange, mainAudio(item)?.layout)
}

fun trackName(
    language: String?,
    title: String?,
    label: String,
    strings: AppStrings,
    resolveLanguage: (String) -> String,
): String {
    if (language.isNullOrEmpty()) return label
    val named = resolveLanguage(language)
    if (named == language) return label
    if (title.isNullOrEmpty()) return named
    if (title.lowercase().contains(named.lowercase())) return title
    return strings.playerTrackWithTitle(named, title)
}

fun formatBytes(bytes: Long, strings: AppStrings): String {
    val units = arrayOf("B", "kB", "MB", "GB", "TB")
    var value = bytes.toDouble().coerceAtLeast(0.0)
    var unit = 0
    while (value >= 1000.0 && unit < units.lastIndex) {
        value /= 1000.0
        unit++
    }
    val number = if (value >= 10.0 || unit == 0) {
        value.roundToLong().toString()
    } else {
        formatOneDecimal(value, strings)
    }
    return "$number ${units[unit]}"
}

fun formatPlaybackClock(seconds: Double): String {
    val total = max(0L, seconds.roundToLong())
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) {
        "$h:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}"
    } else {
        "$m:${s.toString().padStart(2, '0')}"
    }
}

fun episodeNumberLabel(item: MediaItem, strings: AppStrings): String? {
    val number = item.episodeNumber ?: return null
    return if (item.seasonNumber == 0) strings.mediaSpecial(number) else strings.mediaEpisode(number)
}

fun isResuming(item: MediaItem?): Boolean {
    val progress = item?.progress ?: return false
    return !progress.completed && progress.positionSeconds > 0.0
}

/** Parse an RFC 3339 / ISO 8601 UTC timestamp (`YYYY-MM-DDTHH:MM:SS[.sss]Z`) into epoch milliseconds. */
fun parseIsoInstantMillis(raw: String?): Long? {
    if (raw.isNullOrBlank()) return null
    val m = Regex(
        """^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})$""",
    ).matchEntire(raw.trim()) ?: return null
    val year = m.groupValues[1].toIntOrNull() ?: return null
    val month = m.groupValues[2].toIntOrNull() ?: return null
    val day = m.groupValues[3].toIntOrNull() ?: return null
    val hour = m.groupValues[4].toIntOrNull() ?: return null
    val minute = m.groupValues[5].toIntOrNull() ?: return null
    val second = m.groupValues[6].toIntOrNull() ?: return null
    if (month !in 1..12 || day !in 1..31 || hour !in 0..23 || minute !in 0..59 || second !in 0..59) return null
    val fracRaw = m.groupValues[7]
    val millis = if (fracRaw.isEmpty()) 0L else fracRaw.padEnd(3, '0').take(3).toLongOrNull() ?: 0L
    val tz = m.groupValues[8]
    val offsetMinutes = if (tz == "Z") {
        0L
    } else {
        val sign = if (tz.startsWith('-')) -1L else 1L
        val digits = tz.substring(1).replace(":", "")
        val oh = digits.take(2).toLongOrNull() ?: return null
        val om = digits.drop(2).take(2).toLongOrNull() ?: return null
        sign * (oh * 60L + om)
    }
    val days = daysSinceEpoch(year, month, day)
    return ((days * 86400L + hour * 3600L + minute * 60L + second - offsetMinutes * 60L) * 1000L) + millis
}

private fun daysSinceEpoch(year: Int, month: Int, day: Int): Long {
    // Howard Hinnant's civil_from_days inverse algorithm (proleptic Gregorian).
    val y = year.toLong() - if (month <= 2) 1L else 0L
    val era = if (y >= 0) y / 400 else (y - 399) / 400
    val yoe = y - era * 400
    val m = month.toLong()
    val doy = (153L * (m + if (m > 2) -3L else 9L) + 2L) / 5L + day.toLong() - 1L
    val doe = yoe * 365L + yoe / 4L - yoe / 100L + doy
    return era * 146097L + doe - 719468L
}
