import 'dart:async';
import 'dart:ffi';
import 'dart:io' show Platform;

import 'package:ffi/ffi.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../../platform/player.g.dart' as wire;
import '../playback_relay.dart';
import '../player.dart';
import '../player_events.dart';
import 'mpv_ffi.dart';
import 'mpv_state.dart';
import 'mpv_video.dart';

/// libmpv on Linux and Windows, drawn into a Flutter texture. The runner owns
/// the GPU/render context and Flutter texture; this side owns the mpv handle,
/// its options, and its events, routing authenticated HTTP requests through
/// [PlaybackRelay] so credentials never leave the server's origin and OS TLS
/// certificates work without bundling a separate CA store.
final class DesktopMpvPlayer implements TexturePlayer {
  DesktopMpvPlayer([
    this._softwareDecoders = false,
    this._subtitles = const PlayerSubtitles(),
  ]);

  static final RegExp _httpError = RegExp(r'\bHTTP error (\d{3})\b');
  static final RegExp _connectionError = RegExp(
    'Connection refused|Connection timed out|Network is unreachable|'
    'No route to host|Failed to resolve hostname',
    caseSensitive: false,
  );

  final bool _softwareDecoders;
  final PlayerSubtitles _subtitles;
  final StreamController<PlaybackState> _updates =
      StreamController<PlaybackState>.broadcast();
  final StreamController<wire.DiagnosticsMessage> _diagnostics =
      StreamController<wire.DiagnosticsMessage>.broadcast();
  final ValueNotifier<int?> _texture = ValueNotifier<int?>(null);

  PlaybackState _state = const PlaybackState();
  MpvClient? _client;
  PlaybackRelay? _relay;
  NativeCallable<Void Function(Pointer<Void>)>? _wakeup;
  int? _textureId;
  Timer? _ticker;
  VideoFit _fit = VideoFit.contain;
  int? _viewportWidth;
  int? _viewportHeight;

  /// Counts opens, so a slow one that a newer open replaced can't touch the
  /// state the newer one owns.
  int _generation = 0;
  bool _disposed = false;

  bool _loaded = false;
  bool _started = false;
  bool _ended = false;
  bool _wantPause = true;
  int? _seekOnLoad;
  String? _sidecarUrl;
  SourceTracks? _plan;
  String? _error;
  bool _serverUnavailable = false;
  int? _httpStatus;
  wire.StateMessage? _lastState;
  wire.TimelineMessage? _lastTimeline;
  wire.TracksMessage? _lastTracks;
  wire.VideoMessage? _lastVideo;

  @override
  PlaybackState get state => _state;

  @override
  late final Stream<PlaybackState> states = Stream.multi((listener) {
    listener.add(_state);
    final subscription = _updates.stream.listen(
      listener.add,
      onDone: listener.close,
    );
    listener.onCancel = subscription.cancel;
  }, isBroadcast: true);

  @override
  Stream<wire.DiagnosticsMessage> get diagnostics => _diagnostics.stream;

  @override
  ValueListenable<int?> get videoTexture => _texture;

  /// Runs opens and the close in turn: a newer open must not destroy the mpv
  /// handle an older one is still setting up.
  Future<void> _busy = Future<void>.value();

  @override
  Future<void> open(
    String url, {
    Map<String, String> headers = const {},
    Duration startPosition = Duration.zero,
    PlayerSourceKind? kind,
    SourceTracks? tracks,
    bool autoplay = true,
  }) {
    if (_disposed) {
      return Future<void>.error(StateError('Player has been disposed.'));
    }
    return _inTurn(
      () => _open(
        url,
        headers: headers,
        startPosition: startPosition,
        tracks: tracks,
        autoplay: autoplay,
      ),
    );
  }

