import 'dart:math' as math;

import 'package:flutter/widgets.dart';

import '../l10n/app_localizations.dart';
import 'cards.dart';
import 'icon.dart';
import 'motion.dart';
import 'page_gutter.dart';
import 'press_indication.dart';
import 'staggered.dart';
import 'states.dart';
import 'theme.dart';
import 'tokens.dart';
import 'tooltip.dart';

/// A rail's or a page section's heading. With [onPressed] it's a link to
/// the whole list, with a chevron after it; [seeAllLabel] is what a screen
/// reader hears it does.
class SectionTitle extends StatelessWidget {
  const SectionTitle({
    super.key,
    required this.title,
    this.onPressed,
    this.seeAllLabel,
    this.action,
  }) : assert(onPressed == null || seeAllLabel != null);

  final String title;
  final VoidCallback? onPressed;
  final String? seeAllLabel;

  /// What the heading says beside its name, as a library's "Scanning…".
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final text = Text(
      title,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: KitText.xl
          .style(color: colors.foreground, weight: FontWeight.w600)
          .copyWith(letterSpacing: KitText.xl.size * -.025),
    );
    final press = onPressed;
    final heading = press == null
        ? Semantics(header: true, child: text)
        : Align(
            alignment: AlignmentDirectional.centerStart,
            child: PressIndication(
              onPressed: press,
              shape: const BorderRadius.all(Radius.circular(4)),
              label: '$title, $seeAllLabel',
              builder: (context, state) => ExcludeSemantics(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 4,
                  children: [
                    Flexible(child: text),
                    KitIcon(
                      Lucide.chevronRight,
                      color: state == PressState.pressed
                          ? colors.foreground
                          : colors.mutedForeground,
                    ),
                  ],
                ),
              ),
            ),
          );
    final action = this.action;
    if (action == null) return heading;
    return Row(
      spacing: 8,
      children: [
        Flexible(child: heading),
        action,
      ],
    );
  }
}

/// A titled row of cards that scrolls sideways past the page's edge, each
/// [itemWidth] wide and [itemHeight] tall (see [CardMetrics.height]). The
/// list builds its cards as they scroll in. With no items, [empty] says
/// so in the row's place. It opens scrolled to [initialIndex], as a show's
/// episodes open at the one up next, with that card at the leading edge
/// in either text direction, or as near as the row scrolls: a card near
/// the end shows with the end of the row, and a row shorter than the
/// screen stays put.
///
/// With [itemHeight] null, the cards' heights follow their content and the
/// row takes the tallest, each card stretched to it. That builds every
/// card at once, so keep such a row short, as Explore's Requests row of
/// 20 at most is.
class Rail extends StatefulWidget {
  const Rail({
    super.key,
    required this.title,
    required this.itemWidth,
    required this.itemHeight,
    required this.itemCount,
    required this.itemBuilder,
    this.onSeeAll,
    this.seeAllLabel,
    this.empty,
    this.action,
    this.initialIndex = 0,
    this.titleTrailing,
  }) : assert(itemHeight != null || initialIndex == 0);

  final String title;
  final double itemWidth;
  final double? itemHeight;
  final int itemCount;
  final IndexedWidgetBuilder itemBuilder;
  final VoidCallback? onSeeAll;
  final String? seeAllLabel;
  final String? empty;

  /// What the heading says beside its name, as a library's "Scanning…".
  final Widget? action;
  final int initialIndex;

  /// A small note after the title, such as who can see the row.
  final Widget? titleTrailing;

  @override
  State<Rail> createState() => _RailState();
}

class _RailState extends State<Rail> {
  ScrollController? _scroll;

  /// Whether the row sits at either end, which the arrows follow.
  var _atStart = true;
  var _atEnd = true;

  void _measure() {
    final scroll = _scroll;
    if (!mounted || scroll == null || !scroll.hasClients) return;
    final position = scroll.position;
    final start = position.pixels <= 1;
    final end = position.pixels >= position.maxScrollExtent - 1;
    if (start == _atStart && end == _atEnd) return;
    setState(() {
      _atStart = start;
      _atEnd = end;
    });
  }

