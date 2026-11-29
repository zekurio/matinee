import 'dart:convert';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/services.dart' show Uint8List;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/auth_state.dart';
import 'package:matinee/core/session.dart' show apiProvider, authStateProvider;
import 'package:matinee/downloads/downloads.dart';
import 'package:matinee/input/smooth_wheel.dart';
import 'package:matinee/kit/kit.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/media/artwork.dart';
import 'package:matinee/media/cards.dart';

import 'fixtures.dart';

final class _NoCache implements ArtworkCache {
  @override
  Future<Uint8List?> read(Uri url) async => null;

  @override
  Future<void> write(Uri url, Uint8List bytes) async {}
}

/// [card] on a page of its own, in a desktop's window when [desktop] says,
/// with the server's requests in [requests] and the pages it opened in
/// [opened].
Future<void> _pump(
  WidgetTester tester,
  Widget card, {
  required bool desktop,
  List<http.Request>? requests,
  List<String>? opened,
}) async {
  tester.view.physicalSize = const Size(1280, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  // It answers the marks and nothing else, as no picture is asked for.
  final server = MockClient((request) async {
    final path = request.url.path;
    if (!path.contains('watched') && !path.contains('favorite')) {
      return http.Response('', 404);
    }
    requests?.add(request);
    return http.Response(
      '{}',
      200,
      headers: {'content-type': 'application/json'},
    );
  });
  Widget page(String path) {
    opened?.add(path);
    return const SizedBox.expand();
  }

  final router = GoRouter(
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => Align(
          alignment: Alignment.topLeft,
          child: SizedBox(width: 320, child: card),
        ),
      ),
      GoRoute(
        path: '/play/:id',
        builder: (context, state) => page(state.uri.path),
      ),
      GoRoute(
        path: '/title/:id',
        builder: (context, state) => page(state.uri.path),
      ),
      GoRoute(
        path: '/episode/:id',
        builder: (context, state) => page(state.uri.path),
      ),
    ],
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        apiProvider.overrideWithValue(
          MatineeApi(
            base: Uri.parse('https://media.example.com'),
            client: server,
          ),
        ),
        artworkLoaderProvider.overrideWithValue(
          ArtworkLoader(server, _NoCache()),
        ),
        mayDownloadProvider.overrideWithValue(false),
        authStateProvider.overrideWithValue(const NoServer()),
        shownDownloadsProvider.overrideWithValue(const {}),
      ],
      child: MaterialApp.router(
        routerConfig: router,
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        theme: MatineeTheme.data(matineeDark),
        builder: (context, child) =>
            KitDesktop(enabled: desktop, child: child!),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

/// Where a mouse waits off every card.
const _away = Offset(1200, 780);

/// A mouse resting on [finder], once the wheel has settled.
Future<TestGesture> _hover(WidgetTester tester, Finder finder) async {
  final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
  addTearDown(mouse.removePointer);
  await mouse.addPointer(location: _away);
  await mouse.moveTo(tester.getCenter(finder));
  await tester.pump(WheelSettle.settle);
  await tester.pumpAndSettle();
  return mouse;
}

/// How opaque the [CardIconButton] or [CardPlayButton] in [finder] is.
double _opacity(WidgetTester tester, Finder finder) => tester
    .widget<AnimatedOpacity>(
      find.ancestor(of: finder, matching: find.byType(AnimatedOpacity)).first,
    )
    .opacity;

final _episode = MediaItem.fromJson(
  itemJson(
    'ep1',
    title: titleJson('show1', kind: 'show', name: 'Severance'),
    episodeTitle: 'Good News About Hell',
    season: 1,
    episode: 1,
    position: 600,
  ),
);

final _movie = TitleSummary.fromJson(titleJson('movie1', name: 'Arrival'));

void main() {
  testWidgets('a desktop episode card shows Play and its icons on a hover', (
    tester,
  ) async {
    await _pump(tester, EpisodeCard(item: _episode), desktop: true);
    expect(find.byType(CardPlayButton), findsOneWidget);
    // Three icons: the tick, the heart, and the menu.
    expect(find.byType(CardIconButton), findsNWidgets(3));
    expect(_opacity(tester, find.byType(CardPlayButton)), 0);

    await _hover(tester, find.byType(EpisodeCard));
    expect(_opacity(tester, find.byType(CardPlayButton)), 1);
    expect(_opacity(tester, find.byType(CardIconButton).first), 1);
    expect(tester.widget<CardScrim>(find.byType(CardScrim)).shown, isTrue);
  });

  // The web's Play gets a dark circle and the accent under the pointer,
  // on a desktop, whose pointer shows hover from the start.
  testWidgets('Play lights up under the pointer', (tester) async {
    FocusManager.instance.highlightStrategy =
        FocusHighlightStrategy.alwaysTraditional;
    addTearDown(
      () => FocusManager.instance.highlightStrategy =
          FocusHighlightStrategy.automatic,
    );
    await _pump(tester, EpisodeCard(item: _episode), desktop: true);
    final art = tester.getRect(find.byType(ArtFrame));
    final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
    addTearDown(mouse.removePointer);
    await mouse.addPointer(location: _away);
    // On the card, clear of Play.
    await mouse.moveTo(art.topLeft + const Offset(12, 12));
    await tester.pump(WheelSettle.settle);
    await tester.pumpAndSettle();
    final circle = find.descendant(
      of: find.byType(CardPlayButton),
      matching: find.byType(AnimatedOpacity),
    );
    expect(_opacity(tester, find.byType(CardPlayButton)), 1);
    expect(tester.widget<AnimatedOpacity>(circle.first).opacity, 0);

    await mouse.moveTo(tester.getCenter(find.byType(CardPlayButton)));
    await tester.pumpAndSettle();
    expect(tester.widget<AnimatedOpacity>(circle.first).opacity, 1);
  });

  testWidgets('a card scrolled under a resting pointer waits to show them', (
    tester,
  ) async {
    await _pump(tester, EpisodeCard(item: _episode), desktop: true);
    final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
    addTearDown(mouse.removePointer);
    await mouse.addPointer(location: _away);
    WheelSettle.scrolled();
    await mouse.moveTo(tester.getCenter(find.byType(EpisodeCard)));
    await tester.pump();
    expect(tester.widget<CardScrim>(find.byType(CardScrim)).shown, isFalse);

    // The wheel's clock is the wall's, so the wait passes on it, then on
    // the test's for the timer.
    await tester.runAsync(() => Future<void>.delayed(WheelSettle.settle));
    await tester.pump(WheelSettle.settle);
    expect(tester.widget<CardScrim>(find.byType(CardScrim)).shown, isTrue);
    await tester.pumpAndSettle();
  });

  testWidgets('a phone or tablet card has none of them', (tester) async {
    await _pump(tester, EpisodeCard(item: _episode), desktop: false);
    expect(find.byType(CardIconButton), findsNothing);
    expect(find.byType(CardPlayButton), findsNothing);
    expect(find.byType(CardScrim), findsNothing);

    await _pump(
      tester,
      TitleCard(title: _movie, detail: '2016'),
      desktop: false,
    );
    expect(find.byType(CardIconButton), findsNothing);
    expect(find.byType(CardPlayButton), findsNothing);
  });

  testWidgets('Play on a desktop episode card plays it', (tester) async {
    final opened = <String>[];
    await _pump(
      tester,
      EpisodeCard(item: _episode),
      desktop: true,
      opened: opened,
    );
    await _hover(tester, find.byType(EpisodeCard));
    await tester.tap(find.byType(CardPlayButton));
    await tester.pumpAndSettle();
    expect(opened, ['/play/ep1']);
  });

  testWidgets('the heart makes the episode a favorite', (tester) async {
    final requests = <http.Request>[];
    await _pump(
      tester,
      EpisodeCard(item: _episode),
      desktop: true,
      requests: requests,
    );
    await _hover(tester, find.byType(EpisodeCard));
    await tester.tap(find.bySemanticsLabel(RegExp('^Add .* to favorites')));
    await tester.pumpAndSettle();
    expect(requests, hasLength(1));
    final body = jsonDecode(requests.single.body) as Map<String, Object?>;
    expect(requests.single.url.path, contains('favorite'));
    expect(body['favorite'], isTrue);
    // It shows as one ahead of the row's next fetch.
    expect(
      find.bySemanticsLabel(RegExp('^Remove .* from favorites')),
      findsOneWidget,
    );
  });

  testWidgets('the tick asks when, then marks the episode watched', (
    tester,
  ) async {
    final requests = <http.Request>[];
    await _pump(
      tester,
      EpisodeCard(item: _episode),
      desktop: true,
      requests: requests,
    );
    await _hover(tester, find.byType(EpisodeCard));
    await tester.tap(find.bySemanticsLabel(RegExp('^Mark .* watched')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Just now'));
    await tester.pumpAndSettle();
    expect(requests, hasLength(1));
    final body = jsonDecode(requests.single.body) as Map<String, Object?>;
    expect(requests.single.url.path, contains('watched'));
    expect(body['watched'], isTrue);
    expect(find.bySemanticsLabel(RegExp('^Mark .* unwatched')), findsOneWidget);
  });

  testWidgets('the menu opens the card\'s actions', (tester) async {
    await _pump(tester, EpisodeCard(item: _episode), desktop: true);
    await _hover(tester, find.byType(EpisodeCard));
    await tester.tap(find.bySemanticsLabel(RegExp('^More actions for')));
    await tester.pumpAndSettle();
    expect(find.byType(SheetItem), findsWidgets);
  });

  testWidgets('a desktop poster card shows Play and its icons on a hover', (
    tester,
  ) async {
    final requests = <http.Request>[];
    await _pump(
      tester,
      TitleCard(title: _movie, detail: '2016'),
      desktop: true,
      requests: requests,
    );
    expect(find.byType(CardIconButton), findsNWidgets(3));
    expect(_opacity(tester, find.byType(CardPlayButton)), 0);
    await _hover(tester, find.byType(TitleCard));
    expect(_opacity(tester, find.byType(CardPlayButton)), 1);

    await tester.tap(find.bySemanticsLabel(RegExp('^Add .* to favorites')));
    await tester.pumpAndSettle();
    expect(requests.single.url.path, contains('favorite'));
  });
}
