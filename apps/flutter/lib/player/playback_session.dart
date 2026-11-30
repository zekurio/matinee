import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:clock/clock.dart';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../api/matinee_api.dart';
import '../core/address.dart';
import '../platform/player.g.dart' as wire;
import 'playback_presence.dart';
import 'playback_report.dart';
import 'player.dart';
import 'player_sitting.dart';
import 'web_vtt.dart';

export 'player_sitting.dart'
    show PlayerNotice, PlayerSitting, SubtitleDelayLock;

typedef _Picks = ({int? audio, SubtitlePick? subtitle, String? quality});

/// One sitting with a file. Only the server selects the source and tracks.
/// Here, positions stay on the file's clock until a command reaches an engine.
class PlaybackSession extends ChangeNotifier implements PlayerSitting {
  PlaybackSession({
    required this.itemId,
    required this.api,
    required this.httpClient,
    required this.headers,
    required this.player,
    required this.device,
    required this.preferences,
    this.startAt,
    this.diagnostics,
    String? quality,
    @visibleForTesting String? sessionId,
    @visibleForTesting Duration Function()? elapsed,
  }) : sessionId = sessionId ?? _sessionId(),
       _elapsed = elapsed ?? (clock.stopwatch()..start()).elapsedNow,
       // The quality settings start in. The server answers with the nearest
       // the account may use, and a pick in the player lasts this session.
       _picks = (audio: null, subtitle: null, quality: quality);

  @override
  final String itemId;
  final String sessionId;
  final MatineeApi api;
  final http.Client httpClient;
  final Map<String, String> headers;
  @override
  final Player player;
  final PlaybackDevice device;
  final PlaybackPreferences preferences;
  final double? startAt;

  /// The report Settings shows of this sitting: codes and formats, never
  /// names or addresses.
  final DiagnosticsRecorder? diagnostics;
  final Duration Function() _elapsed;

  PlaybackStart? plan;
  PlaybackOptions? options;
  @override
  PlaybackState playback = const PlaybackState();
  @override
  double position = 0;
  @override
  bool busy = false;
  @override
  Object? error;
  @override
  bool waiting = false;
  @override
  (PlayerNotice, Object?)? notice;
  @override
  WebVtt? captions;

  /// The server's preview frames for the seek bar, once they're ready.
  @override
  Trickplay? trickplay;
  StreamSubscription<TrickplayStatus>? _trickplay;

  final _failed = <String>{};

  /// The methods that failed in this sitting, which the server skips.
  Iterable<String> get failedMethods => _failed;
  _Picks _picks;
  StreamSubscription<PlaybackState>? _listener;
  StreamSubscription<wire.DiagnosticsMessage>? _diagnosed;

  /// The engine's error that the next failure is, as it sends it ahead.
  ErrorDiagnostics? _engineError;
  Timer? _timer;
  Duration _stallSince = Duration.zero;
  (Duration, Duration?)? _stallMark;
  Duration _lastTick = Duration.zero;
  Duration _lastReport = Duration.zero;
  double _playedSeconds = 0;
  double _offset = 0;
  (String, double, double)? _skipped;
  Uri? _captionUrl;

  /// The player draws the captions, as its external subtitle.
  bool _playerCaptions = false;
  int _request = 0;
  bool _sourceFailed = false;
  bool _opened = false;
  bool _hasTimeline = false;
  bool _closed = false;
  Future<void>? _closing;
  Future<void>? _sending;
  PlaybackReportInput? _queuedReport;
  Future<void> _savingPicks = Future<void>.value();

  /// The app is out of sight, not in the small window.
  bool _away = false;

  /// Away with nothing playing: the player counts as gone. It sent a
  /// closing report and holds no presence, and the next report, once it
  /// plays or shows again, opens the session again.
  bool _resting = false;

  /// Tells the server the player is there for as long as it shows the
  /// session; see `playback.presence`.
  late final PresenceHold _presence = PresenceHold(
    () => api.playback.presence(sessionId),
    onLost: () {
      if (!_closed) _report();
    },
    onControl: _handleControl,
  );

  @override
  double get duration => max(
    0,
    plan?.item.durationSeconds ??
        (_hasTimeline && playback.timeline.duration != null
            ? _offset + _seconds(playback.timeline.duration!)
            : 0),
  );

  @override
  double? get buffered {
    final at = playback.timeline.buffered;
    return at == null ? null : _offset + _seconds(at);
  }

