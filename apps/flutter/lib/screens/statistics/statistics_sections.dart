import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' show NumberFormat;

import '../../api/matinee_api.dart';
import '../../downloads/downloads.dart' show playbackOptionsProvider;
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/artwork.dart';
import '../../media/avatar.dart';
import '../../media/format.dart';
import '../../router.dart';
import '../library/list_choices.dart';
import '../profile/profile_data.dart';
import '../profile/stats.dart';
import '../requests/request_words.dart' show formatSpan;
import '../settings/playback_page.dart'
    show audioFormatName, playbackQualityChoices, videoCodecName;
import '../settings/settings_rows.dart' show Note;
import '../settings/settings_screen.dart' show SettingsPage;

export '../profile/stats.dart' show StatsCell, StatsGrid, StatsOverview;

/// As the web's Activity: the watch time two columns wide with the figures
/// in the third, then the titles, the genres, who watched, and when.
List<StatsCell> activitySections(BuildContext context, ServerStats stats) {
  final l = AppLocalizations.of(context);
  return [
    StatsCell.full(
      StatsOverview(
        wide: (fill) => WatchTimeCard(
          range: stats.range,
          unit: stats.unit,
          watchSeconds: stats.totals.watchSeconds,
          buckets: stats.buckets,
          scaleTop: stats.scaleTop,
          fill: fill,
        ),
        aside: StatList(totals: stats.totals, people: stats.viewers),
      ),
    ),
    if (stats.titles.isNotEmpty) StatsCell(TopTitles(titles: stats.titles)),
    if (stats.genres.isNotEmpty) StatsCell(Genres(genres: stats.genres)),
    if (stats.users.isNotEmpty)
      StatsCell(
        _RankedStats(
          title: l.webStatsServerViewers,
          rows: [
            for (final entry in stats.users)
              (
                label: entry.user.name,
                amount: entry.watchSeconds,
                value: formatWatchTime(entry.watchSeconds, l),
                note: null,
                leading: Avatar(
                  url: entry.user.avatarUrl,
                  name: entry.user.name,
                  size: 20,
                ),
                onPressed: () =>
                    context.push(Routes.userProfile(entry.user.username)),
              ),
          ],
        ),
      ),
    if (stats.activity.isNotEmpty)
      StatsCell(Activity(activity: stats.activity)),
  ];
}

String _methodName(String method, AppLocalizations l) => switch (method) {
  PlaybackMethod.direct => l.webStatsMethodDirect,
  PlaybackMethod.remux => l.webStatsMethodRemux,
  PlaybackMethod.transcode => l.webStatsMethodTranscode,
  _ => method,
};

/// A share as a whole percent, with "<1%" so a small one doesn't read as
/// none, as the web words it.
String _percent(double share, NumberFormat percent) {
  if (share <= 0) return percent.format(0);
  return share < .01 ? '<${percent.format(.01)}' : percent.format(share);
}

/// The server's name for an encoder, saying when it runs on the CPU.
String _encoderName(EncoderCount encoder, AppLocalizations l) =>
    encoder.cpu ? l.webStatsEncoderOnCpu(encoder.label) : encoder.label;

List<StatsCell> playbackSections(BuildContext context, ServerStats stats) {
  final l = AppLocalizations.of(context);
  final percent = NumberFormat.percentPattern(l.localeName);
  final converted = stats.transcoding;
  return [
    for (final section in [
      if (KitDesktop.of(context))
        _Methods(methods: stats.methods)
      else
        _RankedStats(
          title: l.webStatsServerMethods,
          rows: [
            for (final method in stats.methods)
              (
                label: _methodName(method.method, l),
                amount: method.share,
                value: formatWatchTime(method.watchSeconds, l),
                note: _percent(method.share, percent),
                leading: null,
                onPressed: null,
              ),
          ],
          // The shares are of the whole already.
          total: 1,
        ),
      if (stats.clients.isNotEmpty)
        _plays(l.webStatsServerClients, stats.clients, l),
      if (converted.videoTranscodes == 0 && converted.audioConversions == 0)
        Note(l.webStatsServerNothingTranscoded),
      if (converted.encoders.isNotEmpty)
        _RankedStats(
          title: l.webStatsServerEncoders,
          rows: [
            for (final row in converted.encoders)
              (
                label: _encoderName(row, l),
                amount: row.plays.toDouble(),
                value: l.webStatsPlays(row.plays),
                note: null,
                leading: null,
                onPressed: null,
              ),
          ],
        ),
      if (converted.videoCodecs.isNotEmpty)
        _plays(
          l.webStatsServerVideoFrom,
          converted.videoCodecs,
          l,
          name: videoCodecName,
        ),
      if (converted.audioCodecs.isNotEmpty)
        _plays(
          l.webStatsServerAudioFrom,
          converted.audioCodecs,
          l,
          name: audioFormatName,
        ),
    ])
      StatsCell(section),
  ];
}