  Future<void> _open(
    String url, {
    required Map<String, String> headers,
    required Duration startPosition,
    required SourceTracks? tracks,
    required bool autoplay,
  }) async {
    if (_disposed) return;
    final generation = ++_generation;
    await _close();
    if (_disposed) return;
    _update(
      const PlaybackState(
        engine: PlayerEngine.mpv,
        status: (
          phase: PlaybackPhase.buffering,
          playing: false,
          wantsPlay: false,
          message: null,
        ),
      ),
    );
    if (headers.isNotEmpty) {
      final relay = await PlaybackRelay.open(Uri.parse(url), headers);
      if (_disposed || generation != _generation) {
        relay.close();
        return;
      }
      _relay = relay;
    }
    final mediaUrl = _relay?.url(url) ?? url;
    final subtitleUrl = tracks?.subtitleUrl;
    _plan = tracks;
    _sidecarUrl = subtitleUrl == null
        ? null
        : _relay?.url(subtitleUrl) ?? subtitleUrl;
    _seekOnLoad = null;
    _wantPause = !autoplay;
    _error = null;
    _serverUnavailable = false;
    _httpStatus = null;
    _lastState = null;
    _lastTimeline = null;
    _lastTracks = null;
    _lastVideo = null;
    final client = MpvClient(MpvBindings.instance);
    _client = client;
    try {
      _configure(client, startAt: startPosition);
      final status = client.initialize();
      if (status < 0) throw _MpvFailure(status, 'initialize');
      // Properties work from here, unlike before initialize.
      _applyFit(client);
      client.observeProperty('track-list', MpvFormat.node);
      client.requestLogMessages('warn');
      final wakeup = NativeCallable<Void Function(Pointer<Void>)>.listener(
        (Pointer<Void> _) => _drain(),
      );
      _wakeup = wakeup;
      client.setWakeupCallback(wakeup);
      final textureId = await MpvVideo.create(
        handle: client.handle.address,
        width: _viewportWidth ?? 1280,
        height: _viewportHeight ?? 720,
      );
      if (_disposed ||
          generation != _generation ||
          !identical(_client, client)) {
        // A newer open took over while the runner made the texture.
        await MpvVideo.dispose(textureId);
        return;
      }
      _textureId = textureId;
      _texture.value = textureId;
      client.command(['loadfile', mediaUrl, 'replace']);
      _ticker = Timer.periodic(
        const Duration(milliseconds: 250),
        (_) => _publishPlayback(client),
      );
    } on Object catch (_) {
      if (generation != _generation || _disposed) return;
      await _close();
      _fail('Could not open the player.');
    }
  }

  @override
  Future<void> play() async {
    _wantPause = false;
    final client = _client;
    if (client == null) return;
    if (_ended || client.getFlag('eof-reached') == true) {
      client.command(['seek', '0', 'absolute+exact']);
      _ended = false;
      _started = false;
    }
    client.setPropertyString('pause', 'no');
    _publishPlayback(client);
  }

  @override
  Future<void> pause() async {
    _wantPause = true;
    final client = _client;
    if (client == null) return;
    client.setPropertyString('pause', 'yes');
    _publishPlayback(client);
  }

  @override
  Future<void> seekTo(Duration position) async {
    final client = _client;
    if (client == null) return;
    final milliseconds = position.inMilliseconds.clamp(0, 1 << 40);
    if (_loaded) {
      _seek(client, milliseconds);
    } else {
      _seekOnLoad = milliseconds;
    }
  }

  @override
  Future<void> setRate(double rate) async {
    final client = _client;
    if (client == null) return;
    client.setPropertyDouble('speed', rate);
  }

  @override
  Future<void> selectAudioTrack(String? id) async {
    final client = _client;
    if (client == null) return;
    client.setPropertyString('aid', _trackSelector(id));
  }

  @override
  Future<void> selectSubtitleTrack(String? id) async {
    final client = _client;
    if (client == null) return;
    client.setPropertyString('sid', _trackSelector(id));
  }

  @override
  Future<void> setSourceTracks(SourceTracks tracks) async {
    final client = _client;
    if (client == null) return;
    _plan = tracks;
    client.setPropertyString('sub-delay', '${-tracks.subtitleOffset}');
    final subtitleUrl = tracks.subtitleUrl;
    _changeSidecar(
      client,
      subtitleUrl == null ? null : _relay?.url(subtitleUrl) ?? subtitleUrl,
    );
    _publishTracks(client);
  }

  @override
  Future<void> setSubtitleUrl(String? url) async {
    final client = _client;
    if (client == null) return;
    _changeSidecar(client, url == null ? null : _relay?.url(url) ?? url);
  }

  @override
  Future<void> setVideoFit(VideoFit fit) async {
    _fit = fit;
    final client = _client;
    if (client == null) return;
    _applyFit(client);
  }

  @override
  Future<void> setVideoViewport(Rect? bounds) async {
    if (bounds == null) return;
    final width = bounds.width.round();
    final height = bounds.height.round();
    if (width <= 0 || height <= 0) return;
    if (width == _viewportWidth && height == _viewportHeight) return;
    _viewportWidth = width;
    _viewportHeight = height;
    final textureId = _textureId;
    if (textureId == null) return;
    try {
      await MpvVideo.resize(textureId, width, height);
    } on Exception {
      // The runner is going away; the next open sizes the picture again.
    }
  }

