import 'dart:async';

import 'package:flutter/widgets.dart';

import '../input/smooth_wheel.dart' show WheelSettle;
import 'desktop.dart';
import 'icon.dart';
import 'motion.dart';
import 'press_indication.dart';
import 'staggered.dart';
import 'theme.dart';
import 'tokens.dart';
import 'tone.dart';
import 'tooltip.dart';

/// The room media pages lay their cards out with.
abstract final class CardMetrics {
  /// The page's side margin on a phone, which rails and grids start at.
  static const gutter = 16.0;

  /// Between the cards of a rail.
  static const gap = 12.0;

  /// Posters, stills, and the cards that hold them.
  static const radius = BorderRadius.all(Radius.circular(KitRadius.sm));

  static const poster = 2 / 3;
  static const wide = 16 / 9;

  /// How tall a card [width] wide is with its art at [aspect] and
  /// [CardText]'s two lines under it, at the text size [scaler] gives.
  static double height(double width, double aspect, TextScaler scaler) =>
      width / aspect + CardText.height(scaler);
}

/// The 2:3 or 16:9 frame art sits in: on its title's tone, rounded, with a
/// hairline over the edge, or a [dashed] one for something that isn't
/// here. [children] stack in it, filling it, over the tone; the art goes
/// first, its marks after. [hovered] brightens the hairline, as a pointer
/// over a card on the web's desktop does.
class ArtFrame extends StatelessWidget {
  const ArtFrame({
    super.key,
    required this.toneKey,
    required this.aspectRatio,
    this.dashed = false,
    this.hovered = false,
    this.children = const [],
  });

  final String toneKey;
  final double aspectRatio;
  final bool dashed;
  final bool hovered;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final clipped = ClipRRect(
      borderRadius: CardMetrics.radius,
      child: Tone(
        toneKey: toneKey,
        child: Stack(
          fit: StackFit.expand,
          alignment: Alignment.center,
          children: children,
        ),
      ),
    );
    if (dashed) {
      return AspectRatio(
        aspectRatio: aspectRatio,
        child: CustomPaint(
          foregroundPainter: DashedOutline(
            colors.foreground.withValues(alpha: .45),
          ),
          child: clipped,
        ),
      );
    }
    return AspectRatio(
      aspectRatio: aspectRatio,
      child: AnimatedContainer(
        duration: KitMotion.of(context, CardControls.fade),
        curve: CardControls.curve,
        foregroundDecoration: BoxDecoration(
          border: Border.all(
            color: hovered
                ? colors.foreground.withValues(alpha: .25)
                : colors.border,
          ),
          borderRadius: CardMetrics.radius,
        ),
        child: ClipRRect(
          borderRadius: CardMetrics.radius,
          child: Tone(
            toneKey: toneKey,
            child: Stack(
              fit: StackFit.expand,
              alignment: Alignment.center,
              children: children,
            ),
          ),
        ),
      ),
    );
  }
}

/// A card's rounded edge drawn dashed, for the place of something that
/// isn't here: the rest of a season, a season the server lacks.
class DashedOutline extends CustomPainter {
  const DashedOutline(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1;
    final outline = Path()
      ..addRRect(
        RRect.fromRectAndRadius(
          (Offset.zero & size).deflate(.5),
          const Radius.circular(KitRadius.sm),
        ),
      );
    for (final metric in outline.computeMetrics()) {
      for (var at = 0.0; at < metric.length; at += 10) {
        canvas.drawPath(metric.extractPath(at, at + 6), paint);
      }
    }
  }

  @override
  bool shouldRepaint(DashedOutline old) => old.color != color;
}

/// The round check on something watched, in the accent.
class WatchedBadge extends StatelessWidget {
  const WatchedBadge({super.key, required this.label, this.size = 20});

  final String label;
  final double size;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: colors.accent, shape: BoxShape.circle),
      child: KitIcon(
        Lucide.check,
        size: size * .6,
        color: colors.accentForeground,
        label: label,
      ),
    );
  }
}

/// How far into a file the person is, over its picture, as the web's cards
/// draw it: clear of the edges by [inset], the accent on a dark track.
class WatchProgressBar extends StatelessWidget {
  const WatchProgressBar({super.key, required this.progress, this.inset = 8});