  @override
  int? get skipBack => _skipStep(preferences.skipBack);
  @override
  int? get skipForward => _skipStep(preferences.skipForward);

  int? _skipStep(int preferred) {
    final steps = options?.skipSteps;
    if (steps == null || steps.isEmpty) return null;
    if (steps.contains(preferred)) return preferred;
    return steps.contains(defaultSkipSeconds)
        ? defaultSkipSeconds
        : steps.first;
  }

  List<PlaybackQualityPreset> get qualities {
    final allowed = plan?.qualities ?? const [];
    final ladder = options?.qualities;
    if (ladder == null) return allowed;
    final ids = allowed.map((quality) => quality.id).toSet();
    return ladder.where((quality) => ids.contains(quality.id)).toList();
  }

  @override
  MediaSegment? get segment {
    for (final segment in plan?.segments ?? const <MediaSegment>[]) {
      if ((segment.kind, segment.start, segment.end) != _skipped &&
          position >= segment.start &&
          position < segment.end - 1) {
        return segment;
      }
    }
    return null;
  }

  @override
  List<MediaChapter> get chapters => plan?.chapters ?? const [];

  @override
  bool get ended => playback.phase == PlaybackPhase.ended;

  @override
  MediaItem? get item => plan?.item;

  @override
  MediaItem? get previousEpisode => plan?.previous;

  @override
  MediaItem? get nextEpisode => plan?.next;

  @override
  List<AudioTrack> get audioTracks => plan?.audioTracks ?? const [];

  @override
  AudioTrack? get audio => plan?.audio;

  @override
  List<SubtitleTrack> get subtitleTracks => plan?.subtitleTracks ?? const [];

  @override
  SubtitleTrack? get subtitle => plan?.subtitle;

  /// A track the server gives no way to show can't be picked.
  @override
  bool canPick(SubtitleTrack track) => track.delivery != null;

  @override
  bool burnsIn(SubtitleTrack track) =>
      track.delivery == SubtitleDelivery.burnIn;

  @override
  int subtitleDelay = 0;

  /// Media3 takes no delay, so only the captions the app draws move there.
  bool get _mpv => playback.engine != PlayerEngine.media3;

  @override
  SubtitleDelayLock? get subtitleDelayLock =>
      subtitleDelayLockOf(this, moves: _mpv || _captionUrl != null);

  @override
  Future<void> setSubtitleDelay(int ms) async {
    if (_closed || ms == subtitleDelay) return;
    subtitleDelay = ms;
    notifyListeners();
    final answer = plan;
    if (answer == null || !_opened || !_mpv) return;
    await _command(() => player.setSourceTracks(_tracks(answer, _offset)));
  }

  @override
  Uri? artworkUrl(String id) => api.paths.artwork(id);

  @override
  MediaItem? get next {
    if (plan case final plan?) {
      if (ended || position >= (plan.upNextAt ?? double.infinity)) {
        return plan.next;
      }
    }
    return null;
  }

  @override
  bool get refused => switch (error) {
    ApiException(code: playbackRestricted || playbackBusy) => true,
    PlaybackStoppedByAdmin() => true,
    _ => false,
  };

  void _handleControl(PlaybackControlEvent control) {
    if (_closed) return;
    if (control.kind == PlaybackControlKind.message) {
      final header = control.header?.value?.trim();
      final text = control.text?.value?.trim();
      if ((header == null || header.isEmpty) &&
          (text == null || text.isEmpty)) {
        return;
      }
      notice = (PlayerNotice.adminMessage, control);
      notifyListeners();
      return;
    }
    if (control.kind == PlaybackControlKind.stop) {
      final reason = control.reason?.value?.trim();
      _request++;
      busy = false;
      notice = null;
      error = PlaybackStoppedByAdmin(
        reason: reason != null && reason.isNotEmpty ? reason : null,
      );
      notifyListeners();
      unawaited(close());
    }
  }

  Future<void> start() {
    _lastTick = _elapsed();
    _lastReport = _lastTick;
    _listener = player.states.listen(_updatePlayback);
    _diagnosed = player.diagnostics.listen((message) {
      if (message.error case final error?) {
        _engineError = ErrorDiagnostics.of(error);
      }
      diagnostics?.engine(message);
    });
    _timer = Timer.periodic(const Duration(milliseconds: 250), (_) {
      _countPlayed();
      _watchStall();
      final interval = Duration(seconds: playback.status.playing ? 10 : 30);
      if (!_resting && _elapsed() - _lastReport >= interval) _report();
    });
    _syncRest();
    unawaited(_readOptions());
    _readTrickplay();
    return _ask(at: startAt, forceReload: true, reason: AttemptReason.start);
  }

