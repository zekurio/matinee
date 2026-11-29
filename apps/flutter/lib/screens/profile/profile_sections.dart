import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../api/matinee_api.dart';
import '../../core/device.dart';
import '../../core/toasts.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/avatar.dart';
import '../../media/cards.dart';
import '../../media/layout.dart';
import '../../query/failure_view.dart';
import '../../router.dart';
import 'favorite_cards.dart';
import 'profile_data.dart';
import 'stats.dart';

/// The parts a profile page is built of, so the signed-in account's page and
/// another person's show the same header, favorites, statistics, and recent
/// plays.

/// The page's sections in one column: the screen's width on a phone, and
/// on a tablet [maxWidth] in the middle, so the rails and the stats cards
/// all end where the column does and the cards' rows stay readable.
class ProfileColumn extends StatelessWidget {
  const ProfileColumn({super.key, required this.sections});

  static const maxWidth = 720.0;

  /// The widest a desktop page's column gets; the page spans its window
  /// below that, as the web's profile does.
  static const desktopMaxWidth = 1600.0;

  final List<Widget> sections;

  @override
  Widget build(BuildContext context) {
    final desktop = PageGutter.isDesktop(context);
    final max = desktop ? desktopMaxWidth : maxWidth;
    return LayoutBuilder(
      builder: (context, constraints) {
        final side = math.max(0.0, (constraints.maxWidth - max) / 2);
        return ListView.separated(
          padding: EdgeInsets.fromLTRB(
            side,
            // A desktop's starts under its bar, which it scrolls beneath.
            desktop ? 32 + MediaQuery.paddingOf(context).top : 8,
            side,
            MediaQuery.paddingOf(context).bottom + 24,
          ),
          itemCount: sections.length,
          separatorBuilder: (context, index) =>
              SizedBox(height: desktop ? 40 : 32),
          itemBuilder: (context, index) => sections[index],
        );
      },
    );
  }
}

/// The picture and name, the username under a display name, Admin, and
/// since when they're here. On a desktop, [actions] sit inline at the row's
/// end, wrapping below if the window narrows.
class ProfileHeader extends StatelessWidget {
  const ProfileHeader({
    super.key,
    required this.name,
    required this.username,
    this.avatarUrl,
    this.isAdmin = false,
    this.joined,
    this.actions = const [],
  });

  /// Their display name, or the username when they have none.
  final String name;
  final String username;
  final String? avatarUrl;
  final bool isAdmin;

  /// When the account was made, once the profile says.
  final String? joined;

  /// Inline buttons on a desktop, as Edit profile and Share on the web.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final desktop = PageGutter.isDesktop(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final joined = this.joined;
    final month = joined == null ? null : joinedMonth(joined, locale);
    final facts = [
      if (name != username) '@$username',
      if (month != null) l.profileJoined(month),
    ].join(' · ');
    Widget identity(KitText titleToken, {required bool tightTracking}) =>
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              spacing: 8,
              children: [
                Flexible(
                  child: Semantics(
                    header: true,
                    child: Text(
                      name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: titleToken
                          .style(
                            color: colors.foreground,
                            weight: FontWeight.w600,
                          )
                          .copyWith(
                            letterSpacing: tightTracking
                                ? titleToken.size * -.025
                                : 0,
                          ),
                    ),
                  ),
                ),
                if (isAdmin) _Badge(label: l.profileAdmin),
              ],
            ),
            if (facts.isNotEmpty)
              Padding(
                padding: EdgeInsets.only(top: desktop ? 4 : 0),
                child: Text(
                  facts,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: KitText.sm.style(color: colors.mutedForeground),
                ),
              ),
          ],
        );

    if (!desktop) {
      return Padding(
        padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
        child: Row(
          spacing: 16,
          children: [
            Avatar(url: avatarUrl, name: name, size: 64),
            Expanded(child: identity(KitText.xl, tightTracking: false)),
          ],
        ),
      );
    }
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          final titleToken = width >= 656 ? KitText.px32 : KitText.px26;
          final avatar = Avatar(url: avatarUrl, name: name, size: 80);
          final info = identity(titleToken, tightTracking: true);
          if (actions.isEmpty) {
            return Row(
              spacing: 24,
              children: [
                avatar,
                Expanded(child: info),
              ],
            );
          }
          if (width >= 600) {
            return Row(
              spacing: 24,
              children: [
                avatar,
                Expanded(child: info),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 8,
                  children: actions,
                ),
              ],
            );
          }
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 16,
            children: [
              Row(
                spacing: 16,
                children: [
                  avatar,
                  Expanded(child: info),
                ],
              ),
              Wrap(spacing: 8, runSpacing: 8, children: actions),
            ],
          );
        },
      ),
    );
  }
}

