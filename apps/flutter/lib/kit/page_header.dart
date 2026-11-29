import 'package:flutter/widgets.dart';

import 'motion.dart';
import 'page_gutter.dart';
import 'theme.dart';
import 'tokens.dart';

/// A page's name and controls on a desktop, as the web's `PageHeader`: the
/// name large, a line about it under, and its actions at the end of the
/// same row. Phones and tablets keep the shell's header and their page
/// bars; this is only drawn inside a desktop frame.
class DesktopPageHeader extends StatelessWidget {
  const DesktopPageHeader({
    super.key,
    required this.title,
    this.description,
    this.actions = const [],
    this.top = 32,
    this.bottom = 16,
  });

  final String title;
  final Widget? description;
  final List<Widget> actions;

  /// Space over the name, under the bar, and under the whole header.
  final double top;
  final double bottom;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final gutter = PageGutter.of(context);
    final description = this.description;
    return Padding(
      padding: EdgeInsets.fromLTRB(gutter, top, gutter, bottom),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        spacing: 16,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                DesktopPageTitle(title),
                if (description != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: DefaultTextStyle(
                      style: KitText.sm.style(color: colors.mutedForeground),
                      child: description,
                    ),
                  ),
              ],
            ),
          ),
          if (actions.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(spacing: 8, children: actions),
            ),
        ],
      ),
    );
  }
}

/// A desktop page's name, large and semibold, as the web's `PageHeader`
/// sets it, for a page that lays its header out itself.
class DesktopPageTitle extends StatelessWidget {
  const DesktopPageTitle(this.title, {super.key});

  final String title;

  @override
  Widget build(BuildContext context) => Semantics(
    header: true,
    child: Text(
      title,
      maxLines: 2,
      overflow: TextOverflow.ellipsis,
      style: KitText.px32
          .style(
            color: MatineeTheme.of(context).foreground,
            weight: FontWeight.w600,
          )
          .copyWith(letterSpacing: KitText.px32.size * -.025),
    ),
  );
}

/// A page's title in a desktop frame, before its content loads, so the page
/// doesn't jump when its name arrives.
class DesktopPageHeaderSkeleton extends StatelessWidget {
  const DesktopPageHeaderSkeleton({super.key, this.width = 180});

  final double width;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Padding(
      padding: EdgeInsets.fromLTRB(
        PageGutter.of(context),
        32,
        PageGutter.of(context),
        16,
      ),
      child: Align(
        alignment: AlignmentDirectional.centerStart,
        child: AnimatedContainer(
          duration: KitMotion.of(context, KitMotion.color),
          width: width,
          height: 32,
          decoration: BoxDecoration(
            color: colors.surface,
            borderRadius: const BorderRadius.all(Radius.circular(KitRadius.sm)),
          ),
        ),
      ),
    );
  }
}
