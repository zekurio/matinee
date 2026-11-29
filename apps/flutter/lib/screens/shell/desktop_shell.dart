import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart'
    show kBackMouseButton, kForwardMouseButton;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../api/extensions.dart';
import '../../api/matinee_api.dart' show Library, LibraryKind, Permission, User;
import '../../core/desktop_history.dart';
import '../../core/permissions.dart';
import '../../core/session.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/avatar.dart';
import '../../router.dart';
import '../home/home_data.dart' show librariesProvider;
import '../requests/requests_data.dart' show discoverRailsProvider;
import '../sign_in/server_switcher.dart';
import 'desktop_shortcuts.dart';

/// The rail's width, and the logo cell's, as the web's `w-16`.
const desktopRailWidth = 64.0;

/// The bar's height, as the web's `h-16`.
const desktopBarHeight = 64.0;

/// How long a page's area takes to fade in: soft from the first frame, so
/// a page arrives rather than appears.
const _pageFade = Duration(milliseconds: 180);

const _statisticsPermissions = [
  Permission.serverStatsRead,
  Permission.statsRead,
];

/// The signed-in desktop frame, mirroring the SolidJS web app's: a solid 64
/// rail of destinations down the left with a hairline border on its page side,
/// its logo cell on top and Settings at its foot, a solid bar along the top
/// with Back and Forward, the search that Ctrl/Cmd+K reaches, and the
/// account's menu, and the page filling the rest. Downloads sits in the rail
/// for offline files.
///
/// The page's area runs up under the bar, with the bar's 64 as its top
/// padding so a title's backdrop starts at the window's top.
///
/// It stays while the pages change under it, in its own navigator: a new
/// page shows at once and its area fades in, so the frame never moves and
/// two pages never show over each other. Settings opens as a dialog with
/// its own sections in the page area, over the page it opened from, so the
/// fade follows that page and neither opening nor closing it fades.
class DesktopShell extends ConsumerStatefulWidget {
  const DesktopShell({super.key, required this.path, required this.child});

  /// Where the router is, which the rail marks and the page fade follows.
  final String path;

  /// The pages' navigator.
  final Widget child;

  @override
  ConsumerState<DesktopShell> createState() => _DesktopShellState();
}

class _DesktopShellState extends ConsumerState<DesktopShell> {
  final _search = TextEditingController();
  final _searchFocus = FocusNode(debugLabel: 'desktop search');
  late final _target = DesktopSearchTarget(_searchFocus, _search);
  GoRouter? _router;

  /// The page in the frame, which the rail marks and the fade follows. A
  /// dialog over it, Settings or a page Settings opens, leaves it as it was;
  /// one opened on its own has Home under it.
  late String _page;
  var _recording = false;
  var _started = false;

