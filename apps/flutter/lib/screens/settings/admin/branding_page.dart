import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../api/matinee_api.dart';
import '../../../core/field_errors.dart';
import '../../../core/server_accents.dart';
import '../../../core/session.dart';
import '../../../kit/kit.dart';
import '../../../l10n/app_localizations.dart';
import '../settings_rows.dart';
import 'admin_data.dart';
import 'admin_parts.dart';

/// The theme's own accents, which the server stores as null.
String _hex(Color color) =>
    '#${(color.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
final _defaultLight = _hex(matineeLight.accent);
final _defaultDark = _hex(matineeDark.accent);

/// Starting points, Matinee's own first, a shade per appearance, as the web
/// offers them.
List<(String, String)> get _presets => [
  (_defaultLight, _defaultDark),
  ('#0369a1', '#38bdf8'),
  ('#0f766e', '#2dd4bf'),
  ('#13793a', '#4ade80'),
  ('#975c06', '#facc15'),
  ('#bb3e0b', '#fb923c'),
  ('#be123c', '#f43f5e'),
  ('#be185d', '#ec4899'),
];

/// What the server stores for [text]: null for the theme's own accent.
String? _stored(String text, String fallback) {
  final value = text.trim().toLowerCase();
  return value == fallback ? null : value;
}

/// The color a full `#rrggbb` names, for its dot beside the field; null
/// while it's anything else. Whether it's a color the server takes, it
/// says on a save.
Color? _shown(String text) {
  final match = RegExp(r'^#([0-9a-fA-F]{6})$').firstMatch(text.trim());
  if (match == null) return null;
  return Color(0xFF000000 | int.parse(match.group(1)!, radix: 16));
}

/// How the server looks to everyone on it, as the web's branding panel: the
/// Matinee theme's accent, a preset or a color per appearance, and the
/// artwork behind the login screen, saved together from the save bar. The
/// web alone previews the login screen.
class BrandingPage extends ConsumerWidget {
  const BrandingPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final data = ref.watch(brandingProvider);
    final saved = data.value;
    if (saved == null) {
      return AdminPage(
        title: l.settingsAdminBranding,
        child: adminBody(
          context,
          data,
          onRetry: () => ref.invalidate(brandingProvider),
          loaded: (_) => const SizedBox(),
        ),
      );
    }
    return _BrandingForm(saved: saved);
  }
}

class _BrandingForm extends ConsumerStatefulWidget {
  const _BrandingForm({required this.saved});

  final Branding saved;

  @override
  ConsumerState<_BrandingForm> createState() => _BrandingFormState();
}

class _BrandingFormState extends ConsumerState<_BrandingForm> {
  late String _light = widget.saved.themeAccents.light ?? _defaultLight;
  late String _dark = widget.saved.themeAccents.dark ?? _defaultDark;
  late LoginBackdrop _backdrop = widget.saved.loginBackdrop;
  Map<String, String> _errors = const {};

  /// Where the app shows the accents being edited, before they're saved,
  /// as the web's branding panel previews them on the whole page.
  late final AccentPreview _preview;

  @override
  void initState() {
    super.initState();
    _preview = ref.read(accentPreviewProvider.notifier);
  }

  /// A refetch while nothing is being edited brings what the server kept.
  @override
  void didUpdateWidget(_BrandingForm old) {
    super.didUpdateWidget(old);
    if (_sameBackdrop(_backdrop, old.saved.loginBackdrop)) {
      _backdrop = widget.saved.loginBackdrop;
    }
    final accents = widget.saved.themeAccents;
    if (accents.light == old.saved.themeAccents.light &&
        accents.dark == old.saved.themeAccents.dark) {
      return;
    }
    final wasEditing =
        _draft.light != old.saved.themeAccents.light ||
        _draft.dark != old.saved.themeAccents.dark;
    if (wasEditing) return;
    _light = accents.light ?? _defaultLight;
    _dark = accents.dark ?? _defaultDark;
  }

  @override
  void dispose() {
    // Leaving takes the preview off, back to the server's accents. Not
    // while the tree is being torn down, which mustn't change a provider.
    final preview = _preview;
    unawaited(Future.microtask(() => preview.show(null)));
    super.dispose();
  }

  /// [change] applied, then the app's colours following the draft, or
  /// the server's again once it matches them.
  void _edit(VoidCallback change) {
    setState(change);
    _preview.show(_accentsDirty ? _draft : null);
  }

  ThemeAccents get _draft => ThemeAccents(
    light: _stored(_light, _defaultLight),
    dark: _stored(_dark, _defaultDark),
  );

  bool get _accentsDirty {
    final saved = widget.saved.themeAccents;
    return _draft.light != saved.light || _draft.dark != saved.dark;
  }

