import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../api/matinee_api.dart';
import '../../../core/failure_text.dart';
import '../../../core/permissions.dart';
import '../../../core/session.dart';
import '../../../core/toasts.dart';
import '../../../kit/kit.dart';
import '../../../l10n/app_localizations.dart';
import '../../../l10n/server_text.dart';
import '../../../query/failure_view.dart';
import '../../../query/server_data.dart';
import '../../../router.dart';
import '../../requests/request_words.dart' show formatList;
import '../settings_rows.dart';
import 'admin_data.dart';
import 'admin_parts.dart';

/// The services requests go through, as the web's Requests settings: each
/// connection tested, edited, or removed by an account whose permissions
/// allow it, and Add connection opens the editor. Each says where it sends
/// titles and lists its override rules, and the page ends with what fills
/// each library. Rules are added and edited on the web for now.
class ConnectionsPage extends ConsumerWidget {
  const ConnectionsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final sources = ref.watch(fulfilmentSourcesProvider);
    final connections = ref.watch(adminConnectionsProvider);
    final libraries = ref.watch(adminLibrariesProvider).value;
    final sourceList = sources.value;
    final list = connections.value;
    final may = (
      // The editor asks the source for its choices with `options`, which
      // needs update too, so adding one takes both.
      add:
          ref.watch(canProvider(Permission.fulfilmentCreate)) &&
          ref.watch(canProvider(Permission.fulfilmentUpdate)),
      test: ref.watch(canProvider(Permission.fulfilmentUpdate)),
      edit: ref.watch(canProvider(Permission.fulfilmentUpdate)),
      remove: ref.watch(canProvider(Permission.fulfilmentDelete)),
    );
    void retry() {
      ref
        ..invalidate(fulfilmentSourcesProvider)
        ..invalidate(adminConnectionsProvider);
    }

    final Widget body;
    if (sourceList != null && list != null) {
      body = AdminSections(
        sections: [
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 16,
            children: [
              if (list.isEmpty)
                EmptyState(
                  icon: Lucide.link,
                  title: l.webConnectionsEmptyTitle,
                  message: l.webConnectionsEmptyDescription,
                  action: may.add
                      ? MatineeButton(
                          leading: Lucide.plus,
                          onPressed: () => unawaited(_edit(context, ref)),
                          child: Text(l.webConnectionsAdd),
                        )
                      : null,
                )
              else
                Panel(
                  rows: [
                    for (final connection in list)
                      _ConnectionRow(
                        connection: connection,
                        source: _sourceOf(sourceList, connection.source),
                        choices: may.edit
                            ? ref
                                  .watch(_connectionChoicesProvider(connection))
                                  .value
                            : null,
                        onPressed: _canAct(connection, may)
                            ? () =>
                                  unawaited(_act(context, ref, connection, may))
                            : null,
                      ),
                  ],
                ),
            ],
          ),
          if (libraries != null && libraries.isNotEmpty)
            _LibraryCoverage(libraries: libraries, connections: list),
        ],
      );
    } else if ((sources.error ?? connections.error) case final error?) {
      body = Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: FailureState(
            title: l.adminLoadFailed,
            error: error,
            onRetry: retry,
          ),
        ),
      );
    } else {
      body = LoadingState(label: l.adminLoading);
    }
    return AdminPage(
      title: l.webConnectionsTitle,
      // An empty list offers it in its own message.
      actions: [
        if (may.add && list != null && list.isNotEmpty)
          PageBarButton(
            icon: Lucide.plus,
            label: l.webConnectionsAdd,
            onPressed: () => unawaited(_edit(context, ref)),
          ),
      ],
      child: body,
    );
  }
}

/// What the service behind a connection offers, to name its quality
/// profiles. Keyed by the connection as it was read, so an edit asks again.
final _connectionChoicesProvider =
    serverQueryFamily<FulfilmentOptions, FulfilmentConnection>(
      (api, connection) => api.admin.fulfilment.options(
        id: connection.id,
        source: connection.source,
        slug: connection.slug,
        settings: connection.settings,
      ),
    );

final _rulesProvider = serverQueryFamily<List<FulfilmentRule>, String>(
  (api, connectionId) => api.admin.fulfilment.rules(connectionId),
);

final _ruleChoicesProvider = serverQueryFamily<FulfilmentRuleChoices, String>(
  (api, kind) => api.admin.fulfilment.ruleChoices(kind: kind),
);

FulfilmentSourceDescription? _sourceOf(
  List<FulfilmentSourceDescription> sources,
  String id,
) {
  for (final source in sources) {
    if (source.id == id) return source;
  }
  return null;
}

bool _canAct(
  FulfilmentConnection connection,
  ({bool add, bool test, bool edit, bool remove}) may,
) => may.test || (connection.editable && (may.edit || may.remove));

