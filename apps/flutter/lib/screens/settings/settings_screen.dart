import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/desktop_history.dart';
import '../../core/device.dart';
import '../../core/session.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../router.dart';
import '../shell/desktop_dialog.dart';
import '../sign_in/server_switcher.dart';
import 'about_page.dart';
import 'account_page.dart';
import 'admin/admin_settings.dart';
import 'appearance_page.dart';
import 'downloads_page.dart';
import 'licenses_page.dart';
import 'playback_page.dart';
import 'settings_rows.dart';
import 'subtitles_page.dart';

/// A category of Settings: each is a row on the first page and opens a page of
/// its own at `Routes.settingsPage(key)`. The admin pages are `AdminCategory`.
enum SettingsPage {
  account('account', Lucide.userRound),
  appearance('appearance', Lucide.palette),
  playback('playback', Lucide.tvPlay),
  subtitles('subtitles', Lucide.captions),
  downloads('downloads', Lucide.download),
  about('about', Lucide.info),
  licenses('licenses', Lucide.list);

  const SettingsPage(this.key, this.icon);

  final String key;
  final String icon;

  String title(AppLocalizations l) => switch (this) {
    account => l.settingsPageAccount,
    appearance => l.settingsPageAppearance,
    playback => l.settingsPagePlayback,
    subtitles => l.settingsSubtitlesTitle,
    downloads => l.downloadsTitle,
    about => l.aboutTitle,
    licenses => l.aboutLicenses,
  };

  /// The line under the row, as the web's settings menu has one. The web's
  /// own sections' lines come from its catalog; these pages are the app's,
  /// so theirs do too.
  String description(AppLocalizations l) => switch (this) {
    account => l.webSettingsSectionAccountDescription,
    appearance => l.webSettingsSectionAppearanceDescription,
    playback => l.webSettingsSectionPlaybackDescription,
    subtitles => l.settingsPageSubtitlesDescription,
    downloads => l.settingsPageDownloadsDescription,
    about || licenses => l.settingsPageAboutDescription,
  };

  /// Whether this device has the page: the player's settings, the caption
  /// style subtitles can follow, and downloads are Android's, iOS's, and the
  /// desktop platforms'.
  bool get available =>
      (this != SettingsPage.playback &&
          this != SettingsPage.subtitles &&
          this != SettingsPage.downloads) ||
      defaultTargetPlatform == TargetPlatform.android ||
      defaultTargetPlatform == TargetPlatform.iOS ||
      isDesktopTarget;

  static SettingsPage? of(String key) {
    for (final page in values) {
      if (page.key == key && page.available) return page;
    }
    return null;
  }
}

/// A Settings page: Back and its title, then its sections down a list, no
/// wider than a phone's column on a tablet. On desktop it renders inside
/// [DesktopSettingsFrame].
class SettingsScaffold extends StatelessWidget {
  const SettingsScaffold({
    super.key,
    required this.title,
    required this.sections,
  });

  final String title;
  final List<Widget> sections;

  @override
  Widget build(BuildContext context) {
    if (KitDesktop.of(context)) {
      final wide = MediaQuery.sizeOf(context).width >= 1024;
      final side = wide ? 40.0 : 24.0;
      return DesktopSettingsFrame(
        title: title,
        child: ListView.separated(
          padding: EdgeInsets.fromLTRB(side, 32, side, 32),
          itemCount: sections.length,
          separatorBuilder: (context, index) => const SizedBox(height: 28),
          itemBuilder: (context, index) => Align(
            alignment: AlignmentDirectional.topStart,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: settingsWidth),
              child: sections[index],
            ),
          ),
        ),
      );
    }
    return PageFrame(
      title: title,
      backLabel: AppLocalizations.of(context).commonBack,
      onBack: () => context.pop(),
      child: ListView.separated(
        padding: EdgeInsets.fromLTRB(
          PageGutter.of(context),
          8,
          PageGutter.of(context),
          MediaQuery.paddingOf(context).bottom + 20,
        ),
        itemCount: sections.length,
        separatorBuilder: (context, index) => const SizedBox(height: 28),
        itemBuilder: (context, index) => Align(
          alignment: AlignmentDirectional.topStart,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: settingsWidth),
            child: sections[index],
          ),
        ),
      ),
    );
  }
}

