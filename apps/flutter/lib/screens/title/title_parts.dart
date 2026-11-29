import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/widgets.dart' hide Title;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../api/matinee_api.dart';
import '../../core/link_opener.dart';
import '../../core/width_class.dart';
import '../../input/smooth_wheel.dart' show WheelSettle;
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/actions.dart';
import '../../media/artwork.dart';
import '../../media/card_actions.dart';
import '../../media/cards.dart';
import '../../media/format.dart';
import '../../media/layout.dart';
import '../../query/failure_view.dart';
import '../../router.dart';
import '../requests/catalog_cards.dart' show CatalogSeasonCard;
import '../requests/request_sheet.dart' show showRequestSheet;
import '../requests/request_words.dart'
    show formatPercent, formatShortDay, isDayAhead, parseDay;
import '../requests/show_gaps.dart';
import 'title_data.dart';

/// The pieces the title, season, and episode pages share.

/// Whether the window is wide enough for a poster beside the heading.
bool isWide(BuildContext context) =>
    !WidthClass.of(MediaQuery.sizeOf(context).width).isCompact;

/// How tall the art across the top of a page is. On a desktop it starts
/// under the bar, which covers its top 64 pixels as the web's does.
double backdropHeight(BuildContext context) =>
    math.min(MediaQuery.sizeOf(context).height * .46, 420.0);

/// How far down the backdrop a heading with a poster starts, so it
/// overlaps the art's faded end. A phone on its side has so short a
/// backdrop that this would put the poster under Back and Home, so it
/// never starts above the [ItemTopBar]'s lower edge, or a desktop's bar's.
double headingTop(BuildContext context) {
  final top = MediaQuery.paddingOf(context).top;
  final floor = PageGutter.isDesktop(context) ? top : top + TopVeil.bar;
  return math.max(backdropHeight(context) - 150, floor);
}

/// Where a phone starts a heading without its poster, lower, for more of
/// the backdrop, as the web's `max(10rem, 30vh)`.
double phoneHeadingTop(BuildContext context) =>
    math.max(160, MediaQuery.sizeOf(context).height * .3);

/// How tall a title's backdrop is: 16:9 on a phone, so the details start
/// nearer the top, else as other pages' [backdropHeight].
double titleBackdropHeight(BuildContext context) => isWide(context)
    ? backdropHeight(context)
    : MediaQuery.sizeOf(context).width * 9 / 16;

/// Where a title's heading starts: on a phone the name just inside the
/// backdrop's foot, never under the [ItemTopBar]; from a tablet's width up
/// the poster, as other pages' [headingTop].
double titleTop(BuildContext context) {
  if (isWide(context)) return headingTop(context);
  final top = MediaQuery.paddingOf(context).top;
  final floor = PageGutter.isDesktop(context) ? top : top + TopVeil.bar;
  return math.max(titleBackdropHeight(context) - 32, floor);
}

/// How a title's or season's page lays out its poster beside the rest from a
/// tablet's width up, as the web's `DetailHero`: the poster's width
/// (176 / 240 / 288 at `xl` >= 1280, matching `w-44 lg:w-60 xl:w-72`), the
/// gap after it, and how much lower than it the column starts, so the name
/// sits at the foot of the backdrop. Null on a phone, which leaves the
/// poster out.
({double poster, double gap, double columnTop})? titleAside(
  BuildContext context,
) {
  final width = MediaQuery.sizeOf(context).width;
  if (width >= 1280) return (poster: 288, gap: 40, columnTop: 112);
  return switch (WidthClass.of(width)) {
    WidthClass.compact => null,
    WidthClass.medium => (poster: 176, gap: 24, columnTop: 96),
    WidthClass.expanded => (poster: 240, gap: 40, columnTop: 112),
  };
}

/// How wide an episode's 16:9 still is in [TitleAside]'s art slot, matching
/// the web's `titleStill` (`w-56 md:w-72 lg:w-96 xl:w-[28rem]`).
double episodeAsideWidth(BuildContext context) {
  final width = MediaQuery.sizeOf(context).width;
  if (width >= 1280) return 448;
  if (width >= 1024) return 384;
  if (width >= 768) return 288;
  return 224;
}

/// Goes to [route] as the page above in the person's way here: back to it when
/// it's the page before this one, else opened over this one.
void goUp(BuildContext context, String route) {
  final matches = GoRouter.of(context)
      .routerDelegate
      .currentConfiguration
      .matches;
  if (matches.length >= 2) {
    final before = matches[matches.length - 2];
    final location = before is ImperativeRouteMatch
        ? before.matches.uri.toString()
        : before.matchedLocation;
    if (location == route) {
      context.pop();
      return;
    }
  }
  unawaited(context.push(route));
}

/// The page's own buttons over the backdrop: Back, Home, and the page above
/// this one when there is one, each on a veil of the page's color.
class ItemTopBar extends StatelessWidget {
  const ItemTopBar({super.key, this.parent, this.onParent});

