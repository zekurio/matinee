import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/player"

export default {
  "player.unsupported": "Dieser Browser kann die Datei nicht abspielen",
  "player.unsupportedDetail":
    "Dieser Browser unterstützt {container}-Dateien oder ihre Codecs nicht, und der Server konnte sie nicht transkodieren. Sieh im Serverprotokoll nach.",
  "player.unsupportedDetailUnknown":
    "Dieser Browser unterstützt die Datei oder ihre Codecs nicht, und der Server konnte sie nicht transkodieren. Sieh im Serverprotokoll nach.",
  "player.loadFailed": "Der Titel konnte nicht geladen werden",
  "player.restricted": "Dein Konto kann das nicht abspielen",
  "player.restricted.original":
    "Diese Datei liegt über der Bitrate, die dein Konto streamen darf. Wähle eine niedrigere Qualität, um sie anzusehen.",
  "player.restricted.noTranscode":
    "Diese Datei liegt über der Bitrate, die dein Konto streamen darf, und der Server darf für dein Konto kein Video umwandeln. Frag die Person, die den Server betreibt.",
  "player.restricted.failed":
    "Diese Datei liegt über der Bitrate, die dein Konto streamen darf, und das Umwandeln des Videos ist fehlgeschlagen. Versuch es noch einmal oder frag die Person, die den Server betreibt.",
  "player.restricted.bitrate":
    "Diese Datei liegt über der Bitrate, die dein Konto streamen darf, und der Server kann unter diesem Limit keine Version erstellen, die dieses Gerät abspielt. Versuch ein anderes Gerät oder frag die Person, die den Server betreibt.",
  "player.restricted.transcode":
    "Dieses Gerät braucht das Video umgewandelt, aber der Server darf für dein Konto kein Video umwandeln. Versuch ein anderes Gerät oder frag die Person, die den Server betreibt.",
  "player.busy": "Auf zu vielen Geräten in Wiedergabe",
  "player.busy.detail": plural({
    one: "Dein Konto spielt auf {count} Gerät ab, mehr sind nicht erlaubt. Beende die Wiedergabe dort, um hier zu schauen.",
    other:
      "Dein Konto spielt auf {count} Geräten ab, mehr sind nicht erlaubt. Beende die Wiedergabe auf einem, um hier zu schauen.",
  }),
  "player.busy.generic":
    "Dein Konto spielt auf so vielen Geräten ab, wie es darf. Beende die Wiedergabe auf einem, um hier zu schauen.",

  "player.back": "Zurück",
  "player.skipBack": "{seconds} Sekunden zurück (j)",
  "player.skipForward": "{seconds} Sekunden vor (l)",
  "player.previousEpisode": "Vorherige Folge (Umschalt+P)",
  "player.nextEpisode": "Nächste Folge (Umschalt+N)",
  "player.play": "Abspielen",
  "player.pause": "Pausieren",
  "player.playKey": "Abspielen (k)",
  "player.pauseKey": "Pausieren (k)",
  "player.muteKey": "Stummschalten (m)",
  "player.unmuteKey": "Ton einschalten (m)",
  "player.volume": "Lautstärke",
  "player.fullscreenKey": "Vollbild (f)",
  "player.exitFullscreenKey": "Vollbild beenden (f)",
  "player.seek": "Springen",
  "player.seekValue": "{time} von {duration}",
  "player.endsAt": "Endet um {time}",

  "player.upNext": "Als Nächstes",
  "player.upNext.in": "Startet in {seconds}",
  "player.upNext.cancel": "Abbrechen",
  "player.upNext.hide": "Ausblenden",

  "player.skip.intro": "Intro überspringen",
  "player.skip.recap": "Rückblick überspringen",
  "player.skip.credits": "Abspann überspringen",
  "player.skip.preview": "Vorschau überspringen",

  "player.flash.muted": "Stumm",
  "player.flash.skip": "{seconds} s",
  "player.flash.subtitleDelay": "Untertitel {delay}",
  "player.flash.subtitlesBurnedIn":
    "Eingebrannte Untertitel lassen sich nicht verschieben",

  "player.menu.audio": "Audio",
  "player.menu.subtitles": "Untertitel",
  "player.menu.settings": "Einstellungen",
  "player.menu.withKey": "{label} ({key})",
  "player.menu.none": "Keine",
  "player.track.unnamed": "Spur {number}",
  "player.track.unknownLanguage": "Unbekannte Sprache",
  "player.track.withTitle": "{language} ({title})",
  "player.audio.noTracks": "Diese Datei hat keine Tonspuren",
  "player.subtitles.off": "Aus",
  "player.subtitles.noTracks": "Diese Datei hat keine Untertitel",
  "player.subtitles.forced": "Erzwungen",
  "player.subtitles.sdh": "SDH",
  "player.subtitles.burnedIn": "Eingebrannt",
  "player.subtitles.delay": "Versatz",
  "player.subtitles.delayValue": "{seconds} s",
  "player.subtitles.earlier": "Untertitel früher zeigen (g)",
  "player.subtitles.later": "Untertitel später zeigen (h)",
  "player.subtitles.delayReset": "Zurücksetzen",
  "player.subtitles.delayResetDetail": "Zurück zum Timing der Datei",
  "player.quality": "Qualität",
  "player.quality.original": "Original",
  "player.speed": "Geschwindigkeit",
  "player.speed.normal": "Normal",
  "player.speed.rate": "{rate}×",
  "player.bitrate.mbps": "{value} Mbit/s",
  "player.bitrate.kbps": "{value} kBit/s",

  "player.stats.toggle": "Wiedergabestatistik",
  "player.stats.close": "Wiedergabestatistik schließen",
  "player.stats.method": "Wiedergabe",
  "player.stats.method.direct": "Originaldatei",
  "player.stats.method.remux": "Umgewandelt, Video unverändert",
  "player.stats.method.encode": "Umgewandelt, Video neu kodiert",
  "player.stats.reason": "Grund",
  "player.stats.reason.container":
    "Dieser Browser kann keine {container}-Dateien abspielen",
  "player.stats.reason.video": "Dieser Browser kann kein {codec} abspielen",
  "player.stats.reason.directFailed":
    "Die Originaldatei ließ sich nicht abspielen",
  "player.stats.reason.remuxFailed":
    "Umwandeln ohne Neukodierung fehlgeschlagen",
  "player.stats.reason.audioCodec":
    "Dieser Browser kann kein {format}-Audio abspielen",
  "player.stats.reason.audioTrack": "Nicht die Standard-Audiospur der Datei",
  "player.stats.reason.quality": "{quality} gewählt",
  "player.stats.reason.burnIn": "Untertitel eingebrannt",
  "player.stats.reason.limit": "Über dem Bitratenlimit deines Kontos",
  "player.stats.delivery": "Übertragung",
  "player.stats.delivery.stream": "MP4-Stream",
  "player.stats.delivery.hls": "HLS",
  "player.stats.bitrate": "Stream-Bitrate",
  "player.stats.buffer": "Gepuffert",
  "player.stats.seconds": "{seconds} s",
  "player.stats.video": "Video",
  "player.stats.videoBitrate": "Video-Bitrate",
  "player.stats.range": "Dynamikumfang",
  "player.stats.dolbyVision": "Dolby Vision Profil {profile}",
  "player.stats.toneMapped": "{from} → SDR",
  "player.stats.toneMappedBy": "{from} → SDR, Tone-Mapping mit {mapper}",
  "player.stats.color": "Farbe",
  "player.stats.bitDepth": "{depth} Bit",
  "player.stats.output": "Video-Ausgabe",
  "player.stats.decoder": "Decoder",
  "player.stats.decoder.hardware": "Hardware",
  "player.stats.decoder.hardwareOn": "Hardware ({device})",
  "player.stats.decoder.software": "Software (CPU)",
  "player.stats.encoder": "Encoder",
  "player.stats.decoded": "Stream-Auflösung",
  "player.stats.display": "Anzeigegröße",
  "player.stats.frameRate": "Gemessene Bildrate",
  "player.stats.fps": "{fps} fps",
  "player.stats.dropped": "Verworfene Bilder",
  "player.stats.droppedValue": "{dropped} von {total} ({share})",
  "player.stats.audio": "Audio",
  "player.stats.audioOutput": "Audio-Ausgabe",
  "player.stats.unchanged": "Unverändert",
  "player.stats.container": "Container",
  "player.stats.size": "Größe",
  "player.stats.overallBitrate": "Gesamtbitrate",

  "player.notice.standIn": "Zu {format}-Audio gewechselt",
  "player.notice.standInDetail":
    "Dieser Browser kann {track} nicht abspielen. Wähle die Spur im Audiomenü, um sie zu transkodieren.",
  "player.notice.video": "Transkodierung von {from}-Video zu {quality}",
  "player.notice.videoTo": "Transkodierung des Videos zu {quality}",
  "player.notice.audio": "{from}-Audio zu {to}",
  "player.notice.audioTitle": "Transkodierung von {from}-Audio zu {to}",
  "player.notice.originalSize": "in Originalgröße",
  "player.notice.stereo": "{codec} Stereo",
  "player.notice.burnIn": "Untertitel werden eingebrannt",
  "player.notice.subtitles": "Untertitel werden vorbereitet",
  "player.notice.burnInVideo":
    "Das {from}-Video wird zu {quality} transkodiert.",
  "player.notice.burnInVideoTo": "Das Video wird zu {quality} transkodiert.",
  "player.notice.burnInVideoAudio":
    "Das {from}-Video wird zu {quality} transkodiert, das Audio von {audioFrom} zu {audioTo}.",
  "player.notice.burnInVideoToAudio":
    "Das Video wird zu {quality} transkodiert, das Audio von {audioFrom} zu {audioTo}.",

  "player.error.burnIn": "Die Untertitel konnten nicht eingebrannt werden",
  "player.error.burnInDetail":
    "Die Untertitel sind aus. Wähle eine andere Spur oder versuch es noch einmal.",
  "player.error.lost": "Das Video ist abgebrochen",
  "player.error.lostDetail": "Der Server sendet es nicht mehr.",
  "player.waiting": "Warte auf den Server…",
  "player.error.unreachable": "Der Server antwortet nicht.",
  "player.error.retry": "Erneut versuchen",
  "player.error.revert": "Das ließ sich nicht abspielen",
  "player.error.revertToQuality": "Zurück zur Originalqualität.",
  "player.error.assFallback":
    "Formatierte Untertitel fehlgeschlagen. Wechsel zu einfachem Text.",
  "player.error.subtitles": "Die Untertitel konnten nicht geladen werden",
  "player.error.subtitlesDetail":
    "Wähle eine andere Spur oder schalte sie aus.",
  "player.error.savePreferences":
    "Deine Wiedergabeeinstellungen konnten nicht gespeichert werden",
} satisfies TranslationOf<typeof source>
