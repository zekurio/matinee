import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/core/frame_stats.dart';

void main() {
  test('computes percentiles, slow counts, and missed refreshes', () {
    final stats = FrameStats(
      build: _ms([1, 2, 3, 4, 5]),
      raster: _ms([1, 9, 2]),
      total: _ms([10, 11, 12]),
      vsyncOverhead: _ms([1, 1, 1, 1, 1, 1, 1, 1, 1, 6]),
      vsyncMicros: const [0, 8300, 24900],
      previousVsyncMicros: null,
      budgetMs: 8.3,
    );

    expect(stats.line, contains('build_p50=3.0 build_p90=5.0 build_max=5.0'));
    expect(
      stats.line,
      contains('slow_build=0 slow_raster=1 slow_total=3 missed=1'),
    );
  });

  test('a frame exactly on the budget is not slow', () {
    final stats = FrameStats(
      build: _ms([10]),
      raster: _ms([10]),
      total: _ms([10]),
      vsyncOverhead: _ms([0]),
      vsyncMicros: const [0],
      previousVsyncMicros: null,
      budgetMs: 10,
    );

    expect(stats.line, contains('slow_build=0 slow_raster=0 slow_total=0'));
  });

  test('missed refreshes count real gaps and ignore idle time over 100 ms', () {
    expect(missedRefreshes(const [0, 10000, 20000, 30000], budgetMs: 10), 0);
    expect(missedRefreshes(const [0, 30000], budgetMs: 10), 2);
    expect(missedRefreshes(const [0, 100001], budgetMs: 10), 0);
    expect(
      missedRefreshes(
        const [30000, 40000],
        previousVsyncMicros: 0,
        budgetMs: 10,
      ),
      2,
    );
  });

  test('frame budget follows refresh rate and falls back to 60 Hz', () {
    expect(frameBudgetMs(120), closeTo(8.333, 0.001));
    expect(frameBudgetMs(60), closeTo(16.667, 0.001));
    expect(frameBudgetMs(0), closeTo(16.667, 0.001));
    expect(frameBudgetMs(double.nan), closeTo(16.667, 0.001));
    expect(frameBudgetMs(double.infinity), closeTo(16.667, 0.001));
  });
}

List<Duration> _ms(List<int> values) => [
  for (final value in values) Duration(microseconds: value * 1000),
];
