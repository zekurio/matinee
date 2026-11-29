import 'dart:math' as math;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

/// Children dealt into [columns] columns of equal width, [gap] apart both
/// ways, matching the web's `StatsGrid` (`balance()`): tallest card first,
/// each into the shortest column so far, then columns ordered by their first
/// card and each column's cards kept in page order so the page still starts
/// with its first card and no column runs on far past the others.
class BalancedColumns extends MultiChildRenderObjectWidget {
  const BalancedColumns({
    super.key,
    required this.columns,
    this.gap = 0,
    required super.children,
  }) : assert(columns > 0);

  final int columns;
  final double gap;

  @override
  RenderObject createRenderObject(BuildContext context) =>
      RenderBalancedColumns(
        columns: columns,
        gap: gap,
        textDirection: Directionality.of(context),
      );

  @override
  void updateRenderObject(
    BuildContext context,
    RenderBalancedColumns renderObject,
  ) {
    renderObject
      ..columns = columns
      ..gap = gap
      ..textDirection = Directionality.of(context);
  }
}

class _ColumnParentData extends ContainerBoxParentData<RenderBox> {}

class RenderBalancedColumns extends RenderBox
    with
        ContainerRenderObjectMixin<RenderBox, _ColumnParentData>,
        RenderBoxContainerDefaultsMixin<RenderBox, _ColumnParentData> {
  RenderBalancedColumns({
    required this._columns,
    required this._gap,
    required this._textDirection,
  });

  int _columns;
  int get columns => _columns;
  set columns(int value) {
    if (value == _columns) return;
    _columns = value;
    markNeedsLayout();
  }

  double _gap;
  double get gap => _gap;
  set gap(double value) {
    if (value == _gap) return;
    _gap = value;
    markNeedsLayout();
  }

  TextDirection _textDirection;
  TextDirection get textDirection => _textDirection;
  set textDirection(TextDirection value) {
    if (value == _textDirection) return;
    _textDirection = value;
    markNeedsLayout();
  }

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! _ColumnParentData) {
      child.parentData = _ColumnParentData();
    }
  }

  List<RenderBox> get _children {
    final children = <RenderBox>[];
    for (var child = firstChild; child != null; child = childAfter(child)) {
      children.add(child);
    }
    return children;
  }

  double _columnWidth(double width) =>
      math.max(0, (width - gap * (columns - 1)) / columns).floorToDouble();

  /// Deals [heights] across [columns] using tallest-first greedy placement,
  /// then orders columns by their earliest child index so the first card stays
  /// in column 0, matching `balance()` in `apps/web/src/components/stats/stat-blocks.tsx`.
  List<int> _place(List<double> heights) {
    final count = heights.length;
    if (count == 0) return const [];
    final buckets = List.generate(columns, (_) => <int>[]);
    final totals = List.filled(columns, 0.0);
    final tallestFirst = List.generate(count, (index) => index)
      ..sort((a, b) {
        final byHeight = heights[b].compareTo(heights[a]);
        return byHeight != 0 ? byHeight : a.compareTo(b);
      });
    for (final index in tallestFirst) {
      var shortest = 0;
      for (var col = 1; col < columns; col++) {
        if (totals[col] < totals[shortest]) shortest = col;
      }
      if (buckets[shortest].isNotEmpty) totals[shortest] += gap;
      buckets[shortest].add(index);
      totals[shortest] += heights[index];
    }
    final nonEmpty = [
      for (final bucket in buckets)
        if (bucket.isNotEmpty) bucket..sort(),
    ]..sort((a, b) => a.first.compareTo(b.first));
    final placed = List.filled(count, 0);
    for (var col = 0; col < nonEmpty.length; col++) {
      for (final index in nonEmpty[col]) {
        placed[index] = col;
      }
    }
    return placed;
  }

  /// The height of the tallest column, with each child [heights] tall.
  double _height(List<double> heights, List<int> placed) {
    final columnHeights = List.filled(columns, 0.0);
    final counts = List.filled(columns, 0);
    for (var index = 0; index < heights.length; index++) {
      final column = placed[index];
      if (counts[column] > 0) columnHeights[column] += gap;
      columnHeights[column] += heights[index];
      counts[column]++;
    }
    return columnHeights.fold(0.0, math.max);
  }

  double _intrinsicHeight(double width, {required bool max}) {
    final columnWidth = _columnWidth(width);
    final heights = [
      for (final child in _children)
        max
            ? child.getMaxIntrinsicHeight(columnWidth)
            : child.getMinIntrinsicHeight(columnWidth),
    ];
    return _height(heights, _place(heights));
  }

  @override
  double computeMinIntrinsicHeight(double width) =>
      _intrinsicHeight(width, max: false);

  @override
  double computeMaxIntrinsicHeight(double width) =>
      _intrinsicHeight(width, max: true);

  double _intrinsicWidth(double height, {required bool max}) {
    final widest = _children.fold(
      0.0,
      (widest, child) => math.max(
        widest,
        max
            ? child.getMaxIntrinsicWidth(double.infinity)
            : child.getMinIntrinsicWidth(double.infinity),
      ),
    );
    return widest * columns + gap * (columns - 1);
  }

  @override
  double computeMinIntrinsicWidth(double height) =>
      _intrinsicWidth(height, max: false);

  @override
  double computeMaxIntrinsicWidth(double height) =>
      _intrinsicWidth(height, max: true);

  @override
  Size computeDryLayout(BoxConstraints constraints) {
    final columnWidth = _columnWidth(constraints.maxWidth);
    final child = BoxConstraints.tightFor(width: columnWidth);
    final heights = [
      for (final box in _children) box.getDryLayout(child).height,
    ];
    return constraints.constrain(
      Size(constraints.maxWidth, _height(heights, _place(heights))),
    );
  }

  @override
  void performLayout() {
    final width = constraints.maxWidth;
    final columnWidth = _columnWidth(width);
    final children = _children;
    for (final child in children) {
      child.layout(
        BoxConstraints.tightFor(width: columnWidth),
        parentUsesSize: true,
      );
    }
    final heights = [for (final child in children) child.size.height];
    final placed = _place(heights);
    final tops = List.filled(columns, 0.0);
    final rtl = textDirection == TextDirection.rtl;
    for (final (index, child) in children.indexed) {
      final column = placed[index];
      final x = (columnWidth + gap) * column;
      (child.parentData! as _ColumnParentData).offset = Offset(
        rtl ? width - x - columnWidth : x,
        tops[column],
      );
      tops[column] += heights[index] + gap;
    }
    size = constraints.constrain(Size(width, _height(heights, placed)));
  }

  @override
  void paint(PaintingContext context, Offset offset) =>
      defaultPaint(context, offset);

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);
}
