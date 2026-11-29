import 'dart:async';

import 'package:flutter/foundation.dart'
    show TargetPlatform, ValueListenable, defaultTargetPlatform;
import 'package:flutter/services.dart';

import '../platform/player.g.dart' as wire;
import 'mpv/mpv_player.dart';
import 'playback_relay.dart';
import 'player_events.dart';
import 'player_state.dart';

export 'player_state.dart';

part 'pigeon_player.dart';

enum PlayerSourceKind { file, mp4, hls }

/// The server's track picks, expressed in the original file's stream IDs.
class SourceTracks {
  const SourceTracks({
    this.audioIndex,
    this.audioOrdinal,
    this.subtitleIndex,
    this.subtitleUrl,
    this.subtitleOffset = 0,
  });

  final int? audioIndex;
  final int? audioOrdinal;
  final int? subtitleIndex;
  final String? subtitleUrl;
  final double subtitleOffset;
}

/// How the engine draws subtitles, from Settings: the app's own size,
/// colors (ARGB), and edge, or with [system] the system's caption style.
class PlayerSubtitles {
  const PlayerSubtitles({
    this.scale = 1,
    this.system = false,
    this.color = 0xFFFFFFFF,
    this.background = 0x73000000,
    this.edge = wire.SubtitleEdgeMessage.shadow,
  });

  final double scale;
  final bool system;
  final int color;
  final int background;
  final wire.SubtitleEdgeMessage edge;
}

/// Android has one active native player per activity. Opening a source
/// replaces any previous session, including one owned by another [Player].
abstract class Player {
  /// [softwareDecoders] tries the device's software decoders first, as the
  /// Decoders setting asks. [subtitles] is the look of the subtitles the
  /// engine draws: mpv takes only its size.
  factory Player({
    PlayerEngine engine = PlayerEngine.mpv,
    bool softwareDecoders = false,
    PlayerSubtitles subtitles = const PlayerSubtitles(),
  }) =>
      defaultTargetPlatform == TargetPlatform.linux ||
          defaultTargetPlatform == TargetPlatform.windows
      // Linux and Windows play through libmpv into a Flutter texture; macOS
      // uses the Pigeon MPVKit layer behind the Flutter view, like iOS.
      ? DesktopMpvPlayer(softwareDecoders, subtitles)
      : _PigeonPlayer(engine, softwareDecoders, subtitles);

  PlaybackState get state;

  /// Each new subscription starts with the current state.
  Stream<PlaybackState> get states;

  /// What the engine says for the playback report: its errors, each before
  /// the error state it explains, and Media3's tracks and decoders.
  Stream<wire.DiagnosticsMessage> get diagnostics;

  /// Opens and starts playing. A new open clears the previous source's state.
  Future<void> open(
    String url, {
    Map<String, String> headers = const {},
    Duration startPosition = Duration.zero,
    PlayerSourceKind? kind,
    SourceTracks? tracks,
    bool autoplay = true,
  });
  Future<void> play();
  Future<void> pause();
  Future<void> seekTo(Duration position);
  Future<void> setRate(double rate);

  /// Track IDs come from [state] and are valid for the current source.
  /// Passing null disables that track type.
  Future<void> selectAudioTrack(String? id);
  Future<void> selectSubtitleTrack(String? id);
  Future<void> setSourceTracks(SourceTracks tracks);

  /// Passing null removes the attached sidecar.
  Future<void> setSubtitleUrl(String? url);
  Future<void> setVideoFit(VideoFit fit);

  /// Used by VideoView. Bounds are relative to the Flutter view in physical
  /// pixels. Null hides the native surfaces. The bounds outlive [open], so a
  /// VideoView that was laid out first still places the video.
  Future<void> setVideoViewport(Rect? bounds);

  Future<void> dispose();
}

/// A player whose picture is a Flutter texture, which the app draws, rather
/// than a native surface beneath the Flutter view. Linux and Windows use this.
abstract interface class TexturePlayer implements Player {
  /// The texture the picture draws into, once a source is open; null while
  /// nothing is.
  ValueListenable<int?> get videoTexture;
}