  @override
  Future<void> dispose() {
    if (_disposed) return Future<void>.value();
    _disposed = true;
    _generation++;
    return _inTurn(() async {
      await _close();
      _state = const PlaybackState();
      unawaited(_updates.close());
      unawaited(_diagnostics.close());
      _texture.dispose();
    });
  }

  Future<T> _inTurn<T>(Future<T> Function() work) {
    final result = _busy.then((_) => work());
    _busy = result.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return result;
  }

  void _configure(MpvClient client, {required Duration startAt}) {
    final start = startAt.isNegative ? Duration.zero : startAt;
    final background = Color(_subtitles.background);
    final hasBackground = background.a > 0;
    final options = <(String, String)>[
      // The runner creates the render context, which the libmpv output draws
      // through.
      ('vo', 'libmpv'),
      ('hwdec', _softwareDecoders ? 'no' : 'auto-safe'),
      ('hwdec-codecs', 'all'),
      ('hwdec-software-fallback', 'yes'),
      // A desktop with no sound server or headless runner still plays: null
      // comes last, so a real output wins wherever there is one.
      ('ao', Platform.isWindows ? 'wasapi,null' : 'pipewire,pulse,alsa,null'),
      // mpv has no window here, and no title to keep rewriting.
      ('title', 'mpv'),
      ('pause', _wantPause ? 'yes' : 'no'),
      ('start', '${start.inMilliseconds / 1000}'),
      // Tracks only as picked. Subtitles start off and nothing is found next
      // to the file.
      ('sid', 'no'),
      ('sub-auto', 'no'),
      ('sub-delay', '${-(_plan?.subtitleOffset ?? 0)}'),
      ('sub-scale-with-window', 'yes'),
      ('sub-scale', '${_subtitles.scale}'),
      ('sub-color', _mpvColor(_subtitles.color)),
      ('sub-back-color', _mpvColor(_subtitles.background)),
      (
        'sub-border-style',
        hasBackground ? 'background-box' : 'outline-and-shadow',
      ),
      if (!hasBackground) ..._subtitleEdgeOptions(_subtitles.edge),
      // Pause on the last frame at the end rather than unloading the file, so
      // a seek still works.
      ('keep-open', 'yes'),
      ('cache', 'yes'),
      ('cache-pause-initial', 'yes'),
      // Matinee opens only its own server's URLs, and reads no config file or
      // script.
      ('config', 'no'),
      ('tls-verify', 'yes'),
      ('demuxer-max-bytes', '64MiB'),
      ('demuxer-max-back-bytes', '32MiB'),
      ('keepaspect', _fit == VideoFit.fill ? 'no' : 'yes'),
      ('panscan', _fit == VideoFit.cover ? '1.0' : '0.0'),
    ];
    for (final (name, value) in options) {
      client.setOption(name, value);
    }
  }

  static List<(String, String)> _subtitleEdgeOptions(
    wire.SubtitleEdgeMessage edge,
  ) => switch (edge) {
    wire.SubtitleEdgeMessage.none => const [
      ('sub-border-size', '0'),
      ('sub-shadow-offset', '0'),
    ],
    wire.SubtitleEdgeMessage.outline => const [
      ('sub-border-size', '3'),
      ('sub-shadow-offset', '0'),
    ],
    wire.SubtitleEdgeMessage.shadow => const [
      ('sub-border-size', '1.5'),
      ('sub-shadow-offset', '2'),
    ],
  };

  void _applyFit(MpvClient client) {
    client.setPropertyFlag('keepaspect', _fit != VideoFit.fill);
    client.setPropertyDouble('panscan', _fit == VideoFit.cover ? 1 : 0);
  }

  /// mpv's colors are `#AARRGGBB`; the app keeps them as ARGB ints.
  static String _mpvColor(int argb) =>
      '#${argb.toRadixString(16).padLeft(8, '0')}';

  Future<void> _close() async {
    _ticker?.cancel();
    _ticker = null;
    final client = _client;
    final textureId = _textureId;
    final relay = _relay;
    _client = null;
    _textureId = null;
    _relay = null;
    if (_texture.value != null) _texture.value = null;
    final wakeup = _wakeup;
    _wakeup = null;
    if (client != null) client.setWakeupCallback(null);
    wakeup?.close();
    if (textureId != null) {
      try {
        // The runner frees mpv's render context first: it must not outlive
        // the handle.
        await MpvVideo.dispose(textureId);
      } on Exception {
        // The runner is going away with the window.
      }
    }
    client?.destroy();
    relay?.close();
    _loaded = false;
    _started = false;
    _ended = false;
    _seekOnLoad = null;
  }

