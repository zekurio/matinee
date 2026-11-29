import 'package:flutter/material.dart' as material;
import 'package:flutter/widgets.dart';

import 'theme.dart';
import 'tokens.dart';

/// A name for an icon a pointer rests on, as the web's tooltips: a small
/// panel in the theme's raised surface, under or beside [child].
class KitTooltip extends StatelessWidget {
  const KitTooltip({
    super.key,
    required this.message,
    required this.child,
    this.side = AxisDirection.down,
    this.wait = const Duration(milliseconds: 350),
  });

  final String message;
  final Widget child;

  /// Which way the panel opens from [child]: down, up, left, or right.
  final AxisDirection side;
  final Duration wait;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return material.Tooltip(
      message: message,
      waitDuration: wait,
      preferBelow: side == AxisDirection.down,
      verticalOffset: side == AxisDirection.up ? 28 : 18,
      textStyle: KitText.xs.style(color: colors.foreground),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
      decoration: BoxDecoration(
        color: colors.surfaceRaised,
        border: Border.all(color: colors.border),
        borderRadius: const BorderRadius.all(Radius.circular(KitRadius.sm)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x55000000),
            offset: Offset(0, 6),
            blurRadius: 18,
          ),
        ],
      ),
      child: child,
    );
  }
}
