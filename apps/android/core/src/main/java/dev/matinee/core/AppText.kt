package dev.matinee.core

import android.content.Context
import android.content.res.Resources
import androidx.annotation.PluralsRes
import androidx.annotation.StringRes
import kotlinx.serialization.json.Json
import java.text.DecimalFormatSymbols
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The app's words for code outside composition: notifications, labels
 * built in objects, error fallbacks. It reads the application's resources,
 * which follow the app's language (Android 13's per-app setting, else the
 * device's). Each app calls [init] before anything reads it.
 */
object AppText {
    private lateinit var context: Context

    fun init(context: Context) {
        this.context = context.applicationContext
    }

    val resources: Resources get() = context.resources

    fun get(@StringRes id: Int, vararg args: Any): String = context.getString(id, *args)

    fun plural(@PluralsRes id: Int, count: Int, vararg args: Any): String =
        resources.getQuantityString(id, count, *args)
}

/**
 * The language the app's words are in, for dates, numbers, and language
 * names. That's the device's (or the per-app setting's) locale, region and
 * all, when the app has its words; else the language the strings fell back
 * to, so a French phone gets English dates next to English words.
 */
val AppLocale: Locale
    get() {
        val words = AppText.get(R.string.locale_tag)
        val default = Locale.getDefault()
        return if (default.language == words) default else Locale.forLanguageTag(words)
    }

/**
 * The server writes its messages in English. The web app keeps their
 * translations (its `server` and `validation` areas), and
 * `pnpm strings:android` copies them into `res/raw-<lang>/server_messages.json`,
 * an object from each English message to its translation. A `{name}` in the English matches
 * any value there and carries it into the translation, as on the web.
 * Text the catalog doesn't know shows as it came.
 */
object ServerText {
    private class Entry(val names: List<String>, val pattern: Regex, val translation: String)

    private val placeholder = Regex("""\{(\w+)\}""")
    private var loadedFor: String? = null
    private var exact: Map<String, String> = emptyMap()
    private var patterns: List<Entry> = emptyList()

    @Synchronized
    private fun load() {
        val tag = AppText.get(R.string.locale_tag)
        if (loadedFor == tag) return
        val text = AppText.resources.openRawResource(R.raw.server_messages).bufferedReader().use { it.readText() }
        val pairs = Json.decodeFromString<Map<String, String>>(text)
        val exact = HashMap<String, String>()
        val patterns = ArrayList<Entry>()
        for ((english, translation) in pairs) {
            val names = placeholder.findAll(english).map { it.groupValues[1] }.toList()
            if (names.isEmpty()) {
                exact[english] = translation
            } else {
                val parts = english.split(placeholder).joinToString("(.+?)") { Regex.escape(it) }
                patterns += Entry(names, Regex("^$parts$"), translation)
            }
        }
        this.exact = exact
        this.patterns = patterns
        loadedFor = tag
    }

    /** [english] from the server in the app's language, when the catalog knows it. */
    fun translate(english: String): String {
        load()
        exact[english]?.let { return it }
        for (entry in patterns) {
            val match = entry.pattern.find(english) ?: continue
            val values = entry.names.zip(match.groupValues.drop(1)).toMap()
            return placeholder.replace(entry.translation) { values[it.groupValues[1]] ?: it.value }
        }
        return english
    }
}

// ---- Words and numbers every app writes the same way ----

/** One way to write a length everywhere: "45m", "2h", "2h 35m" ("45 Min.", "2 Std. 35 Min." in German). */
fun formatMinutes(minutes: Int): String {
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> AppText.get(R.string.common_minutes, rest)
        rest == 0 -> AppText.get(R.string.common_hours, hours)
        else -> AppText.get(R.string.common_hours_minutes, hours, rest)
    }
}

/** A file's length in whole minutes, rounded, and never 0 for one that has any: 90 s is 2. */
fun runtimeMinutes(seconds: Double): Int = (seconds / 60).roundToInt().coerceAtLeast(1)

fun timeLeft(minutes: Int): String = AppText.get(R.string.common_time_left, formatMinutes(minutes))

/** An episode's short code: "S3 E10" ("S3 F10" in German). */
fun seasonEpisode(season: Int, episode: Int): String = AppText.get(R.string.common_episode_code, season, episode)

/** "S3 E3" for an episode, from the numbers the server sends. */
fun episodeCode(item: MediaItem): String? {
    val s = item.seasonNumber ?: return null
    val e = item.episodeNumber ?: return null
    return seasonEpisode(s, e)
}

