import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../api/matinee_api.dart';
import '../../../core/failure_text.dart';
import '../../../core/session.dart';
import '../../../kit/kit.dart';
import '../../../l10n/app_localizations.dart';
import '../../../l10n/server_text.dart';
import '../settings_rows.dart';
import 'admin_data.dart';
import 'admin_parts.dart';

/// Metadata provider API keys (TMDB and TheTVDB), matching the web app's
/// Settings -> Metadata panel. Saved overrides take effect immediately on the
/// server without a restart; clearing one falls back to the environment.
class MetadataPage extends ConsumerWidget {
  const MetadataPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final data = ref.watch(metadataSettingsProvider);
    final saved = data.value;
    if (saved == null) {
      return AdminPage(
        title: l.settingsAdminMetadata,
        child: adminBody(
          context,
          data,
          onRetry: () => ref.invalidate(metadataSettingsProvider),
          loaded: (_) => const SizedBox(),
        ),
      );
    }
    return _MetadataForm(saved: saved);
  }
}

class _MetadataForm extends ConsumerStatefulWidget {
  const _MetadataForm({required this.saved});

  final MetadataSettings saved;

  @override
  ConsumerState<_MetadataForm> createState() => _MetadataFormState();
}

class _MetadataFormState extends ConsumerState<_MetadataForm> {
  String _tmdbApiKey = '';
  bool _dropTmdb = false;
  String _tvdbApiKey = '';
  bool _dropTvdb = false;
  String _tvdbPin = '';
  bool _dropTvdbPin = false;

  bool _testingTmdb = false;
  bool _testingTvdb = false;
  MetadataProviderTestResult? _tmdbResult;
  MetadataProviderTestResult? _tvdbResult;

  @override
  void didUpdateWidget(_MetadataForm old) {
    super.didUpdateWidget(old);
    if (identical(widget.saved, old.saved)) return;
    _restart();
  }

  void _restart() {
    _tmdbApiKey = '';
    _dropTmdb = false;
    _tvdbApiKey = '';
    _dropTvdb = false;
    _tvdbPin = '';
    _dropTvdbPin = false;
    _tmdbResult = null;
    _tvdbResult = null;
  }

  Explicit<String>? _explicit(String value, bool drop) {
    final trimmed = value.trim();
    if (trimmed.isNotEmpty) return Explicit(trimmed);
    if (drop) return const Explicit(null);
    return null;
  }

  Explicit<String>? get _tmdbChange => _explicit(_tmdbApiKey, _dropTmdb);
  Explicit<String>? get _tvdbChange => _explicit(_tvdbApiKey, _dropTvdb);
  Explicit<String>? get _tvdbPinChange => _explicit(_tvdbPin, _dropTvdbPin);

  bool get _dirty =>
      _tmdbChange != null || _tvdbChange != null || _tvdbPinChange != null;