  void _drain() {
    final client = _client;
    if (client == null) return;
    while (identical(_client, client)) {
      final event = client.nextEvent();
      if (event == null) return;
      _handle(client, event);
    }
  }

  void _handle(MpvClient client, Pointer<MpvEvent> event) {
    switch (event.ref.eventId) {
      case MpvEventId.startFile:
        _loaded = false;
        _started = false;
        _ended = false;
        _serverUnavailable = false;
        _httpStatus = null;
      case MpvEventId.fileLoaded:
        _loaded = true;
        final position = _seekOnLoad;
        if (position != null) {
          _seek(client, position);
          _seekOnLoad = null;
        }
        final sidecar = _sidecarUrl;
        if (sidecar != null) client.command(['sub-add', sidecar, 'select']);
        _publishTracks(client);
      case MpvEventId.playbackRestart:
        _started = true;
        _serverUnavailable = false;
      case MpvEventId.endFile:
        final data = event.ref.data;
        if (data.address == 0) break;
        final end = data.cast<MpvEventEndFile>().ref;
        if (end.reason == MpvEndFileReason.error) {
          _diagnostics.add(
            wire.DiagnosticsMessage(
              error: wire.ErrorDiagnosticsMessage(
                code: end.error,
                name: mpvErrorName(end.error),
                type: 'mpv',
                httpStatus: _httpStatus,
                causes: const [],
              ),
            ),
          );
          _fail(
            client.errorString(end.error) ?? 'mpv could not play this source.',
            unreachable: _serverUnavailable,
          );
          return;
        }
        if (end.reason == MpvEndFileReason.eof) _ended = true;
      case MpvEventId.logMessage:
        _log(event.ref.data);
      case MpvEventId.propertyChange:
        final data = event.ref.data;
        if (data.address == 0) break;
        final property = data.cast<MpvEventProperty>().ref;
        if (property.name.address == 0) break;
        if (property.name.toDartString() == 'track-list') {
          _publishTracks(client);
        }
    }
    _publishPlayback(client);
  }

  /// FFmpeg's own log carries the HTTP status or connection failure that
  /// libmpv reports only as a generic loading error at the end.
  void _log(Pointer<Void> data) {
    if (data.address == 0) return;
    final message = data.cast<MpvEventLogMessage>().ref;
    if (message.prefix.address == 0 || message.text.address == 0) return;
    final text = message.text.toDartString();
    final http = _httpError.firstMatch(text);
    if (http != null) {
      _httpStatus = int.tryParse(http.group(1)!);
      _serverUnavailable = _httpStatus == 502 || _httpStatus == 504;
    } else if (_connectionError.hasMatch(text)) {
      _serverUnavailable = true;
    }
  }

  void _changeSidecar(MpvClient client, String? url) {
    if (_loaded) {
      final previous = _sidecarId(client);
      if (url != _sidecarUrl) {
        if (previous != null) client.command(['sub-remove', previous]);
        if (url != null) client.command(['sub-add', url, 'select']);
      } else if (previous != null) {
        client.setPropertyString('sid', previous);
      }
    }
    _sidecarUrl = url;
  }

  String? _sidecarId(MpvClient client) {
    final url = _sidecarUrl;
    if (url == null) return null;
    for (final track in parseMpvTracks(client.getString('track-list'))) {
      if (track.type == 'sub' &&
          track.external &&
          track.externalFilename == url) {
        return '${track.id}';
      }
    }
    return null;
  }

  void _seek(MpvClient client, int positionMs) {
    client.command([
      'seek',
      '${positionMs.clamp(0, 1 << 40) / 1000}',
      'absolute+exact',
    ]);
    _ended = false;
    _started = false;
    // EOF pauses mpv internally. Seeking away from it should keep the
    // viewer's intent.
    client.setPropertyString('pause', _wantPause ? 'yes' : 'no');
  }