/// A settings page's frame: on a desktop [DesktopSettingsFrame], and on a
/// phone or tablet a page of its own with Back.
Widget settingsPageFrame(
  BuildContext context, {
  required String title,
  required Widget child,
  List<Widget> actions = const [],
  VoidCallback? onClose,
}) {
  if (KitDesktop.of(context)) {
    return DesktopSettingsFrame(
      title: title,
      actions: actions,
      onClose: onClose,
      child: child,
    );
  }
  return PageFrame(
    title: title,
    backLabel: AppLocalizations.of(context).commonBack,
    onBack: onClose ?? () => context.pop(),
    actions: actions,
    child: child,
  );
}

/// Opens [location], another section of Settings, the way the person is
/// moving through it: on a desktop in place of the section showing, as the
/// web's dialog replaces its history entry, so Back and the close still
/// return to the page Settings opened over; on a phone over this page.
void openInSettings(BuildContext context, String location) {
  if (!KitDesktop.of(context)) {
    unawaited(context.push(location));
    return;
  }
  ProviderScope.containerOf(
    context,
    listen: false,
  ).read(historyStepsProvider.notifier).replace(location);
  context.replace(location);
}

/// The first section Settings opens on a desktop: Account while signed in,
/// Appearance while offline (sessions live on the server).
class DesktopSettingsHome extends ConsumerWidget {
  const DesktopSettingsHome({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final offline = ref.watch(authStateProvider) is Offline;
    return DesktopSettingsDialog(
      section: offline ? SettingsPage.appearance.key : SettingsPage.account.key,
      child: offline ? const AppearancePage() : const AccountPage(),
    );
  }
}

/// Settings on a desktop, as the web's large dialog: the categories in a
/// panel down the left, under a search that finds them by name, and the open
/// section filling the rest. The router swaps [child] in place as the
/// sections change, so the dialog stays: the search and the list keep where
/// they were, and only the section fades in, as the web keys it.
class DesktopSettingsDialog extends ConsumerStatefulWidget {
  const DesktopSettingsDialog({
    super.key,
    required this.section,
    required this.child,
  });

  /// The key of the category showing, which the list marks.
  final String section;

  /// The section's page, which frames itself with [DesktopSettingsFrame].
  final Widget child;

  @override
  ConsumerState<DesktopSettingsDialog> createState() =>
      _DesktopSettingsDialogState();
}

class _DesktopSettingsDialogState extends ConsumerState<DesktopSettingsDialog> {
  final _search = TextEditingController();
  var _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _select(String key) {
    if (key == widget.section) return;
    openInSettings(context, Routes.settingsPage(key));
  }

