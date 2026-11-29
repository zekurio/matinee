import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/desktop_history.dart';
import '../../router.dart';

/// The field in the desktop bar that Ctrl/Cmd+K and "/" reach. Each frame
/// registers its own; the newest one, the page on top, takes the keys.
class DesktopSearchTarget {
  const DesktopSearchTarget(this.node, this.controller);

  final FocusNode node;
  final TextEditingController controller;
}

class DesktopSearchRegistry {
  final _targets = <DesktopSearchTarget>[];

  void add(DesktopSearchTarget target) => _targets.add(target);

  void remove(DesktopSearchTarget target) => _targets.remove(target);

  DesktopSearchTarget? get current => _targets.isEmpty ? null : _targets.last;

  /// Puts the caret in the current frame's search, every word selected as
  /// the web's field does.
  void focus() {
    final target = current;
    if (target == null) return;
    target.node.requestFocus();
    target.controller.selection = TextSelection(
      baseOffset: 0,
      extentOffset: target.controller.text.length,
    );
  }

  bool get editing => current?.node.hasFocus ?? false;

  /// Whether a Tab has already started the frame's traversal, so later
  /// Tabs are the framework's own and reach the page's cards.
  var tookFirstTab = false;
}

final desktopSearchRegistryProvider = Provider<DesktopSearchRegistry>(
  (ref) => DesktopSearchRegistry(),
);

/// The desktop's keys, above the router so they work whatever the page has
/// focus: Ctrl/Cmd+K or "/" put the caret in the bar's search, Alt+Left and
/// Alt+Right (and Cmd+[ / Cmd+] on macOS) step the history, Ctrl/Cmd+, opens
/// Settings, Escape leaves the page, and Tab with nothing focused starts at
/// the frame's search rather than in the middle of a page.
class DesktopShortcuts extends ConsumerWidget {
  const DesktopShortcuts({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(routerProvider);
    return Focus(
      debugLabel: 'desktop shortcuts',
      canRequestFocus: false,
      skipTraversal: true,
      onKeyEvent: (node, event) => _onKey(ref, router, event),
      child: child,
    );
  }

  KeyEventResult _onKey(WidgetRef ref, GoRouter router, KeyEvent event) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    final key = event.logicalKey;
    final keyboard = HardwareKeyboard.instance;
    final registry = ref.read(desktopSearchRegistryProvider);
    final control = keyboard.isControlPressed || keyboard.isMetaPressed;
    final alt = keyboard.isAltPressed;
    final mac = defaultTargetPlatform == TargetPlatform.macOS;
    final history = ref.read(historyStepsProvider.notifier);

    if (control && key == LogicalKeyboardKey.keyK) {
      registry.focus();
      return KeyEventResult.handled;
    }
    if (control && key == LogicalKeyboardKey.comma) {
      if (!router.state.uri.path.startsWith(Routes.settings)) {
        unawaited(router.push(Routes.settings));
      }
      return KeyEventResult.handled;
    }
    if ((alt && key == LogicalKeyboardKey.arrowLeft) ||
        (mac &&
            keyboard.isMetaPressed &&
            key == LogicalKeyboardKey.bracketLeft)) {
      final target = history.back();
      if (target != null) router.go(target);
      return KeyEventResult.handled;
    }
    if ((alt && key == LogicalKeyboardKey.arrowRight) ||
        (mac &&
            keyboard.isMetaPressed &&
            key == LogicalKeyboardKey.bracketRight)) {
      final target = history.forward();
      if (target != null) router.go(target);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.slash && !control && !alt) {
      final focused = FocusManager.instance.primaryFocus?.context;
      final inText =
          registry.editing ||
          (focused != null &&
              focused.findAncestorWidgetOfExactType<EditableText>() != null);
      if (!inText) {
        registry.focus();
        return KeyEventResult.handled;
      }
    }
    if (key == LogicalKeyboardKey.escape) {
      if (registry.editing) {
        final target = registry.current!;
        target.controller.clear();
        target.node.unfocus();
        return KeyEventResult.handled;
      }
      if (router.canPop()) {
        router.pop();
      } else if (router.state.uri.path != Routes.home) {
        router.go(Routes.home);
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.tab &&
        !control &&
        !alt &&
        !registry.tookFirstTab &&
        FocusManager.instance.primaryFocus is FocusScopeNode) {
      // The first Tab starts at the bar, not wherever the page's first card
      // sits; after that the framework moves focus and reaches the page.
      registry.tookFirstTab = true;
      registry.focus();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }
}