Future<void> _edit(BuildContext context, WidgetRef ref, [String? id]) async {
  await context.push<void>(Routes.connectionEditor(id));
  if (context.mounted) ref.invalidate(adminConnectionsProvider);
}

Future<void> _act(
  BuildContext context,
  WidgetRef ref,
  FulfilmentConnection connection,
  ({bool add, bool test, bool edit, bool remove}) may,
) async {
  final l = AppLocalizations.of(context);
  await pickFrom(
    context,
    title: connection.name,
    items: [
      if (may.test)
        (
          Lucide.refreshCw,
          l.webConnectionsTest,
          () => unawaited(_test(context, ref, connection)),
          false,
        ),
      if (may.edit && connection.editable)
        (
          Lucide.settings,
          l.webConnectionsEdit,
          () => unawaited(_edit(context, ref, connection.id)),
          false,
        ),
      if (may.remove && connection.editable)
        (
          Lucide.trash,
          l.webConnectionsDelete,
          () => unawaited(_remove(context, ref, connection)),
          true,
        ),
    ],
  );
}

Future<void> _test(
  BuildContext context,
  WidgetRef ref,
  FulfilmentConnection connection,
) async {
  final l = AppLocalizations.of(context);
  final api = ref.read(apiProvider);
  if (api == null) return;
  final toasts = ref.read(toastProvider);
  try {
    await api.admin.fulfilment.test(id: connection.id);
    unawaited(toasts.show(l.webConnectionsConnected, kind: ToastKind.success));
  } on Object catch (error) {
    unawaited(
      toasts.show(
        l.webConnectionsTestFailedDetail(describeFailure(l, error)),
        kind: ToastKind.error,
      ),
    );
  }
}

Future<void> _remove(
  BuildContext context,
  WidgetRef ref,
  FulfilmentConnection connection,
) async {
  final l = AppLocalizations.of(context);
  final api = ref.read(apiProvider);
  final yes = await ConfirmDialog.show(
    context,
    title: l.webConnectionsDeleteTitle(connection.name),
    description: connection.defaultFor.isEmpty
        ? l.webConnectionsDeleteDescriptionUnused
        : l.webConnectionsDeleteDescriptionDefault,
    confirmLabel: l.webConnectionsDeleteConfirm,
    cancelLabel: l.commonCancel,
    destructive: true,
  );
  if (!yes || api == null || !context.mounted) return;
  final toasts = ref.read(toastProvider);
  try {
    await api.admin.fulfilment.remove(connection.id);
    if (!context.mounted) return;
    ref.invalidate(adminConnectionsProvider);
    unawaited(
      toasts.show(
        l.webConnectionsDeleted(connection.name),
        kind: ToastKind.success,
      ),
    );
  } on Object catch (error) {
    unawaited(toasts.show(describeFailure(l, error), kind: ToastKind.error));
  }
}

/// A connection: its name, the source it goes through, and the kinds it's
/// the default for. It opens its actions for an account whose permissions
/// allow any.
class _ConnectionRow extends StatelessWidget {
  const _ConnectionRow({
    required this.connection,
    required this.source,
    required this.choices,
    required this.onPressed,
  });

  final FulfilmentConnection connection;
  final FulfilmentSourceDescription? source;

  /// The service's choices, once it answers, to name the quality.
  final FulfilmentOptions? choices;
  final VoidCallback? onPressed;

  /// The quality profile a setting [key] picks, as the service names it.
  String? _quality(String key, AppLocalizations l) {
    final value = connection.options[key];
    if (value == null) return null;
    final text = '$value';
    for (final field in choices?.fields ?? const <DescribedField>[]) {
      if (field.key != key) continue;
      for (final choice in field.choices) {
        if (choice.value == text) return choice.label.serverWords(l);
      }
      return text;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final sourceName =
        source?.name.serverWords(l) ?? l.webConnectionsCardUnknownSource;
    final defaults = [
      for (final kind in connection.defaultFor) _defaultLabel(l, kind),
    ];
    final row = PressIndication(
      onPressed: onPressed,
      label: l.webConnectionsActions(connection.name),
      builder: (context, state) => PressFill(
        color: colors.foreground.withValues(
          alpha: state == PressState.idle ? 0 : .06,
        ),
        child: ExcludeSemantics(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              spacing: 14,
              children: [
                KitIcon(Lucide.link, size: 20, color: colors.mutedForeground),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        connection.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.base.style(color: colors.foreground),
                      ),
                      Text(
                        [sourceName, ...defaults].join(' · '),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: KitText.sm.style(color: colors.mutedForeground),
                      ),
                      for (final landing in connection.landings)
                        if (landing.from != 'rule')
                          _LandingLine(
                            landing: landing,
                            quality: _quality(
                              landing.from == 'anime'
                                  ? 'animeQualityProfileId'
                                  : 'qualityProfileId',
                              l,
                            ),
                            byKind: (source?.kinds.length ?? 1) > 1,
                          ),
                      if (!connection.editable)
                        Text(
                          l.webConnectionsCardReadOnly,
                          style: KitText.sm.style(
                            color: colors.mutedForeground,
                          ),
                        ),
                    ],
                  ),
                ),
                if (onPressed != null)
                  KitIcon(
                    Lucide.ellipsis,
                    size: 18,
                    color: colors.mutedForeground,
                  ),
              ],
            ),
          ),
        ),
      ),
    );
    final described = source;
    if (described == null || !described.rules) return row;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        row,
        _ConnectionRules(
          connection: connection,
          kind: described.kinds.firstOrNull ?? TitleKind.movie,
          fields: choices?.rule,
        ),
      ],
    );
  }
}