/**
 * A season's name: the provider's own, like "Part 2", or the app's words
 * for "Season 3" when the provider only numbered it (it names them in
 * English, as the other clients assume).
 */
fun seasonName(name: String?, number: Int): String =
    name?.takeUnless { it.isBlank() || Regex("""Season\s+$number""", RegexOption.IGNORE_CASE).matches(it.trim()) }
        ?: AppText.get(R.string.common_season, number)

/** A decimal with one place in the app's language: "7.5", "7,5". */
fun oneDecimal(value: Double): String = String.format(AppLocale, "%.1f", value)

fun formatBytes(bytes: Long): String = when {
    bytes >= 1L shl 30 -> String.format(AppLocale, "%.1f GB", bytes / (1L shl 30).toDouble())
    bytes >= 1L shl 20 -> String.format(AppLocale, "%.0f MB", bytes / (1L shl 20).toDouble())
    else -> String.format(AppLocale, "%.0f KB", bytes / 1024.0)
}

/** A player's clock: "4:05", "1:02:09". */
fun formatTime(totalSeconds: Int): String {
    val safe = totalSeconds.coerceAtLeast(0)
    val h = safe / 3600
    val m = (safe % 3600) / 60
    val s = (safe % 60).toString().padStart(2, '0')
    return if (h > 0) "$h:${m.toString().padStart(2, '0')}:$s" else "$m:$s"
}

/** How far a seek goes: "+0:10", "-1:30". */
fun deltaText(seconds: Int): String = (if (seconds < 0) "-" else "+") + formatTime(abs(seconds))

/** "1×", "1.25×", "0.5×": the speed with no trailing zeros. */
fun speedLabel(speed: Float): String {
    val hundredths = (speed * 100).roundToInt()
    val whole = hundredths / 100
    val fraction = hundredths % 100
    val point = DecimalFormatSymbols.getInstance(AppLocale).decimalSeparator
    val decimal = when {
        fraction == 0 -> ""
        fraction % 10 == 0 -> "$point${fraction / 10}"
        else -> "$point${fraction.toString().padStart(2, '0')}"
    }
    return "$whole$decimal×"
}

/** A language tag in the app's language: "ja" reads "Japanese", or "Japanisch" in German. */
fun languageName(tag: String): String =
    Locale.forLanguageTag(tag).getDisplayName(AppLocale).replaceFirstChar { it.titlecase(AppLocale) }

/** ISO 639-2/T codes ("deu") to the two-letter ones Locale names, built once. */
private val iso3Languages: Map<String, String> by lazy {
    Locale.getISOLanguages().associateBy { runCatching { Locale.forLanguageTag(it).isO3Language }.getOrDefault("") }
}

/** The bibliographic 639-2 codes some files carry, mapped to the terminology ones. */
private val bibliographicLanguages = mapOf(
    "ger" to "deu", "fre" to "fra", "chi" to "zho", "dut" to "nld", "cze" to "ces", "gre" to "ell",
    "per" to "fas", "rum" to "ron", "slo" to "slk", "ice" to "isl", "arm" to "hye", "baq" to "eus",
    "bur" to "mya", "geo" to "kat", "mac" to "mkd", "mao" to "mri", "may" to "msa", "tib" to "bod",
    "wel" to "cym", "alb" to "sqi",
)

/** A file's "eng" or "ger" as a word in the app's language; the code itself when nothing knows it. */
fun isoLanguageName(code: String?): String? {
    val raw = code?.trim()?.lowercase()?.takeIf { it.isNotEmpty() && it != "und" && it != "zxx" } ?: return null
    val two = if (raw.length == 2) raw else iso3Languages[bibliographicLanguages[raw] ?: raw]
    val name = two?.let { Locale.forLanguageTag(it).getDisplayLanguage(AppLocale) }
    return name?.takeIf { it.isNotBlank() && !it.equals(two, ignoreCase = true) } ?: raw
}

/**
 * The picture's HDR formats, best first: Dolby Vision and what plays without it
 * ("HDR10"), or the one format, or none for SDR.
 */
// TODO(contract): the server should send this list, as it does `dynamicRange`,
// so the web app names the fallback too.
fun dynamicRanges(video: VideoStream): List<String> {
    val main = video.dynamicRange ?: return emptyList()
    if (video.hdr != "dolby-vision") return listOf(main)
    val base = when (video.dolbyVision?.blCompatibilityId) {
        1, 6 -> if (video.hdr10Plus) "HDR10+" else "HDR10"
        4 -> "HLG"
        else -> null
    }
    return listOfNotNull(main, base)
}
