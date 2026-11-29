import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/matinee_api.dart';
import '../../core/failure_text.dart';
import '../../core/session.dart';
import '../../core/toasts.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';

/// The account's playback preferences, which every device of the account
/// plays by, as the phone's Playback page and the TV's settings save them.

/// The signed-in account's preferences, or the defaults offline and signed
/// out.
PlaybackPreferences accountPlayback(WidgetRef ref) =>
    switch (ref.watch(authStateProvider)) {
      SignedIn(:final user) => user.playback ?? defaultPlaybackPreferences,
      _ => defaultPlaybackPreferences,
    };

/// Saves [preferences] and takes the account the server sends back.
Future<void> savePlaybackPreferences(
  WidgetRef ref,
  AppLocalizations l,
  PlaybackPreferences preferences,
) async {
  final api = ref.read(apiProvider);
  final toasts = ref.read(toastProvider);
  final session = ref.read(sessionProvider.notifier);
  try {
    if (api == null) throw StateError('signed out');
    session.updateUser(await api.account.playback.setPreferences(preferences));
  } on Object catch (error) {
    unawaited(
      toasts.show(
        l.playerErrorSavePreferences,
        description: describeFailure(l, error),
        kind: ToastKind.error,
      ),
    );
  }
}

/// [p] with the fields given changed. A language takes a function, since
/// null is a choice of its own.
PlaybackPreferences withPlayback(
  PlaybackPreferences p, {
  String? Function()? audioLanguage,
  String? subtitleMode,
  String? Function()? subtitleLanguage,
  bool? rememberSubtitles,
  bool? rememberAudio,
  int? skipBack,
  int? skipForward,
}) => PlaybackPreferences(
  audioLanguage: audioLanguage == null ? p.audioLanguage : audioLanguage(),
  subtitleMode: subtitleMode ?? p.subtitleMode,
  subtitleLanguage: subtitleLanguage == null
      ? p.subtitleLanguage
      : subtitleLanguage(),
  rememberSubtitles: rememberSubtitles ?? p.rememberSubtitles,
  rememberAudio: rememberAudio ?? p.rememberAudio,
  skipBackSeconds: skipBack ?? p.skipBackSeconds,
  skipForwardSeconds: skipForward ?? p.skipForwardSeconds,
);

/// Saves whether shows list their specials with their seasons, which the
/// server applies to what it lists.
Future<void> saveShowSpecials(
  WidgetRef ref,
  AppLocalizations l,
  bool on,
) async {
  final api = ref.read(apiProvider);
  final toasts = ref.read(toastProvider);
  final session = ref.read(sessionProvider.notifier);
  try {
    if (api == null) throw StateError('signed out');
    session.updateUser(
      await api.account.library.setPreferences(showSpecials: on),
    );
  } on Object catch (error) {
    unawaited(
      toasts.show(
        l.playbackSpecialsFailed,
        description: describeFailure(l, error),
        kind: ToastKind.error,
      ),
    );
  }
}

/// Saves how many days a show not played stays in Next Up, 0 for no limit,
/// which the server applies to Next Up.
Future<void> saveNextUpDays(WidgetRef ref, AppLocalizations l, int days) async {
  final api = ref.read(apiProvider);
  final toasts = ref.read(toastProvider);
  final session = ref.read(sessionProvider.notifier);
  try {
    if (api == null) throw StateError('signed out');
    session.updateUser(
      await api.account.library.setPreferences(nextUpDays: days),
    );
  } on Object catch (error) {
    unawaited(
      toasts.show(
        l.playbackNextUpDaysFailed,
        description: describeFailure(l, error),
        kind: ToastKind.error,
      ),
    );
  }
}

/// The days in Next Up to offer, each with its label: the server's choices,
/// with [current] too when it isn't one, fewest first and no limit, 0, last.
List<(int, String)> nextUpDayChoices(
  AppLocalizations l,
  PlaybackOptions? options,
  int current,
) {
  final days = {...?options?.nextUpDays, current};
  final limited = days.where((day) => day > 0).toList()..sort();
  return [
    for (final day in limited) (day, l.playbackNextUpDaysOption(day)),
    if (days.contains(0)) (0, l.playbackNextUpDaysUnlimited),
  ];
}

/// The skip lengths to offer, [current] among them when it isn't a step.
List<int> skipChoices(PlaybackOptions? options, int current) =>
    {...?options?.skipSteps, current}.toList()..sort();