  Future<void> _save() async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    await api.metadata.updateSettings(
      MetadataSettingsUpdate(
        tmdbApiKey: _tmdbChange,
        tvdbApiKey: _tvdbChange,
        tvdbPin: _tvdbPinChange,
      ),
    );
    if (!mounted) return;
    ref.invalidate(metadataProvidersProvider);
    await reread(ref, metadataSettingsProvider.future);
  }

  Future<void> _test(String provider) async {
    final api = ref.read(apiProvider);
    if (api == null) return;
    final l = AppLocalizations.of(context);
    setState(() {
      if (provider == 'tmdb') {
        _testingTmdb = true;
        _tmdbResult = null;
      } else {
        _testingTvdb = true;
        _tvdbResult = null;
      }
    });
    MetadataProviderTestResult outcome;
    try {
      if (provider == 'tmdb') {
        final key = _tmdbApiKey.trim();
        outcome = await api.metadata.testProvider(
          'tmdb',
          apiKey: key.isEmpty ? null : key,
        );
      } else {
        final key = _tvdbApiKey.trim();
        final pin = _tvdbPin.trim();
        outcome = await api.metadata.testProvider(
          'tvdb',
          apiKey: key.isEmpty ? null : key,
          pin: pin.isNotEmpty
              ? Explicit(pin)
              : _dropTvdbPin
              ? const Explicit(null)
              : null,
        );
      }
    } on Object catch (error) {
      outcome = MetadataProviderTestResult(
        ok: false,
        message: describeFailure(l, error),
      );
    }
    if (!mounted) return;
    setState(() {
      if (provider == 'tmdb') {
        _testingTmdb = false;
        _tmdbResult = outcome;
      } else {
        _testingTvdb = false;
        _tvdbResult = outcome;
      }
    });
  }

  String _sourceLabel(AppLocalizations l, String source) => switch (source) {
    'saved' => l.webMetadataSettingsSourceSaved,
    'env' => l.webMetadataSettingsSourceEnv,
    _ => l.webMetadataSettingsSourceNone,
  };

  Widget _secretRow({
    required AppLocalizations l,
    required KitColors colors,
    required String label,
    required String value,
    required bool dropping,
    required String source,
    required bool hasEnv,
    required String envVar,
    required String emptyPlaceholder,
    required ValueChanged<String> onChanged,
    required VoidCallback onToggleDrop,
  }) {
    final savedHere = source == 'saved' && !dropping;
    final fromEnv = source == 'env' || (dropping && hasEnv);
    final placeholder = savedHere
        ? l.webMetadataSettingsKeySaved
        : fromEnv
        ? l.webMetadataSettingsKeyFromEnv(envVar)
        : emptyPlaceholder;
    final hint = dropping
        ? hasEnv
              ? l.webMetadataSettingsKeyEnvApplies(envVar)
              : l.webMetadataSettingsKeyRemoved
        : null;
    return TextRow(
      label: label,
      value: value,
      secret: true,
      placeholder: placeholder,
      hint: hint,
      onChanged: onChanged,
      trailing: source == 'saved' && value.isEmpty
          ? RoundIconButton(
              icon: dropping ? Lucide.rotateCcw : Lucide.trash,
              label: dropping
                  ? l.webMetadataSettingsKeyKeep
                  : hasEnv
                  ? l.webMetadataSettingsKeyUseEnv
                  : l.webMetadataSettingsKeyRemove,
              background: const Color(0x00000000),
              color: dropping ? colors.mutedForeground : colors.danger,
              onPressed: onToggleDrop,
            )
          : null,
    );
  }

  Widget _feedback(
    AppLocalizations l,
    KitColors colors,
    MetadataProviderTestResult? result,
  ) {
    if (result == null) return const SizedBox.shrink();
    final text = result.message.serverWords(l);
    if (!result.ok) return Note(text, danger: true);
    return Row(
      spacing: 6,
      children: [
        KitIcon(Lucide.circleCheck, size: 16, color: colors.success),
        Expanded(
          child: Text(
            text,
            style: KitText.sm.style(color: colors.mutedForeground),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final saved = widget.saved;
    return SaveBarPage(
      title: l.settingsAdminMetadata,
      dirty: _dirty,
      onReset: () => setState(_restart),
      onSave: _save,
      child: AdminSections(
        sections: [
          SettingsSection(
            title: 'TMDB',
            action: SectionAction(
              icon: Lucide.plugZap,
              label: l.webMetadataSettingsTest,
              onPressed: _testingTmdb ? null : () => unawaited(_test('tmdb')),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 8,
              children: [
                Note(l.webMetadataSettingsTmdbNote),
                Panel(
                  rows: [
                    ValueRow(
                      title: 'TMDB',
                      value: _sourceLabel(l, saved.tmdbSource),
                    ),
                    _secretRow(
                      l: l,
                      colors: colors,
                      label: l.webMetadataSettingsTmdbApiKey,
                      value: _tmdbApiKey,
                      dropping: _dropTmdb,
                      source: saved.tmdbSource,
                      hasEnv: saved.tmdbHasEnv,
                      envVar: 'MATINEE_TMDB_API_KEY',
                      emptyPlaceholder: l.webMetadataSettingsTmdbPlaceholder,
                      onChanged: (next) => setState(() {
                        _tmdbApiKey = next;
                        if (next.isNotEmpty) _dropTmdb = false;
                        _tmdbResult = null;
                      }),
                      onToggleDrop: () => setState(() {
                        _dropTmdb = !_dropTmdb;
                        _tmdbResult = null;
                      }),
                    ),
                  ],
                ),
                _feedback(l, colors, _tmdbResult),
              ],
            ),
          ),
          SettingsSection(
            title: 'TheTVDB',
            action: SectionAction(
              icon: Lucide.plugZap,
              label: l.webMetadataSettingsTest,
              onPressed: _testingTvdb ? null : () => unawaited(_test('tvdb')),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 8,
              children: [
                Note(l.webMetadataSettingsTvdbNote),
                Panel(
                  rows: [
                    ValueRow(
                      title: 'TheTVDB',
                      value: _sourceLabel(l, saved.tvdbSource),
                    ),
                    _secretRow(
                      l: l,
                      colors: colors,
                      label: l.webMetadataSettingsTvdbApiKey,
                      value: _tvdbApiKey,
                      dropping: _dropTvdb,
                      source: saved.tvdbSource,
                      hasEnv: saved.tvdbHasEnv,
                      envVar: 'MATINEE_TVDB_API_KEY',
                      emptyPlaceholder: l.webMetadataSettingsTvdbPlaceholder,
                      onChanged: (next) => setState(() {
                        _tvdbApiKey = next;
                        if (next.isNotEmpty) _dropTvdb = false;
                        _tvdbResult = null;
                      }),
                      onToggleDrop: () => setState(() {
                        _dropTvdb = !_dropTvdb;
                        _tvdbResult = null;
                      }),
                    ),
                    _secretRow(
                      l: l,
                      colors: colors,
                      label: l.webMetadataSettingsTvdbPin,
                      value: _tvdbPin,
                      dropping: _dropTvdbPin,
                      source: saved.tvdbPinSource,
                      hasEnv: saved.tvdbPinHasEnv,
                      envVar: 'MATINEE_TVDB_PIN',
                      emptyPlaceholder: l.webMetadataSettingsTvdbPinPlaceholder,
                      onChanged: (next) => setState(() {
                        _tvdbPin = next;
                        if (next.isNotEmpty) _dropTvdbPin = false;
                        _tvdbResult = null;
                      }),
                      onToggleDrop: () => setState(() {
                        _dropTvdbPin = !_dropTvdbPin;
                        _tvdbResult = null;
                      }),
                    ),
                  ],
                ),
                _feedback(l, colors, _tvdbResult),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
