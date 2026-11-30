import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

import '../api/matinee_api.dart';
import '../kit/kit.dart';
import '../l10n/app_localizations.dart';
import '../media/format.dart';
import 'playback_session.dart';
import 'player.dart';

typedef StatsRow = ({String label, String value});

/// What plays and how, over the picture, as the web's playback stats: the
/// method and why, bitrates, dynamic range, what the engine decodes, and
/// for an encode what the server encodes with. Most rows come from the
/// server's plan and the file's probe; the engine adds the buffer and the
/// picture it decodes. It counts no dropped frames, since neither engine
/// says.
class PlaybackStats extends StatefulWidget {
  const PlaybackStats({
    super.key,
    required this.session,
    required this.onClose,
  });

  final PlaybackSession session;
  final VoidCallback onClose;

  @override
  State<PlaybackStats> createState() => _PlaybackStatsState();
}

class _PlaybackStatsState extends State<PlaybackStats> {
  StreamSubscription<SessionStream?>? _stream;

  /// What the server encodes with, while it encodes.
  SessionStream? _server;

  @override
  void initState() {
    super.initState();
    final session = widget.session;
    _stream = session.api.playback
        .stream(session.sessionId)
        .listen(
          (stream) {
            if (mounted) setState(() => _server = stream);
          },
          // The rows from the plan still show.
          onError: (Object _) {},
          cancelOnError: true,
        );
  }

