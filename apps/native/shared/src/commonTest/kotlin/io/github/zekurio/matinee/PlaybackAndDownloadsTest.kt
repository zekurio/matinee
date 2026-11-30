package io.github.zekurio.matinee

import io.github.zekurio.matinee.api.ApiTransport
import io.github.zekurio.matinee.api.AudioTrack
import io.github.zekurio.matinee.api.AudioTrackDetail
import io.github.zekurio.matinee.api.DownloadOffline
import io.github.zekurio.matinee.api.Images
import io.github.zekurio.matinee.api.ItemLabel
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.ORIGINAL_LANGUAGE
import io.github.zekurio.matinee.api.Paths
import io.github.zekurio.matinee.api.PlaybackOfflineInputPlay
import io.github.zekurio.matinee.api.PlaybackPreferences
import io.github.zekurio.matinee.api.SubtitleMode
import io.github.zekurio.matinee.api.SubtitleTrack
import io.github.zekurio.matinee.api.TitleSummary
import io.github.zekurio.matinee.api.Trickplay
import io.github.zekurio.matinee.core.KnownLogValues
import io.github.zekurio.matinee.core.formatAppLog
import io.github.zekurio.matinee.core.scrubLogMessage
import io.github.zekurio.matinee.downloads.DownloadMeta
import io.github.zekurio.matinee.downloads.PendingProgressStore
import io.github.zekurio.matinee.downloads.PendingReport
import io.github.zekurio.matinee.downloads.pickOfflineAudio
import io.github.zekurio.matinee.downloads.pickOfflineSubtitle
import io.github.zekurio.matinee.downloads.resolveDownloadNeighbours
import io.github.zekurio.matinee.l10n.AppLanguage
import io.github.zekurio.matinee.l10n.AppStrings
import io.github.zekurio.matinee.l10n.ServerMessageMatcher
import io.github.zekurio.matinee.l10n.serverMessages
import io.github.zekurio.matinee.platform.CodecCapabilities
import io.github.zekurio.matinee.platform.FrameSize
import io.github.zekurio.matinee.platform.InMemoryKeyValueStore
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.VideoDecoderCapability
import io.github.zekurio.matinee.player.PlayerPreferences
import io.github.zekurio.matinee.player.PresenceHold
import io.github.zekurio.matinee.player.WebVtt
import io.github.zekurio.matinee.player.buildPlaybackDevice
import io.github.zekurio.matinee.player.matchingRefreshRate
import io.github.zekurio.matinee.player.trickplayCell
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.Url
import io.ktor.http.headersOf
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class PlaybackAndDownloadsTest {
    private fun mediaItem(id: String, showId: String = "show1", season: Int? = 1, episode: Int? = 1) = MediaItem(
        id = id,
        libraryId = "lib1",
        fileTitle = "ep-$id",
        label = ItemLabel(
            show = "Show",
            showName = "Show",
            year = "2024",
            showKey = "show",
            title = "Episode $episode",
            untitled = false,
            episodeNumber = episode,
            code = "S01E0$episode",
            shortCode = "1x0$episode",
            group = "",
            groupLabel = emptyList(),
        ),
        title = TitleSummary(
            id = showId,
            libraryId = "lib1",
            kind = "show",
            name = "Show",
            year = 2024,
            overview = null,
            images = Images(poster = null, backdrop = null, logo = null),
            genres = emptyList(),
            rating = null,
            contentRating = null,
            runtimeMinutes = 45,
            originalLanguage = "ja",
            favorite = false,
            watched = false,
        ),
        seasonNumber = season,
        episodeNumber = episode,
        episode = null,
        relativePath = "Show/S01E0$episode.mkv",
        container = "mkv",
        mimeType = "video/x-matroska",
        sizeBytes = 1000L,
        modifiedAt = "2025-01-01T00:00:00Z",
        durationSeconds = 2700.0,
        probe = null,
        progress = null,
        favorite = false,
    )

    @Test
    fun webVttParsesTimingStylingEntitiesAndOverlaps() {
        val raw = "\uFEFFWEBVTT\r\n\r\nNOTE ignore me\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000\r\n<b>Hello</b> &amp; <i>world</i>\r\n\r\n00:00:02.500 --> 00:00:05.000\r\nSecond cue\r\n"
        val vtt = WebVtt.parse(raw)
        assertEquals(2, vtt.cues.size)
        assertTrue(vtt.at(0.5).isEmpty())
        assertEquals(1, vtt.at(1.5).size)
        assertEquals(2, vtt.at(3.0).size)
        val firstLine = vtt.at(1.5).first().lines.first()
        assertEquals("Hello", firstLine[0].text)
        assertTrue(firstLine[0].bold)
        assertEquals(" & ", firstLine[1].text)
        assertEquals("world", firstLine[2].text)
        assertTrue(firstLine[2].italic)
    }

    @Test
    fun trickplayCellComputesTileRowAndColumnWithClamping() {
        val tp = Trickplay(key = "k", width = 320, height = 180, columns = 5, rows = 4, count = 42, intervalSeconds = 10.0)
        // Frame 21 -> tile 1 (20 per tile), local 1 -> row 0, col 1.
        val cell = assertNotNull(trickplayCell(tp, 215.0))
        assertEquals(1, cell.tile)
        assertEquals(0, cell.row)
        assertEquals(1, cell.column)

        val clamped = assertNotNull(trickplayCell(tp, 9999.0))
        assertEquals(2, clamped.tile) // index 41 -> tile 2, local 1
        assertEquals(1, clamped.column)

        assertNull(trickplayCell(tp.copy(count = 0), 10.0))
    }

    @Test
    fun matchingRefreshRatePrefersExactMatchAndLowestMultiple() {
        val rates = listOf(23.976, 24.0, 47.952, 50.0, 59.94, 60.0)
        assertEquals(23.976, matchingRefreshRate(23.976, rates))
        assertEquals(47.952, matchingRefreshRate(23.976, listOf(47.952, 59.94, 60.0)))
        assertEquals(50.0, matchingRefreshRate(25.0, rates))
        assertNull(matchingRefreshRate(null, rates))
    }

    @Test
    fun buildPlaybackDeviceRespectsEngineAndDolbyVisionCapabilities() {
        val caps = CodecCapabilities(
            video = listOf(VideoDecoderCapability("hevc", FrameSize(3840, 2160), FrameSize(3840, 2160), tenBit = true)),
            audio = listOf("aac", "ac3"),
            dolbyVision = false,
        )
        val mpv = buildPlaybackDevice(PlayerEngineKind.MPV, caps, PlayerPreferences(), "en")
        assertEquals(listOf("*"), mpv.containers)
        assertEquals(emptyList(), mpv.video.single().dolbyVisionProfiles)
        assertTrue("ass" in mpv.subtitles)

        val media3 = buildPlaybackDevice(PlayerEngineKind.MEDIA3, caps, PlayerPreferences(), "de")
        assertFalse("*" in media3.containers)
        assertEquals(listOf("webvtt"), media3.subtitles)
        assertTrue("pcm_*" in media3.audio)
    }

    @Test
    fun presenceHoldBackoffScheduleAndPermanentStopOn4xx() = runTest(UnconfinedTestDispatcher()) {
        assertEquals(1_000L, PresenceHold.nextRetry(0L))
        assertEquals(2_000L, PresenceHold.nextRetry(1_000L))
        assertEquals(4_000L, PresenceHold.nextRetry(2_000L))
        assertEquals(5_000L, PresenceHold.nextRetry(4_000L))
        assertEquals(5_000L, PresenceHold.nextRetry(5_000L))

        var calls = 0
        val engine = MockEngine {
            calls++
            respond(
                content = """{"code":"UNAUTHORIZED","message":"Expired"}""",
                status = HttpStatusCode.Unauthorized,
                headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
            )
        }
        val api = MatineeApi(ApiTransport(Paths(Url("https://media.example.com/")), HttpClient(engine)))
        val hold = PresenceHold(api, sessionId = "s1", scope = backgroundScope)
        hold.hold = true
        hold.refusedState.first { it }
        assertTrue(hold.isRefused)
        assertEquals(1, calls)
        // Re-toggling hold after 4xx refusal must stay stopped.
        hold.hold = false
        hold.hold = true
        advanceTimeBy(10_000L)
        advanceUntilIdle()
        assertEquals(1, calls)
        hold.close()
    }

    @Test
    fun offlineTrackSelectionMatchesIsoAliasesAndSubtitleModes() {
        val jpAudio = AudioTrack(0, "Japanese", "jpn", null, "aac", "AAC", 2, "2.0", AudioTrackDetail("AAC", "2.0", 2), primary = true)
        val deAudio = AudioTrack(1, "German", "ger", null, "eac3", "EAC3", 6, "5.1", AudioTrackDetail("EAC3", "5.1", 6), primary = false)
        val tracks = listOf(jpAudio, deAudio)

        val pickedOrig = pickOfflineAudio(
            tracks,
            PlaybackPreferences(
                audioLanguage = ORIGINAL_LANGUAGE,
                subtitleMode = SubtitleMode.default,
                subtitleLanguage = null,
                rememberSubtitles = true,
                rememberAudio = true,
                skipBackSeconds = 10,
                skipForwardSeconds = 30,
            ),
            originalLanguage = "ja",
        )
        assertEquals(jpAudio, pickedOrig)

        val pickedGerman = pickOfflineAudio(
            tracks,
            PlaybackPreferences(
                audioLanguage = "de",
                subtitleMode = SubtitleMode.default,
                subtitleLanguage = null,
                rememberSubtitles = true,
                rememberAudio = true,
                skipBackSeconds = 10,
                skipForwardSeconds = 30,
            ),
            originalLanguage = "ja",
        )
        assertEquals(deAudio, pickedGerman)

        val forcedDe = SubtitleTrack("s1", "German Forced", "deu", null, forced = true, sdh = false, defaultValue = false, source = "embedded", format = "srt", delivery = null)
        val fullDe = SubtitleTrack("s2", "German", "de", null, forced = false, sdh = false, defaultValue = true, source = "embedded", format = "srt", delivery = null)
        val sdhDe = SubtitleTrack("s3", "German SDH", "de", null, forced = false, sdh = true, defaultValue = false, source = "embedded", format = "srt", delivery = null)
        val subs = listOf(forcedDe, sdhDe, fullDe)

        // Foreign audio (jp) + foreign subtitle mode -> picks full non-SDH German track.
        assertEquals(
            fullDe,
            pickOfflineSubtitle(subs, jpAudio, PlaybackPreferences(null, SubtitleMode.foreign, "de", true, true, 10, 30), "en"),
        )
        // Matching audio (ger) + foreign subtitle mode -> picks forced German track.
        assertEquals(
            forcedDe,
            pickOfflineSubtitle(subs, deAudio, PlaybackPreferences(null, SubtitleMode.foreign, "de", true, true, 10, 30), "en"),
        )
        // Off mode -> null.
        assertNull(
            pickOfflineSubtitle(subs, jpAudio, PlaybackPreferences(null, SubtitleMode.off, "de", true, true, 10, 30), "en"),
        )
    }

    @Test
    fun downloadNeighboursFollowServerEpisodeOrderAndFallbackToNumbers() {
        val ep1 = DownloadMeta(mediaItem("e1", episode = 1), offline = DownloadOffline(emptyList(), listOf("e1", "e2", "e3"), null))
        val ep3 = DownloadMeta(mediaItem("e3", episode = 3), offline = DownloadOffline(emptyList(), listOf("e1", "e2", "e3"), null))
        val finished = mapOf("e1" to ep1, "e3" to ep3)

        // e2 is not downloaded, so e1's next downloaded neighbour skips to e3.
        val fromEp1 = resolveDownloadNeighbours("e1", ep1, finished)
        assertNull(fromEp1.previous)
        assertEquals("e3", fromEp1.next?.id)

        // Legacy fallback without offline.episodes sorts by season/episode.
        val legacy1 = DownloadMeta(mediaItem("l1", season = 1, episode = 2))
        val legacy2 = DownloadMeta(mediaItem("l2", season = 2, episode = 1))
        val legacyNeighbours = resolveDownloadNeighbours("l2", legacy2, mapOf("l2" to legacy2, "l1" to legacy1))
        assertEquals("l1", legacyNeighbours.previous?.id)
        assertNull(legacyNeighbours.next)
    }

    @Test
    fun pendingProgressStorePersistsAndFlushesReliably() = runTest {
        val prefs = InMemoryKeyValueStore()
        val store = PendingProgressStore(prefs)
        val report = PendingReport("https://media.example.com", "item1", 120.0, 2700.0, false, 1000L)
        val play = PlaybackOfflineInputPlay("sess1", "item1", "2026-01-01T00:00:00Z", "2026-01-01T00:02:00Z", 120.0, 120.0, 2700.0)
        store.record(report, play)

        // Reload from persisted prefs.
        val reloaded = PendingProgressStore(prefs)
        assertEquals(120.0, reloaded.reportFor("https://media.example.com/", "item1")?.positionSeconds)

        // 500 server failure keeps pending progress.
        val failEngine = MockEngine { respond("err", HttpStatusCode.InternalServerError) }
        reloaded.flush("https://media.example.com", MatineeApi(ApiTransport(Paths(Url("https://media.example.com/")), HttpClient(failEngine))))
        assertNotNull(reloaded.reportFor("https://media.example.com/", "item1"))

        // 200 success drains pending progress.
        val okEngine = MockEngine {
            respond("{}", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()))
        }
        reloaded.flush("https://media.example.com", MatineeApi(ApiTransport(Paths(Url("https://media.example.com/")), HttpClient(okEngine))))
        assertNull(reloaded.reportFor("https://media.example.com/", "item1"))
    }

    @Test
    fun appLogScrubbingRedactsSensitiveFields() {
        val raw = "04-12 10:15:30.123 E MpvEngine: failed https://secret.home.arpa/video.mkv for alice@example.com token=abc12345678901234567890 bearer mySuperSecretToken /mnt/media/Movie.2024.mkv 192.168.1.44 550e8400-e29b-41d4-a716-446655440000 \"Private Title\""
        val scrubbed = scrubLogMessage(raw, KnownLogValues(server = "secret.home.arpa", account = listOf("alice")))
        assertFalse("secret.home.arpa" in scrubbed)
        assertFalse("alice@example.com" in scrubbed)
        assertFalse("mySuperSecretToken" in scrubbed)
        assertFalse("abc12345678901234567890" in scrubbed)
        assertFalse("192.168.1.44" in scrubbed)
        assertFalse("550e8400-e29b-41d4-a716-446655440000" in scrubbed)
        assertFalse("Private Title" in scrubbed)
        assertFalse("/mnt/media" in scrubbed)

        val formatted = formatAppLog(listOf(raw), KnownLogValues(server = "secret.home.arpa", account = listOf("alice")))
        assertTrue(formatted.startsWith("Matinee app log v1"))
    }

    @Test
    fun serverMessageMatcherAndLocaleCatalogsAreComplete() {
        assertTrue(serverMessages.isNotEmpty())
        val matcher = ServerMessageMatcher(serverMessages)
        val firstExact = serverMessages.first { it.names.isEmpty() }
        assertNotNull(matcher.translate(AppStrings.en, firstExact.text))
        assertNotNull(matcher.translate(AppStrings.de, firstExact.text))

        // Verify EN and DE catalogs are non-empty and responsive for language lookup.
        assertEquals(AppLanguage.DE, AppLanguage.fromTag("de-AT"))
        assertEquals(AppLanguage.EN, AppLanguage.fromTag("en-US"))
        assertEquals(AppStrings.de, AppStrings.forLanguage(AppLanguage.DE))
        assertTrue(AppStrings.en.tabHome.isNotBlank())
        assertTrue(AppStrings.de.tabHome.isNotBlank())
    }
}
