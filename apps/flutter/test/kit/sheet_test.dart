import 'dart:async';

import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/kit/kit.dart';

void main() {
  const window = Size(1600, 1000);
  const content = Key('content');

  Future<BuildContext> pump(
    WidgetTester tester, {
    required bool dialogs,
  }) async {
    tester.view.physicalSize = window;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    late BuildContext opener;
    await tester.pumpWidget(
      MaterialApp(
        theme: MatineeTheme.data(matineeDark),
        builder: (context, child) =>
            KitDesktop(enabled: dialogs, child: child!),
        home: Builder(
          builder: (context) {
            opener = context;
            return const SizedBox.expand();
          },
        ),
      ),
    );
    return opener;
  }

  Future<void> open(WidgetTester tester, BuildContext opener) async {
    unawaited(
      Sheet.show<void>(
        opener,
        dismissLabel: 'Close',
        builder: (context) => const Sheet(
          title: 'Episode',
          child: SizedBox(key: content, height: 120, width: double.infinity),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('a sheet rises from the bottom where nothing says otherwise', (
    tester,
  ) async {
    await open(tester, await pump(tester, dialogs: false));
    final rect = tester.getRect(find.byKey(content));
    // Under the 640 a sheet gets at most, and on the window's bottom edge.
    expect(rect.width, lessThanOrEqualTo(Sheet.widest));
    expect(rect.bottom, greaterThan(window.height - 60));
  });

  // The desktop's: the episode's actions, the filters, and the rest open
  // in the middle of the window, not along its bottom.
  testWidgets('a desktop opens its sheets as dialogs', (tester) async {
    await open(tester, await pump(tester, dialogs: true));
    final rect = tester.getRect(find.byKey(content));
    expect(rect.width, lessThanOrEqualTo(Sheet.widestDialog));
    expect(rect.center.dy, closeTo(window.height / 2, 60));
    expect(rect.center.dx, closeTo(window.width / 2, 1));

    // Escape closes it, as it does a dialog.
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byKey(content), findsNothing);
  });
}
