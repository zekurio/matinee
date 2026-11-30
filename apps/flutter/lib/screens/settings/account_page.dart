import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../api/matinee_api.dart';
import '../../core/failure_text.dart';
import '../../core/permissions.dart';
import '../../core/session.dart';
import '../../core/toasts.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../query/failure_view.dart';
import '../../query/refresh.dart';
import '../../query/server_data.dart';
import '../../router.dart';
import 'account_profile.dart';
import 'account_sign_in.dart';
import 'account_tokens.dart';
import 'admin/admin_data.dart' show authConfigProvider;
import 'admin/admin_parts.dart' show relativeTime;
import 'devices.dart';
import 'settings_rows.dart';
import 'settings_screen.dart';

/// The places the account is signed in.
final accountSessionsProvider = serverQuery(
  (api) => api.account.sessions.list(),
);

/// A little more than the server's poll interval for devices signing in
/// with a code: a device approved from here gets its session on its next
/// poll, up to five seconds after.
const devicePoll = Duration(seconds: 6);

/// Settings, Account: the profile, who may see it, its passkeys and linked
/// single sign-on account, signing in another device, the places the
/// account is signed in, and its API tokens. Switching server
/// or account and signing out are on the profile.
class AccountPage extends ConsumerStatefulWidget {
  const AccountPage({super.key});

  @override
  ConsumerState<AccountPage> createState() => _AccountPageState();
}

class _AccountPageState extends ConsumerState<AccountPage> {
  Timer? _again;

  @override
  void dispose() {
    _again?.cancel();
    super.dispose();
  }

  /// Back from signing in a device: show it, and ask once more after the
  /// device's next poll.
  void _returned() {
    ref.invalidate(accountSessionsProvider);
    _again?.cancel();
    _again = Timer(devicePoll, () {
      if (mounted) ref.invalidate(accountSessionsProvider);
    });
  }

  Future<void> _signOut(Session session) async {
    final l = AppLocalizations.of(context);
    final api = ref.read(apiProvider);
    final toasts = ref.read(toastProvider);
    final name = sessionName(session, l);
    final yes = await ConfirmDialog.show(
      context,
      title: l.accountSessionsSignOutTitle(name),
      description: l.accountSessionsSignOutDescription,
      confirmLabel: l.accountSessionsSignOut,
      cancelLabel: l.commonCancel,
      destructive: true,
    );
    if (!yes || !mounted) return;
    try {
      if (api == null) throw const NotConnected();
      await api.account.sessions.revoke(session.id);
      if (mounted) ref.invalidate(accountSessionsProvider);
      unawaited(
        toasts.show(l.accountSessionsSignedOut(name), kind: ToastKind.success),
      );
    } on Object catch (error) {
      unawaited(
        toasts.show(
          l.accountSessionsSignOutFailed,
          description: describeFailure(l, error),
          kind: ToastKind.error,
        ),
      );
    }
  }

