import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../l10n/app_localizations.dart';
import 'app_locale.dart';

/// The app's words for [language] (or the system's when null), outside a
/// widget build.
AppLocalizations appWords([String? language]) {
  if (language != null && appLanguages.contains(language)) {
    return lookupAppLocalizations(Locale(language));
  }
  final locale = basicLocaleListResolution(
    WidgetsBinding.instance.platformDispatcher.locales,
    AppLocalizations.supportedLocales,
  );
  return lookupAppLocalizations(locale);
}

/// The app's words following [appLocaleProvider], so non-widget code (like
/// desktop dialogs, clipboard toasts, and browser sign-in landing pages)
/// matches the chosen language and tests can override it.
final appWordsProvider = Provider<AppLocalizations>((ref) {
  final chosen = ref.watch(appLocaleProvider).value;
  return appWords(chosen);
});
