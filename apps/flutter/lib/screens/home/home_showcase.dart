import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../api/matinee_api.dart';
import '../../core/session.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/artwork.dart';
import '../../media/format.dart';
import '../../router.dart';
import 'home_layout.dart';

/// The featured titles at the top of a tablet's Home: one tall card, inset
/// from the page by the same gutter the rows start at, its title's art
/// filling it under a shade. Low on the leading side are the title's logo or
/// its name, its facts, its genres, its overview, how far the person is, and
/// Play and Details. A swipe changes the title in place, the art crossing
/// over while Play and Details stay put; it moves on every eight seconds, and
/// not while a finger is on it, a pointer is over it, or the keyboard's focus
/// is in it, with animations off, with a screen reader on, or while Home is
/// out of sight.
class HomeShowcase extends ConsumerStatefulWidget {
  const HomeShowcase({super.key, required this.slides});

  final List<FeaturedTitle> slides;

  @override
  ConsumerState<HomeShowcase> createState() => _HomeShowcaseState();
}

/// The card's corners: a big card takes a bigger one than a rail's.
const _radius = BorderRadius.all(Radius.circular(KitRadius.xxl));

/// How far a swipe must go, or how fast, to change the title.
const _swipeDistance = 40.0;
const _swipeVelocity = 300.0;