  void _page(int direction) {
    final scroll = _scroll;
    if (scroll == null || !scroll.hasClients) return;
    final position = scroll.position;
    scroll.animateTo(
      (position.pixels + direction * position.viewportDimension * .9).clamp(
        0.0,
        position.maxScrollExtent,
      ),
      duration: KitMotion.move,
      curve: KitMotion.easing,
    );
  }

  /// Made at the first layout, when the row's width is known, so the first
  /// offset is one the row can scroll to: past its end, the list would
  /// spring back into place, a movement on first show.
  ScrollController _scrollFor(double viewport) {
    final widget = this.widget;
    final count = widget.itemCount;
    final gap = PageGutter.isDesktop(context) ? 16.0 : CardMetrics.gap;
    final extent =
        2 * PageGutter.of(context) +
        count * widget.itemWidth +
        math.max(0, count - 1) * gap;
    final wanted = widget.initialIndex * (widget.itemWidth + gap);
    if (_scroll case final scroll?) return scroll;
    final scroll = ScrollController(
      initialScrollOffset: wanted.clamp(0, math.max(0, extent - viewport)),
      onAttach: (_) =>
          WidgetsBinding.instance.addPostFrameCallback((_) => _measure()),
    )..addListener(_measure);
    WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
    return _scroll = scroll;
  }

  @override
  void didUpdateWidget(Rail old) {
    super.didUpdateWidget(old);
    if (old.itemCount != widget.itemCount ||
        old.itemWidth != widget.itemWidth) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _measure());
    }
  }

  @override
  void dispose() {
    _scroll?.removeListener(_measure);
    _scroll?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final widget = this.widget;
    final empty = widget.empty;
    final itemCount = widget.itemCount;
    final gutter = PageGutter.of(context);
    final desktop = PageGutter.isDesktop(context);
    final gap = desktop ? 16.0 : CardMetrics.gap;
    final heading = switch (widget.titleTrailing) {
      final trailing? => Row(
        spacing: 10,
        children: [
          Flexible(
            child: SectionTitle(
              title: widget.title,
              onPressed: widget.onSeeAll,
              seeAllLabel: widget.seeAllLabel,
              action: widget.action,
            ),
          ),
          trailing,
        ],
      ),
      null => SectionTitle(
        title: widget.title,
        onPressed: widget.onSeeAll,
        seeAllLabel: widget.seeAllLabel,
        action: widget.action,
      ),
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Padding(
          padding: EdgeInsets.symmetric(horizontal: gutter),
          child: Row(
            spacing: 8,
            children: [
              Expanded(child: heading),
              if (desktop && (!_atStart || !_atEnd))
                Row(
                  spacing: 4,
                  children: [
                    _RailArrow(
                      icon: Lucide.chevronLeft,
                      label: AppLocalizations.of(context)
                          .desktopRailBack(widget.title),
                      onPressed: _atStart ? null : () => _page(-1),
                    ),
                    _RailArrow(
                      icon: Lucide.chevronRight,
                      label: AppLocalizations.of(context)
                          .desktopRailForward(widget.title),
                      onPressed: _atEnd ? null : () => _page(1),
                    ),
                  ],
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        if (itemCount == 0 && empty != null)
          Padding(
            padding: EdgeInsets.symmetric(horizontal: gutter, vertical: 24),
            child: Text(
              empty,
              style: KitText.sm.style(
                color: MatineeTheme.of(context).mutedForeground,
              ),
            ),
          )
        else if (widget.itemHeight == null)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: EdgeInsets.symmetric(horizontal: gutter),
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: gap,
                children: [
                  for (var index = 0; index < itemCount; index++)
                    SizedBox(
                      width: widget.itemWidth,
                      child: widget.itemBuilder(context, index),
                    ),
                ],
              ),
            ),
          )
        else
          SizedBox(
            height: widget.itemHeight,
            child: LayoutBuilder(
              builder: (context, constraints) =>
                  NotificationListener<ScrollMetricsNotification>(
                    // Cards coming in change what the row can scroll.
                    onNotification: (_) {
                      WidgetsBinding.instance.addPostFrameCallback(
                        (_) => _measure(),
                      );
                      return false;
                    },
                    // A mouse's wheel scrolls the page, as the web's rows leave
                    // it; the row moves sideways with Shift and the wheel, a
                    // trackpad's sideways drag, or its arrows.
                    child: ListView.separated(
                      controller: _scrollFor(constraints.maxWidth),
                      scrollDirection: Axis.horizontal,
                      padding: EdgeInsets.symmetric(horizontal: gutter),
                      itemCount: itemCount,
                      separatorBuilder: (context, index) =>
                          SizedBox(width: gap),
                      itemBuilder: (context, index) => SizedBox(
                        width: widget.itemWidth,
                        child: Staggered(
                          builder: (context) => Align(
                            alignment: Alignment.topCenter,
                            child: widget.itemBuilder(context, index),
                          ),
                        ),
                      ),
                    ),
                  ),
            ),
          ),
      ],
    );
  }
}

