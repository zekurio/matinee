import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/playback"

export default {
  "playback.languages.title": "Sprachen",
  "playback.audio.title": "Audio",
  "playback.audio.fileDefault": "Standard der Datei",
  "playback.audio.original": "Originalsprache",
  "playback.subtitles.title": "Untertitel",
  "playback.subtitles.mode.default.label": "Wie in der Datei",
  "playback.subtitles.mode.always.label": "Immer",
  "playback.subtitles.mode.smart.label": "Bei fremdsprachigem Audio",
  "playback.subtitles.mode.onlyForced.label": "Nur erzwungene",
  "playback.subtitles.mode.none.label": "Aus",
  "playback.subtitles.language": "Untertitelsprache",
  "playback.subtitles.deviceLanguage": "Sprache dieses Geräts ({language})",
  "playback.audio.remember": "Audioauswahl merken",
  "playback.subtitles.remember": "Untertitelauswahl merken",

  "playback.skip.title": "Springen",
  "playback.skip.back": "Zurückspringen um",
  "playback.skip.forward": "Vorspringen um",
  "playback.skip.seconds": plural({
    one: "{count} Sekunde",
    other: "{count} Sekunden",
  }),

  "playback.segments.title": "Abschnitte überspringen",
  "playback.segments.intro": "Intro",
  "playback.segments.recap": "Rückblick",
  "playback.segments.credits": "Abspann",
  "playback.segments.preview": "Vorschau",
  "playback.segments.mode.ask": "Fragen",
  "playback.segments.mode.autoSkip": "Automatisch überspringen",
  "playback.segments.mode.autoSkipExceptFirst":
    "Automatisch (außer beim ersten Mal)",
  "playback.segments.mode.off": "Aus",

  "playback.shows.title": "Serien",
  "playback.specials.title": "Specials anzeigen",
  "playback.specials.failed":
    "Konnte nicht ändern, ob Specials angezeigt werden",

  "playback.device.title": "Dieses Gerät",
  "playback.quality.title": "Qualität",
  "playback.quality.preset": "{height}p, {bitrate}",
  "playback.quality.original": "Original",
  "playback.quality.limit":
    "Der Server begrenzt das Streaming für dieses Konto auf {rate}.",
  "playback.videoCodec.title": "Videocodec",
  "playback.audioCodec.title": "Audiocodec",
  "playback.codec.automatic": "Automatisch ({codec})",
  "playback.autoplay.title": "Nächste Folge abspielen",

  "playback.passthrough.title": "Audio-Passthrough",

  "playback.subtitleLook.title": "Untertitel",
  "playback.subtitleLook.size": "Größe",
  "playback.subtitleLook.color": "Textfarbe",
  "playback.subtitleLook.color.white": "Weiß",
  "playback.subtitleLook.color.yellow": "Gelb",
  "playback.subtitleLook.color.cyan": "Cyan",
  "playback.subtitleLook.color.green": "Grün",
  "playback.subtitleLook.background": "Hintergrund",
  "playback.subtitleLook.background.none": "Keiner",
  "playback.subtitleLook.background.shaded": "Durchscheinend",
  "playback.subtitleLook.background.black": "Schwarz",
  "playback.subtitleLook.edge": "Rand",
  "playback.subtitleLook.edge.shadow": "Schatten",
  "playback.subtitleLook.edge.outline": "Kontur",
  "playback.subtitleLook.edge.none": "Keiner",
  "playback.subtitleLook.preview": "So sehen Untertitel aus.",
  "playback.subtitleLook.note":
    "Eingebrannte Untertitel und ASS-Untertitel behalten ihren eigenen Stil.",
} satisfies TranslationOf<typeof source>
