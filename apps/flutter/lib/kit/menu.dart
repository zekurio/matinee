import 'package:flutter/material.dart' as material;
import 'package:flutter/widgets.dart';

import 'desktop.dart';
import 'floating_surface.dart';
import 'icon.dart';
import 'motion.dart';
import 'theme.dart';
import 'tokens.dart';

typedef MenuTriggerBuilder = Widget Function(
  BuildContext context,
  VoidCallback toggle,
  bool isOpen,
  FocusNode focusNode,
);

/// Which edge of its trigger a menu lines up with.
enum MenuSide {
  /// Its start edge, under where the trigger starts: a button's menu.
  start,

  /// Its end edge, under where the trigger ends: a row whose value sits at
  /// its end, as a settings picker's.
  end,
}

/// A menu that opens under its trigger, lined up with the trigger's
/// [side], and moved over only where the screen's edge makes it.
class Menu extends StatefulWidget {
  const Menu({
    super.key,
    required this.trigger,
    required this.children,
    this.side = MenuSide.start,
    this.width,
  });

  final MenuTriggerBuilder trigger;
  final List<Widget> children;
  final MenuSide side;

  /// A width of its own, as the web's account menu's `w-56`; otherwise as
  /// wide as its widest item.
  final double? width;

  @override
  State<Menu> createState() => _MenuState();
}

class _MenuState extends State<Menu> {
  final _trigger = FocusNode();
  final _controller = material.MenuController();
  var _open = false;

  // No rebuild for these: only a page going out of sight reads them, and
  // that builds the menu again by itself.
  void _opened() => _open = true;

  void _closed() => _open = false;

  Future<bool> _back() async {
    if (!_controller.isOpen) return false;
    _controller.close();
    return true;
  }

  @override
  void dispose() {
    _trigger.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // A page that went out of sight, as a tab another replaced, takes its
    // menu with it; left open, its unseen scrim would eat every touch.
    if (_open && !TickerMode.valuesOf(context).enabled) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _controller.close());
    }
    final direction = Directionality.of(context);
    final anchor = _anchor(context, direction);
    // System Back closes an open menu before it does anything else, and
    // otherwise goes on as if the menu weren't here. Always in place, so
    // the anchor under it isn't built anew as the menu opens.
    final backable = Router.maybeOf(context) == null
        ? anchor
        : BackButtonListener(onBackButtonPressed: _back, child: anchor);
    if (widget.side == MenuSide.start) return backable;
    // Material lines a menu's start up with the anchor's start, and in a
    // right-to-left anchor that's its right edge, measured from the menu's
    // own. So the anchor alone reads the other way, and what it holds
    // reads as the page does.
    return Directionality(
      textDirection: direction == TextDirection.ltr
          ? TextDirection.rtl
          : TextDirection.ltr,
      child: backable,
    );
  }

  Widget _anchor(BuildContext context, TextDirection direction) =>
      material.MenuAnchor(
        controller: _controller,
        onOpen: _opened,
        onClose: _closed,
        childFocusNode: _trigger,
        alignmentOffset: const Offset(-8, 4),
        consumeOutsideTap: true,
        // Material's own grows the menu down from its top; the panel comes
        // in the web's way instead.
        animated: false,
        clipBehavior: Clip.none,
        style: const material.MenuStyle(
          alignment: AlignmentDirectional.bottomStart,
          padding: WidgetStatePropertyAll(EdgeInsets.zero),
          backgroundColor: WidgetStatePropertyAll(Color(0x00000000)),
          surfaceTintColor: WidgetStatePropertyAll(Color(0x00000000)),
          elevation: WidgetStatePropertyAll(0),
        ),
        menuChildren: [
          Directionality(
            textDirection: direction,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8),
              child: MenuPanel(width: widget.width, children: widget.children),
            ),
          ),
        ],
        builder: (context, controller, child) => Directionality(
          textDirection: direction,
          child: Builder(
            builder: (context) => widget.trigger(
              context,
              () {
                if (controller.isOpen) {
                  controller.close();
                } else {
                  controller.open();
                }
              },
              controller.isOpen,
              _trigger,
            ),
          ),
        ),
      );
}

/// A menu's panel, coming in as the web's does: from 95% and a little
/// above its place, fading in over a tenth of a second.
class MenuPanel extends StatelessWidget {
  const MenuPanel({super.key, required this.children, this.width});

  final List<Widget> children;
  final double? width;