  /// Escape clears the search before it closes the dialog, as the web's.
  KeyEventResult _searchKey(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent ||
        event.logicalKey != LogicalKeyboardKey.escape ||
        _search.text.isEmpty) {
      return KeyEventResult.ignored;
    }
    _search.clear();
    setState(() => _query = '');
    return KeyEventResult.handled;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final auth = ref.watch(authStateProvider);
    final offline = auth is Offline;
    final window = MediaQuery.sizeOf(context);
    final wide = window.width >= 1024;
    final entries = <_SettingsEntry>[
      for (final page in const [
        SettingsPage.account,
        SettingsPage.appearance,
        SettingsPage.playback,
        SettingsPage.subtitles,
        SettingsPage.downloads,
        SettingsPage.about,
      ])
        if (page.available && (!offline || page != SettingsPage.account))
          _SettingsEntry(
            key: page.key,
            icon: page.icon,
            title: page.title(l),
            group: false,
          ),
      for (final category in AdminCategory.openTo(auth))
        _SettingsEntry(
          key: category.key,
          icon: category.icon,
          title: category.title(l),
          group: true,
        ),
    ];
    final needle = _query.trim().toLowerCase();
    final shown = [
      for (final entry in entries)
        if (needle.isEmpty || entry.title.toLowerCase().contains(needle)) entry,
    ];
    final accountRows = [
      for (final entry in shown)
        if (!entry.group) entry,
    ];
    final adminRows = [
      for (final entry in shown)
        if (entry.group) entry,
    ];
    return Semantics(
      namesRoute: true,
      scopesRoute: true,
      explicitChildNodes: true,
      label: l.shellSettings,
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(LogicalKeyboardKey.escape): () =>
              unawaited(leaveDialog(context)),
        },
        child: LayoutBuilder(
          // The web's `w-[94vw] max-w-[90rem] h-[92dvh] max-h-[80rem]`.
          builder: (context, constraints) => SizedBox(
            width: math.min(
              constraints.maxWidth,
              math.min(window.width * .94, 1440.0),
            ),
            height: math.min(
              constraints.maxHeight,
              math.min(window.height * .92, 1280.0),
            ),
            child: DialogPanel(
              color: colors.surface,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(
                    width: wide ? 256 : 224,
                    decoration: BoxDecoration(
                      color: colors.background.withValues(alpha: .6),
                      border: BorderDirectional(
                        end: BorderSide(color: colors.border),
                      ),
                    ),
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Padding(
                          padding: const EdgeInsets.fromLTRB(10, 4, 10, 12),
                          child: Semantics(
                            header: true,
                            child: Text(
                              l.shellSettings,
                              style: KitText.lg
                                  .style(
                                    color: colors.foreground,
                                    weight: FontWeight.w600,
                                  )
                                  .copyWith(
                                    letterSpacing: KitText.lg.size * -.025,
                                  ),
                            ),
                          ),
                        ),
                        Focus(
                          canRequestFocus: false,
                          skipTraversal: true,
                          onKeyEvent: _searchKey,
                          child: MatineeTextField(
                            controller: _search,
                            placeholder: l.desktopSearchSettings,
                            leading: Lucide.search,
                            onChanged: (value) =>
                                setState(() => _query = value),
                          ),
                        ),
                        const SizedBox(height: 8),
                        Expanded(
                          child: ListView(
                            children: [
                              for (final entry in accountRows)
                                _SettingsLink(
                                  entry: entry,
                                  selected: entry.key == widget.section,
                                  onPressed: () => _select(entry.key),
                                ),
                              if (adminRows.isNotEmpty) ...[
                                Padding(
                                  padding: const EdgeInsets.fromLTRB(
                                    10,
                                    20,
                                    10,
                                    6,
                                  ),
                                  child: Text(
                                    l.settingsAdmin,
                                    style: KitText.xs.style(
                                      color: colors.mutedForeground,
                                      weight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                                for (final entry in adminRows)
                                  _SettingsLink(
                                    entry: entry,
                                    selected: entry.key == widget.section,
                                    onPressed: () => _select(entry.key),
                                  ),
                              ],
                              if (shown.isEmpty)
                                Padding(
                                  padding: const EdgeInsets.fromLTRB(
                                    10,
                                    12,
                                    10,
                                    0,
                                  ),
                                  child: Text(
                                    l.searchNoMatch(_query.trim()),
                                    style: KitText.sm.style(
                                      color: colors.mutedForeground,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  Expanded(
                    child: _InSettings(
                      // A section of its own each time, so it starts at its
                      // top and fades in rather than taking the last one's
                      // place mid-scroll.
                      child: KeyedSubtree(
                        key: ValueKey(widget.section),
                        child: widget.child,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Marks a page as a section in [DesktopSettingsDialog], rather than one
/// opened over it.
class _InSettings extends InheritedWidget {
  const _InSettings({required super.child});

  static bool of(BuildContext context) =>
      context.getInheritedWidgetOfExactType<_InSettings>() != null;

  @override
  bool updateShouldNotify(_InSettings oldWidget) => false;
}

/// A settings page's frame on a desktop: its title, its actions, and the
/// close over [child]. In [DesktopSettingsDialog] it is the section beside
/// the list. A page opened from a section, like an editor or a license's
/// text, is a dialog of its own over Settings instead, as the web opens its
/// editors, and its close returns to the section.
class DesktopSettingsFrame extends StatelessWidget {
  const DesktopSettingsFrame({
    super.key,
    required this.title,
    required this.child,
    this.actions = const [],
    this.onClose,
  });

  final String title;
  final Widget child;
  final List<Widget> actions;

  /// What closing does; leaving the dialog by default.
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    // A page opened from a section is a dialog of its own; its editors pin
    // their save bar to the foot, so it keeps the room the web's has.
    if (!_InSettings.of(context)) {
      return DesktopDialogFrame(
        title: title,
        actions: actions,
        onClose: onClose,
        height: 880,
        child: child,
      );
    }
    void close() {
      if (onClose case final close?) {
        close();
      } else {
        unawaited(leaveDialog(context));
      }
    }

    return CallbackShortcuts(
      bindings: {const SingleActivator(LogicalKeyboardKey.escape): close},
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          DesktopDialogHeader(
            title: title,
            closeLabel: AppLocalizations.of(context).desktopCloseSettings,
            onClose: close,
            actions: actions,
          ),
          Expanded(child: _FadeIn(child: child)),
        ],
      ),
    );
  }
}

/// [child] fading in as it first shows, as the web's sections come in.
class _FadeIn extends StatelessWidget {
  const _FadeIn({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1),
    duration: KitMotion.of(context, KitMotion.enter),
    curve: KitMotion.easing,
    builder: (context, opacity, child) =>
        Opacity(opacity: opacity, child: child),
    child: child,
  );
}

/// A category of Settings, as the desktop sidebar lists it.
class _SettingsEntry {
  const _SettingsEntry({
    required this.key,
    required this.icon,
    required this.title,
    required this.group,
  });

  final String key;
  final String icon;
  final String title;

  /// Whether it belongs under Administration.
  final bool group;
}

class _SettingsLink extends StatelessWidget {
  const _SettingsLink({
    required this.entry,
    required this.selected,
    required this.onPressed,
  });

  final _SettingsEntry entry;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final colors = MatineeTheme.of(context);
    return PressIndication(
      onPressed: onPressed,
      label: entry.title,
      selected: selected,
      shape: const BorderRadius.all(Radius.circular(KitRadius.md)),
      builder: (context, state) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 1),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: selected
                ? colors.foreground.withValues(alpha: .07)
                : state == PressState.idle
                ? null
                : colors.foreground.withValues(alpha: .06),
            borderRadius: const BorderRadius.all(Radius.circular(KitRadius.md)),
          ),
          child: Row(
            spacing: 10,
            children: [
              KitIcon(
                entry.icon,
                size: 16,
                color: selected || state != PressState.idle
                    ? colors.foreground
                    : colors.mutedForeground,
              ),
              Expanded(
                child: Text(
                  entry.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: KitText.sm.style(
                    color: selected || state != PressState.idle
                        ? colors.foreground
                        : colors.mutedForeground,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Settings' first page: offline mode on top, the categories, then the server
/// this app is on, which opens the way to another server or account, and
/// signing out, in red, as it ends the session.
class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final auth = ref.watch(authStateProvider);
    final device = ref.watch(deviceProvider);
    final server = activeServer(ref.watch(savedServersProvider));
    Widget row(SettingsPage page) => LinkRow(
      icon: page.icon,
      title: page.title(l),
      description: page.description(l),
      onPressed: () => openInSettings(context, Routes.settingsPage(page.key)),
    );
    return SettingsScaffold(
      title: l.shellSettings,
      sections: [
        // On top: the app leaves the server alone and shows the downloads. A TV
        // has none, so it's never offline.
        if (!device.isTv)
          Panel(
            rows: [
              SwitchRow(
                icon: Lucide.cloudOff,
                title: l.settingsOfflineMode,
                checked: auth is Offline,
                onChanged: (on) =>
                    ref.read(sessionProvider.notifier).setOfflineMode(on: on),
              ),
            ],
          ),
        Panel(
          rows: [
            // The sessions live on the server.
            if (auth is! Offline) row(SettingsPage.account),
            for (final page in const [
              SettingsPage.appearance,
              SettingsPage.playback,
              SettingsPage.subtitles,
              SettingsPage.downloads,
              SettingsPage.about,
            ])
              if (page.available) row(page),
          ],
        ),
        // The server's settings, those the account's permissions open.
        if (AdminCategory.openTo(auth) case final categories
            when categories.isNotEmpty)
          AdminSection(categories: categories),
        SettingsSection(
          title: l.settingsServer,
          child: Panel(
            rows: [
              LinkRow(
                icon: Lucide.server,
                title: l.profileSwitch,
                description: server == null ? null : serverTitle(server),
                onPressed: () => showServerSwitcher(context),
              ),
              LinkRow(
                icon: Lucide.logOut,
                title: l.shellSignOut,
                destructive: true,
                onPressed: () => ref.read(sessionProvider.notifier).signOut(),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// A category's page, by its key in the route; the first page for a key
/// it doesn't know, or one this device doesn't have. The admin pages'
/// keys open theirs, for an admin.
class SettingsPageScreen extends StatelessWidget {
  const SettingsPageScreen({super.key, required this.pageKey});

  final String pageKey;

  @override
  Widget build(BuildContext context) => switch (SettingsPage.of(pageKey)) {
    SettingsPage.account => const AccountPage(),
    SettingsPage.appearance => const AppearancePage(),
    SettingsPage.playback => const PlaybackPage(),
    SettingsPage.subtitles => const SubtitlesPage(),
    SettingsPage.downloads => const DownloadsPage(),
    SettingsPage.about => const AboutPage(),
    SettingsPage.licenses => const LicensesPage(),
    null => AdminCategory.of(pageKey)?.page ?? const SettingsScreen(),
  };
}