/// An outlined word beside the name.
class _Badge extends StatelessWidget {
  const _Badge({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: KitRadius.pill,
        border: Border.all(color: colors.borderStrong),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        child: Text(
          label,
          style: KitText.xs.style(
            color: colors.foreground,
            weight: FontWeight.w500,
          ),
        ),
      ),
    );
  }
}

/// Favorites of every kind in one row of posters, newest first, as the web
/// shows them; its heading opens the whole lists. With none yet, the
/// [emptyTitle] and [emptyHint] say how to make one, and without them the
/// section stays away, as another person's empty favorites do.
class ProfileFavoritesRail extends StatelessWidget {
  const ProfileFavoritesRail({
    super.key,
    required this.favorites,
    required this.onSeeAll,
    this.emptyTitle,
    this.emptyHint,
    this.private = false,
  });

  final List<Favorite> favorites;
  final VoidCallback onSeeAll;
  final String? emptyTitle;
  final String? emptyHint;

  /// Whether they're one's own and shown to nobody else, which
  /// [ProfilePrivateNote] says beside the heading.
  final bool private;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final emptyTitle = this.emptyTitle;
    if (favorites.isEmpty) {
      if (emptyTitle == null) return const SizedBox.shrink();
      final emptyHint = this.emptyHint;
      final desktop = PageGutter.isDesktop(context);
      return Padding(
        padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 16,
          children: [
            if (private)
              Row(
                spacing: 10,
                children: [
                  Flexible(child: SectionTitle(title: l.favoritesTitle)),
                  const ProfilePrivateNote(),
                ],
              )
            else
              SectionTitle(title: l.favoritesTitle),
            if (desktop)
              ProfileEmptyPanel(
                icon: Lucide.heart,
                title: emptyTitle,
                message: emptyHint ?? '',
              )
            else
              ProfileNote(title: emptyTitle, message: emptyHint ?? ''),
          ],
        ),
      );
    }
    final size = railCardSize(context, RailArt.poster);
    // Favorites of every kind share the row, so a title says which it is.
    return NamedKinds(
      child: Rail(
        title: l.favoritesTitle,
        onSeeAll: onSeeAll,
        seeAllLabel: l.commonSeeAll,
        titleTrailing: private ? const ProfilePrivateNote() : null,
        itemWidth: size.width,
        itemHeight: size.height,
        itemCount: favorites.length,
        itemBuilder: (context, index) => FavoriteCard(
          key: ValueKey(favoriteKey(favorites[index])),
          favorite: favorites[index],
        ),
      ),
    );
  }
}

/// What they watched last, its heading opening the whole list.
class ProfileRecentRail extends StatelessWidget {
  const ProfileRecentRail({
    super.key,
    required this.entries,
    required this.onSeeAll,
  });

  final List<WatchedEntry> entries;
  final VoidCallback onSeeAll;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final size = railCardSize(context, RailArt.wide);
    return Rail(
      title: l.profileRecent,
      onSeeAll: onSeeAll,
      seeAllLabel: l.commonSeeAll,
      itemWidth: size.width,
      itemHeight: size.height,
      itemCount: entries.length,
      itemBuilder: (context, index) => EpisodeCard(item: entries[index].item),
    );
  }
}

/// What someone watched, in the range picked, with the chart and the
/// counts: on one's own profile the person's place on the boards too, and
/// on another's the words for what they chose not to share.
class ProfileStatistics extends ConsumerStatefulWidget {
  const ProfileStatistics({
    super.key,
    required this.username,
    required this.name,
    this.self = false,
    this.private = false,
  });

  final String username;

  /// Whether they're one's own and shown to nobody else, which
  /// [ProfilePrivateNote] says beside the heading.
  final bool private;

  /// Their display name, for the words about what they share.
  final String name;

  /// Whether it's the signed-in account's own statistics, which also show
  /// where the person stands.
  final bool self;

  @override
  ConsumerState<ProfileStatistics> createState() => _ProfileStatisticsState();
}

