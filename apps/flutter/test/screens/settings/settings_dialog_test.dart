import 'dart:async';

import 'package:flutter/foundation.dart' show LicenseParagraph;
import 'package:flutter/material.dart' show MaterialApp;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/core/app_colors.dart';
import 'package:matinee/core/device.dart';
import 'package:matinee/core/licenses.dart';
import 'package:matinee/core/session.dart';
import 'package:matinee/kit/kit.dart';
import 'package:matinee/kit/modal_backdrop.dart';
import 'package:matinee/l10n/app_localizations.dart';
import 'package:matinee/l10n/app_localizations_en.dart';
import 'package:matinee/router.dart';
import 'package:matinee/screens/settings/licenses_page.dart';
import 'package:matinee/screens/settings/settings_screen.dart';
import 'package:shared_preferences_platform_interface/in_memory_shared_preferences_async.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_async_platform_interface.dart';

import '../../core/fakes.dart';

/// A Linux desktop window, signed in by default, with the kit drawn for a
/// mouse.
ProviderScope _app(
  GoRouter router, {
  AuthState? auth,
  List<Override> overrides = const [],
}) => ProviderScope(
  overrides: [
    deviceProvider.overrideWithValue(_linux),
    authStateProvider.overrideWithValue(
      auth ?? SignedIn('https://media.test', User.fromJson(userJson('viewer'))),
    ),
    appColorsProvider.overrideWithValue((
      light: matineeLight,
      dark: matineeDark,
    )),
    ...overrides,
  ],
  child: MaterialApp.router(
    routerConfig: router,
    locale: const Locale('en'),
    supportedLocales: AppLocalizations.supportedLocales,
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    theme: MatineeTheme.data(matineeLight),
    builder: (context, child) => KitDesktop(enabled: true, child: child!),
  ),
);

const _linux = Device(
  formFactor: FormFactor.handset,
  name: 'Matinee Linux',
  model: 'test',
  osVersion: 'Linux',
  appVersion: '0.0.0',
  platform: DevicePlatform.linux,
);

/// The desktop's routes as the app has them: the pages in the frame's own
/// navigator beside a rail, and Settings and what it opens as Home's
/// children on the root navigator, over the frame.
GoRouter _router({String initialLocation = Routes.home}) {
  final root = GlobalKey<NavigatorState>();
  GoRoute dialog(
    String path,
    Widget Function(GoRouterState state) page, {
    String Function(GoRouterState state)? section,
  }) => GoRoute(
    path: path,
    parentNavigatorKey: root,
    pageBuilder: (context, state) => DialogPage<void>(
      key: state.pageKey,
      barrierLabel: 'Close settings',
      child: section == null
          ? page(state)
          : DesktopSettingsDialog(section: section(state), child: page(state)),
    ),
  );
  return GoRouter(
    navigatorKey: root,
    initialLocation: initialLocation,
    routes: [
      ShellRoute(
        navigatorKey: GlobalKey<NavigatorState>(),
        pageBuilder: (context, state, child) => NoTransitionPage<void>(
          key: state.pageKey,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(width: 64, child: Center(child: Text('rail'))),
              Expanded(child: child),
            ],
          ),
        ),
        routes: [
          GoRoute(
            path: Routes.home,
            builder: (context, state) => const _UnderPage(),
            routes: [
              dialog('settings', (state) => const DesktopSettingsHome()),
              dialog(
                'settings/:page',
                (state) =>
                    SettingsPageScreen(pageKey: state.pathParameters['page']!),
                section: (state) => state.pathParameters['page']!,
              ),
              dialog(
                'licenses/:package',
                (state) => LicenseTextScreen(
                  package: state.pathParameters['package']!,
                ),
              ),
            ],
          ),
        ],
      ),
    ],
  );
}

/// The licenses, one package's with a line of text.
final _licenses = [
  const PackageLicenses(projectPackage, [
    [LicenseParagraph('GNU GENERAL PUBLIC LICENSE', 0)],
  ]),
  const PackageLicenses('tiny_package', [
    [LicenseParagraph('Permission is hereby granted', 0)],
  ]),
];

