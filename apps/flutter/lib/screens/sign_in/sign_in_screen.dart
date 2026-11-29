import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/browser_sign_in.dart';
import '../../core/failure_text.dart';
import '../../core/link_opener.dart';
import '../../core/session.dart';
import '../../core/sign_in_state.dart';
import '../../core/toasts.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import 'auth_layout.dart';
import 'code_details.dart';
import 'login_backdrop.dart';
import 'server_switcher.dart';

/// Signing in to the server: through the browser, or with a code approved
/// from a device that's signed in. A server being added goes back to the
/// one in use, or to typing another address, with the system's back.
class SignInScreen extends ConsumerWidget {
  const SignInScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authStateProvider);
    if (auth is! SignedOut) return const AuthBlank();
    return _ServerSignIn(key: ValueKey(auth.server), auth: auth);
  }
}

class _ServerSignIn extends ConsumerStatefulWidget {
  const _ServerSignIn({super.key, required this.auth});

  final SignedOut auth;

  @override
  ConsumerState<_ServerSignIn> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<_ServerSignIn> {
  bool _withCode = false;
  bool _busy = false;
  String? _error;

  Future<void> _browser() async {
    setState(() {
      _error = null;
      _busy = true;
    });
    final failure = await ref
        .read(sessionProvider.notifier)
        .signInWithBrowser();
    if (!mounted) return;
    final words = AppLocalizations.of(context);
    setState(() {
      _busy = false;
      _error = failure == null ? null : describeSignInFailure(words, failure);
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = widget.auth;
    final adding = auth.adding;
    return PopScope(
      // Back from the code to the browser, then, for a server being added,
      // to typing another address.
      canPop: !_withCode && !adding,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_withCode) {
          setState(() => _withCode = false);
        } else {
          ref.read(sessionProvider.notifier).addServer();
        }
      },
      child: AuthLayout(
        // The server's login backdrop, if it has one on.
        backdrop: LoginBackdropWall(settings: auth.config.loginBackdrop),
        children: _withCode
            ? [_CodeSignIn(onBack: () => setState(() => _withCode = false))]
            : _browserChildren(context, auth),
      ),
    );
  }

  List<Widget> _browserChildren(BuildContext context, SignedOut auth) {
    final words = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final config = auth.config;
    final oidc = config.oidc;
    final listen = ref.watch(signInFallbackProvider);
    return [
      AuthHeading(
        title: words.signinTitle,
        description: words.signinServer(withoutScheme(auth.server)),
      ),
      const SizedBox(height: 28),
      if (config.setup != null) ...[
        Text(
          words.signinSetup,
          style: KitText.sm.style(color: colors.mutedForeground),
        ),
        const SizedBox(height: 16),
      ],
      MatineeButton(
        onPressed: _busy ? null : () => unawaited(_browser()),
        leading: _busy
            ? null
            : config.passkeys
            ? Lucide.keyRound
            : Lucide.logIn,
        child: BusyLabel(
          busy: _busy,
          color: colors.accentForeground,
          label: !config.passkeys && oidc != null
              ? words.signinOidc(oidc.displayName)
              : words.signinBrowser,
        ),
      ),
      const SizedBox(height: 10),
      MatineeButton(
        look: ButtonLook.ghost,
        leading: Lucide.smartphone,
        onPressed: () => setState(() => _withCode = true),
        child: Text(words.signinWithCode),
      ),
      // A desktop whose browser couldn't open, or one listening for a
      // browser: the address works from anywhere, and the answer comes back
      // to this app.
      if (_busy && listen != null) ...[
        const SizedBox(height: 12),
        AuthError(words.signinBrowserUnopened, centered: true),
        const SizedBox(height: 6),
        Text(
          listen.toString(),
          textAlign: TextAlign.center,
          style: KitText.xs.style(color: colors.mutedForeground),
        ),
        const SizedBox(height: 8),
        MatineeButton(
          look: ButtonLook.ghost,
          leading: Lucide.copy,
          onPressed: () => unawaited(_copyLink(listen)),
          child: Text(words.signinBrowserCopy),
        ),
      ],
      if (_error case final error?) ...[
        const SizedBox(height: 12),
        AuthError(error, centered: true),
      ],
      const SizedBox(height: 32),
      // A server being added goes back to the one in use; a saved one
      // offers the others.
      Center(
        child: auth.adding ? const BackToServer() : const ChangeServerButton(),
      ),
    ];
  }

  Future<void> _copyLink(Uri url) async {
    await Clipboard.setData(ClipboardData(text: url.toString()));
    if (!mounted) return;
    final words = AppLocalizations.of(context);
    unawaited(ref.read(toastProvider).show(words.signinBrowserCopied));
  }
}

/// The OAuth device grant: show the code, and wait while someone signed in
/// approves this device at the server's /link page. A phone or tablet shows
/// no QR code, since the device that would scan it is usually the one
/// signing in.
class _CodeSignIn extends ConsumerWidget {
  const _CodeSignIn({required this.onBack});

  final VoidCallback onBack;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final words = AppLocalizations.of(context);
    final flow = ref.watch(deviceCodeSignInProvider(true));
    final code = flow.code;
    final error = flow.error;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        AuthHeading(
          title: words.signinCodeTitleTyped,
          description: words.signinCodeApprove,
        ),
        const SizedBox(height: 28),
        CodeDetails(
          code: code,
          error: error == null ? null : describeFailure(words, error),
          // Only a code that never came needs a new start; a poll that
          // failed tries again on its own.
          onRetry: code == null
              ? ref.read(deviceCodeSignInProvider(true).notifier).newCode
              : null,
        ),
        const SizedBox(height: 24),
        if (code != null)
          MatineeButton(
            look: ButtonLook.outline,
            leading: Lucide.link,
            onPressed: () => unawaited(
              ref.read(linkOpenerProvider)(
                Uri.parse(code.verificationUriComplete),
              ),
            ),
            child: Text(words.signinCodeOpen),
          ),
        const SizedBox(height: 12),
        MatineeButton(
          look: ButtonLook.ghost,
          onPressed: onBack,
          child: Text(words.signinCodeBack),
        ),
      ],
    );
  }
}
