import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../api/matinee_api.dart';
import '../../core/failure_text.dart';
import '../../core/link_opener.dart';
import '../../core/permissions.dart';
import '../../core/session.dart';
import '../../core/toasts.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../query/failure_view.dart';
import '../../query/server_data.dart';
import 'admin/admin_parts.dart' show relativeTime;
import 'settings_rows.dart';

/// The account's passkeys.
final accountPasskeysProvider = serverQuery(
  (api) => api.account.passkeys.list(),
);

/// The single sign-on account linked to this one, or null.
final accountOidcProvider = serverQuery((api) => api.account.oidc.get());

/// The web's Account settings on the server in use, where the browser adds
/// a passkey and links a single sign-on account: both need the browser's
/// own session, a passkey prompt for the server's address, and the
/// provider's sign-in page.
Uri? _webAccountPage(WidgetRef ref) => switch (ref.read(activeServerProvider)) {
  final origin? => Uri.parse(origin).resolve('/settings/account'),
  null => null,
};

/// Opens the web's Account settings in the browser, then asks again for
/// what may have changed there once the person comes back.
Future<void> _openInBrowser(WidgetRef ref) async {
  final page = _webAccountPage(ref);
  if (page == null) return;
  await ref.read(linkOpenerProvider)(page);
  ref
    ..invalidate(accountPasskeysProvider)
    ..invalidate(accountOidcProvider);
}

String _date(AppLocalizations l, String at) => switch (DateTime.tryParse(at)) {
  final DateTime time => DateFormat.yMMMd(l.localeName).format(time.toLocal()),
  null => at,
};

/// Settings, Account, Passkeys: the account's passkeys, each with when it
/// was last used or added, and removing one but the last way to sign in.
/// Adding one happens in the browser, as signing in does.
class AccountPasskeysSection extends ConsumerWidget {
  const AccountPasskeysSection({
    super.key,
    required this.user,
    required this.oidcEnabled,
    required this.hasActivePassword,
  });

  final User user;

  /// Whether the server has single sign-on, which may be another way in.
  final bool oidcEnabled;

  /// Whether the account has a password while passwords are enabled.
  final bool hasActivePassword;

  Future<void> _remove(
    BuildContext context,
    WidgetRef ref,
    Passkey passkey,
  ) async {
    final l = AppLocalizations.of(context);
    final api = ref.read(apiProvider);
    final toasts = ref.read(toastProvider);
    final name = passkey.name;
    final yes = await ConfirmDialog.show(
      context,
      title: name == null
          ? l.accountPasskeysRemoveTitleUnnamed
          : l.accountPasskeysRemoveTitle(name),
      description: l.accountPasskeysRemoveDescription,
      confirmLabel: l.accountPasskeysRemove,
      cancelLabel: l.commonCancel,
      destructive: true,
    );
    if (!yes) return;
    try {
      if (api == null) throw const NotConnected();
      await api.account.passkeys.remove(passkey.id);
      ref.invalidate(accountPasskeysProvider);
      unawaited(toasts.show(l.accountPasskeysRemoved, kind: ToastKind.success));
    } on Object catch (error) {
      unawaited(
        toasts.show(
          l.accountPasskeysRemoveFailed,
          description: describeFailure(l, error),
          kind: ToastKind.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final passkeys = ref.watch(accountPasskeysProvider);
    final linked = oidcEnabled && can(user, Permission.oidcAccountRead)
        ? ref.watch(accountOidcProvider).value
        : null;
    final list = passkeys.value;
    // The server refuses to remove the last way to sign in, so the button
    // isn't offered for it.
    final methods =
        (list?.length ?? 0) +
        (hasActivePassword ? 1 : 0) +
        (linked?.signsIn ?? false ? 1 : 0);
    final removable = can(user, Permission.passkeyDelete) && methods > 1;
    return SettingsSection(
      title: l.accountPasskeysTitle,
      action: can(user, Permission.passkeyCreate)
          ? SectionAction(
              icon: Lucide.plus,
              label: l.accountPasskeysAdd,
              onPressed: () => unawaited(_openInBrowser(ref)),
            )
          : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          if (list != null && list.isEmpty)
            Note(l.accountPasskeysEmpty)
          else if (list != null)
            for (final passkey in list)
              AccountItemRow(
                icon: Lucide.keyRound,
                title: passkey.name ?? l.accountPasskeysUnnamed,
                detail: [
                  if (passkey.backedUp) l.accountPasskeysSynced,
                  switch (DateTime.tryParse(passkey.lastUsedAt ?? '')) {
                    final DateTime used => l.accountPasskeysUsed(
                      relativeTime(l, used),
                    ),
                    null => l.accountPasskeysAdded(_date(l, passkey.createdAt)),
                  },
                ].join(' · '),
                trailing: removable
                    ? RoundIconButton(
                        icon: Lucide.trash,
                        label: switch (passkey.name) {
                          final name? => l.accountPasskeysRemoveNamed(name),
                          null => l.accountPasskeysRemove,
                        },
                        size: 40,
                        iconSize: 18,
                        background: const Color(0x00000000),
                        onPressed: () =>
                            unawaited(_remove(context, ref, passkey)),
                      )
                    : null,
              )
          else if (passkeys.hasError)
            FailureState(
              title: l.accountPasskeysFailed,
              error: passkeys.error!,
              onRetry: () => ref.invalidate(accountPasskeysProvider),
            )
          else
            Text('…', style: KitText.sm.style(color: colors.mutedForeground)),
          if (can(user, Permission.passkeyCreate))
            Note(l.accountPasskeysAddInBrowser),
        ],
      ),
    );
  }
}

/// Settings, Account, the single sign-on provider: the account linked to
/// this one, or none, with Unlink, and linking one in the browser, where the
/// provider's sign-in page opens.
class AccountOidcSection extends ConsumerWidget {
  const AccountOidcSection({
    super.key,
    required this.user,
    required this.provider,
  });