  static const _enter = Duration(milliseconds: 100);

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final items = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
    final panel = FloatingSurface(
      shape: KitRadius.panel,
      border: Border.all(color: colors.hairline),
      shadow: const [
        BoxShadow(
          color: Color(0x66000000),
          offset: Offset(0, 10),
          blurRadius: 25,
        ),
      ],
      child: Padding(
        padding: const EdgeInsets.all(4),
        child: switch (width) {
          final width? => SizedBox(width: width - 8, child: items),
          null => ConstrainedBox(
            constraints: const BoxConstraints(minWidth: 152, maxWidth: 352),
            child: IntrinsicWidth(child: items),
          ),
        },
      ),
    );
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: KitMotion.of(context, _enter),
      curve: KitMotion.easing,
      builder: (context, t, child) => Opacity(
        opacity: t,
        child: Transform.translate(
          offset: Offset(0, -4 * (1 - t)),
          child: Transform.scale(
            scale: .95 + .05 * t,
            alignment: Alignment.topCenter,
            child: child,
          ),
        ),
      ),
      child: panel,
    );
  }
}

class MenuItem extends StatelessWidget {
  const MenuItem({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.selected,
    this.autofocus = false,
    this.leading,
    this.labelTrailing,
    this.detail,
    this.trailing,
    this.destructive = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final String? icon;
  final bool? selected;
  final bool autofocus;

  /// In place of [icon], larger: an account's avatar.
  final Widget? leading;

  /// Right after the label, as an admin's shield after their name.
  final Widget? labelTrailing;

  /// A second, quieter line under the label.
  final String? detail;

  /// At the row's end, as a chevron to a page.
  final Widget? trailing;

  /// In the danger color, as signing out.
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final color = destructive ? colors.danger : colors.foreground;
    // The web's rows: 6 above and below for a mouse, 10 for a finger.
    final rows = KitDesktop.of(context) ? 6.0 : 10.0;
    final tall = leading != null;
    // One node, so TalkBack says the tick on the button it lands on.
    return MergeSemantics(
      child: Semantics(
        button: true,
        selected: selected,
        child: material.MenuItemButton(
          onPressed: onPressed,
          autofocus: autofocus,
          style: material.ButtonStyle(
            textStyle: WidgetStatePropertyAll(KitText.sm.style()),
            foregroundColor: WidgetStateProperty.resolveWith(
              (states) => color.withValues(
                alpha: states.contains(WidgetState.disabled) ? .5 : 1,
              ),
            ),
            overlayColor: WidgetStateProperty.resolveWith(
              (states) =>
                  states.any(
                    const {
                      WidgetState.hovered,
                      WidgetState.focused,
                      WidgetState.pressed,
                    }.contains,
                  )
                  ? color.withValues(
                      alpha: destructive && colors.isDark ? .2 : .1,
                    )
                  : const Color(0x00000000),
            ),
            shape: const WidgetStatePropertyAll(
              RoundedRectangleBorder(
                borderRadius: BorderRadius.all(Radius.circular(KitRadius.md)),
              ),
            ),
            minimumSize: const WidgetStatePropertyAll(Size.zero),
            padding: WidgetStatePropertyAll(
              EdgeInsets.symmetric(horizontal: 8, vertical: tall ? 8 : rows),
            ),
            tapTargetSize: material.MaterialTapTargetSize.shrinkWrap,
            visualDensity: material.VisualDensity.standard,
            splashFactory: material.NoSplash.splashFactory,
          ),
          // Not Material's leading and trailing icons: it spaces them 12 from
          // the label, and the web's gap is 6.
          child: Row(
            mainAxisSize: MainAxisSize.min,
            spacing: tall ? 12 : 6,
            children: [
              if (leading case final leading?)
                leading
              else if (icon case final icon?)
                KitIcon(icon, size: 16),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      spacing: 6,
                      children: [
                        Flexible(
                          child: Text(
                            label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: tall
                                ? KitText.sm.style(
                                    color: color,
                                    weight: FontWeight.w500,
                                  )
                                : null,
                          ),
                        ),
                        ?labelTrailing,
                      ],
                    ),
                    if (detail case final detail?)
                      Text(
                        detail,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.xs.style(color: colors.mutedForeground),
                      ),
                  ],
                ),
              ),
              if (selected ?? false) const KitIcon(Lucide.check, size: 16),
              ?trailing,
            ],
          ),
        ),
      ),
    );
  }
}

class MenuLabel extends StatelessWidget {
  const MenuLabel(this.label, {super.key});

  final String label;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
    child: Text(
      label,
      style: KitText.xs.style(
        color: MatineeTheme.of(context).mutedForeground,
        weight: FontWeight.w500,
      ),
    ),
  );
}

/// A line between a menu's groups, edge to edge of the panel as the web's
/// `-mx-1` draws it, past the panel's padding.
class MenuSeparator extends StatelessWidget {
  const MenuSeparator({super.key});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: SizedBox(
      height: 1,
      child: CustomPaint(
        painter: _EdgeToEdge(MatineeTheme.of(context).hairline),
      ),
    ),
  );
}

class _EdgeToEdge extends CustomPainter {
  _EdgeToEdge(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) => canvas.drawRect(
    Rect.fromLTRB(-4, 0, size.width + 4, size.height),
    Paint()..color = color,
  );

  @override
  bool shouldRepaint(_EdgeToEdge oldDelegate) => color != oldDelegate.color;
}
