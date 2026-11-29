import 'dart:math' as math;

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' show NumberFormat;

import '../../api/matinee_api.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/artwork.dart';
import '../../media/avatar.dart';
import '../../router.dart';
import '../settings/settings_rows.dart';
import 'profile_data.dart';

/* A profile's statistics, as the web's watch-stats: the range chips, watch
   time per day, week, or month, the headline figures, the most watched
   titles, the genres, where the person stands, and when in the week they
   watch. */

/// The ranges as chips, scrolling sideways past the page's edge, or with
/// [wrap] wrapping onto a second line inside its place, as the web's do
/// beside a desktop page's title.
class RangeChips extends StatelessWidget {
  const RangeChips({
    super.key,
    required this.current,
    required this.onPick,
    this.wrap = false,
  });

  final String current;
  final ValueChanged<String> onPick;
  final bool wrap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final chips = [
      for (final range in StatsRange.all)
        ChoiceChip(
          label: rangeName(range, l),
          selected: range == current,
          onPressed: () => onPick(range),
        ),
    ];
    if (wrap) return Wrap(spacing: 6, runSpacing: 6, children: chips);
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Row(spacing: 6, children: chips),
    );
  }
}

/// A row's words in a card of statistics: the web's 15px on 24px lines on
/// a desktop, as its rows set them, and the app's 16px on a phone.
TextStyle statsRowStyle(
  BuildContext context, {
  required Color color,
  FontWeight weight = FontWeight.w400,
}) => KitDesktop.of(context)
    ? KitText.px15.style(color: color, weight: weight, leading: 24)
    : KitText.base.style(color: color, weight: weight);

/// The muted line under a row's words, as [statsRowStyle] pairs it.
TextStyle statsNoteStyle(BuildContext context) =>
    (KitDesktop.of(context) ? KitText.sm : KitText.xs).style(
      color: MatineeTheme.of(context).mutedForeground,
    );

/// The line between a card's rows: across the card on a desktop, as the
/// web's `divide-y`, and in from the start on a phone.
Widget statsRowDivider(BuildContext context) =>
    PanelDivider(indent: KitDesktop.of(context) ? 0 : 16);

/// The card statistics sit in, with the section's name at its top: in
/// small type on a phone, and on a desktop as the web's sections name
/// theirs, over a line across the card, so the first row reads as a row.
/// With [fill] the card takes the height it's given, and its last child
/// the rest of it.
class StatsCard extends StatelessWidget {
  const StatsCard({
    super.key,
    required this.children,
    this.label,
    this.fill = false,
  });

  final String? label;
  final List<Widget> children;
  final bool fill;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final label = this.label;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: KitRadius.panel,
        border: Border.all(color: colors.border),
      ),
      child: ClipRRect(
        borderRadius: KitRadius.panel,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: fill ? MainAxisSize.max : MainAxisSize.min,
          children: [
            if (label != null && KitDesktop.of(context)) ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
                child: Semantics(
                  header: true,
                  child: Text(
                    label,
                    style: KitText.px15.style(
                      color: colors.foreground,
                      weight: FontWeight.w600,
                      leading: 24,
                    ),
                  ),
                ),
              ),
              const PanelDivider(),
            ] else if (label != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
                child: Text(
                  label,
                  style: KitText.sm.style(color: colors.mutedForeground),
                ),
              ),
            if (fill && children.isNotEmpty) ...[
              ...children.take(children.length - 1),
              Expanded(child: children.last),
            ] else
              ...children,
          ],
        ),
      ),
    );
  }
}

/// A block of statistics: a card in one of the desktop grid's columns, or
/// one across them all.
class StatsCell {
  const StatsCell(this.child) : full = false;

  /// A block across the whole grid, as a chart or a note above the cards.
  const StatsCell.full(this.child) : full = true;

  final Widget child;
  final bool full;
}

/// The web's `StatsGrid`: one column, two at its `md`, three at its `xl`,
/// 16 apart both ways. The cards are dealt into columns by height via
/// [BalancedColumns], so no column runs on far past the others. A cell
/// across the grid ends the columns above it.
class StatsGrid extends StatelessWidget {
  const StatsGrid({super.key, required this.cells});

  final List<StatsCell> cells;

  static const gap = 16.0;

