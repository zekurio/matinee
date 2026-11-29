import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/player/mpv/mpv_state.dart';
import 'package:matinee/player/player_state.dart';

const _trackList = '''
[
  {"id": 1, "type": "video", "codec": "h264", "selected": true},
  {"id": 2, "type": "audio", "lang": "eng", "title": " English ",
   "codec": "aac", "default": true, "selected": true, "ff-index": 1},
  {"id": 3, "type": "audio", "lang": "deu", "codec": "aac",
   "forced": true, "ff-index": 2},
  {"id": 4, "type": "sub", "lang": "eng", "codec": "subrip",
   "ff-index": 3},
  {"id": 5, "type": "sub", "external": true,
   "external-filename": "https://example.test/captions.vtt", "selected": true}
]
''';

void main() {
  test(
    'track-list keeps the audio and subtitle tracks, with their plan ids',
    () {
      final tracks = parseMpvTracks(_trackList);
      expect(tracks.map((track) => track.id), [2, 3, 4, 5]);

      final english = tracks[0];
      expect(english.type, 'audio');
      expect(english.language, 'eng');
      expect(english.title, 'English');
      expect(english.codec, 'aac');
      expect(english.isDefault, isTrue);
      expect(english.selected, isTrue);
      expect(english.ffIndex, 1);

      expect(tracks[1].isForced, isTrue);
      expect(tracks[2].type, 'sub');
      expect(tracks[2].selected, isFalse);
      expect(tracks[3].external, isTrue);
      expect(tracks[3].externalFilename, 'https://example.test/captions.vtt');
      expect(tracks[3].ffIndex, isNull);
    },
  );

  test('a track-list that is not a list is no tracks', () {
    expect(parseMpvTracks(null), isEmpty);
    expect(parseMpvTracks(''), isEmpty);
    expect(parseMpvTracks('not json'), isEmpty);
    expect(parseMpvTracks('{"id": 1, "type": "audio"}'), isEmpty);
    expect(parseMpvTracks('[{"type": "audio"}, {"id": "2"}]'), isEmpty);
  });

  test('the plan names a stream in the file, not the sidecar', () {
    final tracks = parseMpvTracks(_trackList);
    final subtitles = [
      for (final track in tracks)
        if (track.type == 'sub') track,
    ];
    expect(embeddedTrack(subtitles, 3)?.id, 4);
    // The external track has no stream index, so no index names it.
    expect(embeddedTrack(subtitles, 5), isNull);
    expect(embeddedTrack(subtitles, null), isNull);
  });

  test('audio selects the planned track unless mpv plays it already', () {
    final audio = [
      for (final track in parseMpvTracks(_trackList))
        if (track.type == 'audio') track,
    ];
    expect(audioSelection(audio, 2), '3');
    expect(audioSelection(audio, 1), isNull, reason: 'eng already plays');
    expect(audioSelection(audio, 9), isNull, reason: 'nothing matches');
    expect(audioSelection(audio, null), isNull);
  });

  test('subtitles follow the plan, and turn off what it has none of', () {
    final subtitles = [
      for (final track in parseMpvTracks(_trackList))
        if (track.type == 'sub') track,
    ];
    expect(subtitleSelection(subtitles, 3, sidecar: false), '4');
    expect(subtitleSelection(subtitles, 4, sidecar: true), isNull);
    expect(
      subtitleSelection(subtitles, 3, sidecar: true),
      isNull,
      reason: "a sidecar's selection is the sidecar's",
    );
    // No embedded track, but a sidecar-less plan still turns off what plays.
    expect(subtitleSelection(subtitles, 9, sidecar: false), 'no');
    expect(
      subtitleSelection(const [], 9, sidecar: false),
      isNull,
      reason: 'nothing plays to turn off',
    );
  });

  test('the end holds, a seek buffers, and a started file is ready', () {
    expect(
      mpvPhase(
        ended: true,
        started: true,
        seeking: false,
        pausedForCache: false,
      ),
      PlaybackPhase.ended,
    );
    expect(
      mpvPhase(
        ended: false,
        started: true,
        seeking: false,
        pausedForCache: false,
      ),
      PlaybackPhase.ready,
    );
    for (final (started, seeking, cache) in [
      (false, false, false),
      (true, true, false),
      (true, false, true),
    ]) {
      expect(
        mpvPhase(
          ended: false,
          started: started,
          seeking: seeking,
          pausedForCache: cache,
        ),
        PlaybackPhase.buffering,
      );
    }
  });

  test('timeline times keep mpv values that make sense', () {
    expect(mpvMilliseconds(12.3456), 12346);
    expect(mpvMilliseconds(0), 0);
    expect(mpvMilliseconds(null), isNull);
    expect(mpvMilliseconds(-1), isNull);
    expect(mpvMilliseconds(double.nan), isNull);
    expect(mpvMilliseconds(double.infinity), isNull);
  });

  test('headers become one mpv field list, or none', () {
    expect(mpvHeaderFields({}), isNull);
    expect(
      mpvHeaderFields({'Authorization': 'Bearer test'}),
      'Authorization: Bearer test',
    );
    // mpv splits its string lists on commas, so a comma in a value is
    // escaped; a browser's user agent brings one with it.
    expect(
      mpvHeaderFields({
        'Authorization': 'Bearer test',
        'User-Agent': 'Matinee/0.0.9 (linux Linux; A Co., Ltd. PC)',
      }),
      r'Authorization: Bearer test,User-Agent: Matinee/0.0.9 (linux Linux; A Co.\, Ltd. PC)',
    );
  });

  test('errors are named by their mpv code, never by their message', () {
    expect(mpvErrorName(-13), 'MPV_ERROR_LOADING_FAILED');
    expect(mpvErrorName(-2), 'MPV_ERROR_NOMEM');
    expect(mpvErrorName(0), isNull);
    expect(mpvErrorName(-99), isNull);
  });
}
