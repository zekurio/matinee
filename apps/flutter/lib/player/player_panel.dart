import 'package:flutter/widgets.dart';

import '../kit/kit.dart';

/// One line of a player menu: a heading, a note, a divider, or a choice.
sealed class PanelEntry {
  const PanelEntry();
}

class PanelHeading extends PanelEntry {
  const PanelHeading(this.text);

  final String text;
}

class PanelNote extends PanelEntry {
  const PanelNote(this.text);

  final String text;
}

class PanelDivider extends PanelEntry {
  const PanelDivider();
}

/// A choice, current when [selected]; [pick] makes it so.
class PanelChoice extends PanelEntry {
  const PanelChoice(
    this.title, {
    this.detail,
    required this.selected,
    this.enabled = true,
    required this.pick,
  });

  final String title;
  final String? detail;
  final bool selected;
  final bool enabled;
  final VoidCallback pick;
}

/// One of a [PanelAdjust]'s buttons: what a screen reader hears, and what
/// it does.
typedef PanelStep = ({String label, VoidCallback onPressed});

/// A value set in steps: [title], then a button down, [value], and a button
/// up. A tap on [value] puts it back with [reset], unless it's [atStart]. With a [note], it says why it can't change and takes no
/// taps. Unlike a choice, it keeps the panel open.
class PanelAdjust extends PanelEntry {
  const PanelAdjust(
    this.title, {
    required this.value,
    required this.decrease,
    required this.increase,
    required this.reset,
    required this.atStart,
    this.note,
  });

  final String title;
  final String value;
  final PanelStep decrease;
  final PanelStep increase;
  final PanelStep reset;
  final bool atStart;
  final String? note;
}

/// A menu's panel at the side, drawn in the player's own window: it slides in
/// from the end over a shade, [entries] in a column the screen's height. A tap
/// on the shade or Back closes it, and so does a pick. The entries that were
/// open stay drawn while it slides away.
class PlayerPanel extends StatefulWidget {
  const PlayerPanel({
    super.key,
    required this.entries,
    required this.dismissLabel,
    required this.onDismiss,
  });

  /// What the panel lists, or null while it's closed.
  final List<PanelEntry>? entries;
  final String dismissLabel;
  final VoidCallback onDismiss;

  @override
  State<PlayerPanel> createState() => _PlayerPanelState();
}