  final String? parent;
  final VoidCallback? onParent;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final veil = colors.background.withValues(alpha: .6);
    final parent = this.parent;
    final onParent = this.onParent;
    return SafeArea(
      bottom: false,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Row(
          spacing: 6,
          children: [
            RoundIconButton(
              icon: Lucide.arrowLeft,
              label: l.commonBack,
              iconSize: 22,
              background: veil,
              onPressed: () =>
                  context.canPop() ? context.pop() : context.go(Routes.home),
            ),
            RoundIconButton(
              icon: Lucide.house,
              label: l.shellHomeLink,
              background: veil,
              onPressed: () => context.go(Routes.home),
            ),
            if (parent != null && onParent != null)
              Flexible(
                child: PressIndication(
                  onPressed: onParent,
                  label: parent,
                  shape: KitRadius.pill,
                  builder: (context, state) => PressFill(
                    height: 44,
                    padding: EdgeInsets.symmetric(
                      horizontal: PageGutter.of(context),
                    ),
                    decoration: BoxDecoration(
                      color: Color.lerp(
                        veil,
                        colors.foreground,
                        state == PressState.idle ? 0 : .08,
                      ),
                      borderRadius: KitRadius.pill,
                    ),
                    child: ExcludeSemantics(
                      child: Center(
                        widthFactor: 1,
                        child: Text(
                          parent,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: KitText.sm.style(
                            color: colors.foreground,
                            weight: FontWeight.w500,
                          ),
                        ),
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

/// A page that shows nothing else until its data comes: its buttons over
/// the spinner, or over what went wrong.
class PageState extends StatelessWidget {
  const PageState({super.key, this.error, this.errorTitle, this.onRetry});

  final Object? error;
  final String? errorTitle;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final error = this.error;
    return ColoredBox(
      color: MatineeTheme.of(context).background,
      child: Stack(
        children: [
          Positioned.fill(
            child: FadeSwitcher(
              value: error == null,
              child: Center(
                child: error == null
                    ? LoadingState(label: l.loadingInProgress)
                    : SingleChildScrollView(
                        padding: const EdgeInsets.symmetric(vertical: 72),
                        child: FailureState(
                          title: errorTitle ?? '',
                          error: error,
                          onRetry: onRetry,
                          onHome: () => context.go(Routes.home),
                        ),
                      ),
              ),
            ),
          ),
          if (!PageGutter.isDesktop(context)) const ItemTopBar(),
        ],
      ),
    );
  }
}

/// The page scrolling under its buttons, the sections [gap] apart. Once
/// it scrolls, a [TopVeil] comes in behind the buttons and the status
/// bar, so the text going under them doesn't show through.
///
/// Coming in over a spinner, it builds a section a frame, the first in
/// view first, holding the spinner's [FadeSwitcher] until every section
/// in view is built: building the page in one frame takes more than a
/// frame at 120 Hz has, and the page fading in over another stutters. A
/// [SectionGroup]'s sections count one a frame too.
class TitleScaffold extends StatefulWidget {
  const TitleScaffold({
    super.key,
    required this.sections,
    this.gap = 24,
    this.parent,
    this.onParent,
  });

  final List<Widget> sections;
  final double gap;
  final String? parent;
  final VoidCallback? onParent;

  @override
  State<TitleScaffold> createState() => _TitleScaffoldState();
}

class _TitleScaffoldState extends State<TitleScaffold> {
  /// How far the veil has come in, 0 at the top of the page to 1 once the
  /// page has scrolled [TopVeil.travel].
  final _veil = ValueNotifier<double>(0);

  /// How many sections are built while they're built one a frame, a
  /// [SectionGroup]'s counted one by one, or null once all are.
  int? _staged;

  /// The last section the list built, to tell when the next would be out
  /// of its reach.
  int _lastBuilt = -1;

  /// Lets the page fade in once its sections are built.
  VoidCallback? _release;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_staged != null || _release != null) return;
    _release = FadeSwitcher.hold(context);
    if (_release != null) {
      _staged = 1;
      _afterFrame();
    }
  }

  @override
  void dispose() {
    _release?.call();
    _veil.dispose();
    super.dispose();
  }

  /// Where each of the list's sections starts in the count of sections,
  /// a group's own counted one by one, and at the end the count of all.
  List<int> _starts() {
    final starts = [0];
    for (final section in widget.sections) {
      final count = section is SectionGroup ? section.sections.length : 1;
      starts.add(starts.last + math.max(1, count));
    }
    return starts;
  }

  void _afterFrame() => WidgetsBinding.instance.addPostFrameCallback((_) {
    final staged = _staged;
    if (!mounted || staged == null) return;
    final starts = _starts();
    // The list's section that holds the one added last frame.
    final last = starts.lastIndexWhere((start) => start <= staged - 1);
    // That section was out of the list's reach, and so are all after it;
    // or they're all in.
    final done = _lastBuilt < last || staged >= starts.last;
    setState(() => _staged = done ? null : staged + 1);
    if (done) {
      _release?.call();
      _release = null;
    } else {
      _afterFrame();
    }
  });

  bool _scrolled(ScrollNotification notification) {
    if (notification.depth == 0) {
      _veil.value = (notification.metrics.pixels / TopVeil.travel).clamp(0, 1);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final starts = _starts();
    final staged = _staged;
    final desktop = PageGutter.isDesktop(context);
    final list = MediaQuery.removePadding(
      context: context,
      removeTop: true,
      child: ListView.separated(
        padding: EdgeInsets.only(
          bottom: 32 + MediaQuery.paddingOf(context).bottom,
        ),
        itemCount: staged == null || staged >= starts.last
            ? widget.sections.length
            : starts.indexWhere((start) => start >= staged, 1),
        separatorBuilder: (context, index) => SizedBox(height: widget.gap),
        itemBuilder: (context, index) {
          if (index > _lastBuilt) _lastBuilt = index;
          final section = widget.sections[index];
          if (section is! SectionGroup) return section;
          // Always in its scope, so the group keeps its state
          // when the last of it is built.
          return _GroupStage(
            shown: staged == null ? null : staged - starts[index],
            child: section,
          );
        },
      ),
    );
    // A desktop's bar already has Back and Home; the page is only the art
    // and what it holds, without a second bar or veil over it.
    if (desktop) {
      return ColoredBox(
        color: MatineeTheme.of(context).background,
        child: list,
      );
    }
    return ColoredBox(
      color: MatineeTheme.of(context).background,
      child: Stack(
        children: [
          Positioned.fill(
            child: NotificationListener<ScrollNotification>(
              onNotification: _scrolled,
              child: list,
            ),
          ),
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: IgnorePointer(
              child: ValueListenableBuilder(
                valueListenable: _veil,
                builder: (context, shown, child) => shown == 0
                    ? const SizedBox.shrink()
                    : Opacity(opacity: shown, child: child),
                child: const TopVeil(),
              ),
            ),
          ),
          ItemTopBar(parent: widget.parent, onParent: widget.onParent),
        ],
      ),
    );
  }
}

/// Sections a page lays out together, as the column beside a title's
/// poster, that [TitleScaffold] still builds one a frame: [builder] gets
/// those built so far, in order, and lays them out.
class SectionGroup extends StatelessWidget {
  const SectionGroup({
    super.key,
    required this.sections,
    required this.builder,
  });

  final List<Widget> sections;
  final Widget Function(BuildContext context, List<Widget> sections) builder;

  @override
  Widget build(BuildContext context) {
    final shown = context
        .dependOnInheritedWidgetOfExactType<_GroupStage>()
        ?.shown;
    return builder(
      context,
      shown == null || shown >= sections.length
          ? sections
          : sections.sublist(0, math.max(0, shown)),
    );
  }
}

/// How many of a [SectionGroup]'s sections are built, or null for all.
class _GroupStage extends InheritedWidget {
  const _GroupStage({required this.shown, required super.child});

  final int? shown;

  @override
  bool updateShouldNotify(_GroupStage oldWidget) => shown != oldWidget.shown;
}

/// The page's colour behind the status bar and the [ItemTopBar], solid as
/// far as the buttons' lower edge, then easing out over [fade], so the
/// text scrolling under them never shows through and the veil ends with
/// no edge to see. Its many stops follow an ease, which keeps the fade
/// from banding.
class TopVeil extends StatelessWidget {
  const TopVeil({super.key});

  /// How far the page scrolls while the veil comes in.
  static const travel = 48.0;

  /// How tall the fade is under the buttons.
  static const fade = 32.0;

  /// The bar's height under the status bar: the buttons and their margin.
  static const bar = 56.0;

  @override
  Widget build(BuildContext context) {
    final background = MatineeTheme.of(context).background;
    final solid = MediaQuery.paddingOf(context).top + bar;
    final height = solid + fade;
    const steps = 12;
    final stops = <double>[0];
    final colors = <Color>[background];
    for (var step = 0; step <= steps; step++) {
      final t = step / steps;
      stops.add((solid + fade * t) / height);
      // A smoothstep from the solid part to nothing, flat at both ends,
      // so neither the top nor the foot of the fade shows a line.
      final alpha = 1 - t * t * (3 - 2 * t);
      colors.add(background.withValues(alpha: alpha));
    }
    return SizedBox(
      height: height,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            stops: stops,
            colors: colors,
          ),
        ),
      ),
    );
  }
}

/// The art across the top of a page, faded into the page: from the start,
/// where the text sits, and up from the bottom, as the web's two shades.
/// [child] is the heading laid over it, from [top] down.
class Backdrop extends StatelessWidget {
  const Backdrop({
    super.key,
    required this.sources,
    required this.toneKey,
    required this.top,
    required this.child,
    this.height,
  });

  final List<PictureSource> sources;
  final String toneKey;
  final double top;
  final Widget child;

  /// How tall the art is; [backdropHeight] when null.
  final double? height;

  @override
  Widget build(BuildContext context) {
    final background = MatineeTheme.of(context).background;
    final height = this.height ?? backdropHeight(context);
    return Stack(
      children: [
        SizedBox(
          height: height,
          width: double.infinity,
          child: Tone(
            toneKey: toneKey,
            child: Stack(
              fit: StackFit.expand,
              children: [
                Picture(sources, alignment: Alignment.topCenter),
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: AlignmentDirectional.centerStart,
                      end: AlignmentDirectional.centerEnd,
                      colors: [
                        background.withValues(alpha: .95),
                        background.withValues(alpha: .5),
                        background.withValues(alpha: 0),
                      ],
                    ),
                  ),
                ),
                DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      stops: const [0, .6, 1],
                      colors: [
                        background.withValues(alpha: 0),
                        background.withValues(alpha: .7),
                        background,
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        Padding(
          padding: EdgeInsets.only(top: top),
          child: child,
        ),
      ],
    );
  }
}

/// A poster at a heading's side: 180 wide on a tablet, 112 on a phone.
class HeadingPoster extends StatelessWidget {
  const HeadingPoster({
    super.key,
    required this.name,
    required this.toneKey,
    required this.art,
  });

  final String name;

  /// What picks its tone while it has no picture: the title's id.
  final String toneKey;
  final Artwork? art;

  @override
  Widget build(BuildContext context) {
    final art = this.art;
    return SizedBox(
      width: isWide(context) ? 180 : 112,
      child: ArtFrame(
        toneKey: toneKey,
        aspectRatio: CardMetrics.poster,
        children: [
          if (art != null)
            Picture([ArtSource(art)])
          else
            _PosterTitleFallback(name),
        ],
      ),
    );
  }
}

/// Centered title on a poster's tone when no image is available.
class _PosterTitleFallback extends StatelessWidget {
  const _PosterTitleFallback(this.name);

  final String name;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: Center(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Text(
          name,
          textAlign: TextAlign.center,
          maxLines: 4,
          overflow: TextOverflow.ellipsis,
          style: KitText.sm.style(
            color: MatineeTheme.of(context).foreground.withValues(alpha: .7),
            weight: FontWeight.w500,
          ),
        ),
      ),
    ),
  );
}

TextStyle headlineStyle(KitColors colors) => KitText.xxxl
    .style(color: colors.foreground, weight: FontWeight.w700)
    .copyWith(letterSpacing: KitText.xxxl.size * -.025);

/// The web's desktop hero heading: `text-4xl` (36) up to `lg` and `text-5xl`
/// (48) from 1024 up, semibold, tight tracking. With [episode], caps at 36
/// matching the web's episode page (`sm:text-4xl`). Non-desktop keeps
/// [headlineStyle].
TextStyle desktopHeadlineStyle(
  BuildContext context,
  KitColors colors, {
  bool episode = false,
}) {
  if (!PageGutter.isDesktop(context)) return headlineStyle(colors);
  final token = !episode && MediaQuery.sizeOf(context).width >= 1024
      ? KitText.px48
      : KitText.px36;
  return token
      .style(color: colors.foreground, weight: FontWeight.w600)
      .copyWith(letterSpacing: token.size * -.025, height: 1.1);
}

/// Names in a run, each a link: "A, B and C".
///
/// With [limit], only so many are named and "2 more" ends the run; without
/// [and], the run is commas only, as the web lists units: "A, B, C".
class LinkedNames extends StatelessWidget {
  const LinkedNames({
    super.key,
    required this.names,
    required this.onPressed,
    this.color,
    this.weight = FontWeight.w400,
    this.limit,
    this.and = true,
  });

  final List<String> names;
  final void Function(String name) onPressed;
  final Color? color;
  final FontWeight weight;
  final int? limit;
  final bool and;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final style = KitText.sm.style(
      color: color ?? colors.foreground,
      weight: weight,
    );
    final quiet = KitText.sm.style(color: colors.mutedForeground);
    final limit = this.limit;
    final shown = limit == null || names.length <= limit
        ? names
        : names.sublist(0, limit);
    final rest = names.length - shown.length;
    final count = shown.length + (rest > 0 ? 1 : 0);
    String separator(int index) =>
        and && index == count - 2 ? ' ${l.commonAnd} ' : ', ';
    return Wrap(
      children: [
        for (final (index, name) in shown.indexed) ...[
          PressIndication(
            onPressed: () => onPressed(name),
            label: name,
            shape: const BorderRadius.all(Radius.circular(4)),
            builder: (context, state) => ExcludeSemantics(
              child: Text(
                name,
                style: state == PressState.idle
                    ? style
                    : style.copyWith(decoration: TextDecoration.underline),
              ),
            ),
          ),
          if (index < count - 1)
            ExcludeSemantics(child: Text(separator(index), style: quiet)),
        ],
        if (rest > 0) Text(l.webPeopleMore(rest), style: style),
      ],
    );
  }
}

/// "Directors  A and B", as the web lists the crew and studios.
class CreditLine extends StatelessWidget {
  const CreditLine({
    super.key,
    required this.label,
    required this.names,
    required this.onPressed,
  });

  final String label;
  final List<String> names;
  final void Function(String name) onPressed;

  @override
  Widget build(BuildContext context) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 8,
    children: [
      Text(
        label,
        style: KitText.sm.style(
          color: MatineeTheme.of(context).mutedForeground,
        ),
      ),
      Expanded(
        child: LinkedNames(names: names, onPressed: onPressed),
      ),
    ],
  );
}

/// An overview cut to [lines], with More to read the rest and Less to
/// fold it again, the [tagline] over it.
class Overview extends StatefulWidget {
  const Overview({
    super.key,
    required this.text,
    this.tagline,
    this.lines = 3,
    this.padding,
  });