class _HomeShowcaseState extends ConsumerState<HomeShowcase>
    with SingleTickerProviderStateMixin {
  /// The art and words crossing over: 0 shows [_leaving], 1 [_current].
  late final _fade = AnimationController(
    vsync: this,
    duration: ShowcaseLayout.fade,
    value: 1,
  );
  Timer? _advance;
  var _current = 0;

  /// The title fading out under the one that took its place.
  int? _leaving;

  /// What holds the title where it is: a finger on the card, a pointer over
  /// it, or the keyboard's focus in it.
  var _touched = false;
  var _hovered = false;
  var _focused = false;
  var _drag = 0.0;

  int get _count => widget.slides.length;

  @override
  void initState() {
    super.initState();
    _fade.addStatusListener(_settled);
  }

  void _settled(AnimationStatus status) {
    if (status == AnimationStatus.completed && _leaving != null) {
      setState(() => _leaving = null);
    }
  }

  @override
  void dispose() {
    _advance?.cancel();
    _fade.dispose();
    super.dispose();
  }

  bool get _paused =>
      _touched ||
      _hovered ||
      _focused ||
      _count < 2 ||
      MediaQuery.disableAnimationsOf(context) ||
      MediaQuery.accessibleNavigationOf(context) ||
      !TickerMode.valuesOf(context).enabled;

  /// Waits eight seconds wherever the card rests, then changes the title.
  void _restart() {
    _advance?.cancel();
    if (!mounted || _paused) return;
    _advance = Timer(ShowcaseLayout.advance, () {
      if (!mounted || _paused) return;
      _show((_current + 1) % _count);
    });
  }

  void _hold({bool? touched, bool? hovered, bool? focused}) {
    _touched = touched ?? _touched;
    _hovered = hovered ?? _hovered;
    _focused = focused ?? _focused;
    _restart();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _restart();
    _prime();
  }

  /// The pictures already asked for ahead of their title.
  final _primed = <ArtworkImage>{};

  /// Loads the next title's art and logo before it takes the card, so the
  /// change shows its picture at once rather than its placeholder. One that
  /// fails is left to the card, which falls back as it would have.
  void _prime() {
    if (!mounted || _count < 2) return;
    final api = ref.read(apiProvider);
    if (api == null) return;
    final loader = ref.read(artworkLoaderProvider);
    final slide = widget.slides[(_current + 1) % _count];
    // The card's box, as its picture measures it, so this is the decode
    // the card asks for.
    final window = MediaQuery.sizeOf(context);
    final desktop = PageGutter.isDesktop(context);
    final gutter = PageGutter.of(context);
    final box =
        Size(
          ShowcaseLayout.width(window, gutter, desktop: desktop),
          ShowcaseLayout.height(
            window,
            gutter,
            MediaQuery.textScalerOf(context),
            desktop: desktop,
          ),
        ) *
        MediaQuery.devicePixelRatioOf(context);
    final art = _artOf(slide).first.url(api.paths, box.width);
    for (final image in [
      ArtworkImage.sized(art, loader, box),
      if (slide.title.images.logo case final logo?)
        ArtworkImage(_logoUrl(api.paths, logo), loader),
    ]) {
      if (!_primed.add(image)) continue;
      unawaited(precacheImage(image, context, onError: (_, _) {}));
    }
  }

  /// Changes the title in place. The one showing stays under the one coming
  /// until the fade is done, so the art never dips through the shade.
  void _show(int index) {
    if (!mounted || index == _current || index < 0 || index >= _count) return;
    final motion = MediaQuery.disableAnimationsOf(context);
    setState(() {
      _leaving = motion ? null : _current;
      _current = index;
    });
    if (motion) {
      _fade.value = 1;
    } else {
      _fade.forward(from: 0);
    }
    _restart();
    _prime();
  }

  /// A swipe toward the leading side shows the next title, as turning a
  /// page does: to the left where text runs left to right, to the right in
  /// Arabic or Hebrew, where the dots run the other way too.
  void _endDrag(DragEndDetails details) {
    final toward = Directionality.of(context) == TextDirection.rtl ? -1 : 1;
    final drag = _drag * toward;
    final velocity = (details.primaryVelocity ?? 0) * toward;
    final on = drag < -_swipeDistance || velocity < -_swipeVelocity;
    final back = drag > _swipeDistance || velocity > _swipeVelocity;
    _drag = 0;
    if (!on && !back) return;
    _show(on ? (_current + 1) % _count : (_current - 1 + _count) % _count);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final window = MediaQuery.sizeOf(context);
    final desktop = PageGutter.isDesktop(context);
    final gutter = PageGutter.of(context);
    final base = ShowcaseLayout.baseHeight(window, gutter, desktop: desktop);
    final slide = widget.slides[_current];
    final card = MouseRegion(
      cursor: SystemMouseCursors.click,
      child: CallbackShortcuts(
        bindings: {
          // The web's showcase changes under the arrows while focus is in it.
          const SingleActivator(LogicalKeyboardKey.arrowLeft): () =>
              _show((_current - 1 + _count) % _count),
          const SingleActivator(LogicalKeyboardKey.arrowRight): () =>
              _show((_current + 1) % _count),
        },
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          excludeFromSemantics: true,
          onTap: () => context.push(Routes.title(slide.title.id)),
          onHorizontalDragStart: (_) => _drag = 0,
          onHorizontalDragUpdate: (details) =>
              _drag += details.primaryDelta ?? 0,
          onHorizontalDragEnd: _endDrag,
          child: MatineeTheme.alwaysDark(
            context,
            _Card(
              slides: widget.slides,
              current: _current,
              leaving: _leaving,
              fade: _fade,
              desktop: desktop,
              wordsWidth: ShowcaseLayout.wordsWidth(
                ShowcaseLayout.width(window, gutter, desktop: desktop),
              ),
              logoHeight: ShowcaseLayout.logoHeight(base),
              nameSize: ShowcaseLayout.titleSize(base),
              overviewLines: ShowcaseLayout.overviewLines(
                window,
                gutter,
                MediaQuery.textScalerOf(context),
                desktop: desktop,
              ),
              pager: desktop && _count > 1
                  ? _Pager(
                      count: _count,
                      current: _current,
                      onPrevious: () => _show((_current - 1 + _count) % _count),
                      onNext: () => _show((_current + 1) % _count),
                      onSelected: _show,
                      previousLabel: l.mediaHeroPrevious,
                      nextLabel: l.mediaHeroNext,
                      slidesLabel: l.mediaHeroSlides,
                      showSlideLabel: (index) =>
                          l.mediaHeroShowSlide(index + 1),
                    )
                  : null,
            ),
          ),
        ),
      ),
    );
    // The card and its dots hold the title together: a title that changed
    // under a pointer or the keyboard would put another one's Play there.
    return Focus(
      canRequestFocus: false,
      skipTraversal: true,
      onFocusChange: (focused) => _hold(focused: focused),
      child: MouseRegion(
        onEnter: (_) => _hold(hovered: true),
        onExit: (_) => _hold(hovered: false),
        child: Listener(
          onPointerDown: (_) => _hold(touched: true),
          onPointerUp: (_) => _hold(touched: false),
          onPointerCancel: (_) => _hold(touched: false),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: EdgeInsets.symmetric(horizontal: gutter),
                child: SizedBox(
                  height: ShowcaseLayout.height(
                    window,
                    gutter,
                    MediaQuery.textScalerOf(context),
                    desktop: desktop,
                  ),
                  child: card,
                ),
              ),
              if (_count > 1 && !desktop)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: PageDots(
                    count: _count,
                    current: _current,
                    onSelected: _show,
                    labelForPage: (index) =>
                        l.homeFeaturedPosition(index + 1, _count),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// One featured title's card: its art under the shades, its words low on the
/// leading side, and Play and Details under them. Play and Details stay while
/// the words and art change behind them, as the web's do.
class _Card extends StatelessWidget {
  const _Card({
    required this.slides,
    required this.current,
    required this.leaving,
    required this.fade,
    required this.desktop,
    required this.wordsWidth,
    required this.logoHeight,
    required this.nameSize,
    required this.overviewLines,
    this.pager,
  });

  final List<FeaturedTitle> slides;
  final int current;
  final int? leaving;
  final Animation<double> fade;
  final bool desktop;
  final double wordsWidth;
  final double logoHeight;
  final double nameSize;
  final int overviewLines;

  /// The title's arrows and dots, in the card's lower trailing corner on a
  /// desktop, as the web's showcase has them.
  final Widget? pager;

  /// How much of a title's art shows: the one coming fades in over the one
  /// leaving, which stays whole underneath, so nothing dips through the
  /// shade between them.
  double _art(int index) =>
      leaving == null || index != current ? 1 : fade.value;

  /// How much of a title's words show: the leaving one's are gone by
  /// halfway, so the two never read over each other, and the new one's come
  /// in over the second half.
  double _words(int index) {
    if (leaving == null) return 1;
    final t = fade.value;
    return (index == current ? 2 * t - 1 : 1 - 2 * t).clamp(0, 1).toDouble();
  }

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    // Each is keyed by its place in the list, so a title keeps its own
    // picture and logo as it goes from showing to leaving, and the one
    // coming starts from its own placeholder, not the last title's art.
    final showing = [?leaving, current];
    return CustomPaint(
      foregroundPainter: _Rim(colors.foreground.withValues(alpha: .1)),
      child: ClipRRect(
        borderRadius: _radius,
        // The art and its shades are clipped together, not each on its own,
        // so the art's edge pixels don't show through the shade as a line
        // along the card's bottom.
        clipBehavior: Clip.antiAliasWithSaveLayer,
        child: Stack(
          fit: StackFit.expand,
          children: [
            AnimatedBuilder(
              animation: fade,
              builder: (context, _) => Stack(
                fit: StackFit.expand,
                children: [
                  for (final index in showing)
                    Opacity(
                      key: ValueKey(index),
                      opacity: _art(index),
                      child: _Art(slide: slides[index]),
                    ),
                ],
              ),
            ),
            DecoratedBox(decoration: BoxDecoration(gradient: _bottom)),
            DecoratedBox(decoration: BoxDecoration(gradient: _side)),
            PositionedDirectional(
              start: ShowcaseLayout.padding,
              bottom: ShowcaseLayout.wordsBottom,
              width: wordsWidth,
              child: AnimatedBuilder(
                animation: fade,
                builder: (context, _) => Stack(
                  fit: StackFit.passthrough,
                  alignment: AlignmentDirectional.bottomStart,
                  children: [
                    for (final index in showing)
                      ExcludeSemantics(
                        key: ValueKey(index),
                        excluding: index != current,
                        child: Opacity(
                          opacity: _words(index),
                          child: _SlideWords(
                            slide: slides[index],
                            width: wordsWidth,
                            nameSize: nameSize,
                            logoHeight: logoHeight,
                            overviewLines: overviewLines,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            PositionedDirectional(
              start: ShowcaseLayout.padding,
              bottom: ShowcaseLayout.padding,
              child: _Buttons(slide: slides[current], desktop: desktop),
            ),
            if (pager case final pager?)
              PositionedDirectional(
                end: ShowcaseLayout.padding - 8,
                bottom: ShowcaseLayout.padding,
                // On the buttons' line, as the web's `h-10 items-center`.
                child: SizedBox(
                  height: ButtonSize.lg.height,
                  child: Align(widthFactor: 1, child: pager),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// A title's pictures, best first: its backdrop, or a show's episode still,
/// or a frame from the file.
List<PictureSource> _artOf(FeaturedTitle slide) => [
  if (slide.title.images.backdrop case final backdrop?) ArtSource(backdrop),
  if (slide.item.episode?.still case final still?) ArtSource(still),
  FrameSource(slide.item.id),
];

/// Where a title's logo comes from, at the size the card draws it.
Uri _logoUrl(Paths paths, Artwork logo) =>
    paths.artwork(logo.id, size: ArtworkSize.medium);

/// A title's picture, whole across the card with its top kept.
class _Art extends StatelessWidget {
  const _Art({required this.slide});

  final FeaturedTitle slide;

  @override
  Widget build(BuildContext context) => Tone(
    toneKey: slide.title.name,
    child: Picture(_artOf(slide), alignment: Alignment.topCenter),
  );
}

/// The shade over the card's lower seven tenths: black at 94% along the
/// bottom, eased to nothing three tenths of the way down from the top, with
/// many stops on a smootherstep curve so neither end shows as a line.
final _bottom = _shade(
  Alignment.topCenter,
  Alignment.bottomCenter,
  from: .3,
  to: 1,
  alpha: .94,
);

/// The shade in from the card's leading side, under the words: black at 72%
/// across the leading three tenths, eased to nothing at the far edge.
final _side = _shade(
  AlignmentDirectional.centerEnd,
  AlignmentDirectional.centerStart,
  from: 0,
  to: .7,
  alpha: .72,
);

/// Black over the art, eased from nothing at [from] to [alpha] at [to], flat
/// where it starts and ends.
LinearGradient _shade(
  AlignmentGeometry begin,
  AlignmentGeometry end, {
  required double from,
  required double to,
  required double alpha,
}) {
  const steps = 24;
  const black = Color(0xFF000000);
  final stops = <double>[];
  final colors = <Color>[];
  if (from > 0) {
    stops.add(0);
    colors.add(black.withValues(alpha: 0));
  }
  for (var i = 0; i <= steps; i++) {
    final t = i / steps;
    final eased = t * t * t * (t * (t * 6 - 15) + 10);
    stops.add(from + (to - from) * t);
    colors.add(black.withValues(alpha: alpha * eased));
  }
  if (to < 1) {
    stops.add(1);
    colors.add(black.withValues(alpha: alpha));
  }
  return LinearGradient(begin: begin, end: end, stops: stops, colors: colors);
}

const _white = Color(0xFFFFFFFF);

/// A title's words: its logo or its name, its facts and genres, its
/// overview, and how far the person is.
class _SlideWords extends StatelessWidget {
  const _SlideWords({
    required this.slide,
    required this.width,
    required this.nameSize,
    required this.logoHeight,
    required this.overviewLines,
  });

  final FeaturedTitle slide;

  /// The room the words have, which the logo never outgrows.
  final double width;
  final double nameSize;
  final double logoHeight;

  /// How many lines the overview gets, none on a short card.
  final int overviewLines;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final foreground = colors.foreground;
    final title = slide.title;
    final facts = heroFacts(slide, l.mediaEpisodeCount);
    final contentRating = title.contentRating;
    final rating = title.rating;
    final genres = shownGenres(slide);
    final overview = title.overview;
    final ratio = progressRatio(slide.item);
    final left = timeLeft(slide.item, l);
    return Semantics(
      container: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _TitleMark(
            name: title.name,
            logo: title.images.logo,
            width: math.min(ShowcaseLayout.logoMax, width),
            height: logoHeight,
            nameSize: nameSize,
          ),
          if (facts.isNotEmpty || contentRating != null || rating != null) ...[
            const SizedBox(height: 12),
            _Facts(facts: facts, contentRating: contentRating, rating: rating),
          ],
          if (genres.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              genres.join(' · '),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: KitText.sm.style(color: foreground.withValues(alpha: .8)),
            ),
          ],
          if (overview != null && overviewLines > 0) ...[
            const SizedBox(height: ShowcaseLayout.overviewGap),
            Text(
              overview,
              maxLines: overviewLines,
              overflow: TextOverflow.ellipsis,
              style: KitText.sm.style(
                color: foreground.withValues(alpha: .72),
                leading: ShowcaseLayout.overviewLeading,
              ),
            ),
          ],
          if (ratio != null && left != null) ...[
            const SizedBox(height: 16),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 320),
              child: Row(
                spacing: 12,
                children: [
                  Expanded(
                    child: ClipRRect(
                      borderRadius: KitRadius.pill,
                      child: SizedBox(
                        height: 4,
                        child: ColoredBox(
                          color: foreground.withValues(alpha: .25),
                          child: FractionallySizedBox(
                            alignment: AlignmentDirectional.centerStart,
                            widthFactor: ratio,
                            child: ColoredBox(color: foreground),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Text(
                    [?episodeCode(slide.item, l), left].join(' · '),
                    maxLines: 1,
                    style: KitText.xs.style(
                      color: foreground.withValues(alpha: .8),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// The title's logo when the provider has one, else its name in large bold
/// white. Either way a screen reader hears the name, as the card's heading.
class _TitleMark extends ConsumerStatefulWidget {
  const _TitleMark({
    required this.name,
    required this.logo,
    required this.width,
    required this.height,
    required this.nameSize,
  });

  final String name;
  final Artwork? logo;
  final double width;
  final double height;
  final double nameSize;

  @override
  ConsumerState<_TitleMark> createState() => _TitleMarkState();
}

class _TitleMarkState extends ConsumerState<_TitleMark> {
  /// The logo that wouldn't load.
  String? _failed;

  @override
  Widget build(BuildContext context) {
    final logo = widget.logo;
    final api = ref.watch(apiProvider);
    if (logo == null || api == null || _failed == logo.id) {
      return Semantics(
        header: true,
        child: Text(
          widget.name,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontFamily: KitText.family,
            fontSize: widget.nameSize,
            height: 1.1,
            fontWeight: FontWeight.w700,
            fontVariations: const [FontVariation('wght', 700)],
            letterSpacing: widget.nameSize * -.02,
            color: _white,
            shadows: _shadow,
          ),
        ),
      );
    }
    return Semantics(
      header: true,
      image: true,
      label: widget.name,
      child: ExcludeSemantics(
        child: SizedBox(
          width: widget.width,
          height: widget.height,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              // The mark's own shadow, so a light one reads on a light
              // picture, as the web's does.
              Positioned.fill(
                child: ImageFiltered(
                  imageFilter: ui.ImageFilter.blur(sigmaX: 12, sigmaY: 12),
                  child: Transform.translate(
                    offset: const Offset(0, 2),
                    child: ColorFiltered(
                      colorFilter: const ui.ColorFilter.mode(
                        Color(0x99000000),
                        BlendMode.srcIn,
                      ),
                      child: _logo(api, logo),
                    ),
                  ),
                ),
              ),
              Positioned.fill(child: _logo(api, logo)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _logo(MatineeApi api, Artwork logo) => Image(
    image: ArtworkImage(
      _logoUrl(api.paths, logo),
      ref.watch(artworkLoaderProvider),
    ),
    fit: BoxFit.contain,
    // On the facts under it, as the name is, however short the mark.
    alignment: AlignmentDirectional.bottomStart,
    errorBuilder: (context, error, stack) {
      // The name takes the logo's place once this frame is done.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() => _failed = logo.id);
      });
      return const SizedBox.shrink();
    },
  );
}

/// A small, soft shadow under words on a picture, as the phone's cards have.
const _shadow = [Shadow(color: Color(0x73000000), blurRadius: 24)];

/// The year and episode count, the age rating, and the score, in a line that
/// wraps.
class _Facts extends StatelessWidget {
  const _Facts({
    required this.facts,
    required this.contentRating,
    required this.rating,
  });

  final List<String> facts;
  final String? contentRating;
  final double? rating;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final dim = MatineeTheme.of(context).foreground.withValues(alpha: .8);
    final rating = this.rating;
    return Wrap(
      spacing: 12,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        if (facts.isNotEmpty)
          Text(
            facts.join(' · '),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: KitText.base.style(color: dim),
          ),
        if (contentRating case final age?) Badge(age, outlined: true),
        if (rating != null)
          Row(
            mainAxisSize: MainAxisSize.min,
            spacing: 4,
            children: [
              KitIcon(
                Lucide.star,
                size: 14,
                color: const Color(0xFFFCD34D),
                label: l.mediaHeroRated,
              ),
              Text(
                formatRating(rating, l),
                style: KitText.base.style(color: dim),
              ),
            ],
          ),
      ],
    );
  }
}

/// Play, from where the person is, and the title's page, for the title
/// showing.
class _Buttons extends StatelessWidget {
  const _Buttons({required this.slide, this.desktop = false});

  final FeaturedTitle slide;

  /// A desktop shows Play alone, as the web's showcase does; the app's
  /// Details button stays on tablets.
  final bool desktop;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final resuming = timeLeft(slide.item, l) != null;
    return Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 8,
      children: [
        MatineeButton(
          size: ButtonSize.lg,
          look: ButtonLook.inverse,
          leading: Lucide.play,
          tightIcon: false,
          onPressed: () => context.push(Routes.play(slide.item.id)),
          child: Text(resuming ? l.titleResume : l.titlePlay),
        ),
        if (!desktop)
          MatineeButton(
            size: ButtonSize.lg,
            look: ButtonLook.tinted,
            leading: Lucide.info,
            onPressed: () => context.push(Routes.title(slide.title.id)),
            child: Text(l.mediaHeroDetails),
          ),
      ],
    );
  }
}

/// The showcase's place while the featured titles load: the card as dark as
/// it'll be, with the words' places low on the leading side, so light doesn't
/// flash to dark and the page doesn't jump.
class HomeShowcaseSkeleton extends StatelessWidget {
  const HomeShowcaseSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    final window = MediaQuery.sizeOf(context);
    final desktop = PageGutter.isDesktop(context);
    final gutter = PageGutter.of(context);
    final width = ShowcaseLayout.width(window, gutter, desktop: desktop);
    final height = ShowcaseLayout.height(
      window,
      gutter,
      MediaQuery.textScalerOf(context),
      desktop: desktop,
    );
    final words = ShowcaseLayout.wordsWidth(width);
    final dark = MatineeTheme.darkOf(context);
    return Semantics(
      label: AppLocalizations.of(context).loadingInProgress,
      container: true,
      child: Padding(
        padding: EdgeInsets.symmetric(horizontal: gutter),
        child: SizedBox(
          height: height,
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: dark.surface,
              borderRadius: _radius,
            ),
            child: Align(
              alignment: AlignmentDirectional.bottomStart,
              child: Padding(
                padding: const EdgeInsets.all(ShowcaseLayout.padding),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SkeletonBox(
                      width: math.min(words, 320),
                      height: 40,
                      color: dark.secondary,
                    ),
                    const SizedBox(height: 12),
                    SkeletonBox(width: 200, height: 16, color: dark.secondary),
                    const SizedBox(height: 10),
                    SkeletonBox(
                      width: math.min(words, 440),
                      height: 12,
                      color: dark.secondary,
                    ),
                    const SizedBox(height: 24),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      spacing: 8,
                      children: [
                        SkeletonBox(
                          width: 112,
                          height: ButtonSize.lg.height,
                          radius: desktop
                              ? ButtonSize.lg.radius
                              : ButtonSize.lg.height / 2,
                          color: dark.secondary,
                        ),
                        if (!desktop)
                          SkeletonBox(
                            width: 120,
                            height: ButtonSize.lg.height,
                            radius: ButtonSize.lg.height / 2,
                            color: dark.secondary,
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// How long a dot takes to grow into the current one, or shrink back: the
/// web's `duration-150`.
const _dotMotion = Duration(milliseconds: 150);

/// The desktop showcase's pager, in the card's lower trailing corner: the
/// arrows either side of the dots, as the web's has them.
class _Pager extends StatelessWidget {
  const _Pager({
    required this.count,
    required this.current,
    required this.onPrevious,
    required this.onNext,
    required this.onSelected,
    required this.previousLabel,
    required this.nextLabel,
    required this.slidesLabel,
    required this.showSlideLabel,
  });

  final int count;
  final int current;
  final VoidCallback onPrevious;
  final VoidCallback onNext;
  final ValueChanged<int> onSelected;
  final String previousLabel;
  final String nextLabel;
  final String slidesLabel;
  final String Function(int index) showSlideLabel;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      _PagerArrow(
        icon: Lucide.chevronLeft,
        label: previousLabel,
        onPressed: onPrevious,
      ),
      Semantics(
        label: slidesLabel,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (var index = 0; index < count; index++)
              PressIndication(
                onPressed: () => onSelected(index),
                label: showSlideLabel(index),
                selected: index == current,
                shape: KitRadius.pill,
                // The ring goes round the dot, not the room around it.
                showFocusRing: false,
                // Each dot has room either side, as the web's `px-1.5`
                // button, so the dots stand apart and the gaps click too.
                builder: (context, state) => Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: SizedBox(
                    height: 32,
                    child: Center(
                      child: FocusOutline(
                        shape: KitRadius.pill,
                        child: AnimatedContainer(
                          duration: KitMotion.of(context, _dotMotion),
                          curve: KitMotion.easing,
                          width: index == current ? 20 : 6,
                          height: 6,
                          decoration: BoxDecoration(
                            color: MatineeTheme.darkOf(context).foreground
                                .withValues(
                                  alpha: index == current
                                      ? .9
                                      : state == PressState.idle
                                      ? .35
                                      : .7,
                                ),
                            borderRadius: KitRadius.pill,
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
      _PagerArrow(
        icon: Lucide.chevronRight,
        label: nextLabel,
        onPressed: onNext,
      ),
    ],
  );
}

class _PagerArrow extends StatelessWidget {
  const _PagerArrow({
    required this.icon,
    required this.label,
    required this.onPressed,
  });

  final String icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.darkOf(context);
    return KitTooltip(
      message: label,
      child: PressIndication(
        onPressed: onPressed,
        label: label,
        shape: KitRadius.pill,
        // The web's `hover:bg-foreground/12` circle under the chevron.
        builder: (context, state) => AnimatedContainer(
          duration: KitMotion.of(context, KitMotion.color),
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            color: state == PressState.idle
                ? colors.foreground.withValues(alpha: 0)
                : colors.foreground.withValues(alpha: .12),
            shape: BoxShape.circle,
          ),
          child: Center(
            child: KitIcon(
              icon,
              size: 16,
              color: colors.foreground.withValues(
                alpha: state == PressState.idle ? .7 : 1,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The card's rim, fading out over its last 48px as the web's masked
/// border does, so no bright line runs where the bottom shade meets the
/// page.
class _Rim extends CustomPainter {
  _Rim(this.color);

  final Color color;

  static const _fade = 48.0;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final bounds = Offset.zero & size;
    final solid = math.max(0.0, (size.height - _fade) / size.height);
    canvas.drawRRect(
      _radius.toRRect(bounds).deflate(.5),
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          stops: [0, solid, 1],
          colors: [color, color, color.withValues(alpha: 0)],
        ).createShader(bounds),
    );
  }

  @override
  bool shouldRepaint(_Rim old) => old.color != color;
}
