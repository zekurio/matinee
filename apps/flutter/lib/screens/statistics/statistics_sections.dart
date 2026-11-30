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
  final count = NumberFormat.decimalPattern(l.localeName);
  final percent = NumberFormat.percentPattern(l.localeName);
  final converted = stats.transcoding;
  final hasTranscoding =
      converted.videoTranscodes > 0 ||
      converted.audioConversions > 0 ||
      converted.encodeSeconds > 0;
  final hardwareNote = converted.videoTranscodes > 0
      ? l.webStatsServerHardwareShare(
          count.format(converted.hardwareEncodes),
          _percent(
            converted.hardwareEncodes / converted.videoTranscodes,
            percent,
          ),
        )
      : null;
  final encodeTime = converted.encodeSeconds <= 0
      ? formatWatchTime(0, l)
      : converted.encodeSeconds < 60
      ? formatSpan(math.max(1, converted.encodeSeconds.round()), l)
      : formatWatchTime(converted.encodeSeconds, l);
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
            leading: null,
            onPressed: null,
          ),
      ],
      // The shares are of the whole already.
      total: 1,
    ),
    if (stats.qualities.isNotEmpty) _QualityBreakdown(rows: stats.qualities),
    if (stats.clients.isNotEmpty)
      _plays(l.webStatsServerClients, stats.clients, l),
    if (!hasTranscoding)
      Note(l.webStatsServerNothingTranscoded)
    else
      StatsCard(
        label: l.webStatsServerTranscoding,
        children: [
          _StatRow(
            label: l.webStatsServerVideoTranscodes,
            value: count.format(converted.videoTranscodes),
            note: hardwareNote,
          ),
          _StatRow(
            label: l.webStatsServerAudioConversions,
            value: count.format(converted.audioConversions),
          ),
          _StatRow(
            label: l.webStatsServerToneMapped,
            value: count.format(converted.toneMapped),
          ),
          _StatRow(label: l.webStatsServerEncodeTime, value: encodeTime),
        ],
      ),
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
        leading: null,
        onPressed: null,
      ),
  ],
);

class _QualityBreakdown extends ConsumerWidget {
  const _QualityBreakdown({required this.rows});

  final List<NamedCount> rows;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final choices = playbackQualityChoices(
      l,
      ref.watch(playbackOptionsProvider).value,
    );
    final names = {for (final (id, label) in choices) id: label};
    return _plays(
      l.webStatsServerQualities,
      rows,
      l,
      name: (id) => names[id] ?? id,
    );
  }
}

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

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final data = widget.data;
    final qualities = playbackQualityChoices(
      l,
      ref.watch(playbackOptionsProvider).value,
    );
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
              quality: qualities
                  .where((entry) => entry.$1 == session.quality)
                  .firstOrNull
                  ?.$2,
            ),
        ],
      ],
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
  });

  final NowPlaying session;

  /// Seconds into the file, estimated for now.
  final double position;

  /// The stream's quality, worded, when it has one.
  final String? quality;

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
                        names == null
                            ? l.webStatsLiveGone
                            : code == null
                            ? names.title
                            : names.showName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.base.style(color: colors.foreground),
                      ),
                    ),
                    if (session.paused)
                      Text(
                        l.webStatsLivePaused,
                        style: KitText.xs
                            .style(color: colors.warning)
                            .copyWith(fontWeight: FontWeight.w600),
                      )
                    else
                      Text(
                        duration == null
                            ? _liveTime(at, l)
                            : l.webStatsLiveLeft(
                                _liveTime(math.max(0, duration - at), l),
                              ),
                        style: muted,
                      ),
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
    final target = item?.title;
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

List<Widget> librarySections(BuildContext context, LibraryStats stats) {
  final l = AppLocalizations.of(context);
  final count = NumberFormat.decimalPattern(l.localeName);
  final percent = NumberFormat.percentPattern(l.localeName);
  final totals = stats.totals;
  final totalTitles = totals.movies + totals.shows;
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
          label: l.webStatsLibraryWatched,
          value: percent.format(stats.watchedPercent / 100),
          note: l.webStatsLibraryWatchedOf(
            count.format(stats.watchedTitles),
            count.format(totalTitles),
          ),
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
              leading: null,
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
        leading: null,
        onPressed: null,
      ),
  ],
);

List<Widget> leaderboardSections(BuildContext context, Leaderboard data) {
  final l = AppLocalizations.of(context);
  return [
    if (!data.sharing)
      _PrivateNote(
        onShare: () =>
            context.push(Routes.settingsPage(SettingsPage.account.key)),
      ),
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
    final scale =
        total ?? rows.fold<double>(0, (top, row) => math.max(top, row.amount));
    Widget row(int index, _RankedRow entry) {
      final stat = _StatRow(
        label: entry.label,
        note: entry.note,
        value: entry.value,
        leading: entry.leading,
        fraction: scale == 0 ? 0 : entry.amount / scale,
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