  final String text;
  final String? tagline;
  final int lines;
  final EdgeInsetsGeometry? padding;

  @override
  State<Overview> createState() => _OverviewState();
}

class _OverviewState extends State<Overview> {
  var _open = false;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final style = KitText.base.style(
      color: colors.foreground.withValues(alpha: .85),
    );
    final tagline = widget.tagline;
    final body = TextSpan(
      style: style,
      children: [
        if (tagline != null)
          TextSpan(
            text: '$tagline\n',
            style: style.copyWith(
              color: colors.foreground,
              fontWeight: FontWeight.w500,
              fontVariations: const [FontVariation('wght', 500)],
            ),
          ),
        TextSpan(text: widget.text),
      ],
    );
    return Padding(
      padding:
          widget.padding ??
          EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Align(
        alignment: AlignmentDirectional.topStart,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final painter = TextPainter(
                text: body,
                maxLines: widget.lines,
                textDirection: Directionality.of(context),
                textScaler: MediaQuery.textScalerOf(context),
              )..layout(maxWidth: constraints.maxWidth);
              final overflows = painter.didExceedMaxLines;
              painter.dispose();
              final text = Text.rich(
                body,
                maxLines: _open ? null : widget.lines,
                overflow: _open ? null : TextOverflow.ellipsis,
              );
              if (!overflows) return text;
              return PressIndication(
                onPressed: () => setState(() => _open = !_open),
                label: _open ? l.titleLess : l.titleMore,
                builder: (context, state) => Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Opens and closes to its new height, as Findroid's
                    // overview does with animateContentSize.
                    AnimatedSize(
                      duration: KitMotion.of(context, KitMotion.move),
                      curve: KitMotion.easing,
                      alignment: AlignmentDirectional.topStart,
                      child: text,
                    ),
                    ExcludeSemantics(
                      child: Text(
                        _open ? l.titleLess : l.titleMore,
                        style: KitText.base.style(
                          color: colors.mutedForeground,
                        ),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

/// The cast as round photos, each opening the person's page.
class CastRail extends StatelessWidget {
  const CastRail({super.key, required this.credits});

  final List<Credit> credits;

  static bool any(List<Credit> credits) =>
      credits.any((credit) => credit.kind == CreditKind.actor);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final cast = [
      for (final credit in credits)
        if (credit.kind == CreditKind.actor) credit,
    ];
    final width = railItemWidth(
      RailArt.person,
      MediaQuery.sizeOf(context),
      desktop: PageGutter.isDesktop(context),
    );
    return Rail(
      title: l.titleCast,
      itemWidth: width,
      itemHeight: PersonCard.height(width, MediaQuery.textScalerOf(context)),
      itemCount: cast.length,
      itemBuilder: (context, index) {
        final credit = cast[index];
        final photo = credit.photo;
        return PersonCard(
          name: credit.name,
          role: credit.role,
          photo: photo == null
              ? null
              : Picture([ArtSource(photo, largest: ArtworkSize.small)]),
          onPressed: () =>
              context.push(Routes.person(credit.name, tmdbId: credit.tmdbId)),
        );
      },
    );
  }
}

/// Play, then Trailer and the round watched, favorite, and more buttons,
/// as under a page's heading. Resume says the time left beside it, and
/// Trailer goes once the person has begun it, by resuming or [started],
/// since it's no use then and Resume wants the room. Without
/// [onFavorite], for what can't be a favorite, the heart stays out;
/// without [onMore], for a menu that would be empty, the dots do.
class ActionRow extends ConsumerWidget {
  const ActionRow({
    super.key,
    required this.play,
    required this.watched,
    required this.onWatched,
    this.favorite = false,
    this.onFavorite,
    this.onMore,
    this.trailers = const [],
    this.started = false,
  });

  final MediaItem? play;
  final bool watched;
  final VoidCallback onWatched;
  final bool favorite;
  final VoidCallback? onFavorite;
  final VoidCallback? onMore;
  final List<Trailer> trailers;

  /// Whether some of it is watched, as a show with an episode seen.
  final bool started;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final play = this.play;
    final resume = isResuming(play);
    final label = resume ? l.titleResume : l.titlePlay;
    final left = resume && play != null ? timeLeft(play, l) : null;
    final trailer = resume || started
        ? null
        : pickTrailer(trailers, l.localeName);
    final onFavorite = this.onFavorite;
    final onMore = this.onMore;
    final button = MatineeButton(
      size: ButtonSize.lg,
      label: [label, ?left].join(', '),
      leading: Lucide.play,
      onPressed: play == null ? null : () => context.push(Routes.play(play.id)),
      // The label stays whole and what's left over goes to the time; only where
      // the label alone doesn't fit, as on a 360 wide phone with every round
      // button, it shortens too.
      child: LayoutBuilder(
        builder: (context, constraints) {
          final painter = TextPainter(
            text: TextSpan(
              text: label,
              style: DefaultTextStyle.of(context).style,
            ),
            maxLines: 1,
            textDirection: Directionality.of(context),
            textScaler: MediaQuery.textScalerOf(context),
          )..layout();
          final fits = painter.width <= constraints.maxWidth;
          painter.dispose();
          final text = Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          );
          // The button's label says both for a screen reader.
          return ExcludeSemantics(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              spacing: 6,
              children: [
                if (fits) text else Flexible(child: text),
                if (left != null && fits)
                  Flexible(
                    child: Text(
                      left,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: colors.accentForeground.withValues(alpha: .6),
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
    final desktop = KitDesktop.of(context);
    Widget tip(String message, Widget child) =>
        desktop ? KitTooltip(message: message, child: child) : child;
    final watchedLabel = watched ? l.mediaMarkUnwatched : l.mediaMarkWatched;
    final favoriteLabel = favorite ? l.mediaRemoveFavorite : l.mediaAddFavorite;
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Row(
        spacing: 10,
        children: [
          if (PageGutter.isDesktop(context))
            Flexible(
              child: ConstrainedBox(
                constraints: const BoxConstraints(minWidth: 160),
                child: button,
              ),
            )
          else if (isWide(context))
            SizedBox(width: 260, child: button)
          else
            Expanded(child: button),
          if (trailer != null)
            tip(
              l.titleTrailer,
              RoundIconButton(
                icon: Lucide.clapperboard,
                label: l.titleTrailer,
                onPressed: () {
                  final url = Uri.tryParse(trailer.url);
                  if (url != null) unawaited(ref.read(linkOpenerProvider)(url));
                },
              ),
            ),
          tip(
            watchedLabel,
            RoundIconButton(
              icon: Lucide.check,
              label: watchedLabel,
              toggled: watched,
              color: watched ? colors.accent : null,
              onPressed: onWatched,
            ),
          ),
          if (onFavorite != null)
            tip(
              favoriteLabel,
              RoundIconButton(
                icon: favorite ? Lucide.heartFilled : Lucide.heart,
                label: favoriteLabel,
                toggled: favorite,
                color: favorite ? colors.danger : null,
                onPressed: onFavorite,
              ),
            ),
          if (onMore != null)
            tip(
              l.titleMoreActions,
              RoundIconButton(
                icon: Lucide.ellipsis,
                label: l.titleMoreActions,
                onPressed: onMore,
              ),
            ),
        ],
      ),
    );
  }
}

/// The facts under a heading in their line, with the rating and badges on
/// a line of their own, so a narrow screen doesn't strand the last badge.
class HeadingFacts extends StatelessWidget {
  const HeadingFacts({
    super.key,
    required this.facts,
    this.contentRating,
    this.rating,
    this.flags = const [],
  });

  final List<String> facts;
  final String? contentRating;
  final double? rating;
  final List<String> flags;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final contentRating = this.contentRating;
    final rating = this.rating;
    final badges = contentRating != null || rating != null || flags.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        if (facts.isNotEmpty)
          Text(
            facts.join(' · '),
            style: KitText.sm.style(
              color: colors.foreground.withValues(alpha: .8),
            ),
          ),
        if (badges)
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (contentRating != null) Badge(contentRating, outlined: true),
              if (rating != null)
                ScoreMark(
                  rating,
                  style: KitText.sm.style(color: colors.foreground),
                ),
              for (final flag in flags) Badge(flag),
            ],
          ),
      ],
    );
  }
}

/// A score out of ten by its star, as the web's `Score`: the star in the
/// warning color, [starSize] across, and the number in [style]. A screen
/// reader hears "Rated" and the number.
class ScoreMark extends StatelessWidget {
  const ScoreMark(
    this.score, {
    super.key,
    required this.style,
    this.starSize = 14,
  });

  final double score;
  final TextStyle style;
  final double starSize;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 4,
      children: [
        KitIcon(
          Lucide.star,
          size: starSize,
          color: MatineeTheme.of(context).warning,
          label: l.mediaHeroRated,
        ),
        Text(formatRating(score, l), style: style),
      ],
    );
  }
}

/// A title's name, its original name when that differs, and its facts, as
/// the web's title header. Shared by library title pages and catalog pages.
/// A phone gives the name three lines at most.
class TitleHeading extends StatelessWidget {
  const TitleHeading({super.key, required this.title, this.flags = const []})
    : name = null,
      originalName = null,
      facts = null,
      contentRating = null,
      rating = null;

  const TitleHeading.custom({
    super.key,
    required String this.name,
    this.originalName,
    required List<String> this.facts,
    this.contentRating,
    this.rating,
    this.flags = const [],
  }) : title = null;

  final Title? title;
  final String? name;
  final String? originalName;
  final List<String>? facts;
  final String? contentRating;
  final double? rating;
  final List<String> flags;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final displayName = name ?? title!.name;
    final original = title != null ? title!.originalName : originalName;
    final shownFacts = facts ?? titleFacts(title!, l);
    final shownContentRating = title != null
        ? title!.contentRating
        : contentRating;
    final shownRating = title != null ? title!.rating : rating;
    final wide = isWide(context);
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(
            header: true,
            child: Text(
              displayName,
              maxLines: wide ? null : 3,
              overflow: wide ? null : TextOverflow.ellipsis,
              style: desktopHeadlineStyle(context, colors),
            ),
          ),
          if (original != null && original != displayName)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                original,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: (wide ? KitText.sm : KitText.base).style(
                  color: colors.mutedForeground,
                ),
              ),
            ),
          const SizedBox(height: 8),
          HeadingFacts(
            facts: shownFacts,
            contentRating: shownContentRating,
            rating: shownRating,
            flags: flags,
          ),
        ],
      ),
    );
  }
}