  /// The columns for a grid [width] across: the web's `md` and `xl`
  /// widths, 768 and 1280, less the desktop rail and the page's gutters.
  static int columnsFor(double width) => width >= 1152
      ? 3
      : width >= 656
      ? 2
      : 1;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      final columns = columnsFor(constraints.maxWidth);
      final blocks = <Widget>[];
      var cards = <Widget>[];
      void endColumns() {
        if (cards.isEmpty) return;
        blocks.add(
          BalancedColumns(columns: columns, gap: gap, children: cards),
        );
        cards = [];
      }

      for (final cell in cells) {
        if (cell.full) {
          endColumns();
          blocks.add(cell.child);
        } else {
          cards.add(cell.child);
        }
      }
      endColumns();
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: gap,
        children: blocks,
      );
    },
  );
}

/// The web's `statsOverview`, the row at the top of a view: in three
/// columns, a card two wide and as tall as the figures in the third, its
/// chart filling what the rest of it leaves; in fewer, the figures under it.
class StatsOverview extends StatelessWidget {
  const StatsOverview({super.key, required this.wide, required this.aside});

  /// The wide card, told whether to [fill] the row's height.
  final Widget Function(bool fill) wide;
  final Widget aside;

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      final width = constraints.maxWidth;
      if (StatsGrid.columnsFor(width) < 3) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: StatsGrid.gap,
          children: [wide(false), aside],
        );
      }
      final unit = (width - StatsGrid.gap * 2) / 3;
      return IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: StatsGrid.gap,
          children: [
            Expanded(child: wide(true)),
            SizedBox(width: unit.floorToDouble(), child: aside),
          ],
        ),
      );
    },
  );
}

/// The range's watch time: the total, big, over watch time per day, week,
/// or month as bars. Touching a bar, or pointing at one with a mouse, reads
/// its day, week, or month out in the total's place.
class WatchTimeCard extends StatelessWidget {
  const WatchTimeCard({
    super.key,
    required this.range,
    required this.unit,
    required this.watchSeconds,
    required this.buckets,
    required this.scaleTop,
    this.fill = false,
  });

  final String range;
  final String unit;
  final double watchSeconds;
  final List<StatsBucket> buckets;

  /// The server's top of the scale, in seconds.
  final double scaleTop;

  /// As [StatsTrendCard.fill].
  final bool fill;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    return StatsTrendCard(
      label: '${l.statsWatchTime} · ${rangeName(range, l)}',
      total: formatWatchTime(watchSeconds, l),
      top: scaleTop,
      fill: fill,
      points: [
        for (final bucket in buckets)
          (
            label: bucketName(bucket.start, unit, l, locale),
            detail: formatWatchTime(bucket.watchSeconds, l),
            note: null,
            value: bucket.watchSeconds,
          ),
      ],
    );
  }
}

typedef StatsPoint = ({
  String label,
  String detail,
  double value,
  String? note,
});

/// A trend over the range, drawn on the scale the server sent: bars from
/// zero, or with [line], a line from [bottom], as a count that only grows
/// reads best. Touching or pointing at a bar or point reads it out in the
/// total's place.
class StatsTrendCard extends StatefulWidget {
  const StatsTrendCard({
    super.key,
    required this.label,
    required this.total,
    required this.points,
    required this.top,
    this.bottom = 0,
    this.line = false,
    this.totalNote,
    this.fill = false,
  });

  final String label;
  final String total;
  final List<StatsPoint> points;
  final double top;
  final double bottom;
  final bool line;
  final String? totalNote;

  /// Whether the card takes the height it's given, its plot filling what's
  /// left, as the web's does beside the figures. It never measures its
  /// plot's width during layout, so an `IntrinsicHeight` can size it.
  final bool fill;

  @override
  State<StatsTrendCard> createState() => _StatsTrendCardState();
}

class _StatsTrendCardState extends State<StatsTrendCard> {
  int? _active;

  void _touch(Offset position, double width) {
    final count = widget.points.length;
    if (count == 0 || width <= 0) return;
    final index = (position.dx / width * count).floor().clamp(0, count - 1);
    if (index != _active) setState(() => _active = index);
  }

  void _release() {
    if (_active != null) setState(() => _active = null);
  }