  /// The seek bar does without previews until they're ready, or at all.
  void _readTrickplay() {
    _trickplay = api
        .trickplayUntilSettled(itemId)
        .listen(
          (status) {
            if (_closed || status is! TrickplayStatusReady) return;
            trickplay = status.images;
            notifyListeners();
          },
          onError: (Object _) {},
          cancelOnError: true,
        );
  }

  Future<void> _readOptions() async {
    try {
      final result = await api.playback.options();
      if (_closed) return;
      options = result;
      diagnostics?.capabilities(CapabilityDiagnostics.of(device, result));
      notifyListeners();
    } on Exception {
      // The start answer still supplies the qualities allowed for the file.
    } on TypeError {
      // Older servers may not supply all of the current options.
    }
  }

  /// A [seek] loads the same pick at another place, which the report
  /// doesn't count as an attempt; anything else is one for [reason].
  Future<void> _ask({
    AttemptReason reason = AttemptReason.start,
    bool seek = false,
    double? at,
    _Picks? picks,
    bool forceReload = false,
    bool nearest = false,
    PlaybackStart? lost,
  }) async {
    final request = ++_request;
    final previous = plan;
    final wants = picks ?? _picks;
    final pause =
        _opened &&
        !playback.status.wantsPlay &&
        (playback.phase == PlaybackPhase.ready ||
            playback.phase == PlaybackPhase.buffering);
    busy = true;
    error = null;
    notice = null;
    notifyListeners();
    try {
      final next = await api.playback.start(
        PlaybackStartInput(
          itemId: itemId,
          sessionId: sessionId,
          device: device,
          audio: wants.audio,
          subtitle: wants.subtitle,
          quality: wants.quality,
          position: at,
          snap: nearest ? PlaybackSnap.nearest : PlaybackSnap.before,
          failed: _failed.toList(),
        ),
      );
      if (!_current(request)) return;
      final url = _serverUrl(next.url);
      final reuse =
          !forceReload && previous != null && _sameSource(previous, next);
      final settled = _settle(wants, lost, next);
      _tell(next);
      final inPlayer = _playerCaptions;
      final tracks = _tracks(next, reuse ? _offset : next.offset);
      final caption = _captionFor(next);

      if (reuse) {
        await player.setSourceTracks(tracks);
        if (!_current(request)) return;
        plan = next;
        _picks = settled;
        diagnostics?.select(next);
      } else {
        plan = next;
        _picks = settled;
        if (seek) {
          diagnostics?.select(next);
        } else {
          diagnostics?.attempt(next, reason);
        }
        await _load(url, next.offset, next.start, tracks, autoplay: !pause);
      }
      if (_current(request)) {
        _showCaptions(caption);
        // The small window opened or closed while this loaded, with the
        // captions where they were before.
        if (inPlayer != _playerCaptions && caption != null) {
          await player.setSubtitleUrl(_playerCaptions ? '$caption' : null);
        }
      }
    } catch (failure) {
      if (_current(request)) {
        await _handleRequestFailure(failure, seek: seek);
      }
    } finally {
      if (_current(request)) {
        busy = false;
        notifyListeners();
      }
    }
  }

  bool _current(int request) => !_closed && request == _request;

  Future<void> _handleRequestFailure(
    Object failure, {
    bool seek = false,
  }) async {
    diagnostics?.note(switch (failure) {
      ApiException(code: playbackUnplayable) => DiagnosticsNote.unplayable,
      ApiException(code: playbackRestricted) => DiagnosticsNote.restricted,
      ApiException(code: playbackBusy) => DiagnosticsNote.tooManyStreams,
      _ => seek ? DiagnosticsNote.seekFailed : DiagnosticsNote.startFailed,
    });
    if (_opened &&
        !_sourceFailed &&
        !(failure is ApiException &&
            (failure.code == playbackBusy ||
                failure.code == playbackRestricted))) {
      notice = (PlayerNotice.switchFailed, failure);
      return;
    }
    error = failure;
    if (refused) {
      busy = false;
      notifyListeners();
      await close();
      return;
    }
    if (_opened) {
      await _command(player.pause);
      if (!_closed) _report();
    }
  }