/// A title's, season's, or episode's page from a tablet's width up, as the
/// web's `DetailHero`: the backdrop, a large poster (or custom [art] such as
/// an episode's 16:9 still) on it, and beside it [sections], from the heading
/// down, starting lower so the name sits at the backdrop's foot. The scaffold
/// builds them one a frame as it would the page's own.
class TitleAside extends StatelessWidget {
  const TitleAside({
    super.key,
    required this.toneKey,
    required this.sources,
    required this.sections,
    this.poster,
    this.posterName,
    this.posterOverlay,
    this.art,
    this.artWidth,
  });

  const TitleAside.custom({
    super.key,
    required this.toneKey,
    required this.poster,
    required this.sources,
    required this.sections,
    this.posterName,
    this.posterOverlay,
    this.art,
    this.artWidth,
  });

  final String toneKey;
  final List<PictureSource> sources;
  final List<Widget> sections;
  final Widget? posterOverlay;

  /// The 2:3 poster beside [sections] when [art] isn't supplied.
  final Artwork? poster;

  /// Fallback title text shown on the tone when [poster] is null.
  final String? posterName;

  /// Custom side artwork (such as an episode's 16:9 still) in place of [poster].
  final Widget? art;

  /// Width of [art]; defaults to [titleAside]'s `poster` width.
  final double? artWidth;