  @override
  void dispose() {
    unawaited(_stream?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final plan = widget.session.plan;
    if (plan == null) return const SizedBox.shrink();
    final groups = playbackStatsRows(l, widget.session, plan, _server);
    const white = Color(0xFFFFFFFF);
    final faint = white.withValues(alpha: .65);
    return Align(
      alignment: AlignmentDirectional.topEnd,
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 64, 12, 12),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: Semantics(
              container: true,
              label: l.playerStats,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: const Color(0xD9000000),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Stack(
                  children: [
                    SingleChildScrollView(
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        14,
                        12,
                        44,
                        12,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          for (final (index, rows) in groups.indexed) ...[
                            if (index > 0)
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 8,
                                ),
                                child: SizedBox(
                                  height: 1,
                                  child: ColoredBox(
                                    color: white.withValues(alpha: .1),
                                  ),
                                ),
                              ),
                            for (final row in rows)
                              Padding(
                                padding: const EdgeInsets.symmetric(
                                  vertical: 2,
                                ),
                                child: MergeSemantics(
                                  child: Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      SizedBox(
                                        width: 116,
                                        child: Text(
                                          row.label,
                                          style: KitText.xs.style(color: faint),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Expanded(
                                        child: Text(
                                          row.value,
                                          style: KitText.xs.style(
                                            color: white,
                                            weight: FontWeight.w500,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ],
                      ),
                    ),
                    PositionedDirectional(
                      top: 0,
                      end: 0,
                      child: RoundIconButton(
                        icon: Lucide.x,
                        label: l.playerStatsClose,
                        size: 32,
                        iconSize: 16,
                        color: faint,
                        background: const Color(0x00000000),
                        onPressed: widget.onClose,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The stats as groups of rows: how it plays, the picture, the sound, and
/// the file. [server] is what the server encodes with, once it says.
List<List<StatsRow>> playbackStatsRows(
  AppLocalizations l,
  PlaybackSession session,
  PlaybackStart plan,
  SessionStream? server,
) {
  final decimal = NumberFormat.decimalPattern(l.localeName);
  final tenths = NumberFormat('0.0', l.localeName);
  final item = plan.item;
  final probe = item.probe;
  final video = probe?.video;
  final encode = plan.method == PlaybackMethod.transcode;
  PlaybackQualityPreset? preset;
  for (final quality in [...?session.options?.qualities, ...plan.qualities]) {
    if (quality.id == plan.quality) preset = quality;
  }
  String bitrate(int bits) => bits >= 1000000
      ? l.playerBitrateMbpsExact(tenths.format(bits / 1000000))
      : l.playerBitrateKbps((bits / 1000).round());
  String size(int width, int height) => '$width×$height';

  final reasons = plan.method == PlaybackMethod.direct
      ? const <String>[]
      : [
          for (final reason in plan.reasons)
            ...switch (reason) {
              PlaybackReason.container => [
                l.playerStatsReasonContainer(item.container.toUpperCase()),
              ],
              PlaybackReason.video when video != null => [
                l.playerStatsReasonVideo(video.format),
              ],
              PlaybackReason.audio when plan.audio != null => [
                l.playerStatsReasonAudioCodec(plan.audio!.format),
              ],
              PlaybackReason.audioSelection => [l.playerStatsReasonAudioTrack],
              PlaybackReason.subtitle => [l.playerStatsReasonBurnIn],
              PlaybackReason.quality when preset != null => [
                l.playerStatsReasonQuality('${preset.height}p'),
              ],
              PlaybackReason.failed => [
                for (final method in session.failedMethods)
                  if (method == PlaybackMethod.direct)
                    l.playerStatsReasonDirectFailed
                  else if (method == PlaybackMethod.remux)
                    l.playerStatsReasonRemuxFailed,
              ],
              PlaybackReason.limit => [l.playerStatsReasonLimit],
              _ => const <String>[],
            },
        ];
  final streamBitrate = preset?.bitrate ?? probe?.format.bitRate;
  final engine = session.playback.engine;
  final ahead = switch (session.buffered) {
    final buffered? => buffered - session.position,
    null => null,
  };
  final decoded = session.playback.video;

  final playing = <StatsRow>[
    if (engine != null)
      (
        label: l.playerStatsEngine,
        value: switch (engine) {
          PlayerEngine.mpv => 'mpv',
          PlayerEngine.media3 => 'Media3',
        },
      ),
    (
      label: l.playerStatsMethod,
      value: switch (plan.method) {
        PlaybackMethod.direct => l.webStatsMethodDirect,
        PlaybackMethod.remux => l.webStatsMethodRemux,
        _ => l.webStatsMethodTranscode,
      },
    ),
    if (reasons.isNotEmpty)
      (label: l.playerStatsReason, value: reasons.join(' · ')),
    // The original file has no delivery of its own to show.
    if (plan.method != PlaybackMethod.direct)
      (
        label: l.playerStatsDelivery,
        value: plan.hls
            ? l.playerStatsDeliveryHls
            : l.playerStatsDeliveryStream,
      ),
    if (streamBitrate != null)
      (label: l.playerStatsBitrate, value: bitrate(streamBitrate)),
    if (ahead != null)
      (
        label: l.playerStatsBuffer,
        value: l.playerStatsSeconds(tenths.format(ahead.clamp(0, 99999))),
      ),
  ];

  final picture = <StatsRow>[
    if (video != null) ...[
      (
        label: l.playerStatsVideo,
        value: [
          [video.format, ?video.profile].join(' '),
          size(video.width, video.height),
          if (video.frameRate case final fps?)
            l.playerStatsFps(decimal.format(fps)),
        ].join(' · '),
      ),
      if (video.bitRate case final bits?)
        (label: l.playerStatsVideoBitrate, value: bitrate(bits)),
      (
        label: l.playerStatsRange,
        // Encodes are SDR, so HDR gets tone mapped on the way.
        value: encode && video.hdr != null
            ? l.playerStatsToneMapped(video.dynamicRange ?? 'HDR')
            : video.dynamicRange ?? 'SDR',
      ),
    ],
    if (encode) ...[
      if (preset != null)
        (
          label: l.playerStatsOutput,
          value: ['${preset.height}p', bitrate(preset.bitrate)].join(' · '),
        ),
      if (server != null) ...[
        (
          label: l.playerStatsDecoder,
          value: server.hardwareDecoding
              ? l.playerStatsHardware
              : l.playerStatsSoftware,
        ),
        if (server.videoEncoder case final encoder?)
          (label: l.playerStatsEncoder, value: encoder),
      ],
    ],
    if (decoded != null && decoded.width > 0)
      (
        label: l.playerStatsDecoded,
        value: [
          size(decoded.width, decoded.height),
          if (decoded.frameRate case final fps? when fps > 0)
            l.playerStatsFps(tenths.format(fps)),
        ].join(' · '),
      ),
  ];

  final sound = <StatsRow>[
    if (plan.audio case final track?) ...[
      (
        label: l.playerStatsAudio,
        value: [
          track.label,
          [track.format, ?track.layout].join(' '),
        ].join(' · '),
      ),
      (
        label: l.playerStatsAudioOutput,
        value: switch (plan.convertedAudio) {
          final codec? => switch ((
            plan.notice?.audio?.stereo,
            track.channels,
          )) {
            (true, _) => l.playerStatsStereo(codec.toUpperCase()),
            (false, final ch?) when ch > 2 => l.playerStatsSurround(
              codec.toUpperCase(),
            ),
            (false, _) => codec.toUpperCase(),
            (null, 1) => codec.toUpperCase(),
            (null, _) => l.playerStatsStereo(codec.toUpperCase()),
          },
          null => l.playerStatsUnchanged,
        },
      ),
    ],
  ];

  final file = <StatsRow>[
    (label: l.playerStatsContainer, value: item.container.toUpperCase()),
    (label: l.playerStatsSize, value: formatBytes(item.sizeBytes, l)),
    if (probe?.format.bitRate case final bits?)
      (label: l.playerStatsOverallBitrate, value: bitrate(bits)),
  ];

  return [
    for (final rows in [playing, picture, sound, file])
      if (rows.isNotEmpty) rows,
  ];
}
