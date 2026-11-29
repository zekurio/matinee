import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/kit/kit.dart';

/// Boxes [heights] tall in [columns] columns 16 apart, on a page 1000 wide.
Future<void> _pump(
  WidgetTester tester,
  List<double> heights, {
  int columns = 3,
  TextDirection direction = TextDirection.ltr,
}) async {
  tester.view
    ..physicalSize = const Size(1000, 1000)
    ..devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    Directionality(
      textDirection: direction,
      child: Align(
        alignment: Alignment.topLeft,
        child: BalancedColumns(
          columns: columns,
          gap: 16,
          children: [
            for (final (index, height) in heights.indexed)
              SizedBox(key: ValueKey(index), height: height),
          ],
        ),
      ),
    ),
  );
}

Rect _box(WidgetTester tester, int index) =>
    tester.getRect(find.byKey(ValueKey(index)));

void main() {
  // (1000 - 2 * 16) / 3, down to the pixel.
  const width = 322.0;

  testWidgets('equal cards fill across columns evenly', (tester) async {
    await _pump(tester, List.filled(6, 100));
    // Greedy tallest-first distributes 0,1,2 to cols 0,1,2, then 3,4,5 to 0,1,2,
    // preserving document order within each column.
    for (final (index, (left, top)) in [
      (0.0, 0.0),
      (width + 16, 0.0),
      (2 * (width + 16), 0.0),
      (0.0, 116.0),
      (width + 16, 116.0),
      (2 * (width + 16), 116.0),
    ].indexed) {
      expect(_box(tester, index).topLeft, Offset(left, top), reason: '$index');
      expect(_box(tester, index).width, width);
    }
    expect(tester.getSize(find.byType(BalancedColumns)), const Size(1000, 216));
  });

  // A tall card takes a column to itself, and short ones fill the other
  // columns rather than leaving a hole under one of them.
  testWidgets('the columns even out around a tall card', (tester) async {
    await _pump(tester, [300, 100, 100, 100]);
    expect(_box(tester, 0).topLeft, Offset.zero);
    expect(_box(tester, 1).topLeft, const Offset(width + 16, 0));
    expect(_box(tester, 2).topLeft, const Offset(2 * (width + 16), 0));
    expect(_box(tester, 3).topLeft, const Offset(width + 16, 116));
    expect(tester.getSize(find.byType(BalancedColumns)).height, 300);
  });

  // Tall cards placed late in the input still balance well across columns.
  testWidgets('tallest-first balances out-of-order tall cards', (tester) async {
    await _pump(tester, [100, 100, 300, 200], columns: 2);
    // Col 0 gets 300 (index 2); col 1 gets 200 (index 3) + 100 (index 0);
    // col 0 gets 100 (index 1). Within each column, original order is kept.
    expect(tester.getSize(find.byType(BalancedColumns)).height, 416);
    expect(_box(tester, 1).top, lessThan(_box(tester, 2).top));
    expect(_box(tester, 0).top, lessThan(_box(tester, 3).top));
  });

  testWidgets('fewer cards than columns leave the last ones empty', (
    tester,
  ) async {
    await _pump(tester, [120, 80]);
    expect(_box(tester, 0).topLeft, Offset.zero);
    expect(_box(tester, 1).topLeft, const Offset(width + 16, 0));
    expect(tester.getSize(find.byType(BalancedColumns)).height, 120);
  });

  testWidgets('right to left, the first column is on the right', (
    tester,
  ) async {
    await _pump(tester, [100, 100, 100], direction: TextDirection.rtl);
    expect(_box(tester, 0).right, 1000);
    // The pixels the columns round away are left over on the left.
    expect(_box(tester, 2).left, 1000 - 3 * width - 32);
  });
}
