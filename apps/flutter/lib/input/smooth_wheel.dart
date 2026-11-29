import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

/// A desktop's mouse wheel, scrolling as a browser's does: each notch's
/// distance goes out over the next few frames, easing off, rather than all
/// in the frame it came, so a page glides instead of jumping a full notch at
/// once. Notches that come quickly add up and keep it going. A touchpad's
/// scrolling comes as pan events of its own, already smooth, and passes as
/// it is.
///
/// Every scrollable sees the wheel through it, with no change of their own:
/// it hands them smaller wheel events, each where the pointer is now.
class SmoothWheelBinding extends WidgetsFlutterBinding {
  SmoothWheelBinding._();

  /// The app's binding, made first thing in `main`, in place of
  /// `WidgetsFlutterBinding.ensureInitialized`.
  static WidgetsBinding ensureInitialized() {
    SmoothWheelBinding._();
    return WidgetsBinding.instance;
  }

  final _glide = WheelGlide();

  /// The last notch, whose pointer the parts go out as.
  PointerScrollEvent? _last;
  Duration? _then;
  var _ticking = false;

  @override
  void handlePointerEvent(PointerEvent event) {
    if (event is PointerScrollEvent) WheelSettle.scrolled();
    // With less motion asked for, a notch moves the page at once.
    if (event is PointerScrollEvent &&
        event.kind == PointerDeviceKind.mouse &&
        !platformDispatcher.accessibilityFeatures.disableAnimations) {
      _glide.add(event.scrollDelta);
      _last = event;
      if (!_ticking) {
        _ticking = true;
        _then = null;
        scheduleFrameCallback(_tick);
        scheduleFrame();
      }
      return;
    }
    super.handlePointerEvent(event);
  }

  void _tick(Duration now) {
    final last = _last;
    final then = _then;
    final elapsed = then == null ? WheelGlide.frame : now - then;
    _then = now;
    final step = _glide.step(elapsed);
    if (last != null && step != Offset.zero) {
      super.handlePointerEvent(
        PointerScrollEvent(
          timeStamp: last.timeStamp,
          kind: last.kind,
          device: last.device,
          position: last.position,
          scrollDelta: step,
          embedderId: last.embedderId,
          viewId: last.viewId,
        ),
      );
    }
    if (_glide.done || last == null) {
      _ticking = false;
      _last = null;
      return;
    }
    scheduleFrameCallback(_tick);
    scheduleFrame();
  }
}

/// How a wheel's distance goes out over frames: about a third of what's
/// left every 45 milliseconds, so a notch is all but done in a sixth of a
/// second, and the last half pixel at once.
class WheelGlide {
  /// A frame at 60 Hz.
  static const frame = Duration(microseconds: 16667);

  static const _ease = 0.045;

  /// What's left to hand out, in pixels.
  var left = Offset.zero;

  bool get done => left == Offset.zero;

  /// A notch more. A turn the other way drops what was left of the last.
  void add(Offset delta) {
    left = Offset(
      delta.dx * left.dx < 0 ? delta.dx : left.dx + delta.dx,
      delta.dy * left.dy < 0 ? delta.dy : left.dy + delta.dy,
    );
  }

  /// The part of what's left for a frame [elapsed] after the last.
  Offset step(Duration elapsed) {
    final seconds = elapsed.inMicroseconds / Duration.microsecondsPerSecond;
    var step = left * (1 - math.exp(-seconds / _ease));
    if ((left - step).distance < .5) step = left;
    left -= step;
    return step;
  }
}

/// When the wheel last turned, for what waits until the page stands
/// still: a card that scrolls under a resting pointer hasn't been pointed
/// at, as the web's `pointerIntent` has it.
abstract final class WheelSettle {
  static var _at = DateTime.fromMillisecondsSinceEpoch(0);

  /// How long after the last turn the page counts as still.
  static const settle = Duration(milliseconds: 200);

  static void scrolled() => _at = DateTime.now();

  /// How much longer until the page counts as still; zero once it does.
  static Duration get wait {
    final left = settle - DateTime.now().difference(_at);
    return left.isNegative ? Duration.zero : left;
  }
}