String _defaultLabel(AppLocalizations l, String kind) => switch (kind) {
  TitleKind.movie => l.webConnectionsCardDefaultMovie,
  TitleKind.show => l.webConnectionsCardDefaultShow,
  _ => kind,
};

/// Where one of a connection's setups lands: named as the editor's section,
/// or by kind for a source that takes both, then the library, its folder,
/// and the quality, as the web's card lists them.
class _LandingLine extends StatelessWidget {
  const _LandingLine({
    required this.landing,
    required this.quality,
    required this.byKind,
  });

  final FulfilmentLanding landing;
  final String? quality;

  /// The connection takes films and shows, so each line names its kind.
  final bool byKind;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final muted = KitText.sm.style(color: colors.mutedForeground);
    final setup = byKind && landing.from == 'default'
        ? switch (landing.kind) {
            TitleKind.show => l.webConnectionsCardKindShow,
            _ => l.webConnectionsCardKindMovie,
          }
        : landing.from == 'anime'
        ? l.webConnectionsSectionAnime
        : l.webConnectionsSectionDefaults;
    final library = landing.library;
    final rest = [landing.folder, ?quality].where((part) => part.isNotEmpty);
    return Padding(
      padding: const EdgeInsets.only(top: 2),
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(text: '$setup · '),
            if (library != null)
              TextSpan(
                text: library.name,
                style: TextStyle(
                  color: colors.foreground,
                  fontWeight: FontWeight.w500,
                ),
              )
            else if (landing.hidden)
              TextSpan(
                text: l.webConnectionsCardHidden,
                style: const TextStyle(fontWeight: FontWeight.w500),
              )
            else
              TextSpan(
                text: l.webConnectionsCardNowhere,
                style: TextStyle(color: colors.warning),
              ),
            for (final part in rest) TextSpan(text: ' · $part'),
          ],
        ),
        style: muted,
      ),
    );
  }
}

/// For each library, the connections whose settings or rules land in it.
class _LibraryCoverage extends StatelessWidget {
  const _LibraryCoverage({required this.libraries, required this.connections});

  final List<Library> libraries;
  final List<FulfilmentConnection> connections;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return SettingsSection(
      title: l.webConnectionsLibrariesTitle,
      child: Panel(
        rows: [
          for (final library in libraries)
            InfoRow(
              icon: library.kind == LibraryKind.shows ? Lucide.tv : Lucide.film,
              title: library.name,
              lines: [_coverage(library, l)],
            ),
        ],
      ),
    );
  }

  String _coverage(Library library, AppLocalizations l) {
    if (library.metadataProvider == null) {
      return l.webConnectionsLibrariesNoProvider;
    }
    final filling = [
      for (final connection in connections)
        if (connection.landings.any(
          (landing) => landing.library?.id == library.id,
        ))
          connection.name,
    ];
    return filling.isEmpty
        ? l.webConnectionsLibrariesUnfilled
        : l.webConnectionsLibrariesFilledBy(formatList(filling, l));
  }
}

/// A connection's override rules, in the order they win a tie, each its
/// conditions and then what it changes, as the web's card lists them.
class _ConnectionRules extends ConsumerWidget {
  const _ConnectionRules({
    required this.connection,
    required this.kind,
    required this.fields,
  });

  final FulfilmentConnection connection;

  /// The kind of title the rule choices are for.
  final String kind;

  /// The settings a rule can change. Null until the service answers.
  final List<DescribedField>? fields;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rules = ref.watch(_rulesProvider(connection.id)).value;
    if (rules == null || rules.isEmpty) return const SizedBox();
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final choices = ref.watch(_ruleChoicesProvider(kind)).value;
    final muted = KitText.sm.style(color: colors.mutedForeground);
    return Padding(
      padding: const EdgeInsets.fromLTRB(50, 0, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 6,
        children: [
          Text(
            l.webConnectionsRulesTitle,
            style: KitText.sm.style(
              color: colors.foreground,
              weight: FontWeight.w500,
            ),
          ),
          for (final (index, rule) in rules.indexed)
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 8,
              children: [
                SizedBox(width: 16, child: Text('${index + 1}', style: muted)),
                Expanded(
                  child: choices == null
                      ? Text(l.webConnectionsRulesSummaryPending, style: muted)
                      : _RuleSummary(
                          rule: rule,
                          choices: choices,
                          fields: fields,
                          landings: connection.landings,
                        ),
                ),
              ],
            ),
        ],
      ),
    );
  }
}

