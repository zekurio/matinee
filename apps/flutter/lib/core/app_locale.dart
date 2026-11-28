import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../l10n/app_localizations.dart';

/// The language the app's words are in, kept on this device: null follows
/// the system, else one of [AppLocalizations.supportedLocales] by its
/// language code. What the player picks as this device's language for
/// subtitles stays the system's, as the web's stays the browser's.
final appLocaleProvider = AsyncNotifierProvider<AppLocaleStore, String?>(
  AppLocaleStore.new,
);

class AppLocaleStore extends AsyncNotifier<String?> {
  static const _key = 'matinee.locale';
  final _preferences = SharedPreferencesAsync();

  @override
  Future<String?> build() async {
    final saved = await _preferences.getString(_key);
    // A language the app no longer has falls back to the system's.
    return appLanguages.contains(saved) ? saved : null;
  }

  /// Picks [language], or the system's with null.
  Future<void> set(String? language) async {
    if (language == null) {
      await _preferences.remove(_key);
    } else {
      await _preferences.setString(_key, language);
    }
    if (ref.mounted) state = AsyncData(language);
  }
}

/// The languages the app has words in, by code.
final appLanguages = [
  for (final locale in AppLocalizations.supportedLocales) locale.languageCode,
];

/// The language the app takes with none picked: the first of the system's
/// that it has, else English, as Flutter's own resolution picks it.
String systemAppLanguage() {
  for (final locale in WidgetsBinding.instance.platformDispatcher.locales) {
    if (appLanguages.contains(locale.languageCode)) return locale.languageCode;
  }
  return 'en';
}
