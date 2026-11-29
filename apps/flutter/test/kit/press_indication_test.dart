import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/kit/kit.dart';

void main() {
  // A desktop hides its focus rings at each click by setting the highlight
  // mode to touch, which must not take the pointer's hover with them.
  testWidgets('hover shows while focus rings are hidden', (tester) async {
    final strategy = FocusManager.instance.highlightStrategy;
    addTearDown(() => FocusManager.instance.highlightStrategy = strategy);
    FocusManager.instance.highlightStrategy =
        FocusHighlightStrategy.alwaysTouch;

    PressState? shown;
    final hovers = <bool>[];
    await tester.pumpWidget(
      MaterialApp(
        home: MatineeTheme.wrap(
          matineeDark,
          Align(
            alignment: Alignment.topLeft,
            child: PressIndication(
              onPressed: () {},
              onHover: hovers.add,
              builder: (context, state) {
                shown = state;
                return const SizedBox(width: 40, height: 40);
              },
            ),
          ),
        ),
      ),
    );
    expect(shown, PressState.idle);

    final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
    addTearDown(mouse.removePointer);
    await mouse.addPointer(location: const Offset(200, 200));
    await mouse.moveTo(const Offset(20, 20));
    await tester.pump();
    expect(shown, PressState.hovered);

    // A click, after which the pointer still rests on it.
    await mouse.down(const Offset(20, 20));
    await tester.pump();
    await mouse.up();
    await tester.pump(KitMotion.press);
    await tester.pump();
    expect(shown, PressState.hovered);

    await mouse.moveTo(const Offset(200, 200));
    await tester.pump();
    expect(shown, PressState.idle);
    expect(hovers, [true, false]);
  });
}
