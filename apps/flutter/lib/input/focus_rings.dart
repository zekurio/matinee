import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// A desktop's focus rings, shown as a browser's `:focus-visible` shows
/// them: from the first key pressed, and gone again at the next click, so
/// a button the mouse pressed, or the menu's avatar focus goes back to,
/// keeps no ring.
abstract final class FocusRings {
  static var _always = false;
  static var _listening = false;

  /// Rings [always], or from the keyboard only.
  static void follow({required bool always}) {
    _always = always;
    if (!_listening) {
      _listening = true;
      HardwareKeyboard.instance.addHandler(_key);
      GestureBinding.instance.pointerRouter.addGlobalRoute(_pointer);
    }
    _show(always);
  }

  static void _show(bool rings) {
    FocusManager.instance.highlightStrategy = rings
        ? FocusHighlightStrategy.alwaysTraditional
        : FocusHighlightStrategy.alwaysTouch;
  }

  /// A key down shows them, but not a modifier held for a click or a
  /// shortcut of the desktop's own.
  static bool _key(KeyEvent event) {
    if (event is KeyDownEvent && !_modifiers.contains(event.logicalKey)) {
      _show(true);
    }
    return false;
  }

  static void _pointer(PointerEvent event) {
    if (!_always && event is PointerDownEvent) _show(false);
  }

  static final _modifiers = {
    LogicalKeyboardKey.shiftLeft,
    LogicalKeyboardKey.shiftRight,
    LogicalKeyboardKey.controlLeft,
    LogicalKeyboardKey.controlRight,
    LogicalKeyboardKey.altLeft,
    LogicalKeyboardKey.altRight,
    LogicalKeyboardKey.metaLeft,
    LogicalKeyboardKey.metaRight,
    LogicalKeyboardKey.capsLock,
  };
}
