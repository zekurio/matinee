import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' show NumberFormat;

import '../../api/matinee_api.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/avatar.dart';
import '../../media/format.dart';
import '../../router.dart';
import '../library/list_choices.dart';
import '../profile/profile_data.dart';
import '../profile/stats.dart';
import '../settings/playback_page.dart' show audioFormatName, videoCodecName;
import '../settings/settings_rows.dart' show Note;

List<Widget> activitySections(BuildContext context, ServerStats stats) {
  final l = AppLocalizations.of(context);
  return [
    WatchTimeCard(
      range: stats.range,
      unit: stats.unit,
      watchSeconds: stats.totals.watchSeconds,
      buckets: stats.buckets,
      scaleTop: stats.scaleTop,
    ),
    StatList(totals: stats.totals, people: stats.viewers),
    if (stats.titles.isNotEmpty) TopTitles(titles: stats.titles),
    if (stats.genres.isNotEmpty) Genres(genres: stats.genres),
    if (stats.users.isNotEmpty)
      _RankedStats(
        title: l.webStatsServerViewers,
        rows: [
          for (final entry in stats.users)
            (
              label: entry.user.name,
              amount: entry.watchSeconds,
              value: formatWatchTime(entry.watchSeconds, l),
              note: null,
            ),
        ],
      ),
    if (stats.activity.isNotEmpty) Activity(activity: stats.activity),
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

List<Widget> playbackSections(BuildContext context, ServerStats stats) {
  final l = AppLocalizations.of(context);
  final percent = NumberFormat.percentPattern(l.localeName);
  final converted = stats.transcoding;
  return [
    _RankedStats(
      title: l.webStatsServerMethods,
      rows: [
        for (final method in stats.methods)
          (
            label: _methodName(method.method, l),
            amount: method.share,
            value: formatWatchTime(method.watchSeconds, l),
            note: _percent(method.share, percent),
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
  ];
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
      ),
  ],
);

class WatchingNow extends StatelessWidget {
  const WatchingNow({super.key, required this.data});

  final LiveActivity data;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return StatsCard(
      label: l.webStatsLiveTitle,
      children: [
        if (data.sessions.isEmpty)
          _StatRow(label: l.webStatsLiveEmpty)
        else ...[
          _StatRow(label: l.webStatsLiveStreams(data.streams)),
          for (final session in data.sessions) _NowPlayingRow(session: session),
        ],
      ],
    );
  }
}

class _NowPlayingRow extends StatelessWidget {
  const _NowPlayingRow({required this.session});

  final NowPlaying session;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final item = session.item;
    final names = item == null ? null : itemNames(item, l);
    final name = session.user.name;
    final title = names == null
        ? l.webStatsLiveGone
        : item?.label.episodeNumber == null
        ? names.title
        : '${names.showName} · ${names.title}';
    final row = _StatRow(
      label: title,
      note:
          '$name · ${session.paused ? l.webStatsLivePaused : _methodName(session.method, l)}',
      leading: Avatar(url: session.user.avatarUrl, name: name, size: 28),
    );
    final target = item?.title;
    return target == null
        ? row
        : PressIndication(
            onPressed: () => context.push(Routes.title(target.id)),
            builder: (context, state) => PressFill(
              color: MatineeTheme.of(context).foreground
                  .withValues(alpha: state == PressState.idle ? 0 : .06),
              child: row,
            ),
          );
  }
}

List<Widget> librarySections(BuildContext context, LibraryStats stats) {
  final l = AppLocalizations.of(context);
  final count = NumberFormat.decimalPattern(l.localeName);
  final totals = stats.totals;
  final libraries = [...stats.libraries]
    ..sort((a, b) => b.sizeBytes.compareTo(a.sizeBytes));
  final arrived = stats.arrived;
  final added = switch (stats.range) {
    StatsRange.value7d => l.webStatsLibraryAdded7d,
    StatsRange.value30d => l.webStatsLibraryAdded30d,
    StatsRange.value90d => l.webStatsLibraryAdded90d,
    StatsRange.value365d => l.webStatsLibraryAdded365d,
    _ => l.webStatsLibraryAddedAll,
  };
  return [
    StatsCard(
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
    if (stats.growth.isNotEmpty)
      StatsTrendCard(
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
        points: [
          for (final bucket in stats.growth)
            (
              label: bucketName(bucket.start, stats.unit, l, l.localeName),
              detail: l.webStatsFiles(bucket.totalFiles),
              note: _growthNote(bucket, l),
              value: bucket.totalFiles.toDouble(),
            ),
        ],
      ),
    if (libraries.isNotEmpty)
      _RankedStats(
        title: l.webStatsLibraryLibraries,
        // Each opens its library's titles in Media, as the web's library
        // row opens the library's page.
        onRow: (ref, context, index) =>
            _openLibrary(ref, context, libraries[index].id),
        rows: [
          for (final library in libraries)
            (
              label: library.name,
              amount: library.sizeBytes,
              value: formatBytes(library.sizeBytes.round(), l),
              note: library.kind == LibraryKind.movies
                  ? l.statsMovieCount(library.titles)
                  : l.webStatsShows(library.titles),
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
  ];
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
      ),
  ],
);

List<Widget> leaderboardSections(BuildContext context, Leaderboard data) {
  final l = AppLocalizations.of(context);
  return [
    if (!data.sharing) Note(l.statisticsLeaderboardPrivate),
    for (final board in data.boards)
      StatsCard(
        label: metricName(board.metric, l),
        children: [
          if (board.entries.isEmpty)
            _StatRow(label: _emptyBoard(board.metric, l))
          else
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 8),
              child: Column(
                spacing: 4,
                children: [
                  for (final entry in board.entries)
                    LeaderboardPlace(
                      place: entry,
                      value: metricValue(board.metric, entry.value, l),
                    ),
                ],
              ),
            ),
        ],
      ),
  ];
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
    final scale =
        total ?? rows.fold<double>(0, (top, row) => math.max(top, row.amount));
    Widget row(int index, _RankedRow entry) {
      final stat = _StatRow(
        label: entry.label,
        note: entry.note,
        value: entry.value,
        fraction: scale == 0 ? 0 : entry.amount / scale,
      );
      final onPressed = onRow;
      if (onPressed == null) return stat;
      final colors = MatineeTheme.of(context);
      return PressIndication(
        onPressed: () => onPressed(ref, context, index),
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
      children: [for (final (index, entry) in rows.indexed) row(index, entry)],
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
    final labelStyle = KitText.base.style(color: colors.foreground);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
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
                      Text(
                        note,
                        style: KitText.xs.style(color: colors.mutedForeground),
                      ),
                  ],
                ),
              ),
              if (value case final value?)
                Flexible(
                  child: Text(
                    value,
                    textAlign: TextAlign.end,
                    style: labelStyle.copyWith(fontWeight: FontWeight.w600),
                  ),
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
