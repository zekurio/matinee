import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../api/matinee_api.dart';
import '../../core/app_log.dart' show textSharerProvider;
import '../../core/permissions.dart';
import '../../core/session.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/actions.dart' show mediaChangesProvider;
import '../../query/failure_view.dart';
import '../../query/refresh.dart';
import '../../router.dart';
import '../settings/settings_screen.dart' show SettingsPage;
import '../shell/offline_note.dart';
import '../statistics/statistics_screen.dart' show statisticsPermissions;
import 'profile_data.dart';
import 'profile_sections.dart';

/// The profile page, which each tab header's avatar opens over the tabs: who's
/// signed in, with Edit and Share, their favorites, their statistics, and
/// what they watched last.
/// Their requests are on Explore, and switching server or account and
/// signing out are in Settings. Offline it's the person alone, since the
/// rest is the server's.
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  /// Back to the tab the avatar was on. A deep link has no page under the
  /// profile, so that goes Home instead.
  void _back(BuildContext context) {
    if (context.canPop()) {
      context.pop();
    } else {
      context.go(Routes.home);
    }
  }

  /// Back on the tab, favorites and statistics may have moved on.
  void _returned(String username) {
    ref
      ..invalidate(profileProvider(username))
      ..invalidate(statsProvider);
  }

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    final auth = ref.watch(authStateProvider);
    final user = switch (auth) {
      SignedIn(:final user) || Offline(:final user) => user,
      _ => null,
    };
    if (user == null) return ColoredBox(color: colors.background);
    ref.listen(mediaChangesProvider, (_, _) => _returned(user.username));
    final offline = auth is Offline;
    final desktop = PageGutter.isDesktop(context);
    final l = AppLocalizations.of(context);
    final sections = offline
        ? [
            ProfileHeader(
              name: user.name,
              username: user.username,
              avatarUrl: user.avatarUrl,
              isAdmin: user.isAdmin,
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: OfflineNote(message: l.profileOffline),
            ),
          ]
        : _online(context, user, desktop: desktop);
    if (desktop) {
      return ReturnWatcher(
        path: Routes.profile,
        onReturn: () => _returned(user.username),
        child: ColoredBox(
          color: colors.background,
          child: ProfileColumn(sections: sections),
        ),
      );
    }
    return ReturnWatcher(
      path: Routes.profile,
      onReturn: () => _returned(user.username),
      child: PageFrame(
        title: l.tabProfile,
        backLabel: l.commonBack,
        onBack: () => _back(context),
        actions: [
          if (!offline && canAny(user, statisticsPermissions))
            PageBarButton(
              icon: Lucide.activity,
              label: l.webStatsTitle,
              onPressed: () => context.push(Routes.statistics),
            ),
          PageBarButton(
            icon: Lucide.settings,
            label: l.shellSettings,
            onPressed: () => context.push(Routes.settings),
          ),
        ],
        child: ProfileColumn(sections: sections),
      ),
    );
  }

  List<Widget> _online(
    BuildContext context,
    User user, {
    required bool desktop,
  }) {
    final l = AppLocalizations.of(context);
    final profile = ref.watch(profileProvider(user.username));
    final loaded = profile.value;
    final origin = desktop ? ref.watch(activeServerProvider) : null;
    final header = ProfileHeader(
      name: user.name,
      username: user.username,
      avatarUrl: user.avatarUrl,
      isAdmin: user.isAdmin,
      joined: loaded?.user.createdAt,
      actions: desktop && loaded != null
          ? _profileActionButtons(context, ref, user, origin)
          : const [],
    );
    if (loaded == null) {
      return [
        header,
        if (profile.hasError && !profile.isLoading)
          FailureState(
            title: l.profileLoadFailed,
            error: profile.error!,
            onRetry: () => ref.invalidate(profileProvider(user.username)),
          )
        else
          SizedBox(
            height: 120,
            child: LoadingState(label: l.loadingInProgress),
          ),
      ];
    }
    final recent = loaded.recent ?? const <WatchedEntry>[];
    return [
      header,
      if (!desktop) _ProfileActions(user: user),
      ProfileFavoritesRail(
        favorites: loaded.favorites ?? const <Favorite>[],
        onSeeAll: () => context.push(Routes.favorites),
        emptyTitle: l.favoritesEmpty,
        emptyHint: l.favoritesEmptyHint,
        private: !loaded.sharing.favorites,
      ),
      ProfileStatistics(
        username: user.username,
        name: user.name,
        self: true,
        private: !loaded.sharing.stats,
      ),
      if (recent.isNotEmpty)
        ProfileRecentRail(
          entries: recent,
          onSeeAll: () => context.push(Routes.recent),
        ),
    ];
  }
}

/// Edit profile and Share buttons for [user], used inline in [ProfileHeader]
/// on a desktop and in a full-width row beneath it on a phone.
List<Widget> _profileActionButtons(
  BuildContext context,
  WidgetRef ref,
  User user,
  String? origin,
) {
  final l = AppLocalizations.of(context);
  return [
    if (can(user, Permission.accountUpdate))
      MatineeButton(
        look: ButtonLook.secondary,
        leading: Lucide.pencil,
        onPressed: () =>
            context.push(Routes.settingsPage(SettingsPage.account.key)),
        child: Text(l.profileEdit),
      ),
    if (origin != null)
      MatineeButton(
        look: ButtonLook.secondary,
        leading: Lucide.share,
        onPressed: () => unawaited(
          ref.read(textSharerProvider)(
            l.profileShareTitle(user.name),
            Uri.parse(origin)
                .resolve('/profiles/${Uri.encodeComponent(user.username)}')
                .toString(),
          ),
        ),
        child: Text(l.profileShare),
      ),
  ];
}

/// Under one's own name: Edit, which opens Account in Settings, and Share,
/// which hands the profile's address on the server to the system's share
/// sheet. Only people with an account there can open it.
class _ProfileActions extends ConsumerWidget {
  const _ProfileActions({required this.user});

  final User user;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final origin = ref.watch(activeServerProvider);
    final buttons = _profileActionButtons(context, ref, user, origin);
    if (buttons.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Row(
        spacing: 8,
        children: [for (final button in buttons) Expanded(child: button)],
      ),
    );
  }
}
