import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show ProviderBase;
import 'package:go_router/go_router.dart';

import '../../api/matinee_api.dart';
import '../../core/device.dart';
import '../../core/permissions.dart';
import '../../core/session.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../query/failure_view.dart';
import '../../query/server_data.dart';
import '../../router.dart';
import '../profile/profile_data.dart';
import '../profile/stats.dart';
import '../settings/settings_screen.dart' show SettingsPage;
import 'statistics_sections.dart';

enum _View {
  activity(Permission.serverStatsRead),
  playback(Permission.serverStatsRead),
  library(Permission.statsRead),
  leaderboard(Permission.statsRead);

  const _View(this.permission);

  final String permission;

  String label(AppLocalizations l) => switch (this) {
    activity => l.webStatsViewActivity,
    playback => l.webStatsViewPlayback,
    library => l.webStatsViewLibrary,
    leaderboard => l.webStatsViewLeaderboard,
  };
}

const statisticsPermissions = [
  Permission.serverStatsRead,
  Permission.statsRead,
];

typedef _Range = ({String range, String? timeZone});

final _serverStatsProvider = serverQueryFamily(
  (api, _Range query) =>
      api.stats.server(range: query.range, timeZone: query.timeZone),
);
final _libraryStatsProvider = serverQueryFamily(
  (api, _Range query) =>
      api.stats.library(range: query.range, timeZone: query.timeZone),
);
final _liveProvider = serverStream((api) => api.stats.live());

class StatisticsScreen extends ConsumerStatefulWidget {
  const StatisticsScreen({super.key});

  @override
  ConsumerState<StatisticsScreen> createState() => _StatisticsScreenState();
}

class _StatisticsScreenState extends ConsumerState<StatisticsScreen> {
  String _range = StatsRange.value30d;
  _View? _picked;