  /// What the last notice from the server said, so an answer that says it
  /// again shows none.
  String? _told;

  /// Shows what the server does to play [next], unless a failure's notice
  /// shows, or it says what the last one did.
  void _tell(PlaybackStart next) {
    if (notice != null) return;
    final told = next.notice == null
        ? null
        : jsonEncode([
            next.notice!.toJson(),
            next.audio?.format,
            next.standIn?.label,
          ]);
    if (told == _told) return;
    _told = told;
    if (told != null) notice = (PlayerNotice.server, next);
  }

  _Picks _settle(_Picks picks, PlaybackStart? lost, PlaybackStart next) {
    if (lost == null) return picks;
    if (lost.subtitleMode == PlaybackSubtitleMode.burnIn &&
        next.subtitleMode != PlaybackSubtitleMode.burnIn) {
      notice = (PlayerNotice.burnInFailed, null);
      return (
        audio: picks.audio,
        subtitle: const SubtitlePick(trackId: null),
        quality: picks.quality,
      );
    }
    if (picks.quality != null &&
        picks.quality != PlaybackQuality.original &&
        lost.quality != PlaybackQuality.original &&
        next.quality == PlaybackQuality.original) {
      notice = (PlayerNotice.qualityFailed, null);
      return (
        audio: picks.audio,
        subtitle: picks.subtitle,
        quality: PlaybackQuality.original,
      );
    }
    return picks;
  }

  Future<void> _load(
    Uri url,
    double offset,
    double start,
    SourceTracks tracks, {
    required bool autoplay,
  }) async {
    final answer = plan!;
    _countPlayed();
    _offset = offset;
    position = offset + start;
    _sourceFailed = false;
    _hasTimeline = false;
    _opened = true;
    playback = const PlaybackState();
    await player.open(
      url.toString(),
      headers: headers,
      startPosition: _duration(start),
      kind: answer.hls
          ? PlayerSourceKind.hls
          : answer.method == PlaybackMethod.direct
          ? PlayerSourceKind.file
          : PlayerSourceKind.mp4,
      tracks: tracks,
      autoplay: autoplay,
    );
  }

  SourceTracks _tracks(PlaybackStart answer, double offset) {
    final track = answer.subtitle;
    final audio = answer.method == PlaybackMethod.direct ? answer.audio : null;
    int? subtitleIndex;
    Uri? subtitleUrl;
    if (track != null) {
      if (answer.subtitleMode == PlaybackSubtitleMode.player &&
          track.source == SubtitleSource.embedded &&
          track.id.startsWith('stream-')) {
        subtitleIndex = int.tryParse(track.id.substring('stream-'.length));
      }
      if (answer.subtitleMode == PlaybackSubtitleMode.client &&
          track.delivery == SubtitleDelivery.pgs) {
        final path = answer.subtitleUrl;
        if (path != null) subtitleUrl = _serverUrl(path);
      }
    }
    // The captions the app draws are text, which mpv draws as well.
    if (_playerCaptions) subtitleUrl ??= _captionFor(answer);
    final ordinal = answer.audioTracks.indexWhere(
      (track) => track.index == audio?.index,
    );
    return SourceTracks(
      audioIndex: audio?.index,
      audioOrdinal: ordinal >= 0 ? ordinal : null,
      subtitleIndex: subtitleIndex,
      subtitleUrl: subtitleUrl?.toString(),
      // mpv shows a cue at its time less this, so a delay adds to it.
      subtitleOffset: offset - subtitleDelay / 1000,
    );
  }

  Uri _serverUrl(String path) {
    final url = api.paths.server(path);
    if (!sameOrigin(url, api.base) || url.userInfo.isNotEmpty) {
      throw const FormatException(
        'Expected a playback URL on the active server.',
      );
    }
    return url;
  }

  Uri? _captionFor(PlaybackStart answer) {
    final path = answer.subtitleUrl;
    return answer.subtitleMode == PlaybackSubtitleMode.client &&
            answer.subtitle?.delivery == SubtitleDelivery.webvtt &&
            path != null
        ? _serverUrl(path)
        : null;
  }

  @override
  Future<void> drawCaptionsInPlayer(bool on) async {
    if (_playerCaptions == on) return;
    _playerCaptions = on;
    final url = _captionUrl;
    // Without captions of the app's, the player keeps the subtitle it has.
    if (url == null || _closed) return;
    await player.setSubtitleUrl(on ? '$url' : null);
  }

