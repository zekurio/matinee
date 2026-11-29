import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:matinee/kit/motion.dart';

const _width = 800.0;

/// A tab's first page: a long list, to see it keep its place.
class _Tab extends StatelessWidget {
  const _Tab(this.name);

  final String name;

  @override
  Widget build(BuildContext context) => ListView.builder(
    key: PageStorageKey(name),
    itemCount: 100,
    itemExtent: 100,
    itemBuilder: (context, i) => Text('$name $i'),
  );
}

/// Three tabs in a shell route, as the app's, fading in [TabFade]. Back
/// on a tab but the first goes to the first, as the app's shell does.
Future<StatefulNavigationShell Function()> _tabs(
  WidgetTester tester, {
  bool reduceMotion = false,
}) async {
  tester.view.physicalSize = const Size(_width, 600);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  late StatefulNavigationShell current;
  final router = GoRouter(
    initialLocation: '/a',
    routes: [
      StatefulShellRoute(
        builder: (context, state, shell) {
          current = shell;
          return PopScope(
            canPop: shell.currentIndex == 0,
            onPopInvokedWithResult: (didPop, _) {
              if (!didPop) shell.goBranch(0);
            },
            child: shell,
          );
        },
        navigatorContainerBuilder: (context, shell, children) => TabFade(
          index: shell.currentIndex,
          background: const Color(0xFF000000),
          children: children,
        ),
        branches: [
          for (final name in ['a', 'b', 'c'])
            StatefulShellBranch(
              routes: [
                GoRoute(
                  path: '/$name',
                  builder: (context, state) => _Tab(name),
                ),
              ],
            ),
        ],
      ),
    ],
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    MaterialApp.router(
      routerConfig: router,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: reduceMotion),
        child: child!,
      ),
    ),
  );
  return () => current;
}

/// How opaque the tab with [text] is drawn.
double _opacity(WidgetTester tester, String text) {
  var opacity = 1.0;
  final fades = find.ancestor(
    of: find.text(text),
    matching: find.byType(FadeTransition),
  );
  for (final fade in tester.widgetList<FadeTransition>(fades)) {
    opacity *= fade.opacity.value;
  }
  return opacity;
}

void main() {
  testWidgets('Back from another tab returns to the first tab', (tester) async {
    final shell = await _tabs(tester);
    shell().goBranch(1);
    await tester.pumpAndSettle();

    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(shell().currentIndex, 0);
  });

  testWidgets('a tab restores its scroll position when revisited', (
    tester,
  ) async {
    final shell = await _tabs(tester);
    tester
        .state<ScrollableState>(find.byType(Scrollable))
        .position
        .jumpTo(1000);
    await tester.pump();
    expect(find.text('a 10'), findsOneWidget);

    shell().goBranch(1);
    await tester.pumpAndSettle();
    shell().goBranch(0);
    await tester.pumpAndSettle();

    expect(find.text('a 0'), findsNothing);
    expect(tester.getTopLeft(find.text('a 10')).dy, 0);
  });

  testWidgets(
    'with reduce motion enabled, switching tabs finishes immediately',
    (tester) async {
      final shell = await _tabs(tester, reduceMotion: true);
      shell().goBranch(1);
      await tester.pump();

      expect(_opacity(tester, 'b 0'), 1);
      expect(find.text('a 0'), findsNothing);
    },
  );
}