  Future<void> _signOutOthers() async {
    final l = AppLocalizations.of(context);
    final api = ref.read(apiProvider);
    final toasts = ref.read(toastProvider);
    final yes = await ConfirmDialog.show(
      context,
      title: l.accountSessionsSignOutOthersTitle,
      description: l.accountSessionsSignOutOthersDescription,
      confirmLabel: l.accountSessionsSignOutOthersConfirm,
      cancelLabel: l.commonCancel,
      destructive: true,
    );
    if (!yes || !mounted) return;
    try {
      if (api == null) throw const NotConnected();
      final result = await api.account.sessions.revokeOthers();
      ref.invalidate(accountSessionsProvider);
      unawaited(
        toasts.show(
          l.accountSessionsSignedOutCount(result.revoked),
          kind: ToastKind.success,
        ),
      );
    } on Object catch (error) {
      unawaited(
        toasts.show(
          l.accountSessionsSignOutOthersFailed,
          description: describeFailure(l, error),
          kind: ToastKind.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final auth = ref.watch(authStateProvider);
    final user = auth is SignedIn ? auth.user : null;
    final sessions = ref.watch(accountSessionsProvider);
    final list = sessions.value;
    final others = list?.any((session) => !session.current) ?? false;
    final config = ref.watch(authConfigProvider).value;
    final oidc = config?.oidc;
    return ReturnWatcher(
      path: Routes.settingsPage(SettingsPage.account.key),
      onReturn: _returned,
      child: SettingsScaffold(
        title: l.settingsPageAccount,
        sections: [
          if (user != null && can(user, Permission.accountUpdate)) ...[
            AccountProfileSection(user: user),
            AccountSharingSection(user: user),
          ],
          if (user != null &&
              (config?.passkeys ?? false) &&
              can(user, Permission.passkeyRead))
            AccountPasskeysSection(
              user: user,
              oidcEnabled: oidc != null,
              hasActivePassword:
                  (config?.passwords ?? false) && user.hasPassword,
            ),
          if (user != null &&
              oidc != null &&
              can(user, Permission.oidcAccountRead))
            AccountOidcSection(user: user, provider: oidc.displayName),
          Panel(
            rows: [
              LinkRow(
                icon: Lucide.scanQrCode,
                title: l.linkTitle,
                onPressed: () => context.push(Routes.linkDevice),
              ),
            ],
          ),
          SettingsSection(
            title: l.accountSessionsTitle,
            action:
                list != null &&
                    others &&
                    user != null &&
                    can(user, Permission.sessionDelete)
                ? SectionAction(
                    icon: Lucide.logOut,
                    label: l.accountSessionsSignOutOthersConfirm,
                    onPressed: _signOutOthers,
                  )
                : null,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 12,
              children: [
                if (list != null)
                  for (final session in list)
                    SessionRow(
                      session: session,
                      onSignOut:
                          user != null &&
                              can(user, Permission.sessionDelete) &&
                              !session.current
                          ? () => _signOut(session)
                          : null,
                    )
                else if (sessions.hasError)
                  FailureState(
                    title: l.accountSessionsFailed,
                    error: sessions.error!,
                    onRetry: () => ref.invalidate(accountSessionsProvider),
                  )
                else
                  Text(
                    '…',
                    style: KitText.sm.style(color: colors.mutedForeground),
                  ),
              ],
            ),
          ),
          if (user != null && can(user, Permission.apiTokenRead))
            AccountApiTokensSection(user: user),
        ],
      ),
    );
  }
}

/// What a session in the list is called: the device's name, the browser,
/// or the kind of app.
String sessionName(Session session, AppLocalizations l) =>
    session.deviceName ??
    session.browser ??
    switch (session.platform) {
      final platform? => l.accountDeviceApp(platformLabel(platform)),
      null => l.accountDeviceBrowser,
    };

/// When [session] was last used: this device now, and the others as near
/// as the server knows, which moves a session's last-seen time at most
/// hourly.
String sessionLastActive(Session session, AppLocalizations l) {
  if (session.current) return l.accountSessionsActiveNow;
  final seen = DateTime.tryParse(session.lastSeenAt);
  if (seen == null) return l.accountSessionsActive(session.lastSeenAt);
  if (DateTime.now().difference(seen) < const Duration(hours: 1)) {
    return l.accountSessionsActiveLastHour;
  }
  return l.accountSessionsActive(relativeTime(l, seen));
}

/// A session as a card: what it runs on, its name, this device's marked,
/// when it was last used and signed in, and signing out any but this one.
class SessionRow extends StatelessWidget {
  const SessionRow({super.key, required this.session, required this.onSignOut});

  final Session session;

  /// Null for an account that may not sign another session out, or for
  /// this device.
  final VoidCallback? onSignOut;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final name = sessionName(session, l);
    final signedIn = DateTime.tryParse(session.createdAt)?.toLocal();
    final detail = [
      // A named device still says what it is; an unnamed one is named
      // after it already.
      if ((session.platform, session.deviceName) case (final platform?, _?))
        l.accountDeviceApp(platformLabel(platform)),
      sessionLastActive(session, l),
      l.accountSessionsSignedIn(
        signedIn == null
            ? '—'
            : DateFormat.yMMMd(l.localeName).format(signedIn),
      ),
    ].join(' · ');
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: KitRadius.panel,
        border: Border.all(color: colors.border),
      ),
      child: Row(
        spacing: 14,
        children: [
          Container(
            width: 40,
            height: 40,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: colors.secondary,
              borderRadius: const BorderRadius.all(Radius.circular(10)),
            ),
            child: KitIcon(
              platformIcon(session.platform),
              color: colors.mutedForeground,
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  spacing: 8,
                  children: [
                    Flexible(
                      child: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.base.style(color: colors.foreground),
                      ),
                    ),
                    if (session.current)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: colors.secondary,
                          borderRadius: KitRadius.pill,
                        ),
                        child: Text(
                          l.accountSessionsThisDevice,
                          style: KitText.px11.style(
                            color: colors.foreground,
                            weight: FontWeight.w500,
                          ),
                        ),
                      ),
                  ],
                ),
                Text(
                  detail,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: KitText.px13.style(color: colors.mutedForeground),
                ),
              ],
            ),
          ),
          if (onSignOut case final signOut?)
            RoundIconButton(
              icon: Lucide.logOut,
              label: l.accountSessionsSignOutNamed(name),
              size: 40,
              iconSize: 18,
              background: const Color(0x00000000),
              onPressed: signOut,
            ),
        ],
      ),
    );
  }
}