  @override
  void didUpdateWidget(StatsTrendCard old) {
    super.didUpdateWidget(old);
    if (!listEquals(old.points, widget.points)) _active = null;
  }

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final desktop = KitDesktop.of(context);
    final points = widget.points;
    final active = _active;
    final shown = active == null ? null : points[active];
    final total = desktop ? KitText.px36 : KitText.xxxl;
    final note = shown == null ? widget.totalNote : shown.note;
    final plot = Builder(
      // Its width once laid out, for which bar or point is under the pointer.
      builder: (context) {
        double width() => context.size?.width ?? 0;
        return MouseRegion(
          onHover: (event) => _touch(event.localPosition, width()),
          onExit: (_) => _release(),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanDown: (details) => _touch(details.localPosition, width()),
            onPanUpdate: (details) => _touch(details.localPosition, width()),
            onPanEnd: (_) => _release(),
            onPanCancel: _release,
            child: CustomPaint(
              painter: widget.line
                  ? _LinePainter(
                      values: [for (final point in points) point.value],
                      bottom: widget.bottom,
                      top: widget.top,
                      active: active,
                      accent: colors.accent,
                      baseline: colors.border,
                      mark: colors.foreground,
                    )
                  : _BarsPainter(
                      values: [for (final point in points) point.value],
                      top: widget.top,
                      active: active,
                      accent: colors.accent,
                      baseline: colors.border,
                    ),
            ),
          ),
        );
      },
    );
    return StatsCard(
      fill: widget.fill,
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                shown?.label ?? widget.label,
                style: KitText.sm.style(
                  color: colors.mutedForeground,
                  leading: desktop ? 24 : null,
                ),
              ),
              Text(
                shown?.detail ?? widget.total,
                style: total
                    .style(color: colors.foreground, weight: FontWeight.w700)
                    .copyWith(letterSpacing: desktop ? total.size * -.025 : 0),
              ),
              if (note != null)
                Text(
                  note,
                  style: KitText.sm.style(color: colors.mutedForeground),
                ),
              if (points.isNotEmpty) ...[
                const SizedBox(height: 16),
                if (widget.fill)
                  Expanded(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 80),
                      child: plot,
                    ),
                  )
                else
                  // The web's `min-h-36` on a desktop.
                  SizedBox(height: desktop ? 144 : 120, child: plot),
              ],
            ],
          ),
        ),
      ],
    );
  }
}

/// The bars, thinning to lines when there are hundreds, on a baseline.
class _BarsPainter extends CustomPainter {
  _BarsPainter({
    required this.values,
    required this.top,
    required this.active,
    required this.accent,
    required this.baseline,
  });

  final List<double> values;
  final double top;
  final int? active;
  final Color accent;
  final Color baseline;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawLine(
      Offset(0, size.height),
      Offset(size.width, size.height),
      Paint()
        ..color = baseline
        ..strokeWidth = 1,
    );
    if (values.isEmpty || top <= 0) return;
    final slot = size.width / values.length;
    final gap = math.min(slot * .25, 4.0);
    final width = slot - gap;
    final radius = Radius.circular(math.min(2, width / 2));
    for (final (index, value) in values.indexed) {
      if (value <= 0) continue;
      final height = math.max(value / top * size.height, 2.0);
      final dim = active != null && active != index;
      canvas.drawRRect(
        RRect.fromRectAndCorners(
          Rect.fromLTWH(
            index * slot + gap / 2,
            size.height - height,
            width,
            height,
          ),
          topLeft: radius,
          topRight: radius,
        ),
        Paint()..color = dim ? accent.withValues(alpha: .45) : accent,
      );
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) =>
      !listEquals(old.values, values) ||
      old.top != top ||
      old.active != active ||
      old.accent != accent ||
      old.baseline != baseline;
}

/// A line through [values] from [bottom] to [top], over a faint fill,
/// with a dot on the [active] point. A single value runs flat across.
class _LinePainter extends CustomPainter {
  _LinePainter({
    required this.values,
    required this.bottom,
    required this.top,
    required this.active,
    required this.accent,
    required this.baseline,
    required this.mark,
  });