class _ProfileStatisticsState extends ConsumerState<ProfileStatistics> {
  String _range = StatsRange.allValue;

  /// The last range's figures, kept while the next range loads so the page
  /// doesn't jump.
  WatchStats? _lastStats;

  StatsQuery _query() {
    final zone = ref.read(deviceProvider).timeZone;
    return (
      username: widget.username,
      range: _range,
      timeZone: zone.isEmpty ? null : zone,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final desktop = PageGutter.isDesktop(context);
    final query = _query();
    final result = ref.watch(statsProvider(query));
    if (result.value case final stats?) _lastStats = stats;
    final stats = result.value ?? (result.isLoading ? _lastStats : null);
    // A profile that says it shares statistics whose figures come back null
    // stopped sharing them.
    final notShared = result.hasValue && result.value == null;
    final neverWatched =
        stats != null &&
        _range == StatsRange.allValue &&
        stats.totals.plays == 0;
    Widget body;
    if (notShared) {
      body = _Gutters(
        child: EmptyState(
          icon: Lucide.lock,
          title: l.profileStoppedSharing(widget.name),
        ),
      );
    } else if (stats == null) {
      body = result.hasError && !result.isLoading
          ? Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: FailureState(
                title: widget.self
                    ? l.profileStatsFailed
                    : l.profileOtherStatsFailed,
                error: result.error!,
                onRetry: () => ref.invalidate(statsProvider(query)),
              ),
            )
          : SizedBox(
              height: 96,
              child: LoadingState(label: l.loadingInProgress),
            );
    } else if (neverWatched) {
      final title = widget.self
          ? l.profileSelfEmpty
          : l.profileOtherEmpty(widget.name);
      final message = widget.self
          ? l.profileSelfEmptyHint
          : l.profileOtherEmptyHint;
      body = _Gutters(
        child: desktop
            ? ProfileEmptyPanel(
                icon: Lucide.popcorn,
                title: title,
                message: message,
                action: widget.self
                    ? MatineeButton(
                        onPressed: () => context.go(Routes.home),
                        child: Text(l.desktopFindSomething),
                      )
                    : null,
              )
            : ProfileNote(title: title, message: message),
      );
    } else if (stats.totals.plays == 0) {
      final message = l.profileNothingWatched(rangePhrase(_range, l));
      final showAll = MatineeButton(
        look: ButtonLook.outline,
        onPressed: () => setState(() => _range = StatsRange.allValue),
        child: Text(l.profileShowAllTime),
      );
      body = _Gutters(
        child: desktop
            ? ProfileEmptyPanel(
                icon: Lucide.calendarClock,
                title: message,
                message: '',
                action: showAll,
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 12,
                children: [
                  Text(
                    message,
                    style: KitText.base.style(color: colors.foreground),
                  ),
                  showAll,
                ],
              ),
      );
    } else if (desktop) {
      // Only include Standing in the BalancedColumns grid once it has boards,
      // so an empty Standing doesn't occupy a slot or add an extra gap.
      final standingBoards = widget.self
          ? standings(
              ref
                  .watch(
                    leaderboardProvider((
                      range: _range,
                      timeZone: query.timeZone,
                    )),
                  )
                  .value,
            )
          : const <BoardStanding>[];
      body = _Gutters(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: StatsGrid.gap,
          children: [
            StatsOverview(
              wide: (fill) => WatchTimeCard(
                range: stats.range,
                unit: stats.unit,
                watchSeconds: stats.totals.watchSeconds,
                buckets: stats.buckets,
                scaleTop: stats.scaleTop,
                fill: fill,
              ),
              aside: StatList(totals: stats.totals),
            ),
            StatsGrid(
              cells: [
                if (stats.titles.isNotEmpty)
                  StatsCell(TopTitles(titles: stats.titles)),
                if (stats.genres.isNotEmpty)
                  StatsCell(Genres(genres: stats.genres)),
                if (standingBoards.isNotEmpty)
                  StatsCell(
                    Standing(
                      range: _range,
                      timeZone: query.timeZone,
                      padTop: false,
                    ),
                  ),
                if (stats.activity.isNotEmpty)
                  StatsCell(Activity(activity: stats.activity)),
              ],
            ),
          ],
        ),
      );
    } else {
      body = _Gutters(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            WatchTimeCard(
              range: stats.range,
              unit: stats.unit,
              watchSeconds: stats.totals.watchSeconds,
              buckets: stats.buckets,
              scaleTop: stats.scaleTop,
            ),
            const SizedBox(height: 28),
            StatList(totals: stats.totals),
            if (stats.titles.isNotEmpty) ...[
              const SizedBox(height: 28),
              TopTitles(titles: stats.titles),
            ],
            if (stats.genres.isNotEmpty) ...[
              const SizedBox(height: 28),
              Genres(genres: stats.genres),
            ],
            // The board is the viewer's, so only on their own profile.
            if (widget.self) Standing(range: _range, timeZone: query.timeZone),
            if (stats.activity.isNotEmpty) ...[
              const SizedBox(height: 28),
              Activity(activity: stats.activity),
            ],
          ],
        ),
      );
    }
    final heading = widget.private
        ? Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 10,
            children: [
              Flexible(child: SectionTitle(title: l.profileStatistics)),
              const ProfilePrivateNote(),
            ],
          )
        : SectionTitle(title: l.profileStatistics);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 16,
      children: [
        if (desktop)
          Padding(
            padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 16,
              runSpacing: 12,
              children: [
                heading,
                // With nothing ever watched, picking a range changes nothing.
                if (!neverWatched)
                  RangeChips(
                    current: _range,
                    onPick: (range) => setState(() => _range = range),
                    wrap: true,
                  ),
              ],
            ),
          )
        else ...[
          Padding(
            padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
            child: heading,
          ),
          // With nothing ever watched, picking a range changes nothing.
          if (!neverWatched)
            RangeChips(
              current: _range,
              onPick: (range) => setState(() => _range = range),
            ),
        ],
        body,
      ],
    );
  }
}