  @override
  void initState() {
    super.initState();
    _page = Routes.opensAsDialog(widget.path) ? Routes.home : widget.path;
    ref.read(desktopSearchRegistryProvider).add(_target);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final router = GoRouter.of(context);
    if (!identical(router, _router)) {
      _router?.routerDelegate.removeListener(_scheduleRecord);
      _router = router;
      router.routerDelegate.addListener(_scheduleRecord);
    }
    _syncQuery();
    if (!_started) {
      _started = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _recordNow();
      });
    }
  }

  @override
  void didUpdateWidget(DesktopShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.path != oldWidget.path) {
      _syncQuery();
      if (!Routes.opensAsDialog(widget.path)) _page = widget.path;
    }
  }

  /// The search page's words in the bar, however it was reached: from the
  /// bar, or by Back and Forward.
  void _syncQuery() {
    final query = _router?.state.uri.queryParameters['q'];
    if (widget.path == Routes.search &&
        query != null &&
        query.isNotEmpty &&
        _search.text != query) {
      _search.text = query;
    }
  }

  @override
  void dispose() {
    ref.read(desktopSearchRegistryProvider).remove(_target);
    _router?.routerDelegate.removeListener(_scheduleRecord);
    _search.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  void _scheduleRecord() {
    if (_recording) return;
    _recording = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _recording = false;
      if (mounted) _recordNow();
    });
  }

  void _recordNow() {
    final router = _router;
    if (router == null) return;
    ref.read(historyStepsProvider.notifier).record(router.state.uri.toString());
  }

  void _back() {
    final target = ref.read(historyStepsProvider.notifier).back();
    if (target == null) return;
    _go(target);
  }

  void _forward() {
    final target = ref.read(historyStepsProvider.notifier).forward();
    if (target == null) return;
    _go(target);
  }

  /// A dialog's address opens over the page showing, as it first did,
  /// rather than in place of everything.
  void _go(String location) {
    if (Routes.opensAsDialog(Uri.parse(location).path)) {
      unawaited(context.push(location));
    } else {
      context.go(location);
    }
  }

  /// Whether Settings' dialog is up, over this frame.
  bool get _settingsOpen =>
      _router?.state.uri.path.startsWith(Routes.settings) ?? false;

  /// Settings over the page it's opened from, so its close and Escape come
  /// back to it, as Ctrl/Cmd+, opens it.
  void _openSettings() {
    if (_settingsOpen) return;
    ref.read(historyStepsProvider.notifier).fresh();
    unawaited(context.push(Routes.settings));
  }

  void _submitted(String value) {
    final query = value.trim();
    if (query.isEmpty) return;
    ref.read(historyStepsProvider.notifier).fresh();
    final route = Routes.searchFor(query);
    if (widget.path == Routes.search) {
      context.go(route);
    } else {
      unawaited(context.push(route));
    }
  }

  @override
  Widget build(BuildContext context) {
    final words = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final media = MediaQuery.of(context);
    final width = media.size.width;
    final gutter = PageGutter.desktopWidth(width);
    final history = ref.watch(historyStepsProvider);
    final auth = ref.watch(authStateProvider);
    final user = switch (auth) {
      SignedIn(:final user) || Offline(:final user) => user,
      _ => null,
    };
    final offline = auth is Offline;
    final libraries = ref.watch(librariesProvider).value ?? const <Library>[];
    final destinations = <_Destination>[
      _Destination(Routes.home, Lucide.house, words.tabHome, exact: true),
      if (!offline && libraries.any((l) => l.kind == LibraryKind.movies))
        _Destination(Routes.movies, Lucide.film, words.browseKindMovie),
      if (!offline && libraries.any((l) => l.kind == LibraryKind.shows))
        _Destination(Routes.shows, Lucide.tvMinimal, words.browseKindShow),
      _Destination(Routes.downloads, Lucide.download, words.downloadsTitle),
      // Only where the server has Discover on, as the web's rail.
      if (!offline && ref.watch(discoverRailsProvider).value?.enabled == true)
        _Destination(Routes.explore, Lucide.compass, words.tabExplore),
    ];
    final path = _page;
    final shortcut = defaultTargetPlatform == TargetPlatform.macOS
        ? '⌘ K'
        : words.desktopSearchShortcut;

    return PageGutter(
      value: gutter,
      desktop: true,
      child: Listener(
        onPointerDown: (event) {
          if ((event.buttons & kBackMouseButton) != 0) {
            _back();
          } else if ((event.buttons & kForwardMouseButton) != 0) {
            _forward();
          }
        },
        child: ColoredBox(
          color: colors.background,
          // The bar first, then the rail, then the page, however they're
          // painted: the page goes under the bar.
          child: FocusTraversalGroup(
            policy: OrderedTraversalPolicy(
              secondary: WidgetOrderTraversalPolicy(),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                DecoratedBox(
                  decoration: BoxDecoration(
                    color: colors.background,
                    border: BorderDirectional(
                      end: BorderSide(color: colors.border),
                    ),
                  ),
                  child: Column(
                    children: [
                      FocusTraversalOrder(
                        order: const NumericFocusOrder(0),
                        child: _LogoCell(words: words),
                      ),
                      Expanded(
                        child: FocusTraversalOrder(
                          order: const NumericFocusOrder(2),
                          child: _NavRail(
                            destinations: destinations,
                            path: path,
                            settingsOpen: _settingsOpen,
                            label: words.desktopMainNav,
                            settingsLabel: words.shellSettings,
                            onSettings: _openSettings,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: Stack(
                    children: [
                      Positioned.fill(
                        child: FocusTraversalOrder(
                          order: const NumericFocusOrder(3),
                          child: MediaQuery(
                            data: media.copyWith(
                              padding: media.padding.copyWith(
                                top: media.padding.top + desktopBarHeight,
                              ),
                            ),
                            child: FadeOnChange(
                              value: _page,
                              duration: _pageFade,
                              curve: Curves.easeOut,
                              child: widget.child,
                            ),
                          ),
                        ),
                      ),
                      Positioned(
                        top: 0,
                        left: 0,
                        right: 0,
                        height: desktopBarHeight,
                        child: FocusTraversalOrder(
                          order: const NumericFocusOrder(1),
                          child: _TopBar(
                            history: history,
                            search: _search,
                            searchFocus: _searchFocus,
                            searchLabel: words.searchField,
                            clearLabel: words.searchClear,
                            shortcutLabel: shortcut,
                            backLabel: words.commonBack,
                            forwardLabel: words.desktopForward,
                            onBack: _back,
                            onForward: _forward,
                            onSubmitted: _submitted,
                            user: user,
                            offline: offline,
                            onProfile: () => context.push(Routes.profile),
                            onStatistics: () =>
                                unawaited(context.push(Routes.statistics)),
                            onToggleOffline: () => ref
                                .read(sessionProvider.notifier)
                                .setOfflineMode(on: !offline),
                            onSignOut: () =>
                                ref.read(sessionProvider.notifier).signOut(),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A place the rail leads to.
class _Destination {
  const _Destination(this.route, this.icon, this.label, {this.exact = false});

  final String route;
  final String icon;
  final String label;

  /// Only the address itself, not the pages under it.
  final bool exact;

  bool isOpen(String path) => exact ? path == route : path.startsWith(route);
}

/// The logo's cell at the rail's top, the way home from anywhere, as the
/// web's is.
class _LogoCell extends ConsumerWidget {
  const _LogoCell({required this.words});

  final AppLocalizations words;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SizedBox(
    width: desktopRailWidth,
    height: desktopBarHeight,
    child: Center(
      child: PressIndication(
        onPressed: () {
          ref.read(historyStepsProvider.notifier).fresh();
          context.go(Routes.home);
        },
        label: words.shellHomeLink,
        shape: KitRadius.pill,
        focusInsets: const EdgeInsets.all(4),
        builder: (context, state) => SizedBox.square(
          dimension: 44,
          child: Center(
            child: AnimatedScale(
              scale: state == PressState.pressed ? .92 : 1,
              duration: KitMotion.of(context, KitMotion.color),
              // The sunset fills about 84% of its box across, so 38 draws it
              // 32 wide: the avatar's size, mirrored at the bar's other end.
              child: const LogoMark(size: 38),
            ),
          ),
        ),
      ),
    ),
  );
}

/// The bar: Back and Forward, the search in the middle, and the account's
/// avatar at the end, on the page's solid background.
class _TopBar extends StatelessWidget {
  const _TopBar({
    required this.history,
    required this.search,
    required this.searchFocus,
    required this.searchLabel,
    required this.clearLabel,
    required this.shortcutLabel,
    required this.backLabel,
    required this.forwardLabel,
    required this.onBack,
    required this.onForward,
    required this.onSubmitted,
    required this.user,
    required this.offline,
    required this.onProfile,
    required this.onStatistics,
    required this.onToggleOffline,
    required this.onSignOut,
  });

  final HistoryState history;
  final TextEditingController search;
  final FocusNode searchFocus;
  final String searchLabel;
  final String clearLabel;
  final String shortcutLabel;
  final String backLabel;
  final String forwardLabel;
  final VoidCallback onBack;
  final VoidCallback onForward;
  final ValueChanged<String> onSubmitted;
  final User? user;
  final bool offline;
  final VoidCallback onProfile;
  final VoidCallback onStatistics;
  final VoidCallback onToggleOffline;
  final VoidCallback onSignOut;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Container(
      color: colors.background,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      // The search sits in the middle of the bar whatever the buttons either
      // side need, as the web's grid gives it.
      child: Stack(
        alignment: Alignment.center,
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: BarSearchField(
                controller: search,
                focusNode: searchFocus,
                searchLabel: searchLabel,
                clearLabel: clearLabel,
                shortcutLabel: shortcutLabel,
                onSubmitted: onSubmitted,
              ),
            ),
          ),
          Row(
            children: [
              _BarButton(
                icon: Lucide.chevronLeft,
                label: backLabel,
                onPressed: history.canGoBack ? onBack : null,
              ),
              const SizedBox(width: 4),
              _BarButton(
                icon: Lucide.chevronRight,
                label: forwardLabel,
                onPressed: history.canGoForward ? onForward : null,
              ),
              const Spacer(),
              if (user case final user?)
                _AccountButton(
                  user: user,
                  offline: offline,
                  onProfile: onProfile,
                  onStatistics: onStatistics,
                  onToggleOffline: onToggleOffline,
                  onSignOut: onSignOut,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// A round button in the bar with its name in a tooltip. One with nothing
/// to do is dimmed and out of the Tab order, as a desktop Back is.
class _BarButton extends StatelessWidget {
  const _BarButton({
    required this.icon,
    required this.label,
    required this.onPressed,
  });

  final String icon;
  final String label;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final button = PressIndication(
      onPressed: onPressed,
      label: label,
      shape: KitRadius.pill,
      builder: (context, state) => Opacity(
        opacity: onPressed == null ? .35 : 1,
        child: SizedBox.square(
          dimension: 36,
          child: Center(
            child: KitIcon(
              icon,
              size: 20,
              color: state == PressState.idle
                  ? colors.foreground.withValues(alpha: .75)
                  : colors.foreground,
            ),
          ),
        ),
      ),
    );
    if (onPressed == null) return button;
    return KitTooltip(message: label, child: button);
  }
}

/// The rail: the destinations under the logo and Settings at the foot, each
/// its icon alone with its name in a tooltip, and the open one in the accent.
class _NavRail extends ConsumerWidget {
  const _NavRail({
    required this.destinations,
    required this.path,
    required this.settingsOpen,
    required this.label,
    required this.settingsLabel,
    required this.onSettings,
  });

  final List<_Destination> destinations;
  final String path;

  /// Whether Settings is up, which marks its button at the rail's foot.
  final bool settingsOpen;
  final String label;
  final String settingsLabel;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context, WidgetRef ref) => Semantics(
    label: label,
    container: true,
    child: SizedBox(
      width: desktopRailWidth,
      // The web's rail: `pt-2 pb-3`, its items `gap-1` apart, each a 40
      // square with `py-1.5` round it.
      child: Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 12),
        child: Column(
          spacing: 4,
          children: [
            for (final destination in destinations)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: _RailItem(
                  icon: destination.icon,
                  label: destination.label,
                  open: destination.isOpen(path),
                  onPressed: () {
                    ref.read(historyStepsProvider.notifier).fresh();
                    context.go(destination.route);
                  },
                ),
              ),
            const Spacer(),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: _RailItem(
                icon: Lucide.settings,
                label: settingsLabel,
                open: settingsOpen,
                onPressed: onSettings,
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

class _RailItem extends StatelessWidget {
  const _RailItem({
    required this.icon,
    required this.label,
    required this.open,
    required this.onPressed,
  });

  final String icon;
  final String label;
  final bool open;
  final VoidCallback onPressed;

  static const _ring = BorderRadius.all(Radius.circular(12));

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    // Matches SolidJS destinations.tsx: 40 square, rounded-xl focus ring,
    // no press shrink, instant color change.
    final item = PressIndication(
      onPressed: onPressed,
      label: label,
      selected: open,
      shape: _ring,
      builder: (context, state) => SizedBox.square(
        dimension: 40,
        child: Center(
          child: KitIcon(
            icon,
            size: 24,
            color: open
                ? colors.accent
                : state == PressState.idle
                ? colors.mutedForeground
                : colors.foreground,
          ),
        ),
      ),
    );
    return KitTooltip(message: label, side: AxisDirection.right, child: item);
  }
}

/// The account's avatar and its menu, as the web's: the account itself, its
/// avatar and name with a shield for an admin, then statistics (when the
/// account holds the permission), offline mode and server switching for the
/// desktop client, and signing out in red. Settings is on the rail.
class _AccountButton extends ConsumerWidget {
  const _AccountButton({
    required this.user,
    required this.offline,
    required this.onProfile,
    required this.onStatistics,
    required this.onToggleOffline,
    required this.onSignOut,
  });

  final User user;
  final bool offline;
  final VoidCallback onProfile;
  final VoidCallback onStatistics;
  final VoidCallback onToggleOffline;
  final VoidCallback onSignOut;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final words = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final server = activeServer(ref.watch(savedServersProvider));
    void fresh(VoidCallback open) {
      ref.read(historyStepsProvider.notifier).fresh();
      open();
    }

    // The username under the name, where the name isn't just the username.
    final displayName = user.displayName?.trim();
    final username =
        displayName != null &&
            displayName.isNotEmpty &&
            displayName.toLowerCase() != user.username.toLowerCase()
        ? '@${user.username}'
        : null;
    final showStats = !offline && canAny(user, _statisticsPermissions);
    return Menu(
      side: MenuSide.end,
      width: 224,
      trigger: (context, toggle, open, focusNode) => PressIndication(
        onPressed: toggle,
        focusNode: focusNode,
        label: words.desktopAccount(user.name),
        shape: KitRadius.pill,
        builder: (context, state) => SizedBox.square(
          dimension: 40,
          child: Center(
            child: ExcludeSemantics(
              child: Avatar(url: user.avatarUrl, name: user.name, size: 32),
            ),
          ),
        ),
      ),
      children: [
        MenuItem(
          leading: ExcludeSemantics(
            child: Avatar(url: user.avatarUrl, name: user.name, size: 32),
          ),
          label: user.name,
          labelTrailing: user.isAdmin
              ? Semantics(
                  label: words.desktopAdmin,
                  child: KitIcon(
                    Lucide.shield,
                    size: 14,
                    color: colors.mutedForeground,
                  ),
                )
              : null,
          detail: username,
          trailing: offline
              ? null
              : KitIcon(
                  Lucide.chevronRight,
                  size: 16,
                  color: colors.mutedForeground,
                ),
          onPressed: offline ? null : () => fresh(onProfile),
        ),
        const MenuSeparator(),
        if (showStats)
          MenuItem(
            icon: Lucide.chartColumn,
            label: words.webStatsTitle,
            onPressed: () => fresh(onStatistics),
          ),
        MenuItem(
          icon: Lucide.cloudOff,
          label: words.settingsOfflineMode,
          selected: offline,
          onPressed: onToggleOffline,
        ),
        MenuItem(
          icon: Lucide.server,
          label: words.profileSwitch,
          detail: server == null ? null : serverTitle(server),
          onPressed: () => unawaited(showServerSwitcher(context)),
        ),
        const MenuSeparator(),
        MenuItem(
          icon: Lucide.logOut,
          label: words.shellSignOut,
          destructive: true,
          onPressed: onSignOut,
        ),
      ],
    );
  }
}
