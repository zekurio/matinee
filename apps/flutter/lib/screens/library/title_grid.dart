import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/cards.dart';
import '../../media/layout.dart';
import '../../query/failure_view.dart';
import 'filter_sheet.dart';
import 'list_choices.dart';
import 'list_words.dart';
import 'title_pages.dart';

/// Posters in as many columns as the width has room for, two on a phone, under
/// what [header] builds, loading the next page as the end comes near. While
/// other choices load, the titles from before stay, dimmed, as the web keeps
/// them, so the page doesn't jump to blank and back.
class TitleGrid extends ConsumerStatefulWidget {
  const TitleGrid({
    super.key,
    required this.request,
    required this.header,
    required this.empty,
    this.controller,
  });

  final TitleListRequest request;

  /// What heads the grid, as slivers, from the titles it shows.
  final List<Widget> Function(BuildContext context, TitlePagesState shown)
  header;

  /// What it says when nothing matches.
  final Widget empty;
  final ScrollController? controller;

  /// Load the next page once a card this close to the end is built.
  static const _nearEnd = 12;

  @override
  ConsumerState<TitleGrid> createState() => _TitleGridState();
}

class _TitleGridState extends ConsumerState<TitleGrid> {
  /// The last list that had an answer, shown while other choices load.
  TitlePagesState? _last;
  bool _askedMore = false;

  void _more() {
    if (_askedMore) return;
    _askedMore = true;
    // Not while building: asking changes the provider's state.
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _askedMore = false;
      if (mounted) ref.read(titlePagesProvider(widget.request).notifier).more();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final request = widget.request;
    final pages = ref.watch(titlePagesProvider(request));
    final waiting = pages.total == null && pages.loading;
    final last = _last;
    final dimmed = waiting && last != null;
    final shown = dimmed ? last : pages;
    if (pages.total != null) _last = pages;
    void retry() => ref.read(titlePagesProvider(request).notifier).retry();

    final items = shown.items;
    final Widget body;
    if (waiting && !dimmed) {
      body = const _SkeletonGrid();
    } else if (shown.error case final error? when items.isEmpty) {
      body = SliverFillRemaining(
        hasScrollBody: false,
        child: Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 48),
            child: FailureState(
              title: l.gridLoadFailed,
              error: error,
              onRetry: retry,
            ),
          ),
        ),
      );
    } else if (items.isEmpty) {
      body = SliverFillRemaining(
        hasScrollBody: false,
        child: Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 48),
            child: widget.empty,
          ),
        ),
      );
    } else {
      final named =
          request.kind == null &&
          (shown.kinds == null ||
              (shown.kinds!.movie > 0 && shown.kinds!.show > 0));
      body = SliverAnimatedOpacity(
        opacity: dimmed ? .5 : 1,
        duration: KitMotion.of(context, KitMotion.enter),
        curve: KitMotion.easing,
        sliver: NamedKinds(
          named: named,
          child: CardGrid(
            columns: PageGutter.isDesktop(context)
                ? desktopPosterColumns
                : posterColumns,
            aspectRatio: CardMetrics.poster,
            itemCount: items.length,
            itemId: (index) => items[index].id,
            itemBuilder: (context, index) {
              if (!dimmed && index >= items.length - TitleGrid._nearEnd) {
                _more();
              }
              final title = items[index];
              return TitleCard.withDetail(
                title: title,
                detail: cardDetail(context, title, request.sort),
              );
            },
          ),
        ),
      );
    }

    return CustomScrollView(
      controller: widget.controller,
      slivers: [
        ...widget.header(context, shown),
        body,
        if (!dimmed && items.isNotEmpty)
          SliverToBoxAdapter(
            child: switch (shown) {
              TitlePagesState(:final error?) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 24),
                child: FailureState(
                  title: l.gridMoreFailed,
                  error: error,
                  onRetry: retry,
                ),
              ),
              TitlePagesState(loading: true) => Padding(
                padding: const EdgeInsets.all(24),
                child: LoadingState(label: l.loadingInProgress),
              ),
              _ => const SizedBox.shrink(),
            },
          ),
        SliverToBoxAdapter(
          child: SizedBox(height: 24 + MediaQuery.paddingOf(context).bottom),
        ),
      ],
    );
  }
}

/// Blank posters where the first page is coming.
class _SkeletonGrid extends StatelessWidget {
  const _SkeletonGrid();

  @override
  Widget build(BuildContext context) {
    final label = AppLocalizations.of(context).loadingInProgress;
    return SliverSemantics(
      label: label,
      sliver: CardGrid(
        columns: PageGutter.isDesktop(context)
            ? desktopPosterColumns
            : posterColumns,
        aspectRatio: CardMetrics.poster,
        itemCount: 12,
        itemBuilder: (context, index) => const AspectRatio(
          aspectRatio: CardMetrics.poster,
          child: SkeletonBox(radius: KitRadius.sm),
        ),
      ),
    );
  }
}

/// The Filter button, once the server says what the filters offer, with
/// how many are on in its badge.
class FilterButton extends ConsumerWidget {
  const FilterButton({
    super.key,
    required this.list,
    required this.scope,
    this.desktop = false,
  });

  final ListKey list;
  final FilterScope scope;

