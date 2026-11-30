package io.github.zekurio.matinee.downloads

import io.github.zekurio.matinee.api.AudioTrack
import io.github.zekurio.matinee.api.ORIGINAL_LANGUAGE
import io.github.zekurio.matinee.api.PlaybackPreferences
import io.github.zekurio.matinee.api.SubtitleMode
import io.github.zekurio.matinee.api.SubtitleTrack

private fun normalizeLang(code: String?): String? =
    code?.trim()?.lowercase()?.substringBefore('-')?.substringBefore('_')?.takeIf { it.isNotEmpty() }

private fun canonicalLang(code: String?): String? {
    val norm = normalizeLang(code) ?: return null
    val iso3 = ISO2_TO_ISO3[norm] ?: norm
    return ISO3_CANONICAL[iso3] ?: iso3
}

private fun langMatches(trackLang: String?, target: String?): Boolean {
    val a = canonicalLang(trackLang) ?: return false
    val b = canonicalLang(target) ?: return false
    return a == b
}

private val ISO2_TO_ISO3 = mapOf(
    "en" to "eng", "de" to "deu", "fr" to "fra", "es" to "spa", "it" to "ita",
    "ja" to "jpn", "ko" to "kor", "zh" to "zho", "pt" to "por", "ru" to "rus",
    "nl" to "nld", "pl" to "pol", "sv" to "swe", "no" to "nor", "da" to "dan",
    "fi" to "fin", "tr" to "tur", "ar" to "ara", "hi" to "hin", "cs" to "ces",
)

private val ISO3_CANONICAL = mapOf(
    "ger" to "deu",
    "fre" to "fra",
    "dut" to "nld",
    "chi" to "zho",
    "cze" to "ces",
)

/**
 * The single sanctioned client-side track decision (per AGENTS.md): picks audio and
 * subtitle tracks when playing a downloaded file offline without a server to ask.
 */
fun pickOfflineAudio(
    tracks: List<AudioTrack>,
    preferences: PlaybackPreferences,
    originalLanguage: String?,
): AudioTrack? {
    if (tracks.isEmpty()) return null
    val wanted = when (val pref = preferences.audioLanguage) {
        null -> null
        ORIGINAL_LANGUAGE -> originalLanguage
        else -> pref
    }
    if (wanted != null) {
        tracks.firstOrNull { langMatches(it.language, wanted) }?.let { return it }
    }
    return tracks.firstOrNull { it.primary } ?: tracks.first()
}

fun pickOfflineSubtitle(
    tracks: List<SubtitleTrack>,
    audio: AudioTrack?,
    preferences: PlaybackPreferences,
    deviceLanguage: String,
): SubtitleTrack? {
    if (tracks.isEmpty()) return null
    val targetLang = preferences.subtitleLanguage ?: deviceLanguage
    val audioLang = audio?.language
    val audioMatchesSub = audioLang != null && langMatches(audioLang, targetLang)

    return when (preferences.subtitleMode) {
        SubtitleMode.off -> null
        SubtitleMode.forced -> tracks.firstOrNull { it.forced && langMatches(it.language, targetLang) }
        SubtitleMode.always -> {
            tracks.firstOrNull { !it.forced && !it.sdh && langMatches(it.language, targetLang) }
                ?: tracks.firstOrNull { !it.forced && langMatches(it.language, targetLang) }
                ?: tracks.firstOrNull { langMatches(it.language, targetLang) }
                ?: tracks.firstOrNull { it.defaultValue }
                ?: tracks.first()
        }
        SubtitleMode.foreign -> {
            if (!audioMatchesSub) {
                tracks.firstOrNull { !it.forced && !it.sdh && langMatches(it.language, targetLang) }
                    ?: tracks.firstOrNull { !it.forced && langMatches(it.language, targetLang) }
                    ?: tracks.firstOrNull { langMatches(it.language, targetLang) }
            } else {
                tracks.firstOrNull { it.forced && langMatches(it.language, targetLang) }
            }
        }
        else -> {
            // default mode: forced when audio matches target, full track when audio is foreign, else default track.
            if (audioMatchesSub) {
                tracks.firstOrNull { it.forced && langMatches(it.language, targetLang) }
            } else {
                tracks.firstOrNull { it.defaultValue && langMatches(it.language, targetLang) }
                    ?: tracks.firstOrNull { !it.forced && !it.sdh && langMatches(it.language, targetLang) }
                    ?: tracks.firstOrNull { it.defaultValue }
            }
        }
    }
}