/// Where a rail of cards goes while it loads: its heading, or a bar for
/// one not known yet, over blank cards about as tall as the real ones.
/// [label] is what a screen reader hears.
class RailSkeleton extends StatelessWidget {
  const RailSkeleton({
    super.key,
    required this.label,
    required this.itemWidth,
    required this.aspectRatio,
    this.title,
    this.action,
  });

  final String label;
  final double itemWidth;
  final double aspectRatio;
  final String? title;

  /// What the heading says beside its name, as a library's "Scanning…".
  final Widget? action;

  static const _cards = 4;

  @override
  Widget build(BuildContext context) {
    final title = this.title;
    final gutter = PageGutter.of(context);
    final gap = PageGutter.isDesktop(context) ? 16.0 : CardMetrics.gap;
    return Semantics(
      label: label,
      container: true,
      child: ExcludeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: EdgeInsets.symmetric(horizontal: gutter),
              child: title != null
                  ? SectionTitle(title: title, action: action)
                  : const Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: SkeletonBox(width: 180, height: 24),
                    ),
            ),
            const SizedBox(height: 12),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              physics: const NeverScrollableScrollPhysics(),
              padding: EdgeInsets.symmetric(horizontal: gutter),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: gap,
                children: [
                  for (var i = 0; i < _cards; i++)
                    CardSkeleton(width: itemWidth, aspectRatio: aspectRatio),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One blank card: its frame, and bars where its two lines go.
class CardSkeleton extends StatelessWidget {
  const CardSkeleton({super.key, this.width, required this.aspectRatio});

  /// Null to fill the width it's given, as in a grid.
  final double? width;
  final double aspectRatio;

  @override
  Widget build(BuildContext context) => SizedBox(
    width: width,
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        AspectRatio(
          aspectRatio: aspectRatio,
          child: SkeletonBox(
            color: MatineeTheme.of(context).surface,
            radius: KitRadius.sm,
          ),
        ),
        const SizedBox(height: 10),
        const FractionallySizedBox(
          widthFactor: .7,
          child: SkeletonBox(height: 14),
        ),
        const SizedBox(height: 6),
        const FractionallySizedBox(
          widthFactor: .45,
          child: SkeletonBox(height: 12),
        ),
      ],
    ),
  );
}

/// A row's scroll arrow, at its heading: small, ghost, disabled at the
/// row's ends, as the web's rails have them.
class _RailArrow extends StatelessWidget {
  const _RailArrow({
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
    return KitTooltip(
      message: label,
      child: PressIndication(
        onPressed: onPressed,
        label: label,
        shape: KitRadius.control,
        builder: (context, state) => Opacity(
          opacity: onPressed == null ? .35 : 1,
          child: SizedBox.square(
            dimension: 32,
            child: Center(
              child: KitIcon(
                icon,
                size: 18,
                color: state == PressState.idle
                    ? colors.foreground.withValues(alpha: .75)
                    : colors.foreground,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