  /// A desktop shows the web's labelled button, not the bar's bare icon.
  final bool desktop;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    if (!ref.watch(filterOptionsProvider(scope)).hasValue) {
      return const SizedBox.shrink();
    }
    final active = ref.watch(choicesProvider(list)).filterCount;
    if (desktop) {
      return DesktopFilterButton(
        active: active,
        onPressed: () => showTitleFilters(context, list: list),
      );
    }
    return PageBarButton(
      icon: Lucide.listFilter,
      label: active > 0 ? l.browseFiltersOn(active) : l.webFiltersTitle,
      count: active,
      onPressed: () => showTitleFilters(context, list: list),
    );
  }
}

/// The desktop Filter button, matching the web's outline `FilterButtonFace`:
/// the icon, `"Filter"`, and a filled pill count badge while any filter is on.
class DesktopFilterButton extends StatelessWidget {
  const DesktopFilterButton({
    super.key,
    required this.active,
    required this.onPressed,
  });

  final int active;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    return MatineeButton(
      look: ButtonLook.outline,
      leading: Lucide.listFilter,
      label: active > 0 ? l.browseFiltersOn(active) : l.desktopFilter,
      onPressed: onPressed,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        spacing: 6,
        children: [
          Flexible(child: Text(l.desktopFilter)),
          if (active > 0)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6),
              constraints: const BoxConstraints(minWidth: 20, minHeight: 20),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: colors.foreground,
                borderRadius: KitRadius.pill,
              ),
              child: Text(
                '$active',
                maxLines: 1,
                style: KitText.xs.style(
                  color: colors.background,
                  weight: FontWeight.w600,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// The sort, in a menu: each sort the list has values for, both ways.
class SortButton extends ConsumerWidget {
  const SortButton({
    super.key,
    required this.list,
    required this.current,
    required this.offered,
    this.desktop = false,
  });

  final ListKey list;
  final TitleOrder current;

  /// The sorts the server has something to order by, once it says.
  final List<String>? offered;

  /// A desktop shows the web's labelled button, not the bar's bare icon.
  final bool desktop;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final currentLabel = current.label(l);
    final label = l.browseSortCurrent(currentLabel);
    final offered = this.offered;
    return Menu(
      // The last of the heading's buttons, at its end.
      side: MenuSide.end,
      trigger: (context, toggle, open, focusNode) => desktop
          ? DesktopSortTrigger(
              current: currentLabel,
              label: label,
              focusNode: focusNode,
              onPressed: toggle,
            )
          : PageBarButton(
              icon: Lucide.arrowUpDown,
              label: label,
              focusNode: focusNode,
              onPressed: toggle,
            ),
      children: [
        for (final order in titleOrders)
          if (offered == null || offered.contains(order.sort))
            MenuItem(
              label: order.label(l),
              selected:
                  order.sort == current.sort && order.order == current.order,
              onPressed: () =>
                  ref.read(choicesProvider(list).notifier).order(order),
            ),
      ],
    );
  }
}

/// The desktop sort trigger, matching the web's `SortSelect`: an outline
/// button with a muted `"Sort:"` prefix, the active sort, a trailing chevron,
/// and [focusNode] wired to [Menu]'s anchor.
class DesktopSortTrigger extends StatelessWidget {
  const DesktopSortTrigger({
    super.key,
    required this.current,
    required this.label,
    required this.focusNode,
    required this.onPressed,
  });

  final String current;
  final String label;
  final FocusNode focusNode;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final parts = l.browseSortCurrent('\u0000').split('\u0000');
    final before = parts.first;
    final after = parts.length > 1 ? parts.sublist(1).join() : '';
    return PressIndication(
      onPressed: onPressed,
      focusNode: focusNode,
      label: label,
      shape: KitRadius.control,
      builder: (context, state) {
        final hot = state != PressState.idle;
        final pressed = state == PressState.pressed;
        return PressFill(
          decoration: BoxDecoration(
            border: Border.all(
              color: hot ? colors.inputHover : colors.inputBorder,
            ),
            borderRadius: KitRadius.control,
          ),
          child: Padding(
            padding: const EdgeInsets.all(1),
            child: PressFill(
              decoration: BoxDecoration(
                color: colors.foreground.withValues(alpha: pressed ? .10 : 0),
                borderRadius: const BorderRadius.all(
                  Radius.circular(KitRadius.lg - 1),
                ),
              ),
              child: ExcludeSemantics(
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: ButtonSize.standard.height - 2,
                  ),
                  child: Padding(
                    padding: EdgeInsetsDirectional.only(
                      start: ButtonSize.standard.padding,
                      end: ButtonSize.standard.iconPadding,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: ButtonSize.standard.gap,
                      children: [
                        Flexible(
                          child: Text.rich(
                            TextSpan(
                              children: [
                                if (before.isNotEmpty)
                                  TextSpan(
                                    text: before,
                                    style: TextStyle(
                                      color: colors.mutedForeground,
                                    ),
                                  ),
                                TextSpan(text: current),
                                if (after.isNotEmpty)
                                  TextSpan(
                                    text: after,
                                    style: TextStyle(
                                      color: colors.mutedForeground,
                                    ),
                                  ),
                              ],
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ButtonSize.standard.text.style(
                              color: colors.foreground,
                              weight: FontWeight.w500,
                            ),
                          ),
                        ),
                        KitIcon(
                          Lucide.chevronDown,
                          size: ButtonSize.standard.iconSize,
                          color: colors.mutedForeground,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