  void _showCaptions(Uri? url) {
    if (_captionUrl == url) return;
    _captionUrl = url;
    captions = null;
    if (url != null) unawaited(_readCaptions(url));
  }

  Future<void> _readCaptions(Uri url) async {
    try {
      var target = url;
      late http.StreamedResponse streamed;
      for (var hops = 0; ; hops++) {
        if (_closed || _captionUrl != url) return;
        streamed = await httpClient.send(
          http.Request('GET', target)..followRedirects = false,
        );
        final location = streamed.headers['location'];
        if (!streamed.isRedirect || location == null) break;
        await streamed.stream.drain<void>();
        target = target.resolve(location);
        if (hops >= 5 ||
            !{'http', 'https'}.contains(target.scheme) ||
            target.userInfo.isNotEmpty) {
          throw const FormatException('Invalid subtitle redirect.');
        }
      }
      final response = await http.Response.fromStream(streamed);
      if (response.statusCode != 200) {
        throw http.ClientException('HTTP ${response.statusCode}', url);
      }
      final cues = WebVtt.parse(utf8.decode(response.bodyBytes));
      if (_closed || _captionUrl != url) return;
      captions = cues;
    } on Exception {
      if (_closed || _captionUrl != url) return;
      notice = (PlayerNotice.subtitleFailed, null);
      diagnostics?.note(DiagnosticsNote.subtitleLoadFailed);
    }
    notifyListeners();
  }

  void _countPlayed() {
    final now = _elapsed();
    if (playback.status.playing) {
      _playedSeconds += _seconds(now - _lastTick);
    }
    _lastTick = now;
  }

  void _updatePlayback(PlaybackState _) {
    if (_closed || !_opened) return;
    final next = player.state;
    final previous = playback;
    _countPlayed();
    playback = next;
    final moved = next.timeline != previous.timeline;
    if (moved) {
      _hasTimeline = true;
      position = _offset + _seconds(next.timeline.position);
    }
    if (next.status.playing != previous.status.playing ||
        (ended && (previous.phase != PlaybackPhase.ended || moved))) {
      _report();
    }
    _syncRest();
    if (next.phase == PlaybackPhase.ready &&
        previous.phase != PlaybackPhase.ready) {
      diagnostics?.playing();
    }
    if (next.phase == PlaybackPhase.error && !_sourceFailed) {
      diagnostics?.failed(_engineError ?? ErrorDiagnostics.unknown);
      _engineError = null;
      _fallback(next);
    }
    notifyListeners();
  }

  /// How long the engine may buffer with neither the picture nor what it has
  /// loaded moving before the server counts as not answering: mpv waits on a
  /// quiet connection for good.
  static const stallLimit = Duration(seconds: 60);

  /// How long such a stall goes before the spinner says it waits.
  static const stallNotice = Duration(seconds: 10);

  void _watchStall() {
    final was = waiting;
    _checkStall();
    waiting =
        _stalled && error == null && _elapsed() - _stallSince >= stallNotice;
    if (waiting != was) notifyListeners();
  }

  /// Whether the last check found it buffering with nothing moving.
  var _stalled = false;

  void _checkStall() {
    final now = _elapsed();
    final buffering =
        _opened &&
        _hasTimeline &&
        !_closed &&
        !busy &&
        !_sourceFailed &&
        error == null &&
        playback.phase == PlaybackPhase.buffering &&
        // Paused by the viewer, it isn't waiting to play.
        playback.status.wantsPlay;
    final mark = (playback.timeline.position, playback.timeline.buffered);
    if (!buffering || mark != _stallMark) {
      _stallMark = mark;
      _stallSince = now;
      _stalled = false;
      return;
    }
    _stalled = true;
    if (now - _stallSince < stallLimit) return;
    diagnostics?.failed(ErrorDiagnostics.unknown);
    _sourceFailed = true;
    _request++;
    error = const PlaybackServerUnavailable();
    unawaited(_command(player.pause));
    _report();
    notifyListeners();
  }

  void _fallback(PlaybackState failed) {
    final lost = plan;
    if (lost == null) return;
    _sourceFailed = true;
    if (failed.serverUnavailable) {
      _request++;
      busy = false;
      error = const PlaybackServerUnavailable();
      return;
    }
    _failed.add(lost.method);
    unawaited(
      _ask(
        at: position,
        forceReload: true,
        lost: lost,
        reason: AttemptReason.fallback,
      ),
    );
  }