  final List<double> values;
  final double bottom;
  final double top;
  final int? active;
  final Color accent;
  final Color baseline;
  final Color mark;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawLine(
      Offset(0, size.height),
      Offset(size.width, size.height),
      Paint()
        ..color = baseline
        ..strokeWidth = 1,
    );
    if (values.isEmpty || top <= bottom) return;
    // Points sit at the middle of each slot, as the bars do, so a touch
    // picks the one under the finger.
    final slot = size.width / values.length;
    Offset at(int index) => Offset(
      values.length == 1 ? size.width / 2 : (index + .5) * slot,
      size.height -
          ((values[index] - bottom) / (top - bottom)).clamp(0, 1) * size.height,
    );
    final points = values.length == 1
        ? [Offset(0, at(0).dy), Offset(size.width, at(0).dy)]
        : [for (var i = 0; i < values.length; i++) at(i)];
    final line = Path()..moveTo(points.first.dx, points.first.dy);
    for (final point in points.skip(1)) {
      line.lineTo(point.dx, point.dy);
    }
    final area = Path.from(line)
      ..lineTo(points.last.dx, size.height)
      ..lineTo(points.first.dx, size.height)
      ..close();
    canvas.drawPath(area, Paint()..color = accent.withValues(alpha: .12));
    canvas.drawPath(
      line,
      Paint()
        ..color = accent
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..strokeJoin = StrokeJoin.round
        ..strokeCap = StrokeCap.round,
    );
    final active = this.active;
    if (active != null && active < values.length) {
      final point = at(active);
      canvas.drawLine(
        Offset(point.dx, 0),
        Offset(point.dx, size.height),
        Paint()
          ..color = mark.withValues(alpha: .2)
          ..strokeWidth = 1,
      );
      canvas.drawCircle(point, 4, Paint()..color = accent);
    }
  }

  @override
  bool shouldRepaint(_LinePainter old) =>
      !listEquals(old.values, values) ||
      old.bottom != bottom ||
      old.top != top ||
      old.active != active ||
      old.accent != accent ||
      old.baseline != baseline ||
      old.mark != mark;
}

/// Plays and what was finished, a row each: an icon, what it counts, and
/// the number at the end. The server's statistics lead with how many
/// [people] watched, as the web's figures do.
class StatList extends StatelessWidget {
  const StatList({super.key, required this.totals, this.people});