  bool get _dirty =>
      _accentsDirty || !_sameBackdrop(_backdrop, widget.saved.loginBackdrop);

  void _setBackdrop({bool? enabled, String? artwork, int? blur, int? fade}) =>
      setState(
        () => _backdrop = LoginBackdrop(
          enabled: enabled ?? _backdrop.enabled,
          artwork: artwork ?? _backdrop.artwork,
          blur: blur ?? _backdrop.blur,
          fade: fade ?? _backdrop.fade,
        ),
      );

  Future<void> _save() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    setState(() => _errors = const {});
    try {
      await api.admin.branding.update(
        Branding(themeAccents: _draft, loginBackdrop: _backdrop),
      );
    } on Object catch (error) {
      if (mounted) {
        setState(
          () => _errors = fieldErrors(AppLocalizations.of(context), error),
        );
      }
      rethrow;
    }
    if (!mounted) return;
    // The server's accents are these now: the app keeps them once the
    // preview goes.
    await ref.read(serverAccentsProvider.notifier).refresh();
    _preview.show(null);
    if (mounted) await reread(ref, brandingProvider.future);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final presets = _presets;
    return SaveBarPage(
      title: l.settingsAdminBranding,
      dirty: _dirty,
      onReset: () => _edit(() {
        _light = widget.saved.themeAccents.light ?? _defaultLight;
        _dark = widget.saved.themeAccents.dark ?? _defaultDark;
        _backdrop = widget.saved.loginBackdrop;
        _errors = const {};
      }),
      onSave: _save,
      child: AdminSections(
        sections: [
          SettingsSection(
            title: l.webBrandingTitle,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 16,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  spacing: 10,
                  children: [
                    Text(
                      l.brandingPresets,
                      style: KitText.sm.style(
                        color: MatineeTheme.of(context).mutedForeground,
                        weight: FontWeight.w500,
                      ),
                    ),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final (index, (light, dark)) in presets.indexed)
                          _Swatch(
                            light: light,
                            dark: dark,
                            name: index == 0
                                ? l.webBrandingDefault
                                : '$light / $dark',
                            selected:
                                _light.trim().toLowerCase() == light &&
                                _dark.trim().toLowerCase() == dark,
                            onPressed: () => _edit(() {
                              _light = light;
                              _dark = dark;
                              _errors = const {};
                            }),
                          ),
                      ],
                    ),
                  ],
                ),
                Panel(
                  rows: [
                    _AccentRow(
                      label: l.webBrandingModeLight,
                      value: _light,
                      error: _errors['themeAccents.light'],
                      onChanged: (value) => _edit(() {
                        _light = value;
                        _errors = {..._errors}..remove('themeAccents.light');
                      }),
                    ),
                    _AccentRow(
                      label: l.webBrandingModeDark,
                      value: _dark,
                      error: _errors['themeAccents.dark'],
                      onChanged: (value) => _edit(() {
                        _dark = value;
                        _errors = {..._errors}..remove('themeAccents.dark');
                      }),
                    ),
                  ],
                ),
                for (final MapEntry(:key, :value) in _errors.entries)
                  if (key != 'themeAccents.light' && key != 'themeAccents.dark')
                    Note(value, danger: true),
              ],
            ),
          ),
          SettingsSection(
            title: l.webBrandingBackdropTitle,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 10,
              children: [
                Panel(
                  rows: [
                    SwitchRow(
                      title: l.webBrandingBackdropEnabled,
                      checked: _backdrop.enabled,
                      onChanged: (enabled) => _setBackdrop(enabled: enabled),
                    ),
                    if (_backdrop.enabled) ...[
                      PickerRow(
                        title: l.webBrandingBackdropArtwork,
                        options: [
                          (
                            LoginBackdropArtwork.mixed,
                            l.webBrandingBackdropArtworkMixed,
                          ),
                          (
                            LoginBackdropArtwork.posters,
                            l.webBrandingBackdropArtworkPosters,
                          ),
                          (
                            LoginBackdropArtwork.thumbs,
                            l.webBrandingBackdropArtworkThumbs,
                          ),
                        ],
                        current: _backdrop.artwork,
                        onPicked: (artwork) => _setBackdrop(artwork: artwork),
                      ),
                      _SliderRow(
                        title: l.webBrandingBackdropBlur,
                        value: _backdrop.blur,
                        max: _maxBlur,
                        label: l.webBrandingBackdropBlurValue,
                        onChanged: (blur) => _setBackdrop(blur: blur),
                      ),
                      _SliderRow(
                        title: l.webBrandingBackdropFade,
                        value: _backdrop.fade,
                        max: 100,
                        label: l.webBrandingBackdropFadeValue,
                        onChanged: (fade) => _setBackdrop(fade: fade),
                      ),
                    ],
                  ],
                ),
                Note(l.webBrandingBackdropSource),
                for (final MapEntry(:key, :value) in _errors.entries)
                  if (key.startsWith('loginBackdrop'))
                    Note(value, danger: true),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The most blur the server takes, `LOGIN_BACKDROP_MAX_BLUR` in the
/// contract, which the generated client doesn't carry.
const _maxBlur = 48;

bool _sameBackdrop(LoginBackdrop a, LoginBackdrop b) =>
    a.enabled == b.enabled &&
    a.artwork == b.artwork &&
    a.blur == b.blur &&
    a.fade == b.fade;

/// A whole number from 0 to [max] on a slider, its title and value above.
class _SliderRow extends StatelessWidget {
  const _SliderRow({
    required this.title,
    required this.value,
    required this.max,
    required this.label,
    required this.onChanged,
  });

  final String title;
  final int value;
  final int max;

  /// How the value reads, like "12 px".
  final String Function(String value) label;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 4,
        children: [
          ExcludeSemantics(
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: KitText.base.style(color: colors.foreground),
                  ),
                ),
                Text(
                  label('$value'),
                  style: KitText.sm.style(color: colors.mutedForeground),
                ),
              ],
            ),
          ),
          Slider(
            value: value.toDouble(),
            max: max.toDouble(),
            divisions: max,
            label: title,
            formatValue: (value) => label('${value.round()}'),
            onChanged: (next) {
              if (next.round() != value) onChanged(next.round());
            },
          ),
        ],
      ),
    );
  }
}

