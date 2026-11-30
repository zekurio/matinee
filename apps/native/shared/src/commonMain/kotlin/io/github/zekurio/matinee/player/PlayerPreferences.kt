package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.platform.KeyValueStore
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.SubtitleEdge
import io.github.zekurio.matinee.platform.VideoFit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.abs

enum class SubtitleColorChoice(val id: String, val argb: Long) {
    WHITE("white", 0xFFFFFFFFL),
    YELLOW("yellow", 0xFFFFE14DL),
    CYAN("cyan", 0xFF6CE5FFL),
    GREEN("green", 0xFF7CF29AL),
    ;

    companion object {
        fun fromId(id: String?): SubtitleColorChoice = entries.firstOrNull { it.id == id } ?: WHITE
    }
}

enum class SubtitleBackgroundChoice(val id: String, val argb: Long) {
    NONE("none", 0x00000000L),
    SHADED("shaded", 0x73000000L),
    BLACK("black", 0xFF000000L),
    ;

    companion object {
        fun fromId(id: String?): SubtitleBackgroundChoice = entries.firstOrNull { it.id == id } ?: SHADED
    }
}

val SUBTITLE_SCALES: List<Double> = listOf(0.75, 1.0, 1.25, 1.5, 2.0)
val PLAYBACK_SPEEDS: List<Double> = listOf(0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)

data class PlayerPreferences(
    val engine: PlayerEngineKind = PlayerEngineKind.MPV,
    val softwareDecoders: Boolean = false,
    val quality: String = "original",
    val autoplayNext: Boolean = true,
    val pipEnabled: Boolean = true,
    val matchFrameRate: Boolean = false,
    val fillScreen: Boolean = false,
    val swipeLevels: Boolean = true,
    val rememberBrightness: Boolean = false,
    val savedBrightness: Double? = null,
    val swipeSeek: Boolean = true,
    val holdSpeed: Boolean = true,
    val showSkipButtons: Boolean = true,
    val showPipButton: Boolean = true,
    val showLockButton: Boolean = true,
    val showAudioButton: Boolean = true,
    val showSubtitlesButton: Boolean = true,
    val useSystemCaptions: Boolean = false,
    val subtitleScale: Double = 1.0,
    val subtitleColor: SubtitleColorChoice = SubtitleColorChoice.WHITE,
    val subtitleBackground: SubtitleBackgroundChoice = SubtitleBackgroundChoice.SHADED,
    val subtitleEdge: SubtitleEdge = SubtitleEdge.SHADOW,
    val preferredVideoCodec: String? = null,
    val preferredAudioCodec: String? = null,
    val passthroughCodecs: Set<String> = emptySet(),
    val showSpecials: Boolean = true,
) {
    val defaultFit: VideoFit get() = if (fillScreen) VideoFit.COVER else VideoFit.CONTAIN
}

class PlayerPreferencesStore(private val prefs: KeyValueStore) {
    private val _state = MutableStateFlow(load())
    val state: StateFlow<PlayerPreferences> = _state.asStateFlow()

    fun update(transform: (PlayerPreferences) -> PlayerPreferences) {
        val next = transform(_state.value)
        _state.value = next
        save(next)
    }

    private fun load(): PlayerPreferences = PlayerPreferences(
        engine = PlayerEngineKind.fromId(prefs.getString("player.engine")),
        softwareDecoders = prefs.getBoolean("player.sw_decoders", false),
        quality = prefs.getString("player.quality") ?: "original",
        autoplayNext = prefs.getBoolean("player.autoplay_next", true),
        pipEnabled = prefs.getBoolean("player.pip", true),
        matchFrameRate = prefs.getBoolean("player.match_fps", false),
        fillScreen = prefs.getBoolean("player.fill_screen", false),
        swipeLevels = prefs.getBoolean("player.swipe_levels", true),
        rememberBrightness = prefs.getBoolean("player.remember_brightness", false),
        savedBrightness = prefs.getString("player.saved_brightness")?.toDoubleOrNull(),
        swipeSeek = prefs.getBoolean("player.swipe_seek", true),
        holdSpeed = prefs.getBoolean("player.hold_speed", true),
        showSkipButtons = prefs.getBoolean("player.btn_skip", true),
        showPipButton = prefs.getBoolean("player.btn_pip", true),
        showLockButton = prefs.getBoolean("player.btn_lock", true),
        showAudioButton = prefs.getBoolean("player.btn_audio", true),
        showSubtitlesButton = prefs.getBoolean("player.btn_subtitles", true),
        useSystemCaptions = prefs.getBoolean("player.sys_captions", false),
        subtitleScale = prefs.getString("player.sub_scale")?.toDoubleOrNull() ?: 1.0,
        subtitleColor = SubtitleColorChoice.fromId(prefs.getString("player.sub_color")),
        subtitleBackground = SubtitleBackgroundChoice.fromId(prefs.getString("player.sub_bg")),
        subtitleEdge = SubtitleEdge.fromId(prefs.getString("player.sub_edge")),
        preferredVideoCodec = prefs.getString("player.video_codec"),
        preferredAudioCodec = prefs.getString("player.audio_codec"),
        passthroughCodecs = prefs.getString("player.passthrough")
            ?.split(',')?.filter { it.isNotBlank() }?.toSet().orEmpty(),
        showSpecials = prefs.getBoolean("player.show_specials", true),
    )

