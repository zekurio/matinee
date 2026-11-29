import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../router.dart';

/// Leaves the dialog [context] is in. A page with unsaved edits asks first,
/// through its `PopScope`. A dialog opened on its own, with nothing under
/// it to go back to, leaves for Home.
Future<void> leaveDialog(BuildContext context) async {
  final router = GoRouter.of(context);
  if (await Navigator.of(context).maybePop()) return;
  router.go(Routes.home);
}

/// A desktop dialog's header, as the web's: [title] at the start, then
/// [actions] and the close button, over a hairline.
class DesktopDialogHeader extends StatelessWidget {
  const DesktopDialogHeader({
    super.key,
    required this.title,
    required this.closeLabel,
    required this.onClose,
    this.actions = const [],
  });

  final String title;
  final String closeLabel;
  final VoidCallback onClose;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final wide = MediaQuery.sizeOf(context).width >= 1024;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 64,
          child: Padding(
            padding: EdgeInsetsDirectional.only(start: wide ? 40 : 24, end: 16),
            child: Row(
              spacing: 12,
              children: [
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: KitText.lg
                          .style(
                            color: colors.foreground,
                            weight: FontWeight.w600,
                          )
                          .copyWith(letterSpacing: KitText.lg.size * -.025),
                    ),
                  ),
                ),
                ...actions,
                KitTooltip(
                  message: closeLabel,
                  child: PressIndication(
                    onPressed: onClose,
                    label: closeLabel,
                    shape: KitRadius.pill,
                    builder: (context, state) => SizedBox.square(
                      dimension: 36,
                      child: Center(
                        child: KitIcon(
                          Lucide.x,
                          size: 16,
                          color: state == PressState.idle
                              ? colors.mutedForeground
                              : colors.foreground,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        SizedBox(height: 1, child: ColoredBox(color: colors.border)),
      ],
    );
  }
}

/// A page as a desktop dialog of its own over the page it opened from, as
/// the web opens its editors: [title], [actions], and the close over
/// [child], in the kit's dialog panel [width] wide. With a [height] it is
/// that tall, or the window's height if less, for a page that pins something
/// to its foot; without one it is as tall as [child], up to the window, so a
/// list in [child] wants `shrinkWrap`.
class DesktopDialogFrame extends StatelessWidget {
  const DesktopDialogFrame({
    super.key,
    required this.title,
    required this.child,
    this.actions = const [],
    this.onClose,
    this.width = 768,
    this.height,
  });

  final String title;
  final Widget child;
  final List<Widget> actions;

  /// What closing does; leaving the dialog by default.
  final VoidCallback? onClose;
  final double width;
  final double? height;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    void close() {
      if (onClose case final close?) {
        close();
      } else {
        unawaited(leaveDialog(context));
      }
    }

    final header = DesktopDialogHeader(
      title: title,
      closeLabel: l.commonClose,
      onClose: close,
      actions: actions,
    );
    return Semantics(
      namesRoute: true,
      scopesRoute: true,
      explicitChildNodes: true,
      label: title,
      child: CallbackShortcuts(
        bindings: {const SingleActivator(LogicalKeyboardKey.escape): close},
        child: LayoutBuilder(
          builder: (context, constraints) {
            final width = math.min(constraints.maxWidth, this.width);
            if (height case final height?) {
              return SizedBox(
                width: width,
                height: math.min(constraints.maxHeight, height),
                child: DialogPanel(
                  color: colors.surface,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      header,
                      Expanded(child: child),
                    ],
                  ),
                ),
              );
            }
            return ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: width,
                minWidth: width,
                maxHeight: constraints.maxHeight,
              ),
              child: DialogPanel(
                color: colors.surface,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    header,
                    Flexible(child: child),
                  ],
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