  void _publishPlayback(MpvClient client) {
    if (!identical(_client, client) || _error != null) return;
    final eof = _ended || client.getFlag('eof-reached') == true;
    final phase = mpvPhase(
      ended: eof,
      started: _started,
      seeking: client.getFlag('seeking') == true,
      pausedForCache: client.getFlag('paused-for-cache') == true,
    );
    _publishState(
      wire.StateMessage(
        phase: switch (phase) {
          PlaybackPhase.ended => wire.PhaseMessage.ended,
          PlaybackPhase.buffering => wire.PhaseMessage.buffering,
          PlaybackPhase.ready => wire.PhaseMessage.ready,
          PlaybackPhase.idle => wire.PhaseMessage.idle,
          PlaybackPhase.error => wire.PhaseMessage.error,
        },
        // The viewer's pause, not mpv's own while it waits on the cache.
        playing:
            phase == PlaybackPhase.ready && client.getFlag('pause') == false,
        wantsPlay: !_wantPause,
        serverUnavailable: false,
      ),
    );
    if (!_loaded) return;
    _publishTimeline(
      wire.TimelineMessage(
        positionMs: mpvMilliseconds(client.getDouble('time-pos')) ?? 0,
        durationMs: mpvMilliseconds(client.getDouble('duration')),
        bufferedMs: mpvMilliseconds(client.getDouble('demuxer-cache-time')),
      ),
    );
    final width = client.getInt('width');
    final height = client.getInt('height');
    if (width == null || width <= 0 || height == null || height <= 0) return;
    final frameRate = client.getDouble('container-fps');
    _publishVideo(
      wire.VideoMessage(
        width: width,
        height: height,
        frameRate: frameRate != null && frameRate.isFinite && frameRate > 0
            ? frameRate
            : null,
      ),
    );
  }

  void _publishTracks(MpvClient client) {
    final tracks = parseMpvTracks(client.getString('track-list'));
    final plan = _plan;
    if (_loaded && plan != null) {
      final audio = [
        for (final track in tracks)
          if (track.type == 'audio') track,
      ];
      final subtitles = [
        for (final track in tracks)
          if (track.type == 'sub') track,
      ];
      final sound = audioSelection(audio, plan.audioIndex);
      if (sound != null) client.setPropertyString('aid', sound);
      final subtitle = subtitleSelection(
        subtitles,
        plan.subtitleIndex,
        sidecar: plan.subtitleUrl != null,
      );
      if (subtitle != null) client.setPropertyString('sid', subtitle);
    }
    final message = wire.TracksMessage(
      audio: [
        for (final track in tracks)
          if (track.type == 'audio') _trackMessage(track),
      ],
      subtitles: [
        for (final track in tracks)
          if (track.type == 'sub') _trackMessage(track),
      ],
    );
    if (message == _lastTracks) return;
    _lastTracks = message;
    _update(reducePlayback(_state, PlayerEvent.fromMessage(message)));
  }

  static wire.TrackMessage _trackMessage(MpvTrack track) => wire.TrackMessage(
    id: '${track.id}',
    language: _trimmed(track.language),
    title: _trimmed(track.title),
    codec: _trimmed(track.codec),
    isDefault: track.isDefault,
    isForced: track.isForced,
    selected: track.selected,
  );

  static String? _trimmed(String? value) {
    final text = value?.trim();
    return text == null || text.isEmpty ? null : text;
  }

  static String _trackSelector(String? id) {
    if (id == null) return 'no';
    final number = int.tryParse(id);
    if (number == null) {
      throw PlatformException(code: 'track', message: 'Unknown track $id.');
    }
    return '$number';
  }

  void _publishState(wire.StateMessage message) {
    if (message == _lastState) return;
    _lastState = message;
    _update(reducePlayback(_state, PlayerEvent.fromMessage(message)));
  }

  void _publishTimeline(wire.TimelineMessage message) {
    if (message == _lastTimeline) return;
    _lastTimeline = message;
    _update(reducePlayback(_state, PlayerEvent.fromMessage(message)));
  }

  void _publishVideo(wire.VideoMessage message) {
    if (message == _lastVideo) return;
    _lastVideo = message;
    _update(reducePlayback(_state, PlayerEvent.fromMessage(message)));
  }

  void _fail(String message, {bool unreachable = false}) {
    if (_error != null) return;
    _error = message;
    _client?.setPropertyString('pause', 'yes');
    _publishState(
      wire.StateMessage(
        phase: wire.PhaseMessage.error,
        playing: false,
        wantsPlay: false,
        message: message,
        serverUnavailable: unreachable,
      ),
    );
  }

  void _update(PlaybackState next) {
    _state = next;
    if (!_updates.isClosed) _updates.add(next);
  }
}

/// mpv's failure from a call, for an open that ends before it plays.
class _MpvFailure implements Exception {
  const _MpvFailure(this.code, this.what);

  final int code;
  final String what;

  @override
  String toString() => 'mpv could not $what ($code).';
}