    private fun save(p: PlayerPreferences) {
        prefs.putString("player.engine", p.engine.id)
        prefs.putBoolean("player.sw_decoders", p.softwareDecoders)
        prefs.putString("player.quality", p.quality)
        prefs.putBoolean("player.autoplay_next", p.autoplayNext)
        prefs.putBoolean("player.pip", p.pipEnabled)
        prefs.putBoolean("player.match_fps", p.matchFrameRate)
        prefs.putBoolean("player.fill_screen", p.fillScreen)
        prefs.putBoolean("player.swipe_levels", p.swipeLevels)
        prefs.putBoolean("player.remember_brightness", p.rememberBrightness)
        prefs.putString("player.saved_brightness", p.savedBrightness?.toString())
        prefs.putBoolean("player.swipe_seek", p.swipeSeek)
        prefs.putBoolean("player.hold_speed", p.holdSpeed)
        prefs.putBoolean("player.btn_skip", p.showSkipButtons)
        prefs.putBoolean("player.btn_pip", p.showPipButton)
        prefs.putBoolean("player.btn_lock", p.showLockButton)
        prefs.putBoolean("player.btn_audio", p.showAudioButton)
        prefs.putBoolean("player.btn_subtitles", p.showSubtitlesButton)
        prefs.putBoolean("player.sys_captions", p.useSystemCaptions)
        prefs.putString("player.sub_scale", p.subtitleScale.toString())
        prefs.putString("player.sub_color", p.subtitleColor.id)
        prefs.putString("player.sub_bg", p.subtitleBackground.id)
        prefs.putString("player.sub_edge", p.subtitleEdge.id)
        prefs.putString("player.video_codec", p.preferredVideoCodec)
        prefs.putString("player.audio_codec", p.preferredAudioCodec)
        prefs.putString("player.passthrough", p.passthroughCodecs.joinToString(","))
        prefs.putBoolean("player.show_specials", p.showSpecials)
    }
}

/**
 * Picks the display refresh rate that plays [videoFrameRate] most evenly:
 * prefers exact integer multiples (<= 0.01 Hz * multiple) over near (<= 0.05 Hz * multiple),
 * lowest integer multiple first, then smallest error.
 */
fun matchingRefreshRate(videoFrameRate: Double?, supportedRates: List<Double>): Double? {
    if (videoFrameRate == null || videoFrameRate <= 1.0 || supportedRates.isEmpty()) return null
    data class Candidate(val rate: Double, val multiple: Int, val error: Double, val exact: Boolean)
    val candidates = mutableListOf<Candidate>()
    for (rate in supportedRates) {
        if (rate < videoFrameRate - 0.1) continue
        val mult = (rate / videoFrameRate).let { kotlin.math.round(it).toInt() }.coerceAtLeast(1)
        val err = abs(rate - videoFrameRate * mult)
        val exactTol = 0.01 * mult
        val nearTol = 0.05 * mult
        if (err <= nearTol) {
            candidates.add(Candidate(rate, mult, err, err <= exactTol))
        }
    }
    return candidates
        .sortedWith(
            compareByDescending<Candidate> { it.exact }
                .thenBy { it.multiple }
                .thenBy { it.error },
        )
        .firstOrNull()
        ?.rate
}