/// The web's share of each way the server played: one bar of their watch
/// time, then a legend of the ways with each one's time and share.
class _Methods extends StatelessWidget {
  const _Methods({required this.methods});

  final List<MethodStat> methods;

  /// How much of the accent a way takes, as the web's tones.
  static double _tone(String method) => switch (method) {
    PlaybackMethod.direct => 1,
    PlaybackMethod.remux => .55,
    _ => .25,
  };

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final percent = NumberFormat.percentPattern(l.localeName);
    return StatsCard(
      label: l.webStatsServerMethods,
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 16,
            children: [
              ExcludeSemantics(
                child: ClipRRect(
                  borderRadius: KitRadius.pill,
                  child: SizedBox(
                    height: 6,
                    child: ColoredBox(
                      color: colors.foreground.withValues(alpha: .07),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 2,
                        children: [
                          for (final row in methods)
                            if (row.watchSeconds > 0)
                              Expanded(
                                flex: math.max(1, (row.share * 1000).round()),
                                child: ColoredBox(
                                  color: colors.accent.withValues(
                                    alpha: _tone(row.method),
                                  ),
                                ),
                              ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 8,
                children: [
                  for (final row in methods)
                    Row(
                      spacing: 10,
                      children: [
                        SizedBox.square(
                          dimension: 8,
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: colors.accent.withValues(
                                alpha: _tone(row.method),
                              ),
                              borderRadius: const BorderRadius.all(
                                Radius.circular(2),
                              ),
                            ),
                          ),
                        ),
                        Expanded(
                          child: Text(
                            _methodName(row.method, l),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: KitText.px13.style(color: colors.foreground),
                          ),
                        ),
                        Text.rich(
                          TextSpan(
                            text: '${formatWatchTime(row.watchSeconds, l)} · ',
                            style: KitText.px13.style(
                              color: colors.mutedForeground,
                            ),
                            children: [
                              TextSpan(
                                text: _percent(row.share, percent),
                                style: KitText.px13.style(
                                  color: colors.foreground,
                                  weight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

_RankedStats _plays(
  String title,
  List<NamedCount> rows,
  AppLocalizations l, {
  String Function(String)? name,
}) => _RankedStats(
  title: title,
  rows: [
    for (final row in rows)
      (
        label: name?.call(row.name) ?? row.name,
        amount: row.plays.toDouble(),
        value: l.webStatsPlays(row.plays),
        note: null,
        leading: null,
        onPressed: null,
      ),
  ],
);

// Rows move on their own between updates, but no further than this past
// the player's last report, in case it stopped reporting. Players report
// every ten seconds, and at once on play, pause, and seek.
const _maxEstimateSeconds = 30.0;

/// Sessions playing now, as the server streams them. Between updates,
/// playing rows count on from the player's last report, as the web's do.
class WatchingNow extends ConsumerStatefulWidget {
  const WatchingNow({super.key, required this.data});

  final LiveActivity data;

  @override
  ConsumerState<WatchingNow> createState() => _WatchingNowState();
}

class _WatchingNowState extends ConsumerState<WatchingNow> {
  DateTime _received = DateTime.now();
  Timer? _clock;

  @override
  void initState() {
    super.initState();
    _tick();
  }

  @override
  void didUpdateWidget(WatchingNow old) {
    super.didUpdateWidget(old);
    if (!identical(old.data, widget.data)) _received = DateTime.now();
    _tick();
  }

  @override
  void dispose() {
    _clock?.cancel();
    super.dispose();
  }

  /// Runs the clock while anything plays.
  void _tick() {
    final running = widget.data.sessions.any((session) => !session.paused);
    if (!running) {
      _clock?.cancel();
      _clock = null;
    } else {
      _clock ??= Timer.periodic(
        const Duration(seconds: 1),
        (_) => setState(() {}),
      );
    }
  }

  /// Where a session is now, from its report and the time since.
  double _estimate(NowPlaying session) {
    if (session.paused) return session.positionSeconds;
    final since =
        session.reportAgeSeconds +
        DateTime.now().difference(_received).inMilliseconds / 1000;
    return session.positionSeconds +
        since.clamp(0, _maxEstimateSeconds).toDouble();
  }

  String? _qualityName(List<(String, String)> qualities, String? quality) =>
      qualities.where((entry) => entry.$1 == quality).firstOrNull?.$2;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final data = widget.data;
    final qualities = playbackQualityChoices(
      l,
      ref.watch(playbackOptionsProvider).value,
    );
    if (KitDesktop.of(context)) return _desktop(context, l, qualities);
    return StatsCard(
      label: l.webStatsLiveTitle,
      children: [
        if (data.sessions.isEmpty)
          _StatRow(label: l.webStatsLiveEmpty)
        else ...[
          _StatRow(label: l.webStatsLiveStreams(data.streams)),
          for (final session in data.sessions)
            _NowPlayingRow(
              key: ValueKey('${session.user.id}:${session.startedAt}'),
              session: session,
              position: _estimate(session),
              quality: _qualityName(qualities, session.quality),
            ),
        ],
      ],
    );
  }

  /// As the web's `WatchingNow`: a heading the size of Home's rows with the
  /// stream count beside it, over a 2-to-3 column responsive grid of live
  /// rows with no outer card wrapper, or [StatsEmpty] when nobody is watching.
  Widget _desktop(
    BuildContext context,
    AppLocalizations l,
    List<(String, String)> qualities,
  ) {
    final colors = MatineeTheme.of(context);
    final data = widget.data;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          spacing: 10,
          children: [
            Semantics(
              header: true,
              child: Text(
                l.webStatsLiveTitle,
                style: KitText.xl
                    .style(color: colors.foreground, weight: FontWeight.w600)
                    .copyWith(letterSpacing: KitText.xl.size * -.025),
              ),
            ),
            if (data.sessions.isNotEmpty)
              Text(
                l.webStatsLiveStreams(data.streams),
                style: KitText.sm.style(color: colors.mutedForeground),
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (data.sessions.isEmpty)
          StatsEmpty(
            icon: Lucide.tvPlay,
            title: l.webStatsLiveEmpty,
            message: l.webStatsLiveEmptyHint,
          )
        else
          LayoutBuilder(
            builder: (context, constraints) {
              // Matches the web's `md:grid-cols-2 2xl:grid-cols-3`.
              final columns = constraints.maxWidth >= 1408
                  ? 3
                  : constraints.maxWidth >= 656
                  ? 2
                  : 1;
              final rows = <Widget>[];
              for (
                var start = 0;
                start < data.sessions.length;
                start += columns
              ) {
                final slice = data.sessions.sublist(
                  start,
                  math.min(start + columns, data.sessions.length),
                );
                rows.add(
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 40,
                    children: [
                      for (final session in slice)
                        Expanded(
                          child: _NowPlayingRow(
                            key: ValueKey(
                              '${session.user.id}:${session.startedAt}',
                            ),
                            session: session,
                            position: _estimate(session),
                            quality: _qualityName(qualities, session.quality),
                            desktop: true,
                          ),
                        ),
                      for (var pad = slice.length; pad < columns; pad++)
                        const Expanded(child: SizedBox.shrink()),
                    ],
                  ),
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 16,
                children: rows,
              );
            },
          ),
      ],
    );
  }
}

/// The web's `StatsEmpty`, compact: the icon on a tile, what will show,
/// and a line on when.
class StatsEmpty extends StatelessWidget {
  const StatsEmpty({
    super.key,
    required this.icon,
    required this.title,
    this.message,
  });

  final String icon;
  final String title;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final message = this.message;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 32),
      child: Column(
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              color: colors.muted,
              borderRadius: KitRadius.control,
            ),
            child: SizedBox.square(
              dimension: 36,
              child: Center(
                child: KitIcon(icon, size: 20, color: colors.foreground),
              ),
            ),
          ),
          const SizedBox(height: 20),
          Semantics(
            header: true,
            child: Text(
              title,
              textAlign: TextAlign.center,
              style: KitText.base.style(
                color: colors.foreground,
                weight: FontWeight.w600,
              ),
            ),
          ),
          if (message != null) ...[
            const SizedBox(height: 8),
            Text(
              message,
              textAlign: TextAlign.center,
              style: KitText.sm.style(color: colors.mutedForeground),
            ),
          ],
        ],
      ),
    );
  }
}

/// A time for the live list. [formatWatchTime] rounds to whole minutes,
/// which reads "0m" under a minute, so those say the seconds.
String _liveTime(double seconds, AppLocalizations l) =>
    seconds < 60 ? formatSpan(seconds.floor(), l) : formatWatchTime(seconds, l);

/// One stream's line, worded from what the server sends: what it is in the
/// file, what it becomes, and how.
typedef _StreamLine = ({
  String kind,
  String handling,
  String from,
  String? to,
  String? how,
});

_StreamLine? _videoLine(
  NowPlaying session,
  String? quality,
  AppLocalizations l,
) {
  final video = session.video;
  if (video == null) return null;
  final encoder = video.encoder;
  final mapper = video.toneMapper;
  final transcode = video.handling == StreamHandling.transcode;
  String? join(List<String?> parts, String by) {
    final kept = parts.whereType<String>().where((part) => part.isNotEmpty);
    return kept.isEmpty ? null : kept.join(by);
  }

  return (
    kind: l.webStatsLiveStreamVideo,
    handling: video.handling,
    from: video.source,
    to: transcode ? join([encoder?.output, quality], ' ') : null,
    how: transcode
        ? join([
            if (encoder != null) encoder.device ?? l.webStatsEncoderCpu,
            if (mapper != null)
              l.webStatsLiveToneMapped(
                mapper.cpu
                    ? l.webStatsEncoderOnCpu(mapper.label)
                    : mapper.label,
              ),
          ], ' · ')
        : null,
  );
}

_StreamLine? _audioLine(NowPlaying session, AppLocalizations l) {
  final audio = session.audio;
  if (audio == null) return null;
  final channels = audio.channels;
  final layout =
      audio.layout ??
      (channels != null && channels > 0 ? l.statsLiveChannels(channels) : null);
  final output = switch (audio.output) {
    'mono' => l.webStatsLiveMono,
    'stereo' => l.webStatsLiveStereo,
    _ => null,
  };
  return (
    kind: l.webStatsLiveStreamAudio,
    handling: audio.handling,
    from: [audio.source, ?layout].join(' '),
    to: output == null
        ? null
        : audio.encoder == null
        ? output
        : '${audio.encoder} $output',
    how: null,
  );
}

class _NowPlayingRow extends StatelessWidget {
  const _NowPlayingRow({
    super.key,
    required this.session,
    required this.position,
    required this.quality,
    this.desktop = false,
  });

  final NowPlaying session;

  /// Seconds into the file, estimated for now.
  final double position;

  /// The stream's quality, worded, when it has one.
  final String? quality;

  /// Whether this sits in the desktop's borderless responsive grid.
  final bool desktop;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final item = session.item;
    final names = item == null ? null : itemNames(item, l);
    final code = item == null ? null : episodeCode(item, l);
    final name = session.user.name;
    final duration = session.durationSeconds;
    final at = duration == null ? position : math.min(position, duration);
    final muted = KitText.xs.style(color: colors.mutedForeground);
    final lines = [?_videoLine(session, quality, l), ?_audioLine(session, l)];
    final titleText = names == null
        ? l.webStatsLiveGone
        : code == null
        ? names.title
        : names.showName;
    final status = session.paused
        ? Text(
            l.webStatsLivePaused,
            style: KitText.xs
                .style(color: colors.warning)
                .copyWith(fontWeight: FontWeight.w600),
          )
        : Text(
            duration == null
                ? _liveTime(at, l)
                : l.webStatsLiveLeft(_liveTime(math.max(0, duration - at), l)),
            style: muted,
          );
    final target = item?.title;
    if (desktop) {
      final poster = item?.title?.images.poster;
      final art = SizedBox(
        width: 64,
        child: ArtFrame(
          toneKey: item?.title?.id ?? session.user.id,
          aspectRatio: CardMetrics.poster,
          children: [
            if (poster != null)
              Picture([ArtSource(poster)])
            else
              Center(
                child: KitIcon(
                  Lucide.film,
                  size: 16,
                  color: colors.mutedForeground.withValues(alpha: .4),
                ),
              ),
            if (session.paused)
              const ColoredBox(
                color: Color(0x8C000000),
                child: Center(
                  child: KitIcon(
                    Lucide.pause,
                    size: 20,
                    color: Color(0xFFFFFFFF),
                  ),
                ),
              ),
          ],
        ),
      );
      final titleWidget = Text(
        titleText,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: KitText.sm.style(
          color: colors.foreground,
          weight: FontWeight.w500,
        ),
      );
      final metaParts = [
        if (names != null && code != null) '$code · ${names.title}',
        ?session.client,
      ];
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          if (target == null)
            art
          else
            PressIndication(
              onPressed: () => context.push(Routes.title(target.id)),
              shape: CardMetrics.radius,
              builder: (context, state) => art,
            ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 2,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  spacing: 12,
                  children: [
                    Expanded(
                      child: target == null
                          ? titleWidget
                          : PressIndication(
                              onPressed: () =>
                                  context.push(Routes.title(target.id)),
                              shape: const BorderRadius.all(Radius.circular(4)),
                              builder: (context, state) => Text(
                                titleText,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: KitText.sm
                                    .style(
                                      color: colors.foreground,
                                      weight: FontWeight.w500,
                                    )
                                    .copyWith(
                                      decoration: state == PressState.idle
                                          ? null
                                          : TextDecoration.underline,
                                    ),
                              ),
                            ),
                    ),
                    status,
                  ],
                ),
                Row(
                  spacing: 6,
                  children: [
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 160),
                      child: PressIndication(
                        onPressed: () => context.push(
                          Routes.userProfile(session.user.username),
                        ),
                        shape: const BorderRadius.all(Radius.circular(4)),
                        builder: (context, state) => Row(
                          mainAxisSize: MainAxisSize.min,
                          spacing: 6,
                          children: [
                            Avatar(
                              url: session.user.avatarUrl,
                              name: name,
                              size: 16,
                            ),
                            Flexible(
                              child: Text(
                                name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: muted.copyWith(
                                  decoration: state == PressState.idle
                                      ? null
                                      : TextDecoration.underline,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    if (metaParts.isNotEmpty)
                      Expanded(
                        child: Text(
                          '· ${metaParts.join(' · ')}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: muted,
                        ),
                      ),
                  ],
                ),
                if (duration != null && duration > 0)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: WatchProgressBar(progress: at / duration, inset: 0),
                  ),
                for (final line in lines) _StreamRow(line: line),
              ],
            ),
          ),
        ],
      );
    }
    final row = Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          Avatar(url: session.user.avatarUrl, name: name, size: 28),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 2,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  spacing: 12,
                  children: [
                    Expanded(
                      child: Text(
                        titleText,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.base.style(color: colors.foreground),
                      ),
                    ),
                    status,
                  ],
                ),
                Text(
                  [
                    name,
                    if (names != null && code != null) '$code · ${names.title}',
                    ?session.client,
                  ].join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: muted,
                ),
                if (duration != null && duration > 0)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: WatchProgressBar(progress: at / duration, inset: 0),
                  ),
                for (final line in lines) _StreamRow(line: line),
              ],
            ),
          ),
        ],
      ),
    );
    return target == null
        ? row
        : PressIndication(
            onPressed: () => context.push(Routes.title(target.id)),
            builder: (context, state) => PressFill(
              color: colors.foreground.withValues(
                alpha: state == PressState.idle ? 0 : .06,
              ),
              child: row,
            ),
          );
  }
}