  /// 0 to 1.
  final double progress;
  final double inset;

  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(inset, 0, inset, inset),
    child: ClipRRect(
      borderRadius: KitRadius.pill,
      child: SizedBox(
        height: 4,
        width: double.infinity,
        child: ColoredBox(
          color: const Color(0x73000000),
          child: FractionallySizedBox(
            alignment: AlignmentDirectional.centerStart,
            widthFactor: progress.clamp(0, 1),
            child: ColoredBox(color: MatineeTheme.of(context).accent),
          ),
        ),
      ),
    ),
  );
}

/// A card's second line: [text], after [icon] when there is one, and what
/// a screen reader says for it, [label], when the icon carries meaning the
/// words alone don't, as the score's star does.
@immutable
final class CardDetail {
  const CardDetail(this.text, {this.icon, this.label});

  final String text;

  /// A [Lucide] icon, drawn before [text].
  final String? icon;
  final String? label;
}

/// Name and detail under a card, one line each.
class CardText extends StatelessWidget {
  const CardText({
    super.key,
    required this.primary,
    this.secondary,
    this.secondaryIcon,
    this.score,
    this.untitled = false,
  });

  final String primary;
  final String? secondary;

  /// A [Lucide] icon before [secondary], as the score's star.
  final String? secondaryIcon;

  /// A score after [secondary], by a star in the warning color, as an
  /// episode's. It stays whole while [secondary] gives way.
  final String? score;

  /// Nothing named it, so the name is a stand-in, in the regular weight.
  final bool untitled;

  /// How tall it is with both lines, at the text size [scaler] gives.
  static double height(TextScaler scaler) =>
      8 + _line(scaler, KitText.sm) + _line(scaler, KitText.px13) + 1;

  /// A box as tall as it is with both lines, to hold its place.
  static Widget placeholder(BuildContext context) =>
      SizedBox(height: height(MediaQuery.textScalerOf(context)));

  /// A line's height, rounded up to the whole pixel the text lays out in:
  /// at a text size like 130%, a 16 tall line is 20.8, and two of them
  /// would run past a box sized for exactly that.
  static double _line(TextScaler scaler, KitText text) =>
      (scaler.scale(text.size) * text.lineHeight / text.size).ceilToDouble();

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final detail = secondary;
    final score = this.score;
    final style = KitText.px13.style(color: colors.mutedForeground);
    final words = detail == null
        ? null
        : Text.rich(
            TextSpan(
              children: [
                if (secondaryIcon case final icon?)
                  WidgetSpan(
                    alignment: PlaceholderAlignment.middle,
                    child: Padding(
                      padding: const EdgeInsetsDirectional.only(end: 4),
                      child: KitIcon(
                        icon,
                        size: 12,
                        color: colors.mutedForeground,
                      ),
                    ),
                  ),
                TextSpan(text: detail),
              ],
            ),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: style,
          );
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            primary,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: KitText.sm.style(
              color: colors.foreground,
              weight: untitled ? FontWeight.w400 : FontWeight.w500,
            ),
          ),
          if (score == null)
            ?words
          else
            Row(
              spacing: 8,
              children: [
                if (words != null) Flexible(child: words),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 4,
                  children: [
                    KitIcon(Lucide.star, size: 12, color: colors.warning),
                    Text(score, maxLines: 1, style: style),
                  ],
                ),
              ],
            ),
        ],
      ),
    );
  }
}

/// What a press looks like over a card's art: the foreground washed over it,
/// as a translucent fill rather than an opacity, so a card fading it paints
/// no layer of its own.
class _PressWash extends StatelessWidget {
  const _PressWash(this.state);

  final PressState state;

  @override
  Widget build(BuildContext context) {
    final alpha = switch (state) {
      PressState.pressed => .1,
      PressState.hovered => .06,
      _ => 0.0,
    };
    return IgnorePointer(
      child: SizedBox.expand(
        child: PressFill(
          color: MatineeTheme.of(context).foreground.withValues(alpha: alpha),
        ),
      ),
    );
  }
}