  @override
  Widget build(BuildContext context) => SectionGroup(
    sections: sections,
    builder: (context, shown) {
      final aside = titleAside(context);
      final gutter = PageGutter.of(context);
      final poster = this.poster;
      final posterName = this.posterName;
      final overlay = posterOverlay;
      final sideArt =
          art ??
          ArtFrame(
            toneKey: toneKey,
            aspectRatio: CardMetrics.poster,
            children: [
              if (poster != null)
                Picture([ArtSource(poster)])
              else if (posterName != null)
                _PosterTitleFallback(posterName),
              ?overlay,
            ],
          );
      return Backdrop(
        sources: sources,
        toneKey: toneKey,
        top: titleTop(context),
        child: Padding(
          // Each section keeps the gutter on both sides, so the row only
          // adds the one before the side art.
          padding: EdgeInsetsDirectional.only(
            start: aside == null ? 0 : gutter,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (aside != null) ...[
                SizedBox(width: artWidth ?? aside.poster, child: sideArt),
                SizedBox(width: math.max(0.0, aside.gap - gutter)),
              ],
              Expanded(
                child: Padding(
                  padding: EdgeInsets.only(top: aside?.columnTop ?? 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    spacing: 20,
                    children: shown,
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}

/// The overview cut at six lines and the [TitleDetails] under it, or
/// beside it once the column has the room, as the web's from its `xl`
/// width.
class OverviewDetails extends StatelessWidget {
  const OverviewDetails({
    super.key,
    required Title this.title,
    this.extra = const [],
  }) : overview = null,
       tagline = null,
       details = null;

  const OverviewDetails.custom({
    super.key,
    required this.overview,
    this.tagline,
    required this.details,
  }) : title = null,
       extra = const [];

  const OverviewDetails.parts({
    super.key,
    this.overview,
    this.tagline,
    this.details,
  }) : title = null,
       extra = const [];

  final Title? title;
  final List<(String, String)> extra;
  final String? overview;
  final String? tagline;
  final Widget? details;

  /// How wide the column is before the details go beside the overview:
  /// matches the web's `xl` width with the 288 poster and desktop rail beside.
  static const besideWidth = 720.0;

  /// How wide the details are beside the overview (`xl:w-80` / `2xl:w-96`).
  static const detailsWidth = 320.0;
  static const wideDetailsWidth = 384.0;

  /// Whether there's either to show.
  static bool any(Title title, {List<(String, String)> extra = const []}) =>
      title.overview != null || TitleDetails.any(title, extra: extra);

  @override
  Widget build(BuildContext context) {
    final title = this.title;
    final overviewText = title != null ? title.overview : overview;
    final taglineText = title != null ? title.tagline : tagline;
    final text = overviewText == null
        ? null
        : Overview(
            text: overviewText,
            tagline: taglineText,
            lines: 6,
            padding: EdgeInsets.zero,
          );
    final detailsWidget = title != null
        ? (TitleDetails.any(title, extra: extra)
              ? TitleDetails(
                  title: title,
                  extra: extra,
                  padding: EdgeInsets.zero,
                )
              : null)
        : details;
    if (text == null && detailsWidget == null) return const SizedBox.shrink();
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: LayoutBuilder(
        builder: (context, constraints) {
          if (text != null &&
              detailsWidget != null &&
              constraints.maxWidth >= besideWidth) {
            final sideWidth = constraints.maxWidth >= 1040
                ? wideDetailsWidth
                : detailsWidth;
            return Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 40,
              children: [
                Expanded(child: text),
                SizedBox(width: sideWidth, child: detailsWidget),
              ],
            );
          }
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 20,
            children: [?text, ?detailsWidget],
          );
        },
      ),
    );
  }
}

/// Live tracking rows for a local title's [TitleDetails] table.
List<(String, String)> trackingDetailRows(
  TitleTracking? tracking,
  AppLocalizations l,
) {
  if (tracking == null) return const [];
  final rows = <(String, String)>[];
  if (formatDay(tracking.nextAiring, l) case final next?) {
    rows.add((l.webTitleDetailsNextEpisode, next));
  }
  if (tracking.downloading) {
    rows.add((
      l.webTitleDetailsDownloading,
      tracking.progress != null
          ? formatPercent(tracking.progress!, l)
          : l.webTitleUpcomingDownloading,
    ));
  }
  return rows;
}

/// What the provider knows beyond the overview, a label and its value a
/// row, as the web's `TitleDetails`: the genres, each opening its page,
/// the crew, each opening theirs, the studios, and the day it came out.
/// Rows without a value are left out, and the table when all are.
class TitleDetails extends StatelessWidget {
  TitleDetails({
    super.key,
    required Title title,
    this.padding,
    this.crew = crewKinds,
    this.aired,
    this.airedOnly = false,
    this.extra = const [],
    this.linkFacets = true,
  }) : genres = title.genres,
       studios = title.studios,
       credits = title.credits,
       releaseDate = title.releaseDate;

  TitleDetails.catalog({
    super.key,
    required CatalogTitleDetail detail,
    this.padding,
    this.crew = crewKinds,
    this.extra = const [],
  }) : genres = detail.genres,
       studios = detail.studios,
       credits = detail.credits,
       releaseDate = detail.releaseDate,
       aired = null,
       airedOnly = false,
       linkFacets = false;

  final List<String> genres;
  final List<String> studios;
  final List<Credit> credits;
  final String? releaseDate;
  final EdgeInsetsGeometry? padding;

  /// The crew kinds to name: a season's or an episode's page names only
  /// the show's creators, as its own directors and writers aren't the
  /// show's.
  final List<String> crew;

  /// The day or days it aired, for a season, in place of a release day.
  final String? aired;

  /// Whether [aired] is the only date to show, so a season without one
  /// shows none rather than its show's release.
  final bool airedOnly;

  /// Extra label/value rows appended after dates, such as live tracking info.
  final List<(String, String)> extra;

  /// Whether genres and studios link to library browse pages.
  final bool linkFacets;

  /// The crew it names, in the web's order.
  static const crewKinds = [
    CreditKind.creator,
    CreditKind.director,
    CreditKind.writer,
  ];

  /// How many of a kind of crew it names before "2 more".
  static const crewNamed = 3;

  /// Whether it has a row to show.
  static bool any(
    Title title, {
    List<String> crew = crewKinds,
    String? aired,
    bool airedOnly = false,
    List<(String, String)> extra = const [],
  }) =>
      title.genres.isNotEmpty ||
      title.studios.isNotEmpty ||
      aired != null ||
      (!airedOnly && title.releaseDate != null) ||
      extra.isNotEmpty ||
      title.credits.any((credit) => crew.contains(credit.kind));

  /// Whether a catalog title has any row to show.
  static bool anyCatalog(
    CatalogTitleDetail detail, {
    List<String> crew = crewKinds,
    List<(String, String)> extra = const [],
  }) =>
      detail.genres.isNotEmpty ||
      detail.studios.isNotEmpty ||
      detail.releaseDate != null ||
      extra.isNotEmpty ||
      detail.credits.any((credit) => crew.contains(credit.kind));

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final value = colors.foreground.withValues(alpha: .9);
    final valueStyle = KitText.sm.style(color: value, weight: FontWeight.w500);
    final released = airedOnly ? aired : aired ?? formatDay(releaseDate, l);
    final rows = <(String, Widget)>[
      if (genres.isNotEmpty)
        (
          l.webTitleDetailsGenres(genres.length),
          linkFacets
              ? LinkedNames(
                  names: genres,
                  color: value,
                  weight: FontWeight.w500,
                  and: false,
                  onPressed: (genre) =>
                      context.push(Routes.browse(genre: genre)),
                )
              : Text(genres.join(', '), style: valueStyle),
        ),
      for (final kind in crew)
        if (_people(kind) case final people when people.isNotEmpty)
          (
            switch (kind) {
              CreditKind.creator => l.peopleCreditCreator(people.length),
              CreditKind.director => l.peopleCreditDirector(people.length),
              _ => l.peopleCreditWriter(people.length),
            },
            LinkedNames(
              names: [for (final person in people) person.name],
              color: value,
              weight: FontWeight.w500,
              limit: crewNamed,
              onPressed: (name) => context.push(
                Routes.person(
                  name,
                  tmdbId: people.firstWhere((p) => p.name == name).tmdbId,
                ),
              ),
            ),
          ),
      if (studios.isNotEmpty)
        (
          l.peopleStudio(studios.length),
          linkFacets
              ? LinkedNames(
                  names: studios,
                  color: value,
                  weight: FontWeight.w500,
                  onPressed: (name) =>
                      context.push(Routes.browse(studio: name)),
                )
              : Text(studios.join(', '), style: valueStyle),
        ),
      if (released != null)
        (
          aired != null
              ? l.webTitleDetailsAired
              : isDayAhead(releaseDate)
              ? l.webTitleDetailsReleases
              : l.webTitleDetailsReleased,
          Text(released, style: valueStyle),
        ),
      for (final (rowLabel, rowValue) in extra)
        (rowLabel, Text(rowValue, style: valueStyle)),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    final label = KitText.sm.style(color: colors.mutedForeground);
    return Padding(
      padding:
          padding ?? EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Table(
        columnWidths: const {0: IntrinsicColumnWidth(), 1: FlexColumnWidth()},
        children: [
          for (final (index, (name, content)) in rows.indexed)
            TableRow(
              children: [
                Padding(
                  padding: EdgeInsetsDirectional.only(
                    end: 24,
                    top: index == 0 ? 0 : 6,
                  ),
                  child: Text(name, style: label),
                ),
                Padding(
                  padding: EdgeInsets.only(top: index == 0 ? 0 : 6),
                  child: content,
                ),
              ],
            ),
        ],
      ),
    );
  }

  /// The people credited as [kind], each once.
  List<Credit> _people(String kind) {
    final seen = <String>{};
    return [
      for (final credit in credits)
        if (credit.kind == kind && seen.add(credit.name)) credit,
    ];
  }
}

/// What a file holds, a line each with its icon: the picture, the audio,
/// and the subtitles. The languages come from the server's track lists,
/// which include subtitle files beside the video; until they load, or if
/// they fail, the probe's counts. Nothing until the server probed it.
class MediaInfo extends ConsumerWidget {
  const MediaInfo({super.key, required this.item});

  final MediaItem item;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (item.probe == null) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final tracks = ref.watch(fileTracksProvider(item.id)).value;
    final lines = mediaInfoLines(item, tracks, l);
    if (lines.isEmpty) return const SizedBox.shrink();
    final colors = MatineeTheme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 6,
      children: [
        for (final (icon, label, text) in lines)
          MergeSemantics(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 10,
              children: [
                SizedBox(
                  height: 20,
                  child: KitIcon(
                    icon,
                    size: 16,
                    color: colors.mutedForeground,
                    label: label,
                  ),
                ),
                Expanded(
                  child: Text(
                    text,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: KitText.sm.style(
                      color: colors.foreground.withValues(alpha: .8),
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// [MediaInfo]'s lines, each an icon, what it names, and the words: the
/// picture, the audio, and the subtitles, with [tracks] once they load.
/// None until the server probed the file.
List<(String, String, String)> mediaInfoLines(
  MediaItem item,
  FileTracks? tracks,
  AppLocalizations l,
) {
  final probe = item.probe;
  if (probe == null) return const [];
  final audioCount = tracks?.audio.length ?? probe.audio.length;
  final subtitleCount = tracks?.subtitles.length ?? probe.subtitles.length;
  final audioNames = tracks == null
      ? null
      : trackLanguages([
          for (final track
              in tracks.audio
                  .where((t) => t.primary)
                  .followedBy(tracks.audio.where((t) => !t.primary)))
            (language: track.language, title: track.title, label: track.label),
        ]);
  final subtitleNames = tracks == null
      ? null
      : trackLanguages([
          for (final track in tracks.subtitles)
            (language: track.language, title: track.title, label: track.label),
        ]);
  final layout = mainAudio(item)?.layout;
  final audio = [
    ?(audioNames ?? (audioCount > 0 ? l.mediaAudioTracks(audioCount) : null)),
    ?layout,
  ].join(' · ');
  final subtitles =
      subtitleNames ??
      (subtitleCount > 0 ? l.mediaSubtitles(subtitleCount) : null);
  return [
    if (videoSummary(item) case final video?)
      (Lucide.film, l.mediaInfoVideo, video),
    if (audio.isNotEmpty) (Lucide.audioLines, l.mediaInfoAudio, audio),
    if (subtitles != null) (Lucide.captions, l.mediaInfoSubtitles, subtitles),
  ];
}

/// One file in a line: its picture, main audio, and size, as the server
/// words its probe; the server's name for it when it wasn't probed.
String fileLine(MediaItem item, AppLocalizations l) => [
  videoSummary(item) ?? itemNames(item, l).title,
  ?mainAudio(item)?.layout,
  formatBytes(item.sizeBytes, l),
].join(' · ');

/// Which of a movie's files plays, for a movie with more than one: the
/// one picked in a line, opening a sheet of them all.
class FilePicker extends StatelessWidget {
  const FilePicker({
    super.key,
    required this.files,
    required this.selected,
    required this.onSelected,
  });

  final List<MediaItem> files;
  final MediaItem selected;
  final ValueChanged<MediaItem> onSelected;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final line = fileLine(selected, l);
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Align(
        alignment: AlignmentDirectional.centerStart,
        child: MatineeButton(
          look: ButtonLook.outline,
          size: ButtonSize.sm,
          leading: Lucide.film,
          trailing: Lucide.chevronDown,
          label: '${l.titleFilePick}, $line',
          onPressed: () => _pick(context),
          child: Text(line),
        ),
      ),
    );
  }

  Future<void> _pick(BuildContext context) async {
    final l = AppLocalizations.of(context);
    final picked = await Sheet.show<MediaItem>(
      context,
      dismissLabel: l.commonCancel,
      builder: (sheet) => Sheet(
        title: l.titleFilePick,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final file in files)
              _FileChoice(
                file: file,
                selected: file.id == selected.id,
                onPressed: () => Navigator.of(sheet).pop(file),
              ),
          ],
        ),
      ),
    );
    if (picked != null) onSelected(picked);
  }
}

class _FileChoice extends StatelessWidget {
  const _FileChoice({
    required this.file,
    required this.selected,
    required this.onPressed,
  });

  final MediaItem file;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final left = timeLeft(file, l);
    return PressIndication(
      onPressed: onPressed,
      selected: selected,
      inMutuallyExclusiveGroup: true,
      shape: KitRadius.control,
      builder: (context, state) => PressFill(
        decoration: BoxDecoration(
          borderRadius: KitRadius.control,
          color: state == PressState.idle
              ? const Color(0x00000000)
              : colors.secondary,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 12),
          child: Row(
            spacing: 8,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(fileLine(file, l)),
                    if (left != null)
                      Text(
                        left,
                        style: KitText.xs.style(color: colors.mutedForeground),
                      ),
                  ],
                ),
              ),
              if (selected) const KitIcon(Lucide.check, size: 16),
            ],
          ),
        ),
      ),
    );
  }
}

/// A season by its poster, with how many episodes are left or a check. A
/// long press opens its menu; on a desktop the poster's corner has the
/// tick, the heart, and the menu. [partial] is what the server lacks of it,
/// for "3 of 10 episodes here".
class SeasonCard extends StatelessWidget {
  const SeasonCard({
    super.key,
    required this.title,
    required this.season,
    this.partial,
    this.nextAirDate,
  });