class _StreamRow extends StatelessWidget {
  const _StreamRow({required this.line});

  final _StreamLine line;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final muted = KitText.xs.style(color: colors.mutedForeground);
    final (handling, tone) = switch (line.handling) {
      StreamHandling.direct => (l.webStatsLiveHandlingDirect, colors.success),
      StreamHandling.copy => (l.webStatsLiveHandlingCopy, colors.info),
      _ => (l.webStatsLiveHandlingTranscode, colors.warning),
    };
    final to = line.to;
    final how = line.how;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.baseline,
      textBaseline: TextBaseline.alphabetic,
      spacing: 8,
      children: [
        SizedBox(width: 40, child: Text(line.kind, style: muted)),
        SizedBox(
          width: 72,
          child: Text(
            handling,
            style: KitText.xs
                .style(color: tone)
                .copyWith(fontWeight: FontWeight.w600),
          ),
        ),
        Expanded(
          child: Text.rich(
            TextSpan(
              children: [
                TextSpan(text: line.from, style: to == null ? null : muted),
                if (to != null && to.isNotEmpty) ...[
                  TextSpan(text: ' → ', style: muted),
                  TextSpan(text: to),
                ],
                if (how != null) TextSpan(text: ' · $how', style: muted),
              ],
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: KitText.xs.style(color: colors.foreground),
          ),
        ),
      ],
    );
  }
}