void main() {
  final l = AppLocalizationsEn();

  setUp(() {
    final previous = SharedPreferencesAsyncPlatform.instance;
    SharedPreferencesAsyncPlatform.instance =
        InMemorySharedPreferencesAsync.empty();
    addTearDown(() => SharedPreferencesAsyncPlatform.instance = previous);
  });

  Future<void> open(
    WidgetTester tester,
    GoRouter router, {
    AuthState? auth,
    List<Override> overrides = const [],
  }) async {
    tester.view.physicalSize = const Size(1600, 1000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    addTearDown(router.dispose);
    await tester.pumpWidget(_app(router, auth: auth, overrides: overrides));
    await tester.pumpAndSettle();
  }

  Finder sidebar(String title) => find.descendant(
    of: find.byType(ListView).first,
    matching: find.text(title),
  );

  // The page stays under the dialog, as it does on the web, and moving
  // between sections leaves it and its state where they were.
  testWidgets(
    'Settings opens over the page, changes section, and closes back',
    (tester) async {
      final router = _router();
      await open(tester, router);

      await tester.tap(find.text('increment'));
      await tester.pump();
      expect(find.text('count 1'), findsOneWidget);

      unawaited(router.push(Routes.settingsPage('appearance')));
      await tester.pumpAndSettle();
      expect(find.text('under page'), findsOneWidget);
      expect(find.text('count 1'), findsOneWidget);
      final panel = tester.getRect(find.byType(DialogPanel));
      expect(panel.center.dx, closeTo(800, 1));
      expect(panel.center.dy, closeTo(500, 1));
      expect(panel.width, greaterThan(1400));
      expect(find.text(l.settingsPageAppearance), findsWidgets);

      await tester.tap(sidebar(l.aboutTitle));
      await tester.pumpAndSettle();
      expect(router.state.uri.path, Routes.settingsPage('about'));
      expect(find.byType(DialogPanel), findsOneWidget);
      expect(find.text('under page'), findsOneWidget);
      expect(find.text('count 1'), findsOneWidget);
      expect(find.text(l.aboutVersion), findsOneWidget);

      await tester.tap(find.byTooltip(l.desktopCloseSettings));
      await tester.pumpAndSettle();
      expect(find.byType(DialogPanel), findsNothing);
      expect(find.text('under page'), findsOneWidget);
      expect(find.text('count 1'), findsOneWidget);
    },
  );

  // The web's dialog dims the whole window, the rail and the bar with the
  // page, and a click on any of them closes it.
  testWidgets('the dialog lies over the frame, rail and all', (tester) async {
    final router = _router();
    await open(tester, router);

    unawaited(router.push(Routes.settingsPage('appearance')));
    await tester.pumpAndSettle();
    expect(
      tester.getRect(find.byType(ModalBackdrop)),
      Offset.zero & const Size(1600, 1000),
    );

    await tester.tapAt(const Offset(32, 500));
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsNothing);
    expect(router.state.uri.path, Routes.home);
  });

  // The dialog stays while its sections change: what was typed in its
  // search is still there, and Escape clears it before it closes anything.
  testWidgets('the search outlives a section change, and Escape clears it', (
    tester,
  ) async {
    final router = _router();
    await open(tester, router);

    unawaited(router.push(Routes.settingsPage('appearance')));
    await tester.pumpAndSettle();
    final search = find.descendant(
      of: find.byType(DesktopSettingsDialog),
      matching: find.byType(EditableText),
    );
    await tester.enterText(search.first, 'ab');
    await tester.pump();

    await tester.tap(sidebar(l.aboutTitle));
    await tester.pumpAndSettle();
    expect(router.state.uri.path, Routes.settingsPage('about'));
    expect(tester.widget<EditableText>(search.first).controller.text, 'ab');

    await tester.tap(search.first);
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(tester.widget<EditableText>(search.first).controller.text, isEmpty);
    expect(find.byType(DialogPanel), findsOneWidget);

    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsNothing);
  });

  // Licenses is opened from About rather than listed in the sidebar, and
  // while it reads every package's licenses it stays a section in the
  // dialog rather than flashing a full-screen PageFrame over everything.
  testWidgets(
    'Licenses is not in the sidebar and keeps the dialog up while it loads',
    (tester) async {
      final licenses = Completer<List<PackageLicenses>>();
      final router = _router();
      await open(
        tester,
        router,
        overrides: [licensesProvider.overrideWith((ref) => licenses.future)],
      );

      unawaited(router.push(Routes.settingsPage('about')));
      await tester.pumpAndSettle();
      expect(sidebar(l.aboutLicenses), findsNothing);

      await tester.tap(
        find.descendant(
          of: find.byType(ListView).last,
          matching: find.text(l.aboutLicenses),
        ),
      );
      for (var frame = 0; frame < 5; frame++) {
        await tester.pump(const Duration(milliseconds: 16));
        expect(find.byType(DialogPanel), findsOneWidget);
        expect(find.byType(PageFrame), findsNothing);
        expect(find.text('under page'), findsOneWidget);
      }
      expect(find.byType(LoadingState), findsOneWidget);

      licenses.complete(_licenses);
      await tester.pumpAndSettle();
      expect(find.byType(DialogPanel), findsOneWidget);
      expect(find.text(l.aboutLicensesPackages), findsOneWidget);
      expect(find.text('tiny_package'), findsOneWidget);
    },
  );

  // About's row to Licenses moves to that section in place rather than
  // opening a second Settings over the first.
  testWidgets("About's Licenses row takes About's place", (tester) async {
    final router = _router();
    await open(
      tester,
      router,
      overrides: [licensesProvider.overrideWith((ref) async => _licenses)],
    );

    unawaited(router.push(Routes.settingsPage('about')));
    await tester.pumpAndSettle();
    expect(sidebar(l.aboutLicenses), findsNothing);
    await tester.tap(
      find.descendant(
        of: find.byType(ListView).last,
        matching: find.text(l.aboutLicenses),
      ),
    );
    await tester.pumpAndSettle();
    expect(router.state.uri.path, Routes.settingsPage('licenses'));
    expect(find.byType(DialogPanel), findsOneWidget);

    await tester.tap(find.byTooltip(l.desktopCloseSettings));
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsNothing);
    expect(router.state.uri.path, Routes.home);
  });

  // A license's text is a dialog of its own over Settings, as the web's
  // editors are, and its close goes back to the list.
  testWidgets("a license's text opens over Settings and closes back", (
    tester,
  ) async {
    final router = _router();
    await open(
      tester,
      router,
      overrides: [licensesProvider.overrideWith((ref) async => _licenses)],
    );

    unawaited(router.push(Routes.settingsPage('licenses')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('tiny_package'));
    await tester.pumpAndSettle();
    expect(router.state.uri.path, Routes.license('tiny_package'));
    expect(find.byType(DialogPanel), findsNWidgets(2));
    expect(find.text('Permission is hereby granted'), findsOneWidget);

    await tester.tap(find.byTooltip(l.commonClose));
    await tester.pumpAndSettle();
    expect(router.state.uri.path, Routes.settingsPage('licenses'));
    expect(find.byType(DialogPanel), findsOneWidget);
  });

  // A settings address opened on its own has Home under it, which closing
  // leaves in the frame.
  testWidgets('a deep link opens its section over Home', (tester) async {
    final router = _router(initialLocation: Routes.settingsPage('appearance'));
    await open(tester, router);

    expect(find.text(l.settingsPageAppearance), findsWidgets);
    expect(find.text('under page'), findsOneWidget);

    await tester.tap(find.byTooltip(l.desktopCloseSettings));
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsNothing);
    expect(find.text('under page'), findsOneWidget);
  });

  // Offline, sessions live on the server: DesktopSettingsHome opens
  // Appearance instead of Account, and the sidebar hides Account.
  testWidgets('offline Settings opens Appearance and hides Account', (
    tester,
  ) async {
    final router = _router();
    await open(
      tester,
      router,
      auth: Offline('https://media.test', User.fromJson(userJson('viewer'))),
    );

    unawaited(router.push(Routes.settings));
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsOneWidget);
    expect(sidebar(l.settingsPageAccount), findsNothing);
    expect(sidebar(l.settingsPageAppearance), findsOneWidget);
    expect(sidebar(l.aboutLicenses), findsNothing);
    expect(find.text(l.webAppearanceColorScheme), findsOneWidget);
    expect(find.text(l.accountSessionsTitle), findsNothing);

    await tester.tap(find.byTooltip(l.desktopCloseSettings));
    await tester.pumpAndSettle();
    expect(find.byType(DialogPanel), findsNothing);
    expect(router.state.uri.path, Routes.home);
  });
}

/// A page under Settings with a number of its own, which closing must leave
/// as it was.
class _UnderPage extends StatefulWidget {
  const _UnderPage();

  @override
  State<_UnderPage> createState() => _UnderPageState();
}

class _UnderPageState extends State<_UnderPage> {
  var _count = 0;

  @override
  Widget build(BuildContext context) => ColoredBox(
    color: MatineeTheme.of(context).background,
    child: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('under page'),
          Text('count $_count'),
          GestureDetector(
            onTap: () => setState(() => _count++),
            child: const Text('increment'),
          ),
        ],
      ),
    ),
  );
}