/// What a desktop card shows over its art while a pointer rests on it or
/// keyboard focus is in it, as the web's cards do: the art dims under a
/// [CardScrim], Play comes up in the middle as a [CardPlayButton], and
/// [CardIconButton]s in the bottom corner mark it watched or a favorite and
/// open its menu. How far in the person is gives way to them. Phones,
/// tablets, and TVs, with no [KitDesktop], keep their cards clean.
abstract final class CardControls {
  /// How long they take to come and go: the web's `transition-opacity`, at
  /// its default 150 ms and ease.
  static const fade = Duration(milliseconds: 150);
  static const curve = Curves.fastOutSlowIn;

  /// The shadow that keeps a bare icon readable on any picture.
  static const iconShadow = [
    Shadow(color: Color(0xE6000000), offset: Offset(0, 1), blurRadius: 3),
  ];

  /// A favorite's heart, Tailwind's rose-400 as the web draws it.
  static const heart = Color(0xFFFB7185);
}

/// Builds a desktop card with whether its [CardControls] show: while a
/// pointer rests on it, or keyboard focus is on it or one of its controls.
/// A card that scrolls under a resting pointer hasn't been pointed at, as
/// the web's `pointerIntent` has it, so the controls wait for the wheel to
/// settle.
class _CardHover extends StatefulWidget {
  const _CardHover({required this.builder});

  final Widget Function(BuildContext context, bool shown) builder;

  @override
  State<_CardHover> createState() => _CardHoverState();
}

class _CardHoverState extends State<_CardHover> {
  var _pointer = false;
  var _pointed = false;
  var _focused = false;
  Timer? _settle;

  void _enter() {
    _pointer = true;
    _check();
  }

  void _check() {
    _settle?.cancel();
    final wait = WheelSettle.wait;
    if (wait > Duration.zero) {
      _settle = Timer(wait, _check);
      return;
    }
    if (_pointer && !_pointed && mounted) setState(() => _pointed = true);
  }

  void _exit() {
    _settle?.cancel();
    _pointer = false;
    if (_pointed) setState(() => _pointed = false);
  }

  @override
  void dispose() {
    _settle?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Focus(
    canRequestFocus: false,
    skipTraversal: true,
    // Focus from a click doesn't show them; the keyboard's does.
    onFocusChange: (has) => setState(
      () => _focused =
          has &&
          FocusManager.instance.highlightMode == FocusHighlightMode.traditional,
    ),
    child: MouseRegion(
      onEnter: (_) => _enter(),
      onExit: (_) => _exit(),
      child: widget.builder(context, _pointed || _focused),
    ),
  );
}

/// Fades [child] in with [shown], taking no pointer while it's away.
class _Shown extends StatelessWidget {
  const _Shown({required this.shown, required this.child});

  final bool shown;
  final Widget child;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    ignoring: !shown,
    child: AnimatedOpacity(
      opacity: shown ? 1 : 0,
      duration: KitMotion.of(context, CardControls.fade),
      curve: CardControls.curve,
      child: child,
    ),
  );
}

/// Dims a card's art while its [CardControls] show, darker at the bottom
/// where the icons sit, so they read on any picture.
class CardScrim extends StatelessWidget {
  const CardScrim({super.key, required this.shown});

  final bool shown;

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: AnimatedOpacity(
      opacity: shown ? 1 : 0,
      duration: KitMotion.of(context, CardControls.fade),
      curve: CardControls.curve,
      child: const DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.bottomCenter,
            end: Alignment.topCenter,
            colors: [Color(0x80000000), Color(0x1A000000)],
          ),
        ),
      ),
    ),
  );
}

/// Play in the middle of a desktop card's art, as the web's: a bare white
/// triangle while the card is hovered, which gets a dark circle and the
/// accent once the pointer or focus is on it.
class CardPlayButton extends StatelessWidget {
  const CardPlayButton({
    super.key,
    required this.onPressed,
    required this.label,
  });

  final VoidCallback onPressed;
  final String label;