/// As the web's Library: the growth line chart beside the titled Totals
/// figures across the page, then a card for the libraries and each quality.
List<StatsCell> librarySections(BuildContext context, LibraryStats stats) {
  final l = AppLocalizations.of(context);
  final desktop = KitDesktop.of(context);
  final count = NumberFormat.decimalPattern(l.localeName);
  final totals = stats.totals;
  final arrived = stats.arrived;
  final added = switch (stats.range) {
    StatsRange.value7d => l.webStatsLibraryAdded7d,
    StatsRange.value30d => l.webStatsLibraryAdded30d,
    StatsRange.value90d => l.webStatsLibraryAdded90d,
    StatsRange.value365d => l.webStatsLibraryAdded365d,
    _ => l.webStatsLibraryAddedAll,
  };
  final growth = stats.growth.isEmpty
      ? null
      : (bool fill) => StatsTrendCard(
          label: added,
          total: l.webStatsFiles(totals.files),
          totalNote: _arrivals(
            arrived.movies,
            arrived.episodes,
            arrived.sizeBytes,
            l,
          ),
          // Counts of files on the server's scale, as a line: from zero, a
          // library that grew by little would sit flat along the top.
          line: true,
          bottom: stats.growthScale.bottom.toDouble(),
          top: stats.growthScale.top.toDouble(),
          fill: fill,
          points: [
            for (final bucket in stats.growth)
              (
                label: bucketName(bucket.start, stats.unit, l, l.localeName),
                detail: l.webStatsFiles(bucket.totalFiles),
                note: _growthNote(bucket, l),
                value: bucket.totalFiles.toDouble(),
              ),
          ],
        );
  final figures = _Figures(
    title: l.webStatsLibraryTotals,
    figures: [
      (Lucide.film, l.webStatsLibraryMovies, count.format(totals.movies)),
      (Lucide.tvMinimal, l.webStatsLibraryShows, count.format(totals.shows)),
      (Lucide.tvPlay, l.webStatsLibraryEpisodes, count.format(totals.episodes)),
      (
        Lucide.hardDrive,
        l.webStatsLibrarySize,
        formatBytes(totals.sizeBytes.round(), l),
      ),
      (
        Lucide.clock,
        l.webStatsLibraryRunningTime,
        formatWatchTime(totals.durationSeconds, l),
      ),
    ],
  );
  return [
    // The growth beside the titled Totals card, as Activity has its watch time.
    if (desktop)
      StatsCell.full(
        growth == null
            ? Align(
                alignment: AlignmentDirectional.centerStart,
                child: IntrinsicWidth(child: figures),
              )
            : StatsOverview(wide: growth, aside: figures),
      )
    else ...[
      StatsCell.full(
        StatsCard(
          label: l.webStatsLibraryTotals,
          children: [
            _StatRow(
              label: l.webStatsLibraryMovies,
              value: count.format(totals.movies),
            ),
            _StatRow(
              label: l.webStatsLibraryShows,
              value: count.format(totals.shows),
            ),
            _StatRow(
              label: l.webStatsLibraryEpisodes,
              value: count.format(totals.episodes),
            ),
            _StatRow(
              label: l.webStatsLibrarySize,
              value: formatBytes(totals.sizeBytes.round(), l),
            ),
            _StatRow(
              label: l.webStatsLibraryRunningTime,
              value: formatWatchTime(totals.durationSeconds, l),
            ),
          ],
        ),
      ),
      if (growth != null) StatsCell.full(growth(false)),
    ],
    for (final section in [
      if (stats.libraries.isNotEmpty)
        _RankedStats(
          title: l.webStatsLibraryLibraries,
          // Each opens its library's titles in Media, as the web's library
          // row opens the library's page.
          onRow: (ref, context, index) =>
              _openLibrary(ref, context, stats.libraries[index].id),
          rows: [
            // Largest first, as the server orders them.
            for (final library in stats.libraries)
              (
                label: library.name,
                amount: library.sizeBytes,
                value: formatBytes(library.sizeBytes.round(), l),
                note: library.kind == LibraryKind.movies
                    ? l.statsMovieCount(library.titles)
                    : l.webStatsShows(library.titles),
                leading: desktop
                    ? KitIcon(
                        library.kind == LibraryKind.movies
                            ? Lucide.film
                            : Lucide.tvMinimal,
                        size: 16,
                        color: MatineeTheme.of(context).mutedForeground,
                      )
                    : null,
                onPressed: null,
              ),
          ],
        ),
      // In the server's order, under its names.
      if (stats.resolutions.isNotEmpty)
        _quality(l.webStatsLibraryResolution, stats.resolutions, l),
      if (stats.dynamicRange.isNotEmpty)
        _quality(l.webStatsLibraryDynamicRange, stats.dynamicRange, l),
      if (stats.videoCodecs.isNotEmpty)
        _quality(l.webStatsLibraryVideoCodecs, stats.videoCodecs, l),
      if (stats.audioCodecs.isNotEmpty)
        _quality(l.webStatsLibraryAudioCodecs, stats.audioCodecs, l),
    ])
      StatsCell(section),
  ];
}

