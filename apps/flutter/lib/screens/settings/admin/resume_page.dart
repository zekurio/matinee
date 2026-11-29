import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' show NumberFormat;

import '../../../api/matinee_api.dart';
import '../../../core/session.dart';
import '../../../l10n/app_localizations.dart';
import '../settings_rows.dart';
import 'admin_data.dart';
import 'admin_parts.dart';

/// When stopping a video leaves a resume point and when it counts as
/// watched, as the web's resume panel: Jellyfin's three resume settings,
/// which the server applies to every player's reports. The fields save
/// together from the save bar; the server checks them on a save.
class ResumePage extends ConsumerWidget {
  const ResumePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final data = ref.watch(resumeProvider);
    final saved = data.value;
    if (saved == null) {
      return AdminPage(
        title: l.settingsAdminResume,
        child: adminBody(
          context,
          data,
          onRetry: () => ref.invalidate(resumeProvider),
          loaded: (_) => const SizedBox(),
        ),
      );
    }
    return _ResumeForm(saved: saved);
  }
}

class _ResumeForm extends ConsumerStatefulWidget {
  const _ResumeForm({required this.saved});

  final ResumeSettings saved;

  @override
  ConsumerState<_ResumeForm> createState() => _ResumeFormState();
}

/// The three fields as typed, since a number is only one once it parses.
typedef _Draft = ({String minPercent, String maxPercent, String minDuration});

class _ResumeFormState extends ConsumerState<_ResumeForm> {
  late _Draft _draft = _of(widget.saved);

  /// A save brings the settings back as the server has them, and the form
  /// starts again from there.
  @override
  void didUpdateWidget(_ResumeForm old) {
    super.didUpdateWidget(old);
    if (!identical(widget.saved, old.saved)) _draft = _of(widget.saved);
  }

  _Draft _of(ResumeSettings settings) {
    final format = NumberFormat('0.######', 'en');
    return (
      minPercent: format.format(settings.minPercent),
      maxPercent: format.format(settings.maxPercent),
      minDuration: '${settings.minDurationSeconds}',
    );
  }

  static double? _number(String text) =>
      double.tryParse(text.trim().replaceAll(',', '.'));

  static int? _whole(String text) => int.tryParse(text.trim());

  /// The draft as settings, or null while a field isn't a number.
  ResumeSettings? get _settings {
    final min = _number(_draft.minPercent);
    final max = _number(_draft.maxPercent);
    final duration = _whole(_draft.minDuration);
    if (min == null || max == null || duration == null) return null;
    return ResumeSettings(
      minPercent: min,
      maxPercent: max,
      minDurationSeconds: duration,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final saved = widget.saved;
    final settings = _settings;
    final dirty =
        settings == null ||
        settings.minPercent != saved.minPercent ||
        settings.maxPercent != saved.maxPercent ||
        settings.minDurationSeconds != saved.minDurationSeconds;
    void edit(_Draft next) => setState(() => _draft = next);
    // The server says what's out of range, in the words of the contract.
    String? error(String text, {bool whole = false}) {
      if (_number(text) == null) return l.adminEnterNumber;
      if (whole && _whole(text) == null) return l.webValidationResumeSeconds;
      return null;
    }

    return SaveBarPage(
      title: l.settingsAdminResume,
      dirty: dirty,
      canSave: settings != null,
      onReset: () => setState(() => _draft = _of(saved)),
      onSave: () async {
        final api = ref.read(apiProvider);
        if (api == null || settings == null) return;
        await api.admin.resume.update(settings);
        if (mounted) await reread(ref, resumeProvider.future);
      },
      child: AdminSections(
        sections: [
          SettingsSection(
            title: l.webResumeTitle,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 12,
              children: [
                Note(l.webResumeDescription),
                Panel(
                  rows: [
                    TextRow(
                      label: l.webResumeMinPercent,
                      value: _draft.minPercent,
                      hint: l.webResumeMinPercentHint,
                      error: error(_draft.minPercent),
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      onChanged: (value) => edit((
                        minPercent: value,
                        maxPercent: _draft.maxPercent,
                        minDuration: _draft.minDuration,
                      )),
                    ),
                    TextRow(
                      label: l.webResumeMaxPercent,
                      value: _draft.maxPercent,
                      hint: l.webResumeMaxPercentHint,
                      error: error(_draft.maxPercent),
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      onChanged: (value) => edit((
                        minPercent: _draft.minPercent,
                        maxPercent: value,
                        minDuration: _draft.minDuration,
                      )),
                    ),
                    TextRow(
                      label: l.webResumeMinDuration,
                      value: _draft.minDuration,
                      hint: l.webResumeMinDurationHint,
                      error: error(_draft.minDuration, whole: true),
                      keyboardType: TextInputType.number,
                      onChanged: (value) => edit((
                        minPercent: _draft.minPercent,
                        maxPercent: _draft.maxPercent,
                        minDuration: value,
                      )),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