  @override
  Future<void> retry() {
    if (_closed || busy || refused) return Future<void>.value();
    _failed.clear();
    return _ask(
      at: _opened ? position : startAt,
      forceReload: true,
      reason: AttemptReason.retry,
    );
  }

  @override
  Future<void> togglePlay() async {
    if (_closed || !_opened || busy || error != null) return;
    if (ended) {
      await seek(0);
      if (!_closed && error == null) await _command(player.play);
      return;
    }
    if (_closed || error != null) return;
    // What the viewer asked for, so a press while it stalls pauses.
    if (playback.status.wantsPlay && !ended) {
      await _command(player.pause);
    } else {
      await _command(player.play);
    }
  }

  @override
  Future<void> skip(int seconds) => seek(position + seconds);

  @override
  Future<void> seek(double seconds) {
    if (!_canChange) return Future<void>.value();
    _skipped = null;
    return _move(seconds);
  }

  @override
  Future<void> skipSegment(MediaSegment segment) {
    if (!_canChange) return Future<void>.value();
    _skipped = (segment.kind, segment.start, segment.end);
    return _move(segment.end);
  }

  Future<void> _move(double seconds) async {
    final answer = plan!;
    final length = duration;
    if (!seconds.isFinite || length <= 0) return;
    final target = seconds.clamp(0.0, max(0.0, length - 1)).toDouble();
    if (answer.method == PlaybackMethod.direct || answer.hls) {
      final request = ++_request;
      final moved = await _command(
        () => player.seekTo(_duration(max(0, target - _offset))),
      );
      if (!_current(request) || !moved) return;
      position = target;
    } else if (answer.method == PlaybackMethod.remux) {
      if (!await _seekStream(answer, target)) return;
    } else {
      await _ask(at: target, nearest: true, forceReload: true, seek: true);
    }
    if (!_closed) {
      _report();
      notifyListeners();
    }
  }

  Future<bool> _seekStream(PlaybackStart answer, double target) async {
    final request = ++_request;
    final autoplay = playback.status.wantsPlay || ended;
    busy = true;
    notice = null;
    notifyListeners();
    try {
      final seek = await api.playback.seek(
        PlaybackSeekInput(
          itemId: itemId,
          sessionId: sessionId,
          audio: answer.audio?.index ?? 0,
          position: target,
          snap: PlaybackSnap.nearest,
          audioCodecs: device.streamAudio,
          maxAudioChannels: device.maxAudioChannels,
        ),
      );
      if (!_current(request)) return false;
      await _load(
        _serverUrl(seek.url),
        seek.offset,
        0,
        _tracks(answer, seek.offset),
        autoplay: autoplay,
      );
      return _current(request);
    } catch (failure) {
      if (_current(request)) {
        await _handleRequestFailure(failure, seek: true);
      }
      return false;
    } finally {
      if (_current(request)) {
        busy = false;
        notifyListeners();
      }
    }
  }

  bool get _canChange => !_closed && _opened && !busy && error == null;

  @override
  Future<void> pickAudio(AudioTrack track) {
    if (!_canChange || track.index == plan?.audio?.index) {
      return Future<void>.value();
    }
    _remember(audio: track.index);
    return _ask(
      at: position,
      reason: AttemptReason.audioChange,
      picks: (
        audio: track.index,
        subtitle: _picks.subtitle,
        quality: _picks.quality,
      ),
    );
  }

  @override
  Future<void> pickSubtitle(SubtitleTrack? track) {
    if (!_canChange || track?.id == plan?.subtitle?.id) {
      return Future<void>.value();
    }
    final pick = SubtitlePick(trackId: track?.id);
    _remember(subtitle: pick);
    if (track != null && track.delivery != SubtitleDelivery.webvtt) {
      _failed.remove(PlaybackMethod.transcode);
    }
    return _ask(
      at: position,
      reason: AttemptReason.subtitleChange,
      picks: (audio: _picks.audio, subtitle: pick, quality: _picks.quality),
    );
  }

  Future<void> pickQuality(String quality) {
    if (!_canChange || quality == plan?.quality) return Future<void>.value();
    if (quality != PlaybackQuality.original) {
      _failed.remove(PlaybackMethod.transcode);
    }
    return _ask(
      at: position,
      reason: AttemptReason.qualityChange,
      picks: (audio: _picks.audio, subtitle: _picks.subtitle, quality: quality),
    );
  }

