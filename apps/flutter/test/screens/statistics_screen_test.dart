import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/device.dart';
import 'package:matinee/core/session.dart';
import 'package:matinee/kit/kit.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/l10n/app_localizations_en.dart';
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
          '/api/v1/stats/library' => jsonResponse(
            LibraryStats(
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
              arrived: const LibraryArrivals(
                movies: 0,
                episodes: 0,
                sizeBytes: 0,
              ),
              resolutions: [],
              videoCodecs: [],
              dynamicRange: [],
              audioCodecs: [],
              libraries: [],
              watchedTitles: 0,
              watchedPercent: 0,
            ).toJson(),
          ),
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

  testWidgets('playback view shows transcoding summary figures', (
    tester,
  ) async {
    final live = StreamController<List<int>>();
    live.add(utf8.encode('data: {"sessions":[],"streams":0}\n\n'));
    addTearDown(live.close);
    final client = MockClient.streaming((request, _) async {
      final uri = request.url;
      final range = uri.queryParameters['range'] ?? '30d';
      if (uri.path == '/api/v1/stats/live') {
        return http.StreamedResponse(
          live.stream,
          200,
          headers: const {'content-type': 'text/event-stream'},
        );
      }
      if (uri.path == '/api/v1/stats') {
        final body = jsonEncode(
          ServerStats(
            range: range,
            unit: StatsUnit.day,
            totals: const WatchTotals(
              watchSeconds: 3600,
              movieWatchSeconds: 1200,
              showWatchSeconds: 2400,
              plays: 10,
              movies: 2,
              episodes: 8,
              shows: 1,
            ),
            currentStreak: 3,
            longestStreak: 7,
            viewers: 1,
            buckets: [],
            scaleTop: 60,
            activity: [],
            titles: [],
            genres: [],
            users: [],
            methods: const [
              MethodStat(
                method: PlaybackMethod.transcode,
                watchSeconds: 3600,
                plays: 10,
                share: 1,
              ),
            ],
            clients: [],
            qualities: const [
              NamedCount(name: PlaybackQuality.original, plays: 6),
            ],
            transcoding: const TranscodingStats(
              videoTranscodes: 8,
              hardwareEncodes: 6,
              audioConversions: 3,
              toneMapped: 2,
              encodeSeconds: 3720,
              encoders: [],
              videoCodecs: [],
              audioCodecs: [],
            ),
          ).toJson(),
        );
        return http.StreamedResponse(
          Stream.value(utf8.encode(body)),
          200,
          headers: const {'content-type': 'application/json'},
        );
      }
      throw StateError('Unexpected request: $uri');
    });
    addTearDown(client.close);

    await _pump(tester, client, [
      Permission.statsRead,
      Permission.serverStatsRead,
    ]);
    await tester.tap(find.text(l.webStatsViewPlayback));
    await tester.pumpAndSettle();

    expect(find.text(l.webStatsServerQualities), findsOneWidget);
    expect(find.text(l.webStatsServerTranscoding), findsOneWidget);
    expect(find.text(l.webStatsServerVideoTranscodes), findsOneWidget);
    expect(find.text('8'), findsOneWidget);
    expect(
      find.text(l.webStatsServerHardwareShare('6', '75%')),
      findsOneWidget,
    );
    expect(find.text(l.webStatsServerAudioConversions), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    expect(find.text(l.webStatsServerToneMapped), findsOneWidget);
    expect(find.text('2'), findsOneWidget);
    expect(find.text(l.webStatsServerEncodeTime), findsOneWidget);
    expect(find.text('1h 2m'), findsOneWidget);
  });
}

Future<void> _pump(
  WidgetTester tester,
  MockClient client,
  List<String> permissions,
) async {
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
        home: const StatisticsScreen(),
      ),
    ),
  );
  await tester.pumpAndSettle();
}
