import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/input/smooth_wheel.dart';

void main() {
  test('a notch goes out over a few frames, easing off', () {
    final glide = WheelGlide()..add(const Offset(0, 53));
    final steps = <double>[];
    while (!glide.done) {
      steps.add(glide.step(WheelGlide.frame).dy);
    }
    // All of it, and nothing more.
    expect(steps.fold<double>(0, (sum, step) => sum + step), closeTo(53, 1e-9));
    // A good part at once, so the page answers the notch in its frame...
    expect(steps.first, greaterThan(53 * .25));
    // ...then less each frame, done in about a sixth of a second.
    for (var i = 1; i < steps.length - 1; i++) {
      expect(steps[i], lessThan(steps[i - 1]));
    }
    expect(steps.length, lessThanOrEqualTo(14));
  });

  test('notches in quick succession add up', () {
    final glide = WheelGlide()..add(const Offset(0, 53));
    glide.step(WheelGlide.frame);
    glide.add(const Offset(0, 53));
    expect(glide.left.dy, greaterThan(53));
  });

  test('a turn the other way drops what was left', () {
    final glide = WheelGlide()..add(const Offset(0, 53));
    glide.step(WheelGlide.frame);
    glide.add(const Offset(0, -53));
    expect(glide.left, const Offset(0, -53));
  });
}
