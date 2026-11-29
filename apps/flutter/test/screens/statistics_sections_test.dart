import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/session.dart';
import 'package:matinee/downloads/downloads.dart' show playbackOptionsProvider;
import 'package:matinee/kit/kit.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/l10n/app_localizations_en.dart';
import 'package:matinee/router.dart';
import 'package:matinee/screens/library/list_choices.dart';
import 'package:matinee/screens/profile/stats.dart';
import 'package:matinee/screens/statistics/statistics_sections.dart';

import '../media/fixtures.dart';

void main() {
  final l = AppLocalizationsEn();

  testWidgets('WatchingNow on desktop renders StatsEmpty with no StatsCard', (
    tester,
  ) async {
    await _pump(
      tester,
      size: const Size(1200, 800),
      desktop: true,
      builder: (_) =>
          const WatchingNow(data: LiveActivity(sessions: [], streams: 0)),
    );

    expect(find.byType(StatsCard), findsNothing);
    expect(find.byType(StatsEmpty), findsOneWidget);
    expect(find.text(l.webStatsLiveTitle), findsOneWidget);
    expect(find.text(l.webStatsLiveEmpty), findsOneWidget);
    expect(find.text(l.webStatsLiveEmptyHint), findsOneWidget);
  });

  testWidgets(
    'WatchingNow on desktop renders a 2-to-3 column grid with no outer '
    'StatsCard and keeps stream rows and navigation',
    (tester) async {
      final live = LiveActivity(
        streams: 3,
        sessions: [
          _session(
            userId: 'u1',
            username: 'alice',
            displayName: 'Alice',
            titleId: 't1',
            titleName: 'Arrival',
            paused: true,
          ),
          _session(
            userId: 'u2',
            username: 'bob',
            displayName: 'Bob',
            titleId: 't2',
            titleName: 'Dune',
            paused: true,
          ),
          _session(
            userId: 'u3',
            username: 'carol',
            displayName: 'Carol',
            titleId: 't3',
            titleName: 'Solaris',
            paused: true,
          ),
        ],
      );

      // At md desktop width (900px), sessions wrap into 2 columns (2 + 1).
      await _pump(
        tester,
        size: const Size(900, 800),
        desktop: true,
        builder: (_) => WatchingNow(data: live),
      );
      expect(find.byType(StatsCard), findsNothing);
      expect(find.text(l.webStatsLiveStreams(3)), findsOneWidget);
      expect(find.text(l.webStatsLiveHandlingDirect), findsNWidgets(3));
      expect(find.text(l.webStatsLiveHandlingCopy), findsNWidgets(3));
      final arrivalMd = tester.getRect(find.text('Arrival'));
      final duneMd = tester.getRect(find.text('Dune'));
      final solarisMd = tester.getRect(find.text('Solaris'));
      expect(duneMd.top, arrivalMd.top);
      expect(duneMd.left, greaterThan(arrivalMd.right));
      expect(solarisMd.top, greaterThan(arrivalMd.bottom));

      // At 2xl desktop width (1500px), all 3 sessions sit in one 3-column row.
      await _pump(
        tester,
        size: const Size(1500, 800),
        desktop: true,
        builder: (_) => WatchingNow(data: live),
      );
      expect(find.byType(StatsCard), findsNothing);
      final arrivalWide = tester.getRect(find.text('Arrival'));
      final duneWide = tester.getRect(find.text('Dune'));
      final solarisWide = tester.getRect(find.text('Solaris'));
      expect(duneWide.top, arrivalWide.top);
      expect(solarisWide.top, arrivalWide.top);
      expect(solarisWide.left, greaterThan(duneWide.right));

      // Tapping a user opens their profile.
      await tester.tap(find.text('Alice'));
      await tester.pumpAndSettle();
      expect(find.text('profile alice'), findsOneWidget);
    },
  );

  testWidgets('WatchingNow on mobile stays inside StatsCard with stream rows', (
    tester,
  ) async {
    final live = LiveActivity(
      streams: 1,
      sessions: [
        _session(
          userId: 'u1',
          username: 'alice',
          displayName: 'Alice',
          titleId: 't1',
          titleName: 'Arrival',
          paused: true,
        ),
      ],
    );
    await _pump(
      tester,
      size: const Size(400, 800),
      desktop: false,
      builder: (_) => WatchingNow(data: live),
    );
    expect(find.byType(StatsCard), findsOneWidget);
    expect(find.text(l.webStatsLiveStreams(1)), findsOneWidget);
    expect(find.text(l.webStatsLiveHandlingDirect), findsOneWidget);
    expect(find.text(l.webStatsLiveHandlingCopy), findsOneWidget);

    await tester.tap(find.text('Arrival'));
    await tester.pumpAndSettle();
    expect(find.text('title t1'), findsOneWidget);
  });

  testWidgets(
    'librarySections wraps totals in a titled Totals section beside growth '
    'and opens a library on tap',
    (tester) async {
      final stats = LibraryStats(
        range: StatsRange.value30d,
        unit: StatsUnit.day,
        totals: const LibraryTotals(
          movies: 42,
          shows: 12,
          episodes: 310,
          files: 352,
          sizeBytes: 2147483648,
          durationSeconds: 72000,
        ),
        growth: const [
          LibraryGrowthBucket(
            start: '2026-11-01',
            movies: 2,
            episodes: 5,
            sizeBytes: 1073741824,
            totalFiles: 345,
            totalSizeBytes: 2000000000,
          ),
          LibraryGrowthBucket(
            start: '2026-11-02',
            movies: 1,
            episodes: 0,
            sizeBytes: 147483648,
            totalFiles: 352,
            totalSizeBytes: 2147483648,
          ),
        ],
        growthScale: const GrowthScale(bottom: 340, top: 360),
        arrived: const LibraryArrivals(
          movies: 3,
          episodes: 5,
          sizeBytes: 1221225472,
        ),
        resolutions: const [
          QualityStat(
            name: '2160p',
            label: '4K',
            files: 200,
            sizeBytes: 1500000000,
          ),
        ],
        videoCodecs: const [],
        dynamicRange: const [],
        audioCodecs: const [],
        libraries: const [
          LibraryShare(
            id: 'lib-movies',
            name: 'Movies',
            kind: LibraryKind.movies,
            titles: 42,
            files: 42,
            sizeBytes: 1500000000,
            durationSeconds: 36000,
          ),
        ],
      );

      late ProviderContainer container;
      await _pump(
        tester,
        size: const Size(1400, 900),
        desktop: true,
        onContainer: (c) => container = c,
        builder: (context) => SingleChildScrollView(
          child: StatsGrid(cells: librarySections(context, stats)),
        ),
      );

      // The Totals card sits beside the growth chart on a wide desktop.
      final totalsCard = find.ancestor(
        of: find.text(l.webStatsLibraryTotals),
        matching: find.byType(StatsCard),
      );
      expect(totalsCard, findsOneWidget);
      final growthCard = find.byType(StatsTrendCard);
      expect(growthCard, findsOneWidget);
      final totalsRect = tester.getRect(totalsCard);
      final growthRect = tester.getRect(growthCard);
      expect(totalsRect.top, growthRect.top);
      expect(totalsRect.left, greaterThan(growthRect.right));
      expect(find.text('4K'), findsOneWidget);

      // Tapping a library narrows Media to it and opens Media.
      final librariesCard = find.ancestor(
        of: find.text(l.webStatsLibraryLibraries),
        matching: find.byType(StatsCard),
      );
      await tester.tap(
        find.descendant(of: librariesCard, matching: find.text('Movies')),
      );
      await tester.pumpAndSettle();
      expect(find.text('media'), findsOneWidget);
      expect(
        container.read(choicesProvider(mediaList)).libraryId,
        'lib-movies',
      );
    },
  );

  testWidgets(
    'leaderboardSections keeps private note, apart spacing, and clickable '
    'desktop rows',
    (tester) async {
      final data = Leaderboard(
        range: StatsRange.value30d,
        sharing: false,
        boards: [
          LeaderboardBoard(
            metric: LeaderboardMetric.watchTime,
            entries: [
              LeaderboardEntry(
                rank: 1,
                user: _user('u1', 'alice', 'Alice'),
                value: 7200,
                self: false,
                standing: false,
                apart: false,
              ),
              LeaderboardEntry(
                rank: 2,
                user: _user('u2', 'bob', 'Bob'),
                value: 3600,
                self: false,
                standing: false,
                apart: false,
              ),
              LeaderboardEntry(
                rank: 9,
                user: _user('u3', 'viewer', 'Viewer'),
                value: 600,
                self: true,
                standing: true,
                apart: true,
              ),
            ],
          ),
        ],
      );

      await _pump(
        tester,
        size: const Size(1200, 800),
        desktop: true,
        builder: (context) => SingleChildScrollView(
          child: StatsGrid(cells: leaderboardSections(context, data)),
        ),
      );

      // Private note renders with its share action, and apart separates row 3.
      expect(
        find.textContaining(l.webStatsLeaderboardShare, findRichText: true),
        findsOneWidget,
      );
      final places = find.byType(LeaderboardPlace);
      expect(places, findsNWidgets(3));
      final first = tester.getRect(places.at(0));
      final second = tester.getRect(places.at(1));
      final third = tester.getRect(places.at(2));
      expect(third.top - second.bottom, greaterThan(second.top - first.bottom));

      // Clicking a leaderboard place opens that user's profile.
      await tester.tap(places.at(0));
      await tester.pumpAndSettle();
      expect(find.text('profile alice'), findsOneWidget);
    },
  );

  testWidgets(
    'activitySections and playbackSections keep desktop layout, viewers '
    'navigation, methods bar, and CPU encoder labels',
    (tester) async {
      final stats = ServerStats(
        range: StatsRange.value30d,
        unit: StatsUnit.day,
        totals: const WatchTotals(
          watchSeconds: 7200,
          plays: 10,
          movies: 4,
          episodes: 6,
          shows: 2,
        ),
        buckets: const [
          StatsBucket(start: '2026-11-01', watchSeconds: 3600, plays: 5),
          StatsBucket(start: '2026-11-02', watchSeconds: 3600, plays: 5),
        ],
        scaleTop: 7200,
        activity: const [
          ActivityCell(weekday: 1, hour: 20, watchSeconds: 3600),
        ],
        genres: const [GenreStat(name: 'Sci-Fi', watchSeconds: 3600)],
        titles: [
          TitleStat(
            title: TitleSummary.fromJson(titleJson('t1', name: 'Arrival')),
            watchSeconds: 3600,
            plays: 3,
          ),
        ],
        viewers: 2,
        methods: const [
          MethodStat(
            method: PlaybackMethod.direct,
            plays: 8,
            watchSeconds: 5760,
            share: 0.8,
          ),
          MethodStat(
            method: PlaybackMethod.transcode,
            plays: 2,
            watchSeconds: 1440,
            share: 0.2,
          ),
        ],
        transcoding: const TranscodingStats(
          videoTranscodes: 2,
          hardwareEncodes: 0,
          audioConversions: 0,
          toneMapped: 0,
          encodeSeconds: 1440,
          encoders: [
            EncoderCount(name: 'libx264', plays: 2, label: 'x264', cpu: true),
          ],
          videoCodecs: [NamedCount(name: 'hevc', plays: 2)],
          audioCodecs: [],
        ),
        users: [
          UserStat(
            user: _user('u1', 'alice', 'Alice'),
            watchSeconds: 5400,
            plays: 7,
          ),
        ],
        clients: const [NamedCount(name: 'Matinee Desktop', plays: 10)],
      );

      await _pump(
        tester,
        size: const Size(1400, 900),
        desktop: true,
        builder: (context) => SingleChildScrollView(
          child: StatsGrid(cells: playbackSections(context, stats)),
        ),
      );
      expect(find.text(l.webStatsMethodDirect), findsOneWidget);
      expect(find.text(l.webStatsEncoderOnCpu('x264')), findsOneWidget);
      expect(find.text('Matinee Desktop'), findsOneWidget);

      await _pump(
        tester,
        size: const Size(1400, 900),
        desktop: true,
        builder: (context) => SingleChildScrollView(
          child: StatsGrid(cells: activitySections(context, stats)),
        ),
      );
      // WatchTimeCard sits beside StatList at 3-column desktop width.
      final chartRect = tester.getRect(find.byType(WatchTimeCard));
      final listRect = tester.getRect(find.byType(StatList));
      expect(listRect.top, chartRect.top);
      expect(listRect.left, greaterThan(chartRect.right));
      expect(find.text(l.webStatsFigurePeople(2)), findsOneWidget);

      // Clicking a viewer opens their profile.
      await tester.tap(find.text('Alice'));
      await tester.pumpAndSettle();
      expect(find.text('profile alice'), findsOneWidget);
    },
  );
}

