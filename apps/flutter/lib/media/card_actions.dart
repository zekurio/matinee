import 'dart:async';

import 'package:flutter/widgets.dart';

import '../api/matinee_api.dart';
import '../kit/kit.dart';
import '../l10n/app_localizations.dart';
import 'actions.dart';
import 'format.dart';

/// The icons in a desktop card's corner, as the web's `CardActions`: the
/// tick, the heart where [target] can be a favorite, and its menu. [name]
/// names it for a screen reader, as "Mark Severance, S1, E1: Good News
/// About Hell watched". The tick asks when, as the card's menu does, and
/// once watched marks unwatched at once. A [KitDesktop] card shows them;
/// elsewhere there are none, and a long press opens the menu.
List<Widget> cardActions(
  BuildContext context,
  ActionTarget target, {
  required String name,
}) {
  if (!KitDesktop.of(context)) return const [];
  final l = AppLocalizations.of(context);
  final (watched, favorite) = switch (target) {
    ItemActions(:final item) => (
      _Mark(
        basis: item,
        on: isWatched(item),
        send: (context, on, pending) => toggleWatched(
          context,
          watched: on,
          name: name,
          send: (api, to, at) =>
              MediaMarks.item(api, item, watched: to, at: at),
          pending: pending,
        ),
      ),
      _Mark(
        basis: item,
        on: isFavoriteItem(item),
        send: (context, on, pending) => toggleFavorite(
          context,
          favorite: on,
          send: (api, to) => MediaMarks.favoriteItem(api, item, favorite: to),
          pending: pending,
        ),
      ),
    ),
    TitleActions(:final title) => (
      _Mark(
        basis: title,
        on: title.watched,
        send: (context, on, pending) => toggleWatched(
          context,
          watched: on,
          name: name,
          send: (api, to, at) =>
              MediaMarks.title(api, title.id, watched: to, at: at),
          askUnwatched: title.kind == TitleKind.show
              ? askShowUnwatched(title.name)
              : null,
          pending: pending,
        ),
      ),
      _Mark(
        basis: title,
        on: title.favorite,
        send: (context, on, pending) => toggleFavorite(
          context,
          favorite: on,
          send: (api, to) =>
              MediaMarks.favoriteTitle(api, title.id, favorite: to),
          pending: pending,
        ),
      ),
    ),
    SeasonActions(:final title, :final season) => (
      _Mark(
        basis: season,
        on: season.itemCount > 0 && season.watchedCount >= season.itemCount,
        send: (context, on, pending) => toggleWatched(
          context,
          watched: on,
          name: name,
          send: (api, to, at) => MediaMarks.season(
            api,
            title.id,
            season.number,
            watched: to,
            at: at,
          ),
          askUnwatched: askSeasonUnwatched(
            title.name,
            seasonName(season.number, l),
            count: season.itemCount,
          ),
          pending: pending,
        ),
      ),
      // The files without a season number aren't a season to like.
      switch (season.number) {
        final number? => _Mark(
          basis: season,
          on: season.favorite,
          send: (context, on, pending) => toggleFavorite(
            context,
            favorite: on,
            send: (api, to) =>
                MediaMarks.favoriteSeason(api, title.id, number, favorite: to),
            pending: pending,
          ),
        ),
        null => null,
      },
    ),
  };
  return [
    _WatchedButton(name: name, mark: watched),
    if (favorite != null) _FavoriteButton(name: name, mark: favorite),
    CardIconButton(
      icon: Lucide.ellipsis,
      label: l.mediaMoreActionsNamed(name),
      tooltip: l.titleMoreActions,
      onPressed: () => showActions(context, target),
    ),
  ];
}

/// A tick or a heart as the server last said, [on], for [basis], and how
/// to flip it, telling `pending` the value to show meanwhile.
final class _Mark {
  const _Mark({required this.basis, required this.on, required this.send});

  final Object basis;
  final bool on;
  final Future<void> Function(
    BuildContext context,
    bool on,
    void Function(bool? pending) pending,
  )
  send;
}

/// What a card's button shows ahead of the server's answer, kept while
/// the card still shows the [_Mark.basis] it was marked on: once the
/// change lands, the row fetches again, and its answer is the truth.
mixin _Pending<T extends StatefulWidget> on State<T> {
  (Object, bool)? _pending;

  bool shows(_Mark mark) {
    final pending = _pending;
    return pending != null && identical(pending.$1, mark.basis)
        ? pending.$2
        : mark.on;
  }

  void flip(_Mark mark) {
    final basis = mark.basis;
    unawaited(
      mark.send(context, shows(mark), (value) {
        if (!mounted) return;
        setState(() => _pending = value == null ? null : (basis, value));
      }),
    );
  }
}

class _WatchedButton extends StatefulWidget {
  const _WatchedButton({required this.name, required this.mark});

  final String name;
  final _Mark mark;

  @override
  State<_WatchedButton> createState() => _WatchedButtonState();
}

class _WatchedButtonState extends State<_WatchedButton>
    with _Pending<_WatchedButton> {
  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final on = shows(widget.mark);
    // The tick draws a size larger than the heart: its glyph fills less of
    // its box, so at the same size it looks smaller.
    return CardIconButton(
      icon: Lucide.check,
      iconSize: 24,
      strokeWidth: on ? 3 : null,
      color: on ? MatineeTheme.of(context).accent : null,
      toggled: on,
      label: on
          ? l.mediaMarkNamedUnwatched(widget.name)
          : l.mediaMarkNamedWatched(widget.name),
      tooltip: on ? l.mediaMarkUnwatched : l.mediaMarkWatched,
      onPressed: () => flip(widget.mark),
    );
  }
}

class _FavoriteButton extends StatefulWidget {
  const _FavoriteButton({required this.name, required this.mark});

  final String name;
  final _Mark mark;

  @override
  State<_FavoriteButton> createState() => _FavoriteButtonState();
}

class _FavoriteButtonState extends State<_FavoriteButton>
    with _Pending<_FavoriteButton> {
  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final on = shows(widget.mark);
    return CardIconButton(
      icon: on ? Lucide.heartFilled : Lucide.heart,
      color: on ? CardControls.heart : null,
      scale: on ? 1.1 : 1,
      toggled: on,
      label: on
          ? l.mediaRemoveNamedFavorite(widget.name)
          : l.mediaAddNamedFavorite(widget.name),
      tooltip: on ? l.mediaRemoveFavorite : l.mediaAddFavorite,
      onPressed: () => flip(widget.mark),
    );
  }
}
