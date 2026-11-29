import 'package:flutter/gestures.dart' show PointerDeviceKind;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/input/focus_rings.dart';

void main() {
  tearDown(() => FocusRings.follow(always: false));

  Future<void> pump(WidgetTester tester) => tester.pumpWidget(
    const Directionality(
      textDirection: TextDirection.ltr,
      child: SizedBox.expand(),
    ),
  );

  // The bug it pins: a click left a ring on the avatar it opened the menu
  // from, as Flutter shows focus after a mouse by default.
  testWidgets('rings come with the keyboard and go with a click', (
    tester,
  ) async {
    await pump(tester);
    FocusRings.follow(always: false);
    final focus = FocusManager.instance;
    expect(focus.highlightMode, FocusHighlightMode.touch);

    await tester.sendKeyEvent(LogicalKeyboardKey.tab);
    expect(focus.highlightMode, FocusHighlightMode.traditional);

    await tester.tapAt(const Offset(10, 10), kind: PointerDeviceKind.mouse);
    expect(focus.highlightMode, FocusHighlightMode.touch);

    // A modifier alone, held for a click or the desktop's own shortcut,
    // isn't the keyboard in use.
    await tester.sendKeyEvent(LogicalKeyboardKey.controlLeft);
    expect(focus.highlightMode, FocusHighlightMode.touch);
  });

  testWidgets('always mode keeps rings through a click', (tester) async {
    await pump(tester);
    FocusRings.follow(always: true);
    await tester.tapAt(const Offset(10, 10), kind: PointerDeviceKind.mouse);
    expect(FocusManager.instance.highlightMode, FocusHighlightMode.traditional);
  });
}