ProfileUser _user(String id, String username, String displayName) =>
    ProfileUser(
      id: id,
      username: username,
      displayName: displayName,
      role: UserRole.user,
      avatarUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    );

NowPlaying _session({
  required String userId,
  required String username,
  required String displayName,
  required String titleId,
  required String titleName,
  required bool paused,
}) => NowPlaying(
  user: _user(userId, username, displayName),
  item: MediaItem.fromJson(
    itemJson(
      'item-$titleId',
      title: titleJson(titleId, name: titleName),
      episodeTitle: titleName,
    ),
  ),
  method: PlaybackMethod.direct,
  videoCodec: 'hevc',
  audioCodec: 'aac',
  audioConverted: false,
  audioEncoder: null,
  videoEncoder: null,
  hardwareEncoding: false,
  hardwareDecoding: false,
  toneMapper: null,
  quality: null,
  positionSeconds: 600,
  reportAgeSeconds: 0,
  paused: paused,
  client: 'Matinee Desktop',
  startedAt: '2026-11-29T19:00:00.000Z',
  streaming: false,
  durationSeconds: 3600,
  video: const LiveVideoStream(
    handling: StreamHandling.direct,
    source: 'HEVC 4K',
    encoder: null,
    toneMapper: null,
  ),
  audio: const LiveAudioStream(
    handling: StreamHandling.copy,
    source: 'AAC',
    layout: '5.1',
    channels: 6,
    encoder: null,
    output: null,
  ),
);