/// Inside the gutters, as the rails' headings are.
class _Gutters extends StatelessWidget {
  const _Gutters({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
    child: child,
  );
}

/// What a desktop profile shows where there is nothing yet: a panel in the
/// web's shape, the icon over the title, the words, and a way on.
class ProfileEmptyPanel extends StatelessWidget {
  const ProfileEmptyPanel({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.action,
  });

  final String icon;
  final String title;
  final String message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 40),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: KitRadius.panel,
        border: Border.all(color: colors.border),
      ),
      child: Column(
        spacing: 10,
        children: [
          Container(
            width: 40,
            height: 40,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: colors.foreground.withValues(alpha: .08),
              borderRadius: KitRadius.control,
            ),
            child: KitIcon(icon, size: 20, color: colors.mutedForeground),
          ),
          Text(
            title,
            textAlign: TextAlign.center,
            style: KitText.base.style(
              color: colors.foreground,
              weight: FontWeight.w600,
            ),
          ),
          if (message.isNotEmpty)
            Text(
              message,
              textAlign: TextAlign.center,
              style: KitText.sm.style(color: colors.mutedForeground),
            ),
          if (action case final action?)
            Padding(padding: const EdgeInsets.only(top: 6), child: action),
        ],
      ),
    );
  }
}

/// A line and a muted line under it, for what isn't there yet.
class ProfileNote extends StatelessWidget {
  const ProfileNote({super.key, required this.title, required this.message});

  final String title;
  final String message;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 4,
      children: [
        Text(title, style: KitText.base.style(color: colors.foreground)),
        if (message.isNotEmpty)
          Text(message, style: KitText.sm.style(color: colors.mutedForeground)),
      ],
    );
  }
}

/// "Only you": a part of one's own profile that nobody else sees. Pressed,
/// it says where to share it.
class ProfilePrivateNote extends ConsumerWidget {
  const ProfilePrivateNote({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    return PressIndication(
      label: l.webStatsPrivateHint,
      shape: KitRadius.pill,
      onPressed: () => unawaited(
        ref
            .read(toastProvider)
            .show(l.webStatsPrivateHint, kind: ToastKind.info),
      ),
      builder: (context, state) => ExcludeSemantics(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
          decoration: BoxDecoration(
            color: colors.foreground.withValues(
              alpha: state == PressState.idle ? .06 : .1,
            ),
            borderRadius: KitRadius.pill,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 4,
            children: [
              KitIcon(Lucide.lock, size: 12, color: colors.mutedForeground),
              Text(
                l.webStatsPrivateNote,
                style: KitText.xs.style(color: colors.mutedForeground),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