  static const size = 64.0;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final fade = KitMotion.of(context, CardControls.fade);
    return PressIndication(
      onPressed: onPressed,
      label: label,
      shape: KitRadius.pill,
      builder: (context, state) {
        final lit = state != PressState.idle;
        return SizedBox.square(
          dimension: size,
          child: Stack(
            fit: StackFit.expand,
            children: [
              AnimatedOpacity(
                opacity: lit ? 1 : 0,
                duration: fade,
                curve: CardControls.curve,
                child: const ClipOval(
                  child: ColoredBox(color: Color(0x4D000000)),
                ),
              ),
              Center(
                // The triangle's weight sits left of its box, so it moves
                // over a little to look centered, as the web's does.
                child: Padding(
                  padding: const EdgeInsetsDirectional.only(start: 2),
                  child: TweenAnimationBuilder<Color?>(
                    tween: ColorTween(
                      end: lit ? colors.accent : const Color(0xFFFFFFFF),
                    ),
                    duration: fade,
                    curve: CardControls.curve,
                    builder: (context, color, _) => KitIcon(
                      Lucide.play,
                      size: 24,
                      color: color,
                      shadows: const [
                        Shadow(
                          color: Color(0x99000000),
                          offset: Offset(0, 1),
                          blurRadius: 3,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// A bare icon in a desktop card's corner, as the web's `cardIconButton`:
/// white at 85% that goes full white under the pointer, with a shadow for
/// the picture behind it, or [color] where it says something, as the
/// accent check on what's watched. [tooltip] names it on a rest, [label]
/// for a screen reader, with what it's for.
class CardIconButton extends StatelessWidget {
  const CardIconButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
    this.tooltip,
    this.iconSize = 20,
    this.strokeWidth,
    this.color,
    this.scale = 1,
    this.toggled,
  });

  final String icon;
  final String label;
  final VoidCallback onPressed;
  final String? tooltip;
  final double iconSize;
  final double? strokeWidth;
  final Color? color;

  /// The icon a little larger, as the heart of a favorite.
  final double scale;
  final bool? toggled;

  static const size = 32.0;

  @override
  Widget build(BuildContext context) {
    final fade = KitMotion.of(context, CardControls.fade);
    final button = PressIndication(
      onPressed: onPressed,
      label: label,
      toggled: toggled,
      shape: CardMetrics.radius,
      builder: (context, state) => SizedBox.square(
        dimension: size,
        child: Center(
          child: AnimatedScale(
            scale: scale,
            duration: KitMotion.of(context, KitMotion.enter),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(
                end:
                    color ??
                    (state == PressState.idle
                        ? const Color(0xD9FFFFFF)
                        : const Color(0xFFFFFFFF)),
              ),
              duration: fade,
              curve: CardControls.curve,
              builder: (context, color, _) => KitIcon(
                icon,
                size: iconSize,
                strokeWidth: strokeWidth,
                color: color,
                shadows: CardControls.iconShadow,
              ),
            ),
          ),
        ),
      ),
    );
    final tip = tooltip;
    return tip == null ? button : KitTooltip(message: tip, child: button);
  }
}

/// The art of a desktop card with its [CardControls] laid over it: the
/// scrim, then [marks] such as the check, Play in the middle, and
/// [actions] in the bottom end corner, [bottom] up from the edge.
List<Widget> _controls({
  required bool shown,
  required VoidCallback? onPlay,
  required String? playLabel,
  required List<Widget> actions,
  required double bottom,
  List<Widget> marks = const [],
}) => [
  CardScrim(shown: shown),
  ...marks,
  if (onPlay != null)
    Center(
      child: _Shown(
        shown: shown,
        child: CardPlayButton(onPressed: onPlay, label: playLabel!),
      ),
    ),
  if (actions.isNotEmpty)
    PositionedDirectional(
      end: 4,
      bottom: bottom,
      child: _Shown(
        shown: shown,
        child: Row(mainAxisSize: MainAxisSize.min, children: actions),
      ),
    ),
];

/// A movie or show as its 2:3 poster, with its name and a detail under it.
/// Until [art] shows, and when there's none, the name sits on the title's
/// tone. The card is one target, poster and words: a tap anywhere on it is
/// [onPressed] and a long press [onLongPress], while the press's wash and
/// focus ring stay on the poster. To a screen reader it's one button,
/// [name] and [detail]. On a desktop, [onPlay] and [actions] come up over
/// the poster as its [CardControls].
class PosterCard extends StatelessWidget {
  const PosterCard({
    super.key,
    required this.name,
    this.detail,
    this.detailIcon,
    this.detailLabel,
    this.art,
    this.toneKey,
    this.watchedLabel,
    this.badge,
    this.onPressed,
    this.onLongPress,
    this.longPressLabel,
    this.absentLabel,
    this.artCovers = false,
    this.onHover,
    this.onPlay,
    this.playLabel,
    this.actions = const [],
  }) : assert(onPlay == null || playLabel != null);

  final String name;
  final String? detail;

  /// A pointer on it and leaving: the page it opens, asked for ahead.
  final ValueChanged<bool>? onHover;

  /// [art] always covers the tone, as art with a blurred stand-in does
  /// while it loads and when it fails, so the name isn't laid out under it:
  /// a card that scrolls in costs a third less text.
  final bool artCovers;

  /// Set for something the server doesn't have, as a season under "More
  /// seasons": what a screen reader says for it, "Not here yet". The art
  /// dims inside a dashed frame, so it doesn't pass for the library's.
  final String? absentLabel;

  /// A [Lucide] icon before [detail], and what a screen reader says for
  /// the two in place of [detail], as [CardDetail] has them.
  final String? detailIcon;
  final String? detailLabel;

  /// The picture, over the tone: a widget that draws nothing until it
  /// loads, so the name shows through.
  final Widget? art;

  /// What picks the tone; [name] when null.
  final String? toneKey;

  /// Set when it's watched: the check's words for a screen reader.
  final String? watchedLabel;

  /// A mark at the top end in place of the check, as a request's state.
  final Widget? badge;
  final VoidCallback? onPressed;

  /// Opens the card's menu; [longPressLabel] says so to a screen reader.
  final VoidCallback? onLongPress;
  final String? longPressLabel;

  /// Play on the poster, on a desktop; [playLabel] names it.
  final VoidCallback? onPlay;
  final String? playLabel;

  /// [CardIconButton]s for the poster's corner, on a desktop.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    if (KitDesktop.of(context) &&
        onPressed != null &&
        (onPlay != null || actions.isNotEmpty)) {
      return _CardHover(
        builder: (context, shown) => _card(context, shown: shown),
      );
    }
    return _card(context);
  }

  Widget _card(BuildContext context, {bool? shown}) {
    final colors = MatineeTheme.of(context);
    final art = this.art;
    final watched = watchedLabel;
    final mark =
        badge ?? (watched == null ? null : WatchedBadge(label: watched));
    final positioned = mark == null
        ? null
        : PositionedDirectional(top: 6, end: 6, child: mark);
    return PressIndication(
      onPressed: onPressed,
      onLongPress: onLongPress,
      onHover: onHover,
      longPressLabel: longPressLabel,
      shape: CardMetrics.radius,
      showFocusRing: false,
      label: [name, ?absentLabel, ?(detailLabel ?? detail)].join(', '),
      builder: (context, state) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          FocusOutline(
            shape: CardMetrics.radius,
            child: ArtFrame(
              toneKey: toneKey ?? name,
              aspectRatio: CardMetrics.poster,
              dashed: absentLabel != null,
              hovered:
                  KitDesktop.of(context) &&
                  onPressed != null &&
                  state == PressState.hovered,
              children: [
                // Dimmed art would let the name show through it, so an
                // absent card with art leaves the name to the line under it.
                if (art == null || (!artCovers && absentLabel == null))
                  ExcludeSemantics(
                    child: Center(
                      child: Padding(
                        padding: const EdgeInsets.all(12),
                        child: Text(
                          name,
                          textAlign: TextAlign.center,
                          maxLines: 4,
                          overflow: TextOverflow.ellipsis,
                          style: KitText.sm.style(
                            color: colors.foreground.withValues(alpha: .7),
                            weight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ),
                  ),
                if (art != null)
                  StaggeredPart(
                    child: absentLabel == null
                        ? art
                        : Opacity(opacity: .35, child: art),
                  ),
                if (shown == null) ...[
                  ?positioned,
                  _PressWash(state),
                ] else ...[
                  _PressWash(state),
                  ..._controls(
                    shown: shown,
                    onPlay: onPlay,
                    playLabel: playLabel,
                    actions: actions,
                    bottom: 4,
                    marks: [?positioned],
                  ),
                ],
              ],
            ),
          ),
          ExcludeSemantics(
            child: StaggeredPart(
              placeholder: CardText.placeholder(context),
              child: CardText(
                primary: name,
                secondary: detail,
                secondaryIcon: detailIcon,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// An episode or movie to start or resume, as a 16:9 still with its name
/// and a detail under it: Continue watching's and Next up's card. The bar
/// along the bottom is how far in the person is, the check that it's
/// watched. Play shows on the still while a mouse is over it or the card
/// has focus; a phone's cards stay clean. On a desktop it comes up with
/// [actions] as the card's [CardControls], as on the web's. Like
/// [PosterCard], the still and its words press as one.
class WideCard extends StatelessWidget {
  const WideCard({
    super.key,
    required this.name,
    this.detail,
    this.score,
    this.scoreLabel,
    this.toneKey,
    this.untitled = false,
    this.art,
    this.progress,
    this.watchedLabel,
    this.onPressed,
    this.onPlay,
    this.playLabel,
    this.onLongPress,
    this.longPressLabel,
    this.actions = const [],
  }) : assert(onPlay == null || playLabel != null);

  final String name;
  final String? detail;

  /// A score after [detail], by its star, as on an episode's card, and
  /// what a screen reader says for the two, as "Score 7.8".
  final String? score;
  final String? scoreLabel;
  final String? toneKey;
  final bool untitled;
  final Widget? art;

  /// 0 to 1, shown when above 0 and not [watchedLabel].
  final double? progress;
  final String? watchedLabel;
  final VoidCallback? onPressed;
  final VoidCallback? onPlay;
  final String? playLabel;
  final VoidCallback? onLongPress;
  final String? longPressLabel;

  /// [CardIconButton]s for the still's corner, on a desktop.
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    if (KitDesktop.of(context) &&
        onPressed != null &&
        (onPlay != null || actions.isNotEmpty)) {
      return _CardHover(
        builder: (context, shown) => _card(context, shown: shown),
      );
    }
    return _card(context);
  }

  Widget _card(BuildContext context, {bool? shown}) {
    final colors = MatineeTheme.of(context);
    final art = this.art;
    final progress = this.progress;
    final watched = watchedLabel;
    final play = onPlay;
    final Widget? mark = watched != null
        ? PositionedDirectional(
            top: 6,
            end: 6,
            child: WatchedBadge(label: watched),
          )
        : progress != null && progress > 0
        ? Align(
            alignment: Alignment.bottomCenter,
            child: shown == null
                ? WatchProgressBar(progress: progress)
                // The bar makes room for the icons while they show.
                : AnimatedOpacity(
                    opacity: shown ? 0 : 1,
                    duration: KitMotion.of(context, CardControls.fade),
                    curve: CardControls.curve,
                    child: WatchProgressBar(progress: progress),
                  ),
          )
        : null;
    return PressIndication(
      onPressed: onPressed,
      onLongPress: onLongPress,
      longPressLabel: longPressLabel,
      shape: CardMetrics.radius,
      showFocusRing: false,
      label: [name, ?detail, ?scoreLabel].join(', '),
      builder: (context, state) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          FocusOutline(
            shape: CardMetrics.radius,
            child: ArtFrame(
              toneKey: toneKey ?? name,
              aspectRatio: CardMetrics.wide,
              hovered:
                  KitDesktop.of(context) &&
                  onPressed != null &&
                  state == PressState.hovered,
              children: [
                Center(
                  child: KitIcon(
                    Lucide.film,
                    color: colors.mutedForeground.withValues(alpha: .4),
                  ),
                ),
                if (art != null) StaggeredPart(child: art),
                if (shown == null) ...[
                  ?mark,
                  _PressWash(state),
                  if (play != null &&
                      (state == PressState.hovered ||
                          state == PressState.focused))
                    Center(
                      child: PlayGlyph(onPressed: play, label: playLabel!),
                    ),
                ] else ...[
                  _PressWash(state),
                  ..._controls(
                    shown: shown,
                    onPlay: play,
                    playLabel: playLabel,
                    actions: actions,
                    bottom: 6,
                    marks: [?mark],
                  ),
                ],
              ],
            ),
          ),
          ExcludeSemantics(
            child: StaggeredPart(
              placeholder: CardText.placeholder(context),
              child: CardText(
                primary: name,
                secondary: detail,
                score: score,
                untitled: untitled,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Play in the middle of a still: a dark round button.
class PlayGlyph extends StatelessWidget {
  const PlayGlyph({
    super.key,
    required this.onPressed,
    required this.label,
    this.size = 56,
  });

  final VoidCallback onPressed;
  final String label;
  final double size;

  @override
  Widget build(BuildContext context) => PressIndication(
    onPressed: onPressed,
    label: label,
    shape: KitRadius.pill,
    builder: (context, state) => PressFill(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: Color.fromRGBO(0, 0, 0, state == PressState.pressed ? .5 : .35),
        shape: BoxShape.circle,
      ),
      child: KitIcon(
        Lucide.play,
        size: size * .38,
        color: const Color(0xFFFFFFFF),
      ),
    ),
  );
}

/// Someone in the cast: their round photo, or their initials on a neutral
/// circle until it loads and when there's none, with their name and role
/// under it, pressing as one, the focus ring round the photo.
class PersonCard extends StatelessWidget {
  const PersonCard({
    super.key,
    required this.name,
    this.role,
    this.photo,
    this.onPressed,
  });

  final String name;
  final String? role;

  /// The photo, over the initials: a widget that draws nothing until it
  /// loads.
  final Widget? photo;
  final VoidCallback? onPressed;

  /// How tall it is [width] wide, with two lines of name and two of role.
  static double height(double width, TextScaler scaler) =>
      width +
      8 +
      2 * CardText._line(scaler, KitText.sm) +
      2 * CardText._line(scaler, KitText.xs);

  /// "MO" for Masi Oka, "Z" for zekurio.
  static String initials(String name) {
    final words = name
        .split(RegExp(r'[ \-_.]'))
        .where((word) => word.trim().isNotEmpty)
        .toList();
    if (words.isEmpty) return '?';
    final first = words.first.characters.first;
    if (words.length == 1) return first.toUpperCase();
    return '$first${words.last.characters.first}'.toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final photo = this.photo;
    final role = this.role;
    return PressIndication(
      onPressed: onPressed,
      shape: CardMetrics.radius,
      showFocusRing: false,
      label: [name, ?role].join(', '),
      builder: (context, state) => ExcludeSemantics(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AspectRatio(
              aspectRatio: 1,
              child: FocusOutline(
                shape: KitRadius.pill,
                child: ClipOval(
                  child: ColoredBox(
                    color: colors.secondary,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        Center(
                          child: Text(
                            initials(name),
                            style: KitText.xxl.style(
                              color: colors.mutedForeground,
                              weight: FontWeight.w500,
                            ),
                          ),
                        ),
                        ?photo,
                        _PressWash(state),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              name,
              textAlign: TextAlign.center,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: KitText.sm.style(
                color: colors.foreground,
                weight: FontWeight.w500,
              ),
            ),
            if (role != null)
              Text(
                role,
                textAlign: TextAlign.center,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: KitText.xs.style(color: colors.mutedForeground),
              ),
          ],
        ),
      ),
    );
  }
}

/// A short fact in a box: a content rating, outlined, or a file's
/// resolution or sound, filled.
class Badge extends StatelessWidget {
  const Badge(this.text, {super.key, this.outlined = false, this.icon});

  final String text;
  final bool outlined;

  /// A small mark before the text, as a group from the sign-in provider has.
  final String? icon;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    const shape = BorderRadius.all(Radius.circular(4));
    final icon = this.icon;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: shape,
        color: outlined ? null : colors.foreground.withValues(alpha: .12),
        border: outlined
            ? Border.all(color: colors.foreground.withValues(alpha: .3))
            : null,
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 3,
          children: [
            if (icon != null)
              KitIcon(
                icon,
                size: 11,
                color: colors.foreground.withValues(alpha: .85),
              ),
            Text(
              text,
              maxLines: 1,
              style: KitText.xs.style(
                color: colors.foreground.withValues(alpha: .85),
                weight: FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