  final TitleSummary title;
  final Season season;
  final CatalogSeason? partial;
  final String? nextAirDate;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final name = seasonName(season.number, l);
    final left = season.itemCount - season.watchedCount;
    final art = season.poster ?? title.images.poster;
    final nextDay = parseDay(nextAirDate);
    final detail = switch (partial) {
      final partial? => partialLine(partial, l),
      null =>
        nextDay != null
            ? '${l.mediaEpisodeCount(season.itemCount)} · ${l.webTitleSeasonsNext(formatShortDay(nextDay, l))}'
            : l.mediaEpisodeCount(season.itemCount),
    };
    return PosterCard(
      name: name,
      toneKey: title.id,
      detail: detail,
      art: art == null ? null : Picture([ArtSource(art)]),
      artCovers: art?.placeholder != null,
      watchedLabel: left <= 0 ? l.mediaWatched : null,
      badge: left <= 0
          ? null
          : Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: colors.accent,
                borderRadius: KitRadius.pill,
              ),
              child: Text(
                '$left',
                style: KitText.xs.style(
                  color: colors.accentForeground,
                  weight: FontWeight.w600,
                ),
              ),
            ),
      onPressed: () => context.push(seasonRoute(title.id, season.number)),
      onLongPress: () => showActions(context, SeasonActions(title, season)),
      longPressLabel: l.titleMoreActions,
      actions: cardActions(
        context,
        SeasonActions(title, season),
        name: l.titleSeasonOf(title.name, name),
      ),
    );
  }
}

/// A show's seasons by their posters; on a season's page, [onSeason], the
/// others, as "More seasons". [current] is that season's number, null for
/// the files without one. After them, the seasons the server lacks, from
/// [gaps], each with its state and its ask.
class SeasonsRail extends StatelessWidget {
  const SeasonsRail({
    super.key,
    required this.title,
    this.onSeason = false,
    this.current,
    this.gaps,
  });

  final Title title;
  final bool onSeason;
  final int? current;
  final ShowGaps? gaps;

  /// Whether it has a card to show.
  static bool any(
    Title title, {
    bool onSeason = false,
    int? current,
    ShowGaps? gaps,
  }) =>
      shown(title, onSeason: onSeason, current: current).isNotEmpty ||
      (gaps?.missing.isNotEmpty ?? false);

  /// The seasons it shows.
  static List<Season> shown(
    Title title, {
    bool onSeason = false,
    int? current,
  }) => [
    for (final season in title.seasons)
      if (!onSeason || season.number != current) season,
  ];

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final seasons = shown(title, onSeason: onSeason, current: current);
    final gaps = this.gaps;
    final missing = gaps?.missing ?? const <CatalogSeason>[];
    final size = railCardSize(context, RailArt.poster);
    final summary = title.summary;
    return Rail(
      title: onSeason ? l.titleSeasonsMore : l.titleSeasons,
      itemWidth: size.width,
      itemHeight: size.height,
      itemCount: seasons.length + missing.length,
      itemBuilder: (context, index) {
        if (index < seasons.length) {
          final season = seasons[index];
          return SeasonCard(
            title: summary,
            season: season,
            partial: gaps?.partialOf(season.number),
            nextAirDate: gaps?.nextAirDateOf(season.number),
          );
        }
        final season = missing[index - seasons.length];
        return CatalogSeasonCard(
          show: gaps!.ref,
          showName: title.name,
          showPoster: title.images.poster,
          season: season,
          onRequest: () => showRequestSheet(
            context,
            title: gaps.ref,
            name: title.name,
            seasons: gaps.missing,
            first: gaps.first,
            libraryId: gaps.libraryId,
            showPoster: title.images.poster,
            only: season.number,
          ),
        );
      },
    );
  }
}

/// A season's episodes as a row of stills, starting at the one up next, or
/// at [start] when set.
class EpisodesRail extends StatelessWidget {
  const EpisodesRail({
    super.key,
    required this.title,
    required this.items,
    this.next,
    this.start,
    this.onSeeAll,
    this.seeAllLabel,
    this.trailing,
  });

  final String title;
  final List<MediaItem> items;

  /// A card after the episodes, as the ask for the rest of the season.
  final Widget? trailing;
  final MediaItem? next;

  /// The card to open at, the leading one.
  final int? start;
  final VoidCallback? onSeeAll;
  final String? seeAllLabel;

  @override
  Widget build(BuildContext context) {
    final size = railCardSize(context, RailArt.wide);
    final start = this.start ?? items.indexWhere((item) => item.id == next?.id);
    return Rail(
      title: title,
      itemWidth: size.width,
      itemHeight: size.height,
      itemCount: items.length + (trailing == null ? 0 : 1),
      initialIndex: math.max(0, start),
      onSeeAll: onSeeAll,
      seeAllLabel: seeAllLabel,
      itemBuilder: (context, index) => index < items.length
          ? EpisodeCard(item: items[index], showName: false)
          : trailing!,
    );
  }
}

/// A still that plays [item] on a tap, Play on it under a mouse or focus,
/// with the check or how far in the person is.
class Still extends StatelessWidget {
  const Still({
    super.key,
    required this.item,
    required this.onPressed,
    this.radius = CardMetrics.radius,
    this.playSize = 64,
  });