class _RuleSummary extends StatelessWidget {
  const _RuleSummary({
    required this.rule,
    required this.choices,
    required this.fields,
    required this.landings,
  });

  final FulfilmentRule rule;
  final FulfilmentRuleChoices choices;
  final List<DescribedField>? fields;
  final List<FulfilmentLanding> landings;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final muted = KitText.sm.style(color: colors.mutedForeground);
    String named<T>(List<T> ids, Map<T, String> names) => formatList([
      for (final id in ids) names[id] ?? l.webConnectionsRulesUnknownChoice,
    ], l);
    final conditions = [
      if (rule.users.isNotEmpty)
        (
          l.webConnectionsRulesUsers,
          named(rule.users, {
            for (final user in choices.users) user.id: user.name,
          }),
        ),
      if (rule.genres.isNotEmpty)
        (
          l.webConnectionsRulesGenres,
          named(rule.genres, {
            for (final genre in choices.genres) genre.id: genre.name,
          }),
        ),
      if (rule.languages.isNotEmpty)
        (
          l.webConnectionsRulesLanguages,
          named(rule.languages, {
            for (final language in choices.languages)
              language.id: language.name,
          }),
        ),
      if (rule.keywords.isNotEmpty)
        (
          l.webConnectionsRulesKeywords,
          formatList([for (final keyword in rule.keywords) keyword.name], l),
        ),
    ];
    final fields = this.fields;
    // In the order the form lists them, and only the ones it knows.
    final known = [
      for (final field in fields ?? const <DescribedField>[])
        if (rule.settings.containsKey(field.key)) field,
    ];
    final folderField = known
        .where((field) => field.folder != null)
        .firstOrNull;
    final folder = folderField == null
        ? null
        : landings
              .where(
                (landing) =>
                    landing.folder == '${rule.settings[folderField.key]}' &&
                    landing.kind == folderField.folder,
              )
              .firstOrNull;
    final settings = <InlineSpan>[
      for (final field in known)
        if (field.folder != null || field.key == 'qualityProfileId')
          TextSpan(text: _shown(field, rule.settings[field.key], l))
        else
          TextSpan(
            children: [
              TextSpan(text: '${field.label.serverWords(l)} '),
              TextSpan(
                text: _shown(field, rule.settings[field.key], l),
                style: TextStyle(color: colors.foreground),
              ),
            ],
          ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 2,
      children: [
        if (conditions.isNotEmpty)
          Text.rich(
            TextSpan(
              children: [
                for (final (index, (label, value)) in conditions.indexed) ...[
                  if (index > 0) TextSpan(text: ' · ', style: muted),
                  TextSpan(text: '$label ', style: muted),
                  TextSpan(text: value),
                ],
              ],
            ),
            style: KitText.sm.style(color: colors.foreground),
          ),
        if (fields == null)
          Text(l.webConnectionsRulesSummaryPending, style: muted)
        else if (settings.isNotEmpty)
          Text.rich(
            TextSpan(
              children: [
                if (folderField != null) ...[
                  if (folder?.library case final library?)
                    TextSpan(
                      text: library.name,
                      style: TextStyle(
                        color: colors.foreground,
                        fontWeight: FontWeight.w500,
                      ),
                    )
                  else if (folder?.hidden ?? false)
                    TextSpan(
                      text: l.webConnectionsCardHidden,
                      style: const TextStyle(fontWeight: FontWeight.w500),
                    )
                  else
                    TextSpan(
                      text: l.webConnectionsCardNowhere,
                      style: TextStyle(color: colors.warning),
                    ),
                  const TextSpan(text: ' · '),
                ],
                for (final (index, part) in settings.indexed) ...[
                  if (index > 0) const TextSpan(text: ' · '),
                  part,
                ],
              ],
            ),
            style: muted,
          ),
      ],
    );
  }
}

/// A saved value as words: the labels of the choices it holds, or the
/// value itself where it isn't one of them.
String _shown(DescribedField field, Object? value, AppLocalizations l) {
  String labelOf(Object? entry) {
    final text = '$entry';
    for (final choice in field.choices) {
      if (choice.value == text) return choice.label.serverWords(l);
    }
    return text;
  }

  return value is List
      ? formatList([for (final entry in value) labelOf(entry)], l)
      : labelOf(value);
}
