import 'package:flutter/widgets.dart';

/// Whether the app runs as a desktop's, with a mouse's fine pointer and a
/// keyboard in a wide window, as the web's `pointer: fine`: sheets open as
/// dialogs and menus take the web's tighter rows. The app sets it once,
/// above its navigator.
class KitDesktop extends InheritedWidget {
  const KitDesktop({super.key, required this.enabled, required super.child});

  final bool enabled;

  static bool of(BuildContext context) =>
      context.getInheritedWidgetOfExactType<KitDesktop>()?.enabled ?? false;

  @override
  bool updateShouldNotify(KitDesktop oldWidget) => enabled != oldWidget.enabled;
}