  final WatchTotals totals;
  final int? people;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final count = NumberFormat.decimalPattern(
      Localizations.localeOf(context).toLanguageTag(),
    );
    return Panel(
      rows: [
        for (final (icon, label, value) in [
          if (people case final people?)
            (Lucide.users, l.webStatsFigurePeople(people), people),
          (Lucide.playOutline, l.statsPlays, totals.plays),
          (Lucide.film, l.statsMoviesFinished, totals.movies),
          (Lucide.tv, l.statsEpisodesFinished, totals.episodes),
          (Lucide.tvPlay, l.statsShowsWatched, totals.shows),
        ])
          Padding(
            padding: EdgeInsets.symmetric(
              horizontal: 16,
              vertical: KitDesktop.of(context) ? 12 : 14,
            ),
            child: Row(
              children: [
                KitIcon(icon, size: 20, color: colors.mutedForeground),
                const SizedBox(width: 14),
                Expanded(
                  child: Text(
                    label,
                    style: statsRowStyle(context, color: colors.foreground),
                  ),
                ),
                Text(
                  count.format(value),
                  style: statsRowStyle(
                    context,
                    color: colors.foreground,
                    weight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// A row of a card that opens something, with the press wash.
class _CardRow extends StatelessWidget {
  const _CardRow({required this.onPressed, required this.child});

  final VoidCallback? onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return PressIndication(
      onPressed: onPressed,
      builder: (context, state) => PressFill(
        color: colors.foreground.withValues(
          alpha: state == PressState.idle ? 0 : .06,
        ),
        child: child,
      ),
    );
  }
}

/// The most watched titles, ranked: the poster, the name, how often it was
/// played, and its watch time at the end. Each opens its title.
class TopTitles extends StatelessWidget {
  const TopTitles({super.key, required this.titles});

  final List<TitleStat> titles;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    return StatsCard(
      label: l.statsTop,
      children: [
        for (final (index, entry) in titles.indexed) ...[
          if (index > 0) statsRowDivider(context),
          _CardRow(
            onPressed: () => context.push(Routes.title(entry.title.id)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              child: Row(
                children: [
                  SizedBox(
                    width: KitDesktop.of(context) ? 24 : 26,
                    child: Text(
                      '${index + 1}',
                      style: KitText.base.style(
                        color: index < 3
                            ? colors.foreground
                            : colors.mutedForeground,
                        weight: FontWeight.w600,
                      ),
                    ),
                  ),
                  SizedBox(
                    width: 40,
                    child: ArtFrame(
                      toneKey: entry.title.id,
                      aspectRatio: CardMetrics.poster,
                      children: [
                        if (entry.title.images.poster case final poster?)
                          Picture([ArtSource(poster)]),
                      ],
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          entry.title.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: statsRowStyle(
                            context,
                            color: colors.foreground,
                          ),
                        ),
                        Text(
                          l.statsPlayCount(entry.plays),
                          style: statsNoteStyle(context),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 14),
                  Text(
                    formatWatchTime(entry.watchSeconds, l),
                    style: statsRowStyle(
                      context,
                      color: colors.foreground,
                      weight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

/// Watch time per genre. A title can have several genres, so their times
/// add up to more than the whole. Each opens Browse for its genre.
class Genres extends StatelessWidget {
  const Genres({super.key, required this.genres});

  final List<GenreStat> genres;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    return StatsCard(
      label: l.statsGenres,
      children: [
        for (final (index, genre) in genres.indexed) ...[
          if (index > 0) statsRowDivider(context),
          _CardRow(
            onPressed: () => context.push(Routes.browse(genre: genre.name)),
            child: Padding(
              padding: EdgeInsets.symmetric(
                horizontal: 16,
                vertical: KitDesktop.of(context) ? 12 : 14,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      genre.name,
                      style: statsRowStyle(context, color: colors.foreground),
                    ),
                  ),
                  Text(
                    formatWatchTime(genre.watchSeconds, l),
                    style: statsRowStyle(
                      context,
                      color: colors.foreground,
                      weight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

/// Where the person stands on each board of the leaderboard for the range:
/// their place between the people just above and below. Boards they
/// aren't on are left out, and so is the whole card while it loads, when it
/// fails, or when they're on none.
class Standing extends ConsumerWidget {
  const Standing({
    super.key,
    required this.range,
    required this.timeZone,
    this.padTop = true,
  });

  final String range;
  final String? timeZone;

  /// Whether to add the mobile column's 28px gap above the card; false when
  /// placed inside a [StatsGrid] cell.
  final bool padTop;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final desktop = KitDesktop.of(context);
    final boards = standings(
      ref.watch(leaderboardProvider((range: range, timeZone: timeZone))).value,
    );
    if (boards.isEmpty) return const SizedBox.shrink();
    final card = StatsCard(
      label: l.statsStandingTitle,
      children: [
        for (final (index, (:board, :places)) in boards.indexed) ...[
          if (index > 0) statsRowDivider(context),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: desktop ? 4 : 6,
              children: [
                Text(
                  metricName(board.metric, l),
                  style: (desktop ? KitText.sm : KitText.xs).style(
                    color: colors.mutedForeground,
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: desktop ? 0 : 6,
                  children: [
                    for (final place in places)
                      LeaderboardPlace(
                        place: place,
                        value: metricValue(board.metric, place.value, l),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ],
    );
    if (!padTop) return card;
    return Padding(padding: const EdgeInsets.only(top: 28), child: card);
  }
}

/// A place: the rank, the podium's in the accent, the person, and the
/// value, the person's own lit. A desktop's are the web's smaller rows,
/// with "(you)" muted after the person's name. Tapping opens their profile.
class LeaderboardPlace extends StatelessWidget {
  const LeaderboardPlace({super.key, required this.place, required this.value});

  final LeaderboardEntry place;
  final String value;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final desktop = KitDesktop.of(context);
    final user = place.user;
    final name = user.name;
    final podium = switch (place.rank) {
      1 => colors.accent,
      2 => colors.accent.withValues(alpha: .6),
      3 => colors.accent.withValues(alpha: .3),
      _ => null,
    };
    const radius = BorderRadius.all(Radius.circular(KitRadius.md));
    final content = desktop
        ? _desktop(context, podium, radius)
        : _mobile(context, podium, radius);
    return PressIndication(
      onPressed: () => context.push(Routes.userProfile(user.username)),
      label: name,
      shape: radius,
      builder: (context, state) => PressFill(
        decoration: BoxDecoration(
          color: colors.foreground.withValues(
            alpha: state == PressState.idle ? 0 : .06,
          ),
          borderRadius: radius,
        ),
        child: content,
      ),
    );
  }

  Widget _mobile(BuildContext context, Color? podium, BorderRadius radius) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final user = place.user;
    final name = user.name;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: place.self ? colors.accentSoft : null,
        borderRadius: radius,
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Row(
          spacing: 10,
          children: [
            Container(
              width: 24,
              height: 24,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: podium, shape: BoxShape.circle),
              child: Text(
                '${place.rank}',
                style: KitText.xs.style(
                  color: place.rank == 1
                      ? colors.accentForeground
                      : place.rank <= 3
                      ? colors.foreground
                      : colors.mutedForeground,
                  weight: FontWeight.w600,
                ),
              ),
            ),
            Avatar(url: user.avatarUrl, name: name, size: 28),
            Expanded(
              child: Text(
                place.self ? l.statsNameYou(name) : name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: KitText.base.style(color: colors.foreground),
              ),
            ),
            Text(
              value,
              style: KitText.sm.style(
                color: colors.foreground,
                weight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _desktop(BuildContext context, Color? podium, BorderRadius radius) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final user = place.user;
    final name = user.name;
    const text = KitText.px13;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: place.self ? colors.accent.withValues(alpha: .1) : null,
        borderRadius: radius,
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        child: Row(
          spacing: 10,
          children: [
            Container(
              width: 20,
              height: 20,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: podium, shape: BoxShape.circle),
              child: Text(
                '${place.rank}',
                style: KitText.px11.style(
                  color: place.rank <= 2
                      ? colors.accentForeground
                      : place.rank == 3
                      ? colors.foreground
                      : colors.mutedForeground,
                  weight: FontWeight.w600,
                ),
              ),
            ),
            Avatar(url: user.avatarUrl, name: name, size: 24),
            Expanded(
              child: Text.rich(
                TextSpan(
                  text: name,
                  children: [
                    if (place.self)
                      TextSpan(
                        text: ' ${l.webStatsLeaderboardYou}',
                        style: text.style(color: colors.mutedForeground),
                      ),
                  ],
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: text.style(color: colors.foreground),
              ),
            ),
            Text(
              value,
              style: text.style(
                color: colors.foreground,
                weight: FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// When in the week watching starts, as the web's heatmap: a square per
/// hour of each weekday, deeper for more, and the busiest time under it.
class Activity extends StatelessWidget {
  const Activity({super.key, required this.activity});

  final List<ActivityCell> activity;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final cells = activity;
    final seconds = {
      for (final cell in cells) (cell.weekday, cell.hour): cell.watchSeconds,
    };
    final most = math.max(
      1.0,
      cells.map((c) => c.watchSeconds).reduce(math.max),
    );
    final peak = cells.reduce(
      (a, b) => b.watchSeconds > a.watchSeconds ? b : a,
    );
    final label = KitText.px11.style(color: colors.mutedForeground);
    return StatsCard(
      label: l.statsHeatmapTitle,
      children: [
        Padding(
          padding: KitDesktop.of(context)
              ? const EdgeInsets.all(16)
              : const EdgeInsets.fromLTRB(16, 8, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 3,
            children: [
              for (var weekday = 1; weekday <= 7; weekday++)
                Row(
                  children: [
                    SizedBox(
                      width: 34,
                      child: Text(
                        weekdayName(weekday, locale, short: true),
                        style: label,
                        maxLines: 1,
                      ),
                    ),
                    Expanded(
                      child: SizedBox(
                        height: 12,
                        child: CustomPaint(
                          painter: _HoursPainter(
                            levels: [
                              for (var hour = 0; hour < 24; hour++)
                                (seconds[(weekday, hour)] ?? 0) / most,
                            ],
                            accent: colors.accent,
                            empty: colors.foreground.withValues(alpha: .06),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              Row(
                children: [
                  const SizedBox(width: 34),
                  for (final hour in const [0, 6, 12, 18])
                    Expanded(
                      child: Text(
                        hourName(hour, locale),
                        style: label,
                        maxLines: 1,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                l.statsHeatmapPeak(
                  weekdayName(peak.weekday, locale),
                  hourName(peak.hour, locale),
                ),
                style: KitText.xs.style(color: colors.mutedForeground),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A weekday's 24 hours as squares, [levels] from 0 to 1.
class _HoursPainter extends CustomPainter {
  _HoursPainter({
    required this.levels,
    required this.accent,
    required this.empty,
  });

  final List<double> levels;
  final Color accent;
  final Color empty;

  @override
  void paint(Canvas canvas, Size size) {
    const gap = 2.0;
    final cell = (size.width - gap * 23) / 24;
    for (final (hour, level) in levels.indexed) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(hour * (cell + gap), 0, cell, size.height),
          const Radius.circular(2),
        ),
        Paint()
          ..color = level > 0
              ? accent.withValues(alpha: .3 + .7 * level)
              : empty,
      );
    }
  }

  @override
  bool shouldRepaint(_HoursPainter old) =>
      old.levels != levels || old.accent != accent || old.empty != empty;
}