  void _pickRange(String range) => setState(() => _range = range);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final auth = ref.watch(authStateProvider);
    final views = [
      if (auth case SignedIn(:final user))
        for (final view in _View.values)
          if (can(user, view.permission)) view,
    ];
    final view = views.contains(_picked)
        ? _picked
        : views.contains(_View.activity)
        ? _View.activity
        : views.lastOrNull;
    if (PageGutter.isDesktop(context)) {
      return _desktop(context, auth, views, view);
    }
    return PageFrame(
      title: l.webStatsTitle,
      backLabel: l.commonBack,
      onBack: () => context.canPop() ? context.pop() : context.go(Routes.home),
      child: view == null
          ? Center(
              child: EmptyState(
                icon: auth is Offline ? Lucide.cloudOff : Lucide.lock,
                title: auth is Offline
                    ? l.serverUnreachable
                    : l.adminAccessNotAllowed,
              ),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 8,
              children: [
                if (views.length > 1)
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    padding: EdgeInsets.symmetric(
                      horizontal: PageGutter.of(context),
                    ),
                    child: Row(spacing: 6, children: _tabs(l, views, view)),
                  ),
                RangeChips(current: _range, onPick: _pickRange),
                Expanded(child: _list(context, view)),
              ],
            ),
    );
  }

  List<Widget> _tabs(AppLocalizations l, List<_View> views, _View view) => [
    for (final option in views)
      ChoiceChip(
        label: option.label(l),
        selected: option == view,
        onPressed: () => setState(() => _picked = option),
      ),
  ];

  /// As the web's page: the title at the start of one row with the view's
  /// select and the range at its end, wrapping under the title when they don't
  /// fit, then the cards in the page's grid, all in one scroll that starts
  /// under the desktop's bar and runs beneath it. The bar carries Back.
  Widget _desktop(
    BuildContext context,
    AuthState auth,
    List<_View> views,
    _View? view,
  ) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final media = MediaQuery.paddingOf(context);
    final gutter = PageGutter.of(context);
    final header = Wrap(
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      spacing: 32,
      runSpacing: 16,
      children: [
        DesktopPageTitle(l.webStatsTitle),
        if (view != null)
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 16,
            runSpacing: 12,
            children: [
              if (views.length > 1)
                _ViewSelect(
                  views: views,
                  current: view,
                  onPick: (picked) => setState(() => _picked = picked),
                ),
              RangeChips(current: _range, onPick: _pickRange, wrap: true),
            ],
          ),
      ],
    );
    final groups = view == null
        ? [
            [
              StatsCell.full(
                EmptyState(
                  icon: auth is Offline ? Lucide.cloudOff : Lucide.lock,
                  title: auth is Offline
                      ? l.serverUnreachable
                      : l.adminAccessNotAllowed,
                ),
              ),
            ],
          ]
        : _groups(context, view);
    return ColoredBox(
      color: colors.background,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          gutter,
          32 + media.top,
          gutter,
          24 + media.bottom,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            header,
            const SizedBox(height: 24),
            for (final (index, group) in groups.indexed) ...[
              // What's playing now stands apart from the period's figures,
              // as the web's `gap-10`.
              if (index > 0) const SizedBox(height: 40),
              StatsGrid(cells: group),
            ],
          ],
        ),
      ),
    );
  }

  /// A phone's and a tablet's: the cards in one column, at most 840 wide,
  /// scrolling under the chips.
  Widget _list(BuildContext context, _View view) {
    final sections = [
      for (final group in _groups(context, view))
        for (final cell in group) cell.child,
    ];
    final gutter = PageGutter.of(context);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 840),
        child: ListView.separated(
          key: ValueKey(view),
          padding: EdgeInsets.fromLTRB(
            gutter,
            8,
            gutter,
            24 + MediaQuery.paddingOf(context).bottom,
          ),
          itemCount: sections.length,
          separatorBuilder: (context, index) => const SizedBox(height: 16),
          itemBuilder: (context, index) => sections[index],
        ),
      ),
    );
  }

  /// The view's cards, in groups that stand apart on a desktop.
  List<List<StatsCell>> _groups(BuildContext context, _View view) {
    final l = AppLocalizations.of(context);
    final zone = ref.watch(deviceProvider).timeZone;
    final query = (range: _range, timeZone: zone.isEmpty ? null : zone);
    final showAll = _range == StatsRange.allValue
        ? null
        : () => _pickRange(StatsRange.allValue);
    return switch (view) {
      _View.activity || _View.playback => [
        if (view == _View.activity)
          _read(
            context,
            _liveProvider,
            (activity) => [StatsCell.full(WatchingNow(data: activity))],
          ),
        _read(context, _serverStatsProvider(query), (stats) {
          if (stats.totals.plays == 0) {
            return [
              StatsCell.full(
                EmptyState(
                  icon: Lucide.activity,
                  title: showAll == null
                      ? l.webStatsServerEmpty
                      : l.webStatsServerNoPlays(rangePhrase(_range, l)),
                  action: showAll == null ? null : _showAll(l, showAll),
                ),
              ),
            ];
          }
          return view == _View.activity
              ? activitySections(context, stats)
              : playbackSections(context, stats);
        }),
      ],
      _View.library => [
        _read(context, _libraryStatsProvider(query), (stats) {
          if (stats.totals.files > 0) return librarySections(context, stats);
          final canAdd = ref.watch(canProvider(Permission.libraryCreate));
          return [
            StatsCell.full(
              EmptyState(
                icon: Lucide.folderPlus,
                title: l.webStatsLibraryEmpty,
                message: canAdd
                    ? l.webStatsLibraryEmptyAdmin
                    : l.webStatsLibraryEmptyUser,
                action: canAdd
                    ? MatineeButton(
                        onPressed: () => context.push(Routes.libraryEditor()),
                        child: Text(l.webStatsLibraryAdd),
                      )
                    : null,
              ),
            ),
          ];
        }),
      ],
      _View.leaderboard => [
        _read(context, leaderboardProvider(query), (data) {
          if (data.boards.any((board) => board.entries.isNotEmpty)) {
            return leaderboardSections(context, data);
          }
          return [
            StatsCell.full(
              EmptyState(
                icon: Lucide.activity,
                title: showAll == null
                    ? l.webStatsLeaderboardEmpty
                    : l.webStatsLeaderboardNoPlays(rangePhrase(_range, l)),
                message: showAll == null
                    ? l.webStatsLeaderboardEmptyHint
                    : null,
                action: showAll == null
                    ? data.sharing
                          ? null
                          : _share(l)
                    : _showAll(l, showAll),
              ),
            ),
          ];
        }),
      ],
    };
  }

  List<StatsCell> _read<T>(
    BuildContext context,
    ProviderBase<AsyncValue<T>> provider,
    List<StatsCell> Function(T) loaded,
  ) {
    final l = AppLocalizations.of(context);
    return ref
        .watch(provider)
        .when(
          data: loaded,
          error: (error, _) => [
            StatsCell.full(
              FailureState(
                title: l.statisticsLoadFailed,
                error: error,
                onRetry: () => ref.invalidate(provider),
              ),
            ),
          ],
          loading: () => [
            StatsCell.full(
              SizedBox(
                height: 104,
                child: LoadingState(label: l.loadingInProgress),
              ),
            ),
          ],
        );
  }

  Widget _showAll(AppLocalizations l, VoidCallback onPressed) => MatineeButton(
    look: ButtonLook.outline,
    onPressed: onPressed,
    child: Text(l.webStatsShowAllTime),
  );

  /// The empty leaderboard's way to take part, which opens the switches in
  /// Account, as the web's does.
  Widget _share(AppLocalizations l) => MatineeButton(
    look: ButtonLook.outline,
    onPressed: () =>
        context.push(Routes.settingsPage(SettingsPage.account.key)),
    child: Text(l.webStatsLeaderboardJoin),
  );
}

/// The web's select of the views, beside the range: the view's name and a
/// chevron in a field 176 wide, opening a menu of them under it.
class _ViewSelect extends StatelessWidget {
  const _ViewSelect({
    required this.views,
    required this.current,
    required this.onPick,
  });

  final List<_View> views;
  final _View current;
  final ValueChanged<_View> onPick;

  static const _width = 176.0;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final shown = current.label(l);
    return Menu(
      width: _width,
      trigger: (context, toggle, isOpen, focus) => PressIndication(
        onPressed: toggle,
        focusNode: focus,
        label: '${l.webStatsTitle}, $shown',
        shape: KitRadius.control,
        builder: (context, state) => AnimatedContainer(
          duration: KitMotion.color,
          width: _width,
          height: 36,
          padding: const EdgeInsetsDirectional.only(start: 10, end: 8),
          decoration: BoxDecoration(
            color: colors.field,
            borderRadius: KitRadius.control,
            border: Border.all(
              color: isOpen
                  ? colors.accent
                  : state == PressState.idle
                  ? colors.inputBorder
                  : colors.inputHover,
            ),
          ),
          child: ExcludeSemantics(
            child: Row(
              spacing: 6,
              children: [
                Expanded(
                  child: Text(
                    shown,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: KitText.sm.style(color: colors.foreground),
                  ),
                ),
                KitIcon(
                  Lucide.chevronDown,
                  size: 16,
                  color: colors.mutedForeground,
                ),
              ],
            ),
          ),
        ),
      ),
      children: [
        for (final view in views)
          MenuItem(
            label: view.label(l),
            selected: view == current,
            autofocus: view == current,
            onPressed: () {
              if (view != current) onPick(view);
            },
          ),
      ],
    );
  }
}
