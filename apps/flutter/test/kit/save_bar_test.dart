import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/session.dart';
import 'package:matinee/kit/kit.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/l10n/app_localizations_en.dart';
import 'package:matinee/screens/settings/admin/admin_parts.dart';
import 'package:matinee/screens/settings/admin/trickplay_page.dart';

/// The bare bar at [width] with German labels.
Future<void> _pumpBar(
  WidgetTester tester, {
  SaveBarStatus status = SaveBarStatus.unsaved,
  String? message,
  double width = 360,
}) async {
  tester.view.physicalSize = Size(width, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    Directionality(
      textDirection: TextDirection.ltr,
      child: MediaQuery(
        data: MediaQueryData(size: Size(width, 800)),
        child: MatineeTheme.wrap(
          matineeDark,
          Align(
            alignment: Alignment.bottomCenter,
            child: SaveBar(
              status: status,
              statusLabel: status == SaveBarStatus.failed
                  ? 'Änderungen konnten nicht gespeichert werden'
                  : 'Ungespeicherte Änderungen',
              resetLabel: 'Zurücksetzen',
              saveLabel: switch (status) {
                SaveBarStatus.saving => 'Wird gespeichert …',
                SaveBarStatus.saved => 'Gespeichert',
                SaveBarStatus.failed => 'Erneut versuchen',
                SaveBarStatus.unsaved => 'Speichern',
              },
              message: message,
              onReset: () {},
              onSave: () {},
            ),
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

/// What the bar reads out without showing it.
Finder _said(String label) => find.byWidgetPredicate(
  (widget) => widget is Semantics && widget.properties.label == label,
);

void main() {
  final l = AppLocalizationsEn();

  // The bug it pins: a wide bar showed a failure twice, over the buttons and
  // beside them, and a screen reader heard the status once for the bar and
  // again for each place it showed.
  testWidgets('a failure shows once and reads once, at either width', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    const status = 'Änderungen konnten nicht gespeichert werden';
    const reason = 'Der Server hat abgelehnt.';
    for (final width in [360.0, 1400.0]) {
      await _pumpBar(
        tester,
        status: SaveBarStatus.failed,
        message: reason,
        width: width,
      );
      expect(find.textContaining(status), findsOneWidget);
      expect(find.textContaining(reason), findsOneWidget);
      expect(find.text(status), width > 360 ? findsOneWidget : findsNothing);
      expect(
        tester.getSemantics(find.bySemanticsLabel(RegExp(status))).label,
        '$status. $reason',
      );
    }

    await _pumpBar(tester, width: 1400);
    expect(
      tester.getSemantics(find.bySemanticsLabel(RegExp('Ungespeicherte'))),
      isSemantics(label: 'Ungespeicherte Änderungen', isLiveRegion: true),
    );
    semantics.dispose();
  });

  group('SaveBarPage lifecycle', () {
    Future<void> pump(
      WidgetTester tester, {
      Future<void> Function()? onSave,
      bool startDirty = true,
    }) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('en'),
          supportedLocales: AppLocalizations.supportedLocales,
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          theme: MatineeTheme.data(matineeDark),
          home: _Harness(
            key: ValueKey(startDirty),
            startDirty: startDirty,
            onSave: onSave ?? () async {},
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('a save spins, then reports Saved and goes', (tester) async {
      final save = Completer<void>();
      await pump(tester, onSave: () => save.future);
      await tester.tap(find.text(l.saveBarSave));
      await tester.pump();
      expect(_said(l.webCommonSaveBarSaving), findsOneWidget);
      expect(find.byType(Spinner), findsOneWidget);

      save.complete();
      await tester.pump();
      await tester.pump();
      expect(_said(l.webCommonSaveBarSaved), findsOneWidget);
      expect(find.text(l.webCommonSaveBarDone), findsOneWidget);

      await tester.pump(savedFor);
      await tester.pumpAndSettle();
      expect(find.byType(SaveBar), findsNothing);
    });

    // The bug it pins: the keyboard came up over the bar and the list's end.
    testWidgets('the bar keeps clear of the keyboard', (tester) async {
      await pump(tester);
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();

      expect(tester.getRect(find.byType(SaveBar)).bottom, 500);
    });

    // The bug it pins: a failure whose edits were undone by hand came back
    // with the next edit before anything was tried.
    testWidgets('a failure goes with the edits it failed to save', (
      tester,
    ) async {
      await pump(tester, onSave: () async => throw Exception('refused'));
      await tester.tap(find.text(l.saveBarSave));
      await tester.pump();
      await tester.pump();
      expect(find.text(l.webCommonSaveBarRetry), findsOneWidget);

      await tester.tap(find.text('Undo'));
      await tester.pumpAndSettle();
      expect(find.byType(SaveBar), findsNothing);

      await tester.tap(find.text('Edit'));
      await tester.pumpAndSettle();
      expect(find.text(l.saveBarSave), findsOneWidget);
      expect(find.text(l.webCommonSaveBarRetry), findsNothing);
      expect(find.textContaining(l.webCommonSaveBarFailed), findsNothing);
    });

    // The bug it pins: the first save's "Saved" ran out during the second
    // one, which put Save back while that was still on its way.
    testWidgets('a save soon after another keeps spinning', (tester) async {
      Completer<void>? second;
      await pump(tester, onSave: () async => second?.future);
      await tester.tap(find.text(l.saveBarSave));
      await tester.pump();
      await tester.pump();
      expect(find.text(l.webCommonSaveBarDone), findsOneWidget);

      await tester.tap(find.text('Edit'));
      await tester.pump();
      second = Completer();
      await tester.tap(find.text(l.saveBarSave));
      await tester.pump();
      await tester.pump(savedFor);
      expect(find.byType(Spinner), findsOneWidget);
      expect(find.text(l.saveBarSave), findsNothing);

      second.complete();
      await tester.pump();
      await tester.pump();
      expect(find.text(l.webCommonSaveBarDone), findsOneWidget);
      await tester.pump(savedFor);
      await tester.pumpAndSettle();
      expect(find.byType(SaveBar), findsNothing);
    });

    // The bug it pins: an admin page rebuilt from the server's answer after a
    // save, throwing the save bar away before it could say "Saved".
    testWidgets('a saved admin page waits for reread and says Saved first', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(400, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);

      var kept = const TrickplaySettings(
        enabled: true,
        intervalSeconds: 10,
        width: 320,
        keyframesOnly: false,
        hardwareDecoding: false,
      );
      Completer<void>? reread;
      final client = MockClient((request) async {
        if (request.url.path != '/api/v1/admin/trickplay') {
          return http.Response('', 404);
        }
        if (request.method == 'PUT') {
          kept = TrickplaySettings.fromJson(jsonDecode(request.body));
        } else {
          await reread?.future;
        }
        return http.Response(
          jsonEncode(
            AdminTrickplaySettings(
              settings: kept,
              hardwareAcceleration: null,
              videos: 3,
              ready: 1,
            ).toJson(),
          ),
          200,
        );
      });
      addTearDown(client.close);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            apiProvider.overrideWithValue(
              MatineeApi(base: Uri.parse('https://media.test'), client: client),
            ),
          ],
          child: MaterialApp(
            locale: const Locale('en'),
            supportedLocales: AppLocalizations.supportedLocales,
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            theme: MatineeTheme.data(matineeDark),
            home: const TrickplayPage(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(SaveBar), findsNothing);

      await tester.tap(find.text(l.webTrickplayKeyframesOnly));
      await tester.pumpAndSettle();
      reread = Completer();
      await tester.tap(find.text(l.saveBarSave));
      await tester.pump();
      await tester.pump();
      expect(kept.keyframesOnly, isTrue);
      expect(find.byType(Spinner), findsOneWidget);
      expect(find.text(l.saveBarSave), findsNothing);

      reread.complete();
      await tester.pump();
      await tester.pump();
      expect(find.text(l.webCommonSaveBarDone), findsOneWidget);

      await tester.pump(savedFor);
      await tester.pumpAndSettle();
      expect(find.byType(SaveBar), findsNothing);
    });
  });
}

class _Harness extends StatefulWidget {
  const _Harness({super.key, required this.startDirty, required this.onSave});

  final bool startDirty;
  final Future<void> Function() onSave;

  @override
  State<_Harness> createState() => _HarnessState();
}

class _HarnessState extends State<_Harness> {
  late var _dirty = widget.startDirty;

  @override
  Widget build(BuildContext context) => SaveBarPage(
    title: 'Branding',
    dirty: _dirty,
    onReset: () => setState(() => _dirty = false),
    onSave: () async {
      await widget.onSave();
      if (mounted) setState(() => _dirty = false);
    },
    child: Column(
      children: [
        GestureDetector(
          onTap: () => setState(() => _dirty = true),
          child: const Text('Edit'),
        ),
        GestureDetector(
          onTap: () => setState(() => _dirty = false),
          child: const Text('Undo'),
        ),
      ],
    ),
  );
}
