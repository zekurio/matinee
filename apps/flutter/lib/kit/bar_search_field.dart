import 'package:flutter/material.dart' as material;
import 'package:flutter/services.dart' show TextInputAction;
import 'package:flutter/widgets.dart';

import 'icon.dart';
import 'motion.dart';
import 'press_indication.dart';
import 'theme.dart';
import 'tokens.dart';

/// The desktop bar's search: one field across the middle, its magnifier at
/// the start, the shortcut that reaches it at the end, and a clear button
/// once there are words. It keeps its text and its own focus node, so the
/// shell's Ctrl+K / Cmd+K can put the caret in it from anywhere.
class BarSearchField extends StatefulWidget {
  const BarSearchField({
    super.key,
    required this.controller,
    required this.focusNode,
    required this.searchLabel,
    this.clearLabel,
    this.shortcutLabel,
    this.autofocus = false,
    this.onChanged,
    this.onSubmitted,
  });

  final TextEditingController controller;
  final FocusNode focusNode;
  final String searchLabel;
  final String? clearLabel;

  /// The shortcut's name in its chip, like "Ctrl K" or "⌘ K"; no chip without one.
  final String? shortcutLabel;
  final bool autofocus;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;

  @override
  State<BarSearchField> createState() => _BarSearchFieldState();
}

class _BarSearchFieldState extends State<BarSearchField> {
  var _focused = false;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final textStyle = KitText.base.style(color: colors.foreground);
    final shortcut = widget.shortcutLabel;
    final clearLabel = widget.clearLabel;
    final duration = KitMotion.of(context, KitMotion.color);
    // The web's field: a wash of the text colour rather than a fill of its
    // own, so it reads the same over the page in either appearance, a
    // little stronger with the caret in it, and the accent's ring just
    // outside it then.
    final field = AnimatedContainer(
      duration: duration,
      height: 40,
      decoration: BoxDecoration(
        color: colors.foreground.withValues(alpha: _focused ? .08 : .06),
        borderRadius: KitRadius.pill,
        border: Border.all(
          color: colors.foreground.withValues(alpha: _focused ? .25 : .12),
          strokeAlign: BorderSide.strokeAlignInside,
        ),
      ),
      padding: const EdgeInsetsDirectional.only(start: 14, end: 8),
      child: Row(
        spacing: 10,
        children: [
          KitIcon(Lucide.search, size: 18, color: colors.mutedForeground),
          Expanded(
            child: material.Material(
              type: material.MaterialType.transparency,
              child: material.TextField(
                controller: widget.controller,
                focusNode: widget.focusNode,
                autofocus: widget.autofocus,
                onChanged: widget.onChanged,
                onSubmitted: widget.onSubmitted,
                textInputAction: TextInputAction.search,
                style: textStyle,
                cursorColor: colors.accent,
                decoration: material.InputDecoration(
                  isCollapsed: true,
                  border: material.InputBorder.none,
                  hintText: widget.searchLabel,
                  hintStyle: textStyle.copyWith(color: colors.mutedForeground),
                ),
              ),
            ),
          ),
          ValueListenableBuilder<TextEditingValue>(
            valueListenable: widget.controller,
            builder: (context, value, child) => value.text.isEmpty
                ? child!
                : PressIndication(
                    onPressed: () {
                      widget.controller.clear();
                      widget.onChanged?.call('');
                      widget.focusNode.requestFocus();
                    },
                    label: clearLabel ?? widget.searchLabel,
                    shape: const BorderRadius.all(
                      Radius.circular(KitRadius.md),
                    ),
                    builder: (context, state) => SizedBox.square(
                      dimension: 24,
                      child: Center(
                        child: KitIcon(
                          Lucide.x,
                          size: 14,
                          color: state == PressState.idle
                              ? colors.mutedForeground
                              : colors.foreground,
                        ),
                      ),
                    ),
                  ),
            child: shortcut == null
                ? const SizedBox.shrink()
                : _ShortcutChip(shortcut),
          ),
        ],
      ),
    );
    return Focus(
      canRequestFocus: false,
      onFocusChange: (focused) => setState(() => _focused = focused),
      child: Semantics(
        label: widget.searchLabel,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            field,
            Positioned.fill(
              left: -4,
              top: -4,
              right: -4,
              bottom: -4,
              child: IgnorePointer(
                child: AnimatedOpacity(
                  opacity: _focused ? 1 : 0,
                  duration: duration,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      borderRadius: KitRadius.pill,
                      border: Border.all(color: colors.accent, width: 2),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The shortcut's name in a small key, as the web's field shows it: sunk
/// into the field, with a hairline round it.
class _ShortcutChip extends StatelessWidget {
  const _ShortcutChip(this.label);

  final String label;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return ExcludeSemantics(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          color: colors.background.withValues(alpha: .6),
          borderRadius: const BorderRadius.all(Radius.circular(KitRadius.md)),
          border: Border.all(color: colors.foreground.withValues(alpha: .1)),
        ),
        child: Text(
          label,
          maxLines: 1,
          style: KitText.px11.style(
            color: colors.mutedForeground,
            weight: FontWeight.w500,
          ),
        ),
      ),
    );
  }
}