Future<void> _pump(
  WidgetTester tester, {
  required Size size,
  required bool desktop,
  required WidgetBuilder builder,
  void Function(ProviderContainer container)? onContainer,
}) async {
  tester.view
    ..physicalSize = size
    ..devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) {
          if (!desktop) return Builder(builder: builder);
          return KitDesktop(
            enabled: true,
            child: PageGutter(
              value: 32,
              desktop: true,
              child: Builder(builder: builder),
            ),
          );
        },
      ),
      GoRoute(
        path: Routes.media,
        builder: (context, state) => const Text('media'),
      ),
      GoRoute(
        path: '/title/:id',
        builder: (context, state) =>
            Text('title ${state.pathParameters['id']}'),
      ),
      GoRoute(
        path: '/profiles/:username',
        builder: (context, state) =>
            Text('profile ${state.pathParameters['username']}'),
      ),
      GoRoute(
        path: '/settings/:page',
        builder: (context, state) =>
            Text('settings ${state.pathParameters['page']}'),
      ),
    ],
  );
  addTearDown(router.dispose);
  final container = ProviderContainer(
    overrides: [
      apiProvider.overrideWithValue(null),
      playbackOptionsProvider.overrideWithValue(const AsyncValue.loading()),
    ],
  );
  addTearDown(container.dispose);
  onContainer?.call(container);
  await tester.pumpWidget(
    UncontrolledProviderScope(
      container: container,
      child: MaterialApp.router(
        routerConfig: router,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        theme: MatineeTheme.data(matineeDark),
      ),
    ),
  );
  await tester.pumpAndSettle();
}
