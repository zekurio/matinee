import 'package:flutter/widgets.dart';

import 'cards.dart';

/// The page's side margin, which rails, grids, and headings start at, and
/// whether the desktop frame is around them. Phones and tablets keep the
/// app's 16; a desktop page takes the web's 24, or 32 once the window is
/// wide enough that cards gain more than the margin would.
class PageGutter extends InheritedWidget {
  const PageGutter({
    super.key,
    required this.value,
    required this.desktop,
    required super.child,
  });

  /// The margin on each side.
  final double value;

  /// Whether a desktop frame (the rail and the bar) holds the page.
  final bool desktop;

  /// The desktop bar's height, which a page's own art and heading count
  /// from under it.
  static const desktopBar = 64.0;

  /// The margin a desktop window [width] wide lays its pages out with, as
  /// the web's `px-6` and `px-8` steps: 24, and 32 from 1280.
  static double desktopWidth(double width) => width >= 1280 ? 32 : 24;

  static PageGutter? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<PageGutter>();

  /// The page's margin here.
  static double of(BuildContext context) =>
      maybeOf(context)?.value ?? CardMetrics.gutter;

  /// Whether the desktop frame holds the page here.
  static bool isDesktop(BuildContext context) =>
      maybeOf(context)?.desktop ?? false;

  @override
  bool updateShouldNotify(PageGutter oldWidget) =>
      value != oldWidget.value || desktop != oldWidget.desktop;
}