  final User user;

  /// The provider's name, as the server's settings call it.
  final String provider;

  Future<void> _unlink(BuildContext context, WidgetRef ref) async {
    final l = AppLocalizations.of(context);
    final api = ref.read(apiProvider);
    final toasts = ref.read(toastProvider);
    try {
      if (api == null) throw const NotConnected();
      await api.account.oidc.unlink();
      ref
        ..invalidate(accountOidcProvider)
        ..invalidate(accountPasskeysProvider);
      unawaited(
        toasts.show(l.accountOidcUnlinked(provider), kind: ToastKind.success),
      );
    } on Object catch (error) {
      unawaited(
        toasts.show(
          l.accountOidcUnlinkFailed(provider),
          description: describeFailure(l, error),
          kind: ToastKind.error,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final linked = ref.watch(accountOidcProvider);
    final account = linked.value;
    // One account per user: linking another means unlinking this one,
    // unless it can't sign in anyway, and then linking replaces it.
    final canLink =
        linked.hasValue &&
        !(account?.signsIn ?? false) &&
        can(user, Permission.oidcAccountCreate);
    return SettingsSection(
      title: provider,
      action: canLink
          ? SectionAction(
              icon: Lucide.link,
              label: l.accountOidcLink(provider),
              onPressed: () => unawaited(_openInBrowser(ref)),
            )
          : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          if (account != null)
            AccountItemRow(
              icon: Lucide.link,
              title: account.label ?? provider,
              detail: account.signsIn
                  ? l.accountOidcLinked(_date(l, account.createdAt))
                  : l.accountOidcStale(provider),
              trailing: can(user, Permission.oidcAccountDelete)
                  ? MatineeButton(
                      look: ButtonLook.ghost,
                      size: ButtonSize.sm,
                      onPressed: () => unawaited(_unlink(context, ref)),
                      child: Text(l.accountOidcUnlink),
                    )
                  : null,
            )
          else if (linked.hasValue)
            Note(l.accountOidcNone(provider))
          else if (linked.hasError)
            FailureState(
              title: l.accountOidcFailed,
              error: linked.error!,
              onRetry: () => ref.invalidate(accountOidcProvider),
            )
          else
            Text('…', style: KitText.sm.style(color: colors.mutedForeground)),
          if (canLink) Note(l.accountOidcLinkInBrowser),
        ],
      ),
    );
  }
}

/// A card for one way the account signs in: an icon, its name, a line of
/// detail, and an action at the end.
class AccountItemRow extends StatelessWidget {
  const AccountItemRow({
    super.key,
    required this.icon,
    required this.title,
    required this.detail,
    this.trailing,
  });

  final String icon;
  final String title;
  final String detail;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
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
            child: KitIcon(icon, color: colors.mutedForeground),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: KitText.base.style(color: colors.foreground),
                ),
                Text(
                  detail,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: KitText.px13.style(color: colors.mutedForeground),
                ),
              ],
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}