/// A preset: the light accent and the dark one, split on a diagonal,
/// ringed when picked.
class _Swatch extends StatelessWidget {
  const _Swatch({
    required this.light,
    required this.dark,
    required this.name,
    required this.selected,
    required this.onPressed,
  });

  final String light;
  final String dark;
  final String name;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return PressIndication(
      onPressed: onPressed,
      label: name,
      selected: selected,
      builder: (context, state) => PressFill(
        width: 40,
        height: 40,
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: Border.all(
            width: 2,
            color: selected
                ? colors.foreground
                : colors.foreground.withValues(
                    alpha: state == PressState.idle ? 0 : .2,
                  ),
          ),
        ),
        child: ClipOval(
          child: CustomPaint(
            painter: _SplitPainter(
              light: _shown(light) ?? colors.accent,
              dark: _shown(dark) ?? colors.accent,
            ),
          ),
        ),
      ),
    );
  }
}

class _SplitPainter extends CustomPainter {
  const _SplitPainter({required this.light, required this.dark});

  final Color light;
  final Color dark;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = dark);
    canvas.drawPath(
      Path()
        ..moveTo(0, 0)
        ..lineTo(size.width, 0)
        ..lineTo(0, size.height)
        ..close(),
      Paint()..color = light,
    );
  }

  @override
  bool shouldRepaint(_SplitPainter old) =>
      old.light != light || old.dark != dark;
}

/// A mode's accent as a settings row: its name, then a compact hex field in
/// the kit's input style, with a dot of the color it names at the field's end.
class _AccentRow extends StatefulWidget {
  const _AccentRow({
    required this.label,
    required this.value,
    required this.error,
    required this.onChanged,
  });

  final String label;
  final String value;
  final String? error;
  final ValueChanged<String> onChanged;

  @override
  State<_AccentRow> createState() => _AccentRowState();
}

class _AccentRowState extends State<_AccentRow> {
  late final _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(_AccentRow old) {
    super.didUpdateWidget(old);
    if (widget.value != _controller.text) _controller.text = widget.value;
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final shown = _shown(widget.value);
    return Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(16, 12, 12, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 16,
        children: [
          // The field says its name itself.
          Expanded(
            child: ExcludeSemantics(
              child: Padding(
                padding: const EdgeInsetsDirectional.only(top: 10),
                child: Text(
                  widget.label,
                  style: KitText.base.style(color: colors.foreground),
                ),
              ),
            ),
          ),
          SizedBox(
            width: 148,
            child: Semantics(
              label: widget.label,
              child: MatineeTextField(
                controller: _controller,
                placeholder: '#rrggbb',
                error: widget.error,
                autocorrect: false,
                trailing: Padding(
                  padding: const EdgeInsetsDirectional.only(end: 10),
                  child: Container(
                    width: 20,
                    height: 20,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: shown,
                      border: Border.all(
                        color: colors.foreground.withValues(alpha: .15),
                      ),
                    ),
                  ),
                ),
                onChanged: widget.onChanged,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
