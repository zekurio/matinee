import 'dart:convert';

import '../player_state.dart';

/// One of mpv's tracks, as its `track-list` property describes them.
class MpvTrack {
  const MpvTrack({
    required this.id,
    required this.type,
    this.language,
    this.title,
    this.codec,
    this.isDefault = false,
    this.isForced = false,
    this.selected = false,
    this.external = false,
    this.externalFilename,
    this.ffIndex,
  });

  /// mpv's own id, which the `aid` and `sid` properties take.
  final int id;

  /// `audio` or `sub`; the parser keeps no others.
  final String type;
  final String? language;
  final String? title;
  final String? codec;
  final bool isDefault;
  final bool isForced;
  final bool selected;

  /// A sidecar this app attached, or a file mpv found by itself.
  final bool external;
  final String? externalFilename;

  /// The stream's index in the file, which the server's plan names.
  final int? ffIndex;
}

/// mpv's `track-list`, read from the JSON its string property gives. What mpv
/// doesn't give, or gives in another shape, is left out; a broken answer is no
/// tracks rather than a failed open.
List<MpvTrack> parseMpvTracks(String? json) {
  if (json == null || json.isEmpty) return const [];
  final Object? decoded;
  try {
    decoded = jsonDecode(json);
  } on FormatException {
    return const [];
  }
  if (decoded is! List<Object?>) return const [];
  final tracks = <MpvTrack>[];
  for (final entry in decoded) {
    if (entry is! Map<String, Object?>) continue;
    final id = entry['id'];
    final type = entry['type'];
    if (id is! int || type is! String) continue;
    if (type != 'audio' && type != 'sub') continue;
    final ffIndex = entry['ff-index'];
    tracks.add(
      MpvTrack(
        id: id,
        type: type,
        language: _text(entry['lang']),
        title: _text(entry['title']),
        codec: _text(entry['codec']),
        isDefault: entry['default'] == true,
        isForced: entry['forced'] == true,
        selected: entry['selected'] == true,
        external: entry['external'] == true,
        externalFilename: _text(entry['external-filename']),
        ffIndex: ffIndex is int ? ffIndex : null,
      ),
    );
  }
  return tracks;
}

String? _text(Object? value) => switch (value) {
  final String text when text.trim().isNotEmpty => text.trim(),
  _ => null,
};

/// The track of [tracks] from the file itself whose stream index is [ffIndex].
MpvTrack? embeddedTrack(List<MpvTrack> tracks, int? ffIndex) {
  if (ffIndex == null) return null;
  for (final track in tracks) {
    if (!track.external && track.ffIndex == ffIndex) return track;
  }
  return null;
}

/// The `aid` value that puts the plan's audio on, or null when mpv already
/// plays it.
String? audioSelection(List<MpvTrack> audio, int? ffIndex) {
  final track = embeddedTrack(audio, ffIndex);
  return track == null || track.selected ? null : '${track.id}';
}

/// The `sid` value the plan asks for, or null to leave it. A sidecar is mpv's
/// to select; an embedded one replaces whatever played before, and a plan with
/// none turns subtitles off.
String? subtitleSelection(
  List<MpvTrack> subtitles,
  int? ffIndex, {
  required bool sidecar,
}) {
  if (sidecar) return null;
  final track = embeddedTrack(subtitles, ffIndex);
  if (track != null) return track.selected ? null : '${track.id}';
  return subtitles.any((track) => track.selected) ? 'no' : null;
}

/// What the player reports from mpv's flags: the end holds the last frame, a
/// seek or a cache wait is buffering, and everything else is ready.
PlaybackPhase mpvPhase({
  required bool ended,
  required bool started,
  required bool seeking,
  required bool pausedForCache,
}) {
  if (ended) return PlaybackPhase.ended;
  if (!started || seeking || pausedForCache) return PlaybackPhase.buffering;
  return PlaybackPhase.ready;
}

/// [seconds] as the milliseconds a timeline takes, or null where mpv has no
/// answer yet.
int? mpvMilliseconds(double? seconds) {
  if (seconds == null || !seconds.isFinite || seconds < 0) return null;
  return (seconds * 1000).round();
}

/// [headers] as mpv's `http-header-fields`, one list separated by commas, or
/// null when there are none. A comma inside a value is escaped, since mpv
/// splits the list there.
String? mpvHeaderFields(Map<String, String> headers) => headers.isEmpty
    ? null
    : [
        for (final header in headers.entries)
          '${header.key}: ${_mpvHeaderValue(header.value)}',
      ].join(',');

String _mpvHeaderValue(String value) =>
    value.replaceAll(r'\', r'\\').replaceAll(',', r'\,');

/// mpv's error codes by the names client.h gives them, for the playback
/// report. The message itself never goes in: it can name the file.
const _errorNames = <int, String>{
  -1: 'EVENT_QUEUE_FULL',
  -2: 'NOMEM',
  -3: 'UNINITIALIZED',
  -4: 'INVALID_PARAMETER',
  -5: 'OPTION_NOT_FOUND',
  -6: 'OPTION_FORMAT',
  -7: 'OPTION_ERROR',
  -8: 'PROPERTY_NOT_FOUND',
  -9: 'PROPERTY_FORMAT',
  -10: 'PROPERTY_UNAVAILABLE',
  -11: 'PROPERTY_ERROR',
  -12: 'COMMAND',
  -13: 'LOADING_FAILED',
  -14: 'AO_INIT_FAILED',
  -15: 'VO_INIT_FAILED',
  -16: 'NOTHING_TO_PLAY',
  -17: 'UNKNOWN_FORMAT',
  -18: 'UNSUPPORTED',
  -19: 'NOT_IMPLEMENTED',
  -20: 'GENERIC',
};

String? mpvErrorName(int code) =>
    _errorNames[code] == null ? null : 'MPV_ERROR_${_errorNames[code]}';