class _PlayerPanelState extends State<PlayerPanel>
    with SingleTickerProviderStateMixin {
  late final _controller = AnimationController(
    vsync: this,
    duration: KitMotion.move,
    value: widget.entries == null ? 0 : 1,
  )..addStatusListener((_) => setState(() {}));
  late final _slide = CurvedAnimation(
    parent: _controller,
    curve: KitMotion.easing,
  );
  late List<PanelEntry> _last = widget.entries ?? const [];

  @override
  void didUpdateWidget(PlayerPanel old) {
    super.didUpdateWidget(old);
    if (widget.entries case final entries?) _last = entries;
    final open = widget.entries != null;
    if (open == (old.entries != null)) return;
    if (MediaQuery.disableAnimationsOf(context)) {
      _controller.value = open ? 1 : 0;
    } else if (open) {
      _controller.forward();
    } else {
      _controller.reverse();
    }
  }

  @override
  void dispose() {
    _slide.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final open = widget.entries != null;
    if (_controller.isDismissed && !open) return const SizedBox.shrink();
    final colors = MatineeTheme.of(context);
    final padding = MediaQuery.paddingOf(context);
    return PopScope(
      canPop: !open,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) widget.onDismiss();
      },
      child: IgnorePointer(
        ignoring: !open,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final width = (constraints.maxWidth * .42)
                .clamp(300.0, 420.0)
                .clamp(0.0, constraints.maxWidth)
                .toDouble();
            return Stack(
              fit: StackFit.expand,
              children: [
                FadeTransition(
                  opacity: _slide,
                  child: Semantics(
                    label: widget.dismissLabel,
                    button: true,
                    onTap: widget.onDismiss,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: widget.onDismiss,
                      child: const ColoredBox(color: Color(0x73000000)),
                    ),
                  ),
                ),
                PositionedDirectional(
                  top: 0,
                  bottom: 0,
                  end: 0,
                  width: width,
                  child: SlideTransition(
                    position: Tween(
                      begin: const Offset(1, 0),
                      end: Offset.zero,
                    ).animate(_slide),
                    child: FadeTransition(
                      opacity: _slide,
                      child: ClipRRect(
                        borderRadius: const BorderRadiusDirectional.horizontal(
                          start: Radius.circular(16),
                        ).resolve(Directionality.of(context)),
                        child: ColoredBox(
                          color: colors.surfaceRaised,
                          child: ListView(
                            padding: EdgeInsetsDirectional.only(
                              top: padding.top + 12,
                              bottom: padding.bottom + 12,
                              end:
                                  Directionality.of(context) ==
                                      TextDirection.ltr
                                  ? padding.right
                                  : padding.left,
                            ),
                            children: [
                              for (final entry in _last) _entry(entry, colors),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _entry(PanelEntry entry, KitColors colors) => switch (entry) {
    PanelHeading(:final text) => Semantics(
      header: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        child: Text(
          text,
          style: KitText.base.style(
            color: colors.foreground,
            weight: FontWeight.w600,
          ),
        ),
      ),
    ),
    PanelNote(:final text) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
      child: Text(
        text,
        style: KitText.px13.style(color: colors.mutedForeground),
      ),
    ),
    PanelDivider() => Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: SizedBox(height: 1, child: ColoredBox(color: colors.border)),
    ),
    PanelChoice() => _PanelRow(
      entry,
      onPressed: entry.enabled
          ? () {
              entry.pick();
              widget.onDismiss();
            }
          : null,
    ),
    PanelAdjust() => _PanelAdjustRow(entry),
  };
}

class _PanelAdjustRow extends StatelessWidget {
  const _PanelAdjustRow(this.adjust);

  final PanelAdjust adjust;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final enabled = adjust.note == null;
    final reset = enabled && !adjust.atStart;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  adjust.title,
                  style: KitText.base.style(
                    color: enabled ? colors.foreground : colors.textFaint,
                  ),
                ),
              ),
              RoundIconButton(
                icon: Lucide.minus,
                label: adjust.decrease.label,
                size: 40,
                onPressed: enabled ? adjust.decrease.onPressed : null,
              ),
              PressIndication(
                onPressed: reset ? adjust.reset.onPressed : null,
                label: adjust.reset.label,
                value: adjust.value,
                shape: BorderRadius.circular(8),
                builder: (context, state) => PressFill(
                  color: colors.foreground.withValues(
                    alpha: switch (state) {
                      PressState.pressed => .12,
                      PressState.idle => 0.0,
                      _ => .08,
                    },
                  ),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(
                      minWidth: 72,
                      minHeight: 48,
                    ),
                    child: Center(
                      child: ExcludeSemantics(
                        child: Text(
                          adjust.value,
                          textAlign: TextAlign.center,
                          style: KitText.base.style(
                            color: enabled
                                ? colors.foreground
                                : colors.textFaint,
                            weight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              RoundIconButton(
                icon: Lucide.plus,
                label: adjust.increase.label,
                size: 40,
                onPressed: enabled ? adjust.increase.onPressed : null,
              ),
            ],
          ),
          if (adjust.note case final note?)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                note,
                style: KitText.px13.style(color: colors.mutedForeground),
              ),
            ),
        ],
      ),
    );
  }
}

/// One choice in a menu, heard as a radio button that's checked when picked.
class _PanelRow extends StatelessWidget {
  const _PanelRow(this.choice, {required this.onPressed});

  final PanelChoice choice;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return PressIndication(
      onPressed: onPressed,
      selected: choice.selected,
      checked: choice.selected,
      inMutuallyExclusiveGroup: true,
      builder: (context, state) => PressFill(
        color: colors.foreground.withValues(
          alpha: switch (state) {
            PressState.pressed => .12,
            PressState.idle => 0.0,
            _ => .08,
          },
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        choice.title,
                        style: KitText.base.style(
                          color: choice.enabled
                              ? colors.foreground
                              : colors.textFaint,
                        ),
                      ),
                      if (choice.detail case final detail?
                          when detail.isNotEmpty)
                        Text(
                          detail,
                          style: KitText.px13.style(
                            color: colors.mutedForeground,
                          ),
                        ),
                    ],
                  ),
                ),
                if (choice.selected)
                  KitIcon(Lucide.check, size: 18, color: colors.accent),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