/// The web's titled `StatFigures`: a [StatsCard] section whose rows each show
/// an icon, what it counts, and the figure.
class _Figures extends StatelessWidget {
  const _Figures({required this.title, required this.figures});

  final String title;
  final List<(String, String, String)> figures;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return StatsCard(
      label: title,
      children: [
        for (final (index, (icon, label, value)) in figures.indexed) ...[
          if (index > 0) statsRowDivider(context),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              spacing: 14,
              children: [
                KitIcon(icon, size: 20, color: colors.mutedForeground),
                Expanded(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: statsRowStyle(context, color: colors.foreground),
                  ),
                ),
                Text(
                  value,
                  style: statsRowStyle(
                    context,
                    color: colors.foreground,
                    weight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

String _arrivals(int movies, int episodes, double bytes, AppLocalizations l) {
  final additions = [
    if (movies > 0) l.statsMovieCount(movies),
    if (episodes > 0) l.statsEpisodeCount(episodes),
  ];
  return additions.isEmpty
      ? l.webStatsGrowthNothing
      : l.webStatsGrowthArrived(
          additions.join(' ${l.commonAnd} '),
          formatBytes(bytes.round(), l),
        );
}

String _growthNote(LibraryGrowthBucket bucket, AppLocalizations l) {
  final size = formatBytes(bucket.totalSizeBytes.round(), l);
  if (bucket.movies == 0 && bucket.episodes == 0) return size;
  return l.webStatsGrowthHeldAdded(
    size,
    _arrivals(bucket.movies, bucket.episodes, bucket.sizeBytes, l),
  );
}

_RankedStats _quality(
  String title,
  List<QualityStat> rows,
  AppLocalizations l,
) => _RankedStats(
  title: title,
  rows: [
    for (final row in rows)
      (
        label: row.label ?? l.webStatsNotRead,
        amount: row.files.toDouble(),
        value: formatBytes(row.sizeBytes.round(), l),
        note: l.webStatsFiles(row.files),
        leading: null,
        onPressed: null,
      ),
  ],
);

/// As the web's Leaderboard: whether the viewer is on it above, then a
/// card for each board.
List<StatsCell> leaderboardSections(BuildContext context, Leaderboard data) {
  final l = AppLocalizations.of(context);
  final desktop = KitDesktop.of(context);
  return [
    if (!data.sharing)
      StatsCell.full(
        _PrivateNote(
          onShare: () =>
              context.push(Routes.settingsPage(SettingsPage.account.key)),
        ),
      ),
    for (final board in data.boards)
      StatsCell(
        StatsCard(
          label: metricName(board.metric, l),
          children: [
            if (board.entries.isEmpty && desktop)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  _emptyBoard(board.metric, l),
                  style: KitText.px13.style(
                    color: MatineeTheme.of(context).mutedForeground,
                  ),
                ),
              )
            else if (board.entries.isEmpty)
              _StatRow(label: _emptyBoard(board.metric, l))
            else
              Padding(
                // The web's places, 8 in from the card's edges.
                padding: desktop
                    ? const EdgeInsets.fromLTRB(8, 16, 8, 16)
                    : const EdgeInsets.fromLTRB(8, 4, 8, 8),
                child: Column(
                  spacing: desktop ? 0 : 4,
                  children: [
                    // The person's own neighbourhood, set off when it
                    // doesn't carry straight on from the top places.
                    for (final entry in board.entries)
                      Padding(
                        padding: EdgeInsets.only(top: entry.apart ? 6 : 0),
                        child: LeaderboardPlace(
                          place: entry,
                          value: metricValue(board.metric, entry.value, l),
                        ),
                      ),
                  ],
                ),
              ),
          ],
        ),
      ),
  ];
}

/// The note over a leaderboard while the account keeps its statistics
/// private: the lock, the web's words, and Share, which opens the switches
/// in Account.
class _PrivateNote extends StatelessWidget {
  const _PrivateNote({required this.onShare});

  final VoidCallback onShare;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final share = l.webStatsLeaderboardShare;
    final message = l.webStatsLeaderboardOnlyYou(share);
    final at = message.indexOf(share);
    final style = KitText.px13.style(color: colors.mutedForeground);
    final link = style.copyWith(
      color: colors.foreground,
      decoration: TextDecoration.underline,
      decorationColor: colors.mutedForeground,
    );
    return PressIndication(
      onPressed: onShare,
      label: share,
      builder: (context, state) => Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 8,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: KitIcon(
                Lucide.lock,
                size: 14,
                color: colors.mutedForeground,
              ),
            ),
            Expanded(
              child: Text.rich(
                at < 0
                    ? TextSpan(text: message, style: style)
                    : TextSpan(
                        style: style,
                        children: [
                          TextSpan(text: message.substring(0, at)),
                          TextSpan(text: share, style: link),
                          TextSpan(text: message.substring(at + share.length)),
                        ],
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

String _emptyBoard(String metric, AppLocalizations l) => switch (metric) {
  LeaderboardMetric.plays => l.webStatsLeaderboardNonePlays,
  LeaderboardMetric.currentStreak => l.webStatsLeaderboardNoneCurrentStreak,
  LeaderboardMetric.longestStreak => l.webStatsLeaderboardNoneLongestStreak,
  LeaderboardMetric.movies => l.webStatsLeaderboardNoneMovies,
  LeaderboardMetric.episodes => l.webStatsLeaderboardNoneEpisodes,
  _ => l.webStatsLeaderboardNoneWatchTime,
};

/// Opens [libraryId]'s titles in Media, as the web's library row opens the
/// library's page: the list is narrowed to it and its kind let go, so a
/// kind picked before doesn't empty it.
void _openLibrary(WidgetRef ref, BuildContext context, String libraryId) {
  const ListKey media = (kind: null, genre: null, studio: null);
  final choices = ref.read(choicesProvider(media).notifier);
  choices
    ..kind(null)
    ..library(libraryId);
  context.go(Routes.media);
}

typedef _RankedRow = ({
  String label,
  double amount,
  String value,
  String? note,
  Widget? leading,
  VoidCallback? onPressed,
});

class _RankedStats extends ConsumerWidget {
  const _RankedStats({
    required this.title,
    required this.rows,
    this.total,
    this.onRow,
  });

  final String title;
  final List<_RankedRow> rows;
  final double? total;

  /// A row's tap, by its index, for rows that open something.
  final void Function(WidgetRef ref, BuildContext context, int index)? onRow;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final desktop = KitDesktop.of(context);
    final scale =
        total ?? rows.fold<double>(0, (top, row) => math.max(top, row.amount));
    // A desktop's rows run edge to edge with a line between each, as the
    // web's; they draw no bars for a list without a whole to measure by,
    // as a list cut to its top rows, or of genres that overlap.
    final bars = !desktop || total != null;
    Widget row(int index, _RankedRow entry) {
      final stat = _StatRow(
        label: entry.label,
        note: entry.note,
        value: entry.value,
        leading: entry.leading,
        fraction: bars ? (scale == 0 ? 0 : entry.amount / scale) : null,
      );
      // A row's own tap, as a viewer's to their profile, or the list's.
      final byIndex = onRow;
      final onPressed =
          entry.onPressed ??
          (byIndex == null ? null : () => byIndex(ref, context, index));
      if (onPressed == null) return stat;
      final colors = MatineeTheme.of(context);
      return PressIndication(
        onPressed: onPressed,
        builder: (context, state) => PressFill(
          color: colors.foreground.withValues(
            alpha: state == PressState.idle ? 0 : .06,
          ),
          child: stat,
        ),
      );
    }

    return StatsCard(
      label: title,
      children: [
        for (final (index, entry) in rows.indexed) ...[
          if (desktop && index > 0) statsRowDivider(context),
          row(index, entry),
        ],
      ],
    );
  }
}

class _StatRow extends StatelessWidget {
  const _StatRow({
    required this.label,
    this.value,
    this.note,
    this.leading,
    this.fraction,
  });

  final String label;
  final String? value;
  final String? note;
  final Widget? leading;
  final double? fraction;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final labelStyle = statsRowStyle(context, color: colors.foreground);
    return Padding(
      padding: EdgeInsets.symmetric(
        horizontal: 16,
        vertical: KitDesktop.of(context) ? 12 : 10,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 6,
        children: [
          Row(
            spacing: 12,
            children: [
              ?leading,
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label, style: labelStyle),
                    if (note case final note?)
                      Text(note, style: statsNoteStyle(context)),
                  ],
                ),
              ),
              // The value at the end, at its own width, as the web's
              // `shrink-0`; the label takes the rest of the row.
              if (value case final value?)
                Text(
                  value,
                  style: labelStyle.copyWith(fontWeight: FontWeight.w600),
                ),
            ],
          ),
          if (fraction case final fraction?)
            WatchProgressBar(progress: fraction, inset: 0),
        ],
      ),
    );
  }
}
