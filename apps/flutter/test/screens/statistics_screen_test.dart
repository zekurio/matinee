import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/device.dart';
import 'package:matinee/core/session.dart';
import 'package:matinee/kit/kit.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/l10n/app_localizations_en.dart';
import 'package:matinee/screens/profile/stats.dart';
import 'package:matinee/screens/statistics/statistics_screen.dart';

import '../core/fakes.dart';

void main() {
  final l = AppLocalizationsEn();

  testWidgets(
    'a reader sees the public views and uses the same range for both',
    (tester) async {
      final calls = <Uri>[];
      final client = MockClient((request) async {
        final uri = request.url;
        calls.add(uri);
        final range = uri.queryParameters['range']!;
        return switch (uri.path) {
          '/api/v1/stats/leaderboard' => jsonResponse(
            Leaderboard(range: range, boards: [], sharing: false).toJson(),
          ),
          '/api/v1/stats/library' => jsonResponse(_emptyLibrary(range)),
          _ => throw StateError('Unexpected request: $uri'),
        };
      });
      addTearDown(client.close);

      await _pump(tester, client, [Permission.statsRead]);
      expect(find.text(l.webStatsViewActivity), findsNothing);
      expect(find.text(l.webStatsViewPlayback), findsNothing);
      expect(find.text(l.webStatsShowAllTime), findsOneWidget);

      await tester.tap(find.text(l.webStatsShowAllTime));
      await tester.pumpAndSettle();
      expect(find.text(l.webStatsLeaderboardEmpty), findsOneWidget);
      expect(find.text(l.webStatsLeaderboardJoin), findsOneWidget);

      await tester.tap(find.text(l.webStatsViewLibrary));
      await tester.pumpAndSettle();
      expect(find.text(l.webStatsLibraryEmpty), findsOneWidget);
      expect(find.text(l.webStatsLibraryAdd), findsNothing);
      expect(calls.map((uri) => uri.path), [
        '/api/v1/stats/leaderboard',
        '/api/v1/stats/leaderboard',
        '/api/v1/stats/library',
      ]);
      expect(calls.map((uri) => uri.queryParameters['range']), [
        '30d',
        'all',
        'all',
      ]);
      expect(calls.map((uri) => uri.queryParameters['timeZone']).toSet(), {
        'Europe/Vienna',
      });
    },
  );

  testWidgets('a direct link requires statistics permission before any read', (
    tester,
  ) async {
    final calls = <Uri>[];
    final client = MockClient((request) async {
      calls.add(request.url);
      throw StateError('Unexpected request');
    });
    addTearDown(client.close);

    await _pump(tester, client, []);
    expect(find.text(l.adminAccessNotAllowed), findsOneWidget);
    expect(calls, isEmpty);
  });

  testWidgets('a phone starts the views and the range at one gutter', (
    tester,
  ) async {
    final client = _leaderboard();
    addTearDown(client.close);

    await _pump(tester, client, [Permission.statsRead]);
    final tab = tester.getTopLeft(_chip(l.webStatsViewLibrary));
    final range = tester.getTopLeft(_chip(l.statsRange7d));
    expect(tab.dx, CardMetrics.gutter);
    expect(range.dx, tab.dx);
  });

  testWidgets(
    'a desktop lays the page out as the web: one header row, the grid, '
    'one scroll',
    (tester) async {
      tester.view
        ..physicalSize = const Size(2496, 1440)
        ..devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final client = _leaderboard();
      addTearDown(client.close);

      await _pump(tester, client, [Permission.statsRead], desktop: true);

      // The title under the bar, at the gutter, with the view's select
      // and the range in the same row at its end.
      final title = tester.getRect(find.text(l.webStatsTitle));
      expect(title.left, _gutter);
      expect(title.top, _bar + 32);
      expect(_chip(l.webStatsViewLibrary), findsNothing);
      final select = tester.getRect(find.text(l.webStatsViewLeaderboard));
      final range = tester.getRect(_chip(l.statsRange7d));
      final last = tester.getRect(_chip(l.statsRangeAll));
      expect(select.center.dy, moreOrLessEquals(title.center.dy, epsilon: 1));
      expect(range.center.dy, moreOrLessEquals(select.center.dy, epsilon: 1));
      expect(range.left, greaterThan(select.right));
      expect(last.right, 2496 - _gutter);

      // Six equal-height boards dealt across three balanced columns
      // (0, 1, 2 across the top row; 3, 4, 5 across the second row).
      final cards = find.byType(StatsCard);
      expect(cards, findsNWidgets(6));
      final first = tester.getRect(cards.at(0));
      final second = tester.getRect(cards.at(1));
      final third = tester.getRect(cards.at(2));
      final fourth = tester.getRect(cards.at(3));
      final fifth = tester.getRect(cards.at(4));
      final sixth = tester.getRect(cards.at(5));
      expect(first.left, _gutter);
      expect(first.top, greaterThanOrEqualTo(title.bottom + 24));
      expect(second.top, first.top);
      expect(second.left, first.right + 16);
      expect(third.top, first.top);
      expect(third.right, moreOrLessEquals(2496 - _gutter, epsilon: 2));
      expect(fourth.left, first.left);
      expect(fourth.top, first.bottom + 16);
      expect(fifth.left, second.left);
      expect(fifth.top, second.bottom + 16);
      expect(sixth.left, third.left);
      expect(sixth.top, third.bottom + 16);
      expect(
        first.width,
        moreOrLessEquals((2496 - 2 * _gutter - 32) / 3, epsilon: 1),
      );

      // The page scrolls as a whole, the header with it.
      expect(find.byType(Scrollable), findsOneWidget);
    },
  );

  testWidgets('a desktop picks the view from its select and switches range', (
    tester,
  ) async {
    tester.view
      ..physicalSize = const Size(1600, 1000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final ranges = <String>[];
    final client = MockClient((request) async {
      final uri = request.url;
      final range = uri.queryParameters['range']!;
      ranges.add('${uri.path}?range=$range');
      return switch (uri.path) {
        '/api/v1/stats/leaderboard' => jsonResponse(
          Leaderboard(range: range, boards: [], sharing: true).toJson(),
        ),
        '/api/v1/stats/library' => jsonResponse(_emptyLibrary(range)),
        _ => throw StateError('Unexpected request: $uri'),
      };
    });
    addTearDown(client.close);

    await _pump(tester, client, [Permission.statsRead], desktop: true);
    await tester.tap(_chip(l.statsRange7d));
    await tester.pumpAndSettle();
    await tester.tap(find.text(l.webStatsViewLeaderboard));
    await tester.pumpAndSettle();
    await tester.tap(find.text(l.webStatsViewLibrary).last);
    await tester.pumpAndSettle();
    expect(find.text(l.webStatsLibraryEmpty), findsOneWidget);
    expect(find.text(l.webStatsViewLeaderboard), findsNothing);
    expect(ranges, [
      '/api/v1/stats/leaderboard?range=30d',
      '/api/v1/stats/leaderboard?range=7d',
      '/api/v1/stats/library?range=7d',
    ]);
  });
}

const _gutter = 32.0;
const _bar = PageGutter.desktopBar;

Finder _chip(String label) => find.widgetWithText(ChoiceChip, label);

/// A library with nothing in it, over [range].
Map<String, Object?> _emptyLibrary(String range) => LibraryStats(
  range: range,
  unit: StatsUnit.day,
  totals: const LibraryTotals(
    movies: 0,
    shows: 0,
    episodes: 0,
    files: 0,
    sizeBytes: 0,
    durationSeconds: 0,
  ),
  growth: [],
  growthScale: const GrowthScale(bottom: 0, top: 1),
  arrived: const LibraryArrivals(movies: 0, episodes: 0, sizeBytes: 0),
  resolutions: [],
  videoCodecs: [],
  dynamicRange: [],
  audioCodecs: [],
  libraries: [],
).toJson();

/// A server whose leaderboard has one person on each board.
MockClient _leaderboard() => MockClient((request) async {
  final uri = request.url;
  if (uri.path != '/api/v1/stats/leaderboard') {
    throw StateError('Unexpected request: $uri');
  }
  return jsonResponse({
    'range': uri.queryParameters['range'],
    'sharing': true,
    'boards': [
      for (final metric in LeaderboardMetric.all)
        {
          'metric': metric,
          'entries': [
            {
              'rank': 1,
              'user': {
                'id': 'id-viewer',
                'username': 'viewer',
                'displayName': null,
                'role': 'user',
                'avatarUrl': null,
                'createdAt': '2026-01-01T00:00:00.000Z',
              },
              'value': 3,
              'self': true,
              'standing': true,
              'apart': false,
            },
          ],
        },
    ],
  });
});

Future<void> _pump(
  WidgetTester tester,
  MockClient client,
  List<String> permissions, {
  bool desktop = false,
}) async {
  final user = User.fromJson({
    ...userJson('viewer'),
    'permissions': permissions,
  });
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        authStateProvider.overrideWithValue(
          SignedIn('https://media.test', user),
        ),
        apiProvider.overrideWithValue(
          MatineeApi(base: Uri.parse('https://media.test'), client: client),
        ),
        deviceProvider.overrideWithValue(
          const Device(
            formFactor: FormFactor.handset,
            name: 'Matinee',
            model: '',
            osVersion: '',
            appVersion: '',
            platform: DevicePlatform.android,
            timeZone: 'Europe/Vienna',
          ),
        ),
      ],
      child: MaterialApp(
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        theme: MatineeTheme.data(matineeDark),
        home: desktop
            ? KitDesktop(
                enabled: true,
                child: Builder(
                  // The desktop shell's gutter, and its bar above the page.
                  builder: (context) => MediaQuery(
                    data: MediaQuery.of(context)
                        .copyWith(padding: const EdgeInsets.only(top: _bar)),
                    child: const PageGutter(
                      value: _gutter,
                      desktop: true,
                      child: StatisticsScreen(),
                    ),
                  ),
                ),
              )
            : const StatisticsScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}