  void _remember({int? audio, SubtitlePick? subtitle}) {
    _savingPicks = _savingPicks.then((_) async {
      if (_closed) return;
      try {
        await api.playback.pickTracks(itemId, audio: audio, subtitle: subtitle);
      } on Exception {
        // This sitting still uses the explicit pick on playback.start.
      }
    });
  }

  Future<bool> _command(Future<void> Function() command) async {
    try {
      await command();
      return true;
    } on Exception catch (failure) {
      if (!_closed) {
        notice = (PlayerNotice.switchFailed, failure);
        notifyListeners();
      }
      return false;
    }
  }

  @override
  void dismissNotice() {
    notice = null;
    notifyListeners();
  }

  /// Whether the app is out of sight: in the background, behind the lock
  /// screen, or gone, and not in the small window. Away with nothing
  /// playing, the player counts as gone until it plays or shows again; away
  /// and playing, as background audio does, it stays.
  void setAway(bool away) {
    if (_closed || away == _away) return;
    _away = away;
    _syncRest();
  }

  void _syncRest() {
    if (_closed) return;
    final resting = _away && !playback.status.wantsPlay;
    _presence.hold = !resting;
    if (resting == _resting) return;
    _resting = resting;
    // A closing report while it rests, and one that opens the session again
    // after.
    _report();
  }

  void _report({bool closed = false}) {
    if (!_opened) return;
    final closing = closed || _resting;
    _lastReport = _elapsed();
    final length = duration;
    _queuedReport = PlaybackReportInput(
      positionSeconds: max(0, position),
      durationSeconds: length > 0 ? length : null,
      sessionId: sessionId,
      playedSeconds: _playedSeconds,
      paused: closing || !playback.status.playing,
      closed: closing ? true : null,
    );
    _sending ??= Future<void>.microtask(_sendReports);
  }

  Future<void> _sendReports() async {
    while (_queuedReport != null) {
      final report = _queuedReport!;
      _queuedReport = null;
      try {
        await api.playback.report(
          itemId,
          positionSeconds: report.positionSeconds,
          durationSeconds: report.durationSeconds,
          sessionId: report.sessionId,
          playedSeconds: report.playedSeconds,
          paused: report.paused,
          closed: report.closed,
        );
      } on Exception {
        // The next report includes the whole sitting's watch time.
      }
    }
    _sending = null;
  }

  @override
  Future<void> close() => _closing ??= _close();

  Future<void> _close() async {
    _closed = true;
    _presence.close();
    _timer?.cancel();
    unawaited(_listener?.cancel());
    unawaited(_diagnosed?.cancel());
    unawaited(_trickplay?.cancel());
    diagnostics?.closed();
    _countPlayed();
    try {
      await player.dispose();
    } finally {
      _report(closed: true);
      await _sending;
    }
  }

  @override
  void dispose() {
    unawaited(close());
    super.dispose();
  }
}

class PlaybackServerUnavailable implements Exception {
  const PlaybackServerUnavailable();
}

class PlaybackStoppedByAdmin implements Exception {
  const PlaybackStoppedByAdmin({this.reason});

  final String? reason;
}

bool _sameSource(PlaybackStart previous, PlaybackStart next) {
  if (previous.method != next.method || previous.hls != next.hls) return false;
  if (next.method == PlaybackMethod.direct) return true;
  String? burned(PlaybackStart plan) =>
      plan.subtitleMode == PlaybackSubtitleMode.burnIn
      ? plan.subtitle?.id
      : null;
  return previous.audio?.index == next.audio?.index &&
      previous.quality == next.quality &&
      previous.convertedAudio == next.convertedAudio &&
      previous.convertedVideo == next.convertedVideo &&
      burned(previous) == burned(next);
}

double _seconds(Duration duration) =>
    duration.inMicroseconds / Duration.microsecondsPerSecond;

Duration _duration(double seconds) =>
    Duration(milliseconds: (seconds * 1000).round());

String _sessionId() {
  final random = Random.secure();
  final bytes = List.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes
      .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
      .join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-'
      '${hex.substring(16, 20)}-${hex.substring(20)}';
}

extension on Stopwatch {
  Duration elapsedNow() => elapsed;
}