  final MediaItem item;
  final VoidCallback onPressed;
  final BorderRadius radius;
  final double playSize;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final names = itemNames(item, l);
    final ratio = progressRatio(item);
    final watched = isWatched(item);
    final play = l.mediaPlayNamed(names.title);
    return PressIndication(
      onPressed: onPressed,
      label: play,
      shape: radius,
      builder: (context, state) => ArtFrame(
        toneKey: names.showName,
        aspectRatio: CardMetrics.wide,
        children: [
          Picture(landscapeSources(item)),
          if (watched)
            PositionedDirectional(
              top: 8,
              end: 8,
              child: WatchedBadge(label: l.mediaWatched, size: 24),
            )
          else if (ratio != null && ratio > 0)
            Align(
              alignment: Alignment.bottomCenter,
              child: WatchProgressBar(progress: ratio),
            ),
          if (state == PressState.hovered || state == PressState.focused)
            Center(
              child: ExcludeSemantics(
                child: PlayGlyph(
                  onPressed: onPressed,
                  label: play,
                  size: playSize,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// The episode up next on a show's page, as the web's: a big still that
/// opens it, its number and name, air date and length, and what happens.
/// On desktop it lays out horizontally with Play and corner actions on the
/// still, matching the web's featured `EpisodeRow`.
class NextUpEpisode extends StatelessWidget {
  const NextUpEpisode({super.key, required this.item});

  final MediaItem item;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final names = itemNames(item, l);
    final score = item.episode?.rating;
    final overview = item.episode?.overview;
    void open() => context.push(Routes.episode(item.id));
    final gutter = PageGutter.of(context);
    final sectionHeading = SectionTitle(
      title: item.progress != null ? l.titleNextUpContinue : l.titleNextUpNext,
    );
    if (PageGutter.isDesktop(context)) {
      final code = episodeCode(item, l);
      final spoken = _spokenEpisodeName(item, l);
      final resume = isResuming(item);
      final detail = [
        ?code,
        ?formatDay(item.episode?.airDate, l),
        ?(timeLeft(item, l) ?? formatRuntime(runtimeMinutes(item), l)),
      ].join(' · ');
      final stillWidth = MediaQuery.sizeOf(context).width >= 1024
          ? 288.0
          : 256.0;
      return Padding(
        padding: EdgeInsets.symmetric(horizontal: gutter),
        child: Align(
          alignment: AlignmentDirectional.centerStart,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 896),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                sectionHeading,
                const SizedBox(height: 12),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 16,
                  children: [
                    SizedBox(
                      width: stillWidth,
                      child: _DesktopEpisodeStill(
                        item: item,
                        spokenName: spoken,
                        onOpen: open,
                        onPlay: () => context.push(Routes.play(item.id)),
                        playLabel: resume
                            ? l.mediaResumeNamed(spoken)
                            : l.mediaPlayNamed(spoken),
                      ),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            PressIndication(
                              onPressed: open,
                              onLongPress: () =>
                                  showActions(context, ItemActions(item)),
                              longPressLabel: l.titleMoreActions,
                              label: names.title,
                              shape: const BorderRadius.all(Radius.circular(4)),
                              builder: (context, state) {
                                final style = KitText.px15.style(
                                  color: colors.foreground,
                                  weight: names.untitled
                                      ? FontWeight.w400
                                      : FontWeight.w500,
                                );
                                return ExcludeSemantics(
                                  child: Text(
                                    names.title,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: state == PressState.idle
                                        ? style
                                        : style.copyWith(
                                            decoration:
                                                TextDecoration.underline,
                                          ),
                                  ),
                                );
                              },
                            ),
                            if (detail.isNotEmpty || score != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 4),
                                child: Row(
                                  spacing: 8,
                                  children: [
                                    if (detail.isNotEmpty)
                                      Flexible(
                                        child: Text(
                                          detail,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: KitText.px13.style(
                                            color: colors.mutedForeground,
                                          ),
                                        ),
                                      ),
                                    if (score != null)
                                      ScoreMark(
                                        score,
                                        starSize: 12,
                                        style: KitText.px13.style(
                                          color: colors.mutedForeground,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                            if (overview != null) ...[
                              const SizedBox(height: 8),
                              Text(
                                overview,
                                maxLines: 3,
                                overflow: TextOverflow.ellipsis,
                                style: KitText.sm.style(
                                  color: colors.mutedForeground,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    }
    final number = episodeNumberLabel(item, l);
    final heading = number == null
        ? names.title
        : l.titleEpisodesCodedName(number, names.title);
    final detail = [
      ?formatDay(item.episode?.airDate, l),
      ?(timeLeft(item, l) ?? formatRuntime(runtimeMinutes(item), l)),
    ].join(' · ');
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: gutter),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          sectionHeading,
          const SizedBox(height: 12),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: Still(item: item, onPressed: open),
            ),
          ),
          const SizedBox(height: 10),
          PressIndication(
            onPressed: open,
            onLongPress: () => showActions(context, ItemActions(item)),
            longPressLabel: l.titleMoreActions,
            label: heading,
            builder: (context, state) => ExcludeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    heading,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: KitText.base.style(
                      color: colors.foreground,
                      weight: FontWeight.w600,
                    ),
                  ),
                  if (detail.isNotEmpty)
                    Text(
                      detail,
                      style: KitText.xs.style(color: colors.mutedForeground),
                    ),
                  if (overview != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      overview,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: KitText.sm.style(
                        color: colors.foreground.withValues(alpha: .8),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// A season's episodes as rows for [TitleScaffold]: one per line on narrow
/// screens, paired into two columns with 32px horizontal spacing on desktop
/// from `xl` (1280) up, matching the web's `SeasonEpisodes` grid.
List<Widget> seasonEpisodeRows(BuildContext context, List<MediaItem> items) {
  final twoCol =
      PageGutter.isDesktop(context) && MediaQuery.sizeOf(context).width >= 1280;
  if (!twoCol) {
    return [for (final item in items) EpisodeRow(item: item)];
  }
  final gutter = PageGutter.of(context);
  return [
    for (var i = 0; i < items.length; i += 2)
      Padding(
        padding: EdgeInsets.symmetric(horizontal: gutter),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 32,
          children: [
            Expanded(
              child: EpisodeRow(item: items[i], padding: EdgeInsets.zero),
            ),
            Expanded(
              child: i + 1 < items.length
                  ? EpisodeRow(item: items[i + 1], padding: EdgeInsets.zero)
                  : const SizedBox.shrink(),
            ),
          ],
        ),
      ),
  ];
}

/// An episode in a season's list: its still, name, details, and score,
/// opening its page; Play beside it starts it, and a long press opens its
/// menu (or hover corner actions on desktop).
class EpisodeRow extends StatelessWidget {
  const EpisodeRow({super.key, required this.item, this.padding});

  final MediaItem item;
  final EdgeInsetsGeometry? padding;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final names = itemNames(item, l);
    final ratio = progressRatio(item);
    final watched = isWatched(item);
    final detail = [
      ?episodeNumberLabel(item, l),
      ?(timeLeft(item, l) ?? formatRuntime(runtimeMinutes(item), l)),
    ].join(' · ');
    final score = item.episode?.rating;
    final overview = item.episode?.overview;
    final rowPadding =
        padding ?? EdgeInsets.symmetric(horizontal: PageGutter.of(context));
    if (KitDesktop.of(context)) {
      final spoken = _spokenEpisodeName(item, l);
      final resume = isResuming(item);
      final playLabel = resume
          ? l.mediaResumeNamed(spoken)
          : l.mediaPlayNamed(spoken);
      void open() => context.push(itemRoute(item));
      return Padding(
        padding: rowPadding,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          spacing: 16,
          children: [
            SizedBox(
              width: 224,
              child: _DesktopEpisodeStill(
                item: item,
                spokenName: spoken,
                onOpen: open,
              ),
            ),
            Expanded(
              child: PressIndication(
                onPressed: open,
                onLongPress: () => showActions(context, ItemActions(item)),
                longPressLabel: l.titleMoreActions,
                label: [
                  names.title,
                  if (detail.isNotEmpty) detail,
                  if (score != null)
                    l.webFiltersCardScoreSpoken(formatRating(score, l)),
                ].join(', '),
                shape: CardMetrics.radius,
                builder: (context, state) {
                  final titleStyle = KitText.sm.style(
                    color: colors.foreground,
                    weight: names.untitled ? FontWeight.w400 : FontWeight.w500,
                  );
                  return ExcludeSemantics(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          names.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: state == PressState.idle
                              ? titleStyle
                              : titleStyle.copyWith(
                                  decoration: TextDecoration.underline,
                                ),
                        ),
                        if (detail.isNotEmpty || score != null)
                          Row(
                            spacing: 8,
                            children: [
                              if (detail.isNotEmpty)
                                Flexible(
                                  child: Text(
                                    detail,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: KitText.px13.style(
                                      color: colors.mutedForeground,
                                    ),
                                  ),
                                ),
                              if (score != null)
                                ScoreMark(
                                  score,
                                  starSize: 12,
                                  style: KitText.px13.style(
                                    color: colors.mutedForeground,
                                  ),
                                ),
                            ],
                          ),
                        if (overview != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(
                              overview,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: KitText.xs.style(
                                color: colors.mutedForeground.withValues(
                                  alpha: .8,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  );
                },
              ),
            ),
            KitTooltip(
              message: resume ? l.titleResume : l.titlePlay,
              child: RoundIconButton(
                icon: Lucide.play,
                label: playLabel,
                size: 36,
                iconSize: 16,
                background: const Color(0x00000000),
                onPressed: () => context.push(Routes.play(item.id)),
              ),
            ),
          ],
        ),
      );
    }
    return Padding(
      padding: rowPadding,
      child: Row(
        spacing: 4,
        children: [
          Expanded(
            child: PressIndication(
              onPressed: () => context.push(itemRoute(item)),
              onLongPress: () => showActions(context, ItemActions(item)),
              longPressLabel: l.titleMoreActions,
              label: [
                names.title,
                if (detail.isNotEmpty) detail,
                if (score != null)
                  l.webFiltersCardScoreSpoken(formatRating(score, l)),
              ].join(', '),
              shape: CardMetrics.radius,
              builder: (context, state) => ExcludeSemantics(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Row(
                    spacing: 14,
                    children: [
                      SizedBox(
                        width: 144,
                        child: ArtFrame(
                          toneKey: names.showName,
                          aspectRatio: CardMetrics.wide,
                          children: [
                            Picture(landscapeSources(item)),
                            if (watched)
                              PositionedDirectional(
                                top: 5,
                                end: 5,
                                child: WatchedBadge(
                                  label: l.mediaWatched,
                                  size: 18,
                                ),
                              )
                            else if (ratio != null && ratio > 0)
                              Align(
                                alignment: Alignment.bottomCenter,
                                child: WatchProgressBar(
                                  progress: ratio,
                                  inset: 6,
                                ),
                              ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              names.title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: KitText.sm.style(
                                color: colors.foreground,
                                weight: names.untitled
                                    ? FontWeight.w400
                                    : FontWeight.w500,
                              ),
                            ),
                            // The score stays whole while the rest gives
                            // way, as the web's cards have it.
                            if (detail.isNotEmpty || score != null)
                              Row(
                                spacing: 8,
                                children: [
                                  if (detail.isNotEmpty)
                                    Flexible(
                                      child: Text(
                                        detail,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: KitText.xs.style(
                                          color: colors.mutedForeground,
                                        ),
                                      ),
                                    ),
                                  if (score != null)
                                    ScoreMark(
                                      score,
                                      starSize: 12,
                                      style: KitText.xs.style(
                                        color: colors.mutedForeground,
                                      ),
                                    ),
                                ],
                              ),
                            if (overview != null)
                              Text(
                                overview,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: KitText.xs.style(
                                  color: colors.textFaint,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          RoundIconButton(
            icon: Lucide.play,
            label: l.mediaPlayNamed(names.title),
            size: 40,
            iconSize: 16,
            background: const Color(0x00000000),
            onPressed: () => context.push(Routes.play(item.id)),
          ),
        ],
      ),
    );
  }
}

/// Upcoming or missing episodes of a local season, shown below playable
/// episodes with air dates and live Sonarr monitoring/download status.
class UpcomingEpisodesSection extends StatefulWidget {
  const UpcomingEpisodesSection({
    super.key,
    required this.toneKey,
    required this.episodes,
  });

  final String toneKey;
  final List<MissingEpisode> episodes;

  @override
  State<UpcomingEpisodesSection> createState() =>
      _UpcomingEpisodesSectionState();
}

class _UpcomingEpisodesSectionState extends State<UpcomingEpisodesSection> {
  static const _initialLimit = 6;
  var _expanded = false;

  @override
  Widget build(BuildContext context) {
    final episodes = widget.episodes;
    if (episodes.isEmpty) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final gutter = PageGutter.of(context);
    final allUpcoming = episodes.every((ep) => ep.upcoming);
    final shown = _expanded
        ? episodes
        : episodes.take(_initialLimit).toList(growable: false);
    final remaining = math.max(0, episodes.length - _initialLimit);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 10,
      children: [
        Padding(
          padding: EdgeInsets.symmetric(horizontal: gutter),
          child: SectionTitle(
            title: allUpcoming
                ? l.webTitleUpcomingHeading
                : l.webTitleUpcomingMoreHeading,
          ),
        ),
        for (final ep in shown)
          _UpcomingEpisodeRow(toneKey: widget.toneKey, episode: ep),
        if (remaining > 0)
          Padding(
            padding: EdgeInsets.symmetric(horizontal: gutter),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: MatineeButton(
                look: ButtonLook.ghost,
                size: ButtonSize.sm,
                onPressed: () => setState(() => _expanded = !_expanded),
                child: Text(
                  _expanded
                      ? l.webTitleUpcomingShowLess
                      : l.webTitleUpcomingShowMore(remaining),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _UpcomingEpisodeRow extends StatelessWidget {
  const _UpcomingEpisodeRow({required this.toneKey, required this.episode});

  final String toneKey;
  final MissingEpisode episode;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final title = episode.name ?? l.mediaEpisode(episode.episode);
    final status = episode.downloading
        ? (episode.progress != null
              ? l.webTitleUpcomingDownloadingPercent(
                  formatPercent(episode.progress!, l),
                )
              : l.webTitleUpcomingDownloading)
        : (formatDay(episode.airDate, l) ??
              (episode.upcoming ? l.webTitleUpcomingTba : null));
    final detail = [
      l.mediaEpisode(episode.episode),
      ?formatRuntime(episode.runtimeMinutes, l),
      ?status,
      if (!episode.downloading && episode.monitored)
        l.webTitleUpcomingMonitored,
    ].join(' · ');
    final still = episode.still;
    final overview = episode.overview;
    return Opacity(
      opacity: .8,
      child: Padding(
        padding: EdgeInsets.symmetric(
          horizontal: PageGutter.of(context),
          vertical: 4,
        ),
        child: Row(
          spacing: 14,
          children: [
            SizedBox(
              width: 144,
              child: ArtFrame(
                toneKey: toneKey,
                aspectRatio: CardMetrics.wide,
                children: [
                  if (still != null)
                    Picture([ArtSource(still, largest: ArtworkSize.small)])
                  else
                    Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        spacing: 4,
                        children: [
                          if (episode.downloading)
                            ProgressRing(episode.progress, size: 18)
                          else
                            KitIcon(
                              Lucide.calendar,
                              size: 18,
                              color: colors.mutedForeground,
                            ),
                          Text(
                            'S${episode.season}E${episode.episode}',
                            style: KitText.xs.style(
                              color: colors.mutedForeground,
                              weight: FontWeight.w500,
                            ),
                          ),
                        ],
                      ),
                    ),
                  if (episode.downloading && still != null)
                    PositionedDirectional(
                      top: 5,
                      end: 5,
                      child: Container(
                        width: 24,
                        height: 24,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: colors.background.withValues(alpha: .9),
                        ),
                        child: Center(
                          child: ProgressRing(episode.progress, size: 15),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: KitText.sm.style(
                      color: colors.foreground,
                      weight: FontWeight.w500,
                    ),
                  ),
                  Text(
                    detail,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: KitText.xs.style(color: colors.mutedForeground),
                  ),
                  if (overview != null)
                    Text(
                      overview,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: KitText.xs.style(color: colors.textFaint),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

String _spokenEpisodeName(MediaItem item, AppLocalizations l) {
  final names = itemNames(item, l);
  final code = episodeCode(item, l);
  return code == null
      ? names.title
      : l.mediaShowCodeTitle(names.showName, code, names.title);
}

/// An episode's 16:9 still on desktop: shows a hover scrim, corner actions
/// (watched, favorite, menu), and an optional center Play button once the
/// pointer settles, matching the web's `EpisodeRow`.
class _DesktopEpisodeStill extends StatefulWidget {
  const _DesktopEpisodeStill({
    required this.item,
    required this.spokenName,
    required this.onOpen,
    this.onPlay,
    this.playLabel,
  }) : assert(onPlay == null || playLabel != null);

  final MediaItem item;
  final String spokenName;
  final VoidCallback onOpen;
  final VoidCallback? onPlay;
  final String? playLabel;

  @override
  State<_DesktopEpisodeStill> createState() => _DesktopEpisodeStillState();
}

class _DesktopEpisodeStillState extends State<_DesktopEpisodeStill> {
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
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final item = widget.item;
    final names = itemNames(item, l);
    final watched = isWatched(item);
    final ratio = progressRatio(item);
    final shown = _pointed || _focused;
    final fade = KitMotion.of(context, CardControls.fade);
    final actions = cardActions(
      context,
      ItemActions(item),
      name: widget.spokenName,
    );
    final onPlay = widget.onPlay;
    return Focus(
      canRequestFocus: false,
      skipTraversal: true,
      onFocusChange: (has) => setState(
        () => _focused =
            has &&
            FocusManager.instance.highlightMode ==
                FocusHighlightMode.traditional,
      ),
      child: MouseRegion(
        onEnter: (_) => _enter(),
        onExit: (_) => _exit(),
        child: Stack(
          children: [
            PressIndication(
              onPressed: widget.onOpen,
              onLongPress: () => showActions(context, ItemActions(item)),
              longPressLabel: l.titleMoreActions,
              label: widget.spokenName,
              shape: CardMetrics.radius,
              showFocusRing: false,
              builder: (context, state) => FocusOutline(
                shape: CardMetrics.radius,
                child: ArtFrame(
                  toneKey: item.title?.id ?? names.showName,
                  aspectRatio: CardMetrics.wide,
                  hovered: state == PressState.hovered,
                  children: [
                    Picture(landscapeSources(item)),
                    CardScrim(shown: shown),
                    if (watched)
                      PositionedDirectional(
                        top: 6,
                        end: 6,
                        child: WatchedBadge(label: l.mediaWatched, size: 20),
                      )
                    else if (ratio != null && ratio > 0)
                      Align(
                        alignment: Alignment.bottomCenter,
                        child: AnimatedOpacity(
                          opacity: shown ? 0 : 1,
                          duration: fade,
                          curve: CardControls.curve,
                          child: WatchProgressBar(progress: ratio, inset: 6),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            if (onPlay != null)
              Positioned.fill(
                child: Center(
                  child: IgnorePointer(
                    ignoring: !shown,
                    child: AnimatedOpacity(
                      opacity: shown ? 1 : 0,
                      duration: fade,
                      curve: CardControls.curve,
                      child: CardPlayButton(
                        onPressed: onPlay,
                        label: widget.playLabel!,
                      ),
                    ),
                  ),
                ),
              ),
            if (actions.isNotEmpty)
              PositionedDirectional(
                end: 4,
                bottom: onPlay != null ? 6 : 4,
                child: IgnorePointer(
                  ignoring: !shown,
                  child: AnimatedOpacity(
                    opacity: shown ? 1 : 0,
                    duration: fade,
                    curve: CardControls.curve,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: actions,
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
