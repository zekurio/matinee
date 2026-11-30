import 'package:flutter/widgets.dart' hide Title;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/matinee_api.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/actions.dart';
import '../../media/artwork.dart';
import '../../media/format.dart';
import '../../media/metadata_items.dart' show libraryMetadataProvider;
import '../../query/refresh.dart';
import '../../router.dart';
import '../requests/related.dart';
import '../requests/requests_hub.dart' show FollowTitles;
import '../requests/show_gaps.dart';
import 'pending_marks.dart';
import 'title_data.dart';
import 'title_parts.dart';

/// A movie's or a show's page, as the web's title page: the backdrop under the
/// heading and its facts, a large poster beside it all from a tablet's width
/// up, Play and the buttons beside it, a movie's file with a picker when it
/// has several, the overview and the table of details, a show's episode up
/// next and seasons, the cast, and the related titles.
class TitleScreen extends ConsumerStatefulWidget {
  const TitleScreen({super.key, required this.id});

  final String id;

  @override
  ConsumerState<TitleScreen> createState() => _TitleScreenState();
}

class _TitleScreenState extends ConsumerState<TitleScreen> with PendingMarks {
  /// The file picked for a movie with several; the server's pick until then.
  String? _fileId;

  void _refresh() {
    ref
      ..invalidate(titleProvider(widget.id))
      ..invalidate(movieFilesProvider(widget.id))
      ..invalidate(showExtrasProvider(widget.id))
      ..invalidate(seasonItemsProvider);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    ref.listen(mediaChangesProvider, (_, _) => _refresh());
    final async = ref.watch(titleProvider(widget.id));
    final title = async.value;
    return ReturnWatcher(
      path: Routes.title(widget.id),
      onReturn: _refresh,
      child: FadeSwitcher(
        value: title != null,
        child: title == null
            ? PageState(
                error: async.error,
                errorTitle: l.titleLoadError,
                onRetry: () => ref.invalidate(titleProvider(widget.id)),
              )
            : _page(context, title),
      ),
    );
  }

  Widget _page(BuildContext context, Title title) {
    final l = AppLocalizations.of(context);
    final wide = isWide(context);
    final summary = title.summary;
    final show = title.isShow;
    final allMovieFiles = show
        ? const <MediaItem>[]
        : ref.watch(movieFilesProvider(title.id)).value ?? const [];
    final files = [
      for (final item in allMovieFiles)
        if (item.role == MediaItemRole.main) item,
    ];
    final extras = show
        ? ref.watch(showExtrasProvider(title.id)).value ?? const <MediaItem>[]
        : [
            for (final item in allMovieFiles)
              if (item.role != MediaItemRole.main) item,
          ];
    final next = title.next;
    // A movie plays the file picked, else the one the server names.
    final file = show
        ? null
        : files.where((f) => f.id == _fileId).firstOrNull ?? next;
    final play = show ? next : file;
    final watched = marked('watched', title, title.watched);
    final favorite = marked('favorite', title, title.favorite);
    final only = title.seasons.length == 1 ? title.seasons.single : null;
    final tracking = title.tracking;
    final remote = tracking?.remoteUrl != null
        ? (url: tracking!.remoteUrl!, sourceName: tracking.sourceName)
        : null;
    final trackingRows = trackingDetailRows(tracking, l);
    final more = TitleActions(summary, file: file, remote: remote, here: true);
    final backdrop = title.images.backdrop;
    final related = relatedKey(title);
    final gaps = watchShowGaps(ref, title);
    final onlyMissing = only == null
        ? const <MissingEpisode>[]
        : gaps?.missingEpisodesOf(only.number) ?? const <MissingEpisode>[];
    final sources = [
      if (backdrop != null) ArtSource(backdrop),
      if (play != null) FrameSource(play.id),
    ];
    final heading = TitleHeading(
      title: title,
      flags: file == null ? const [] : [...mediaFlags(file), ?file.edition],
    );
    // From the name down, as the web's column: Play and the buttons beside
    // it, a movie's file, then what the provider knows.
    final column = [
      ActionRow(
        play: play,
        watched: watched,
        onWatched: () => toggleWatched(
          context,
          watched: watched,
          name: title.name,
          send: (api, to, at) =>
              MediaMarks.title(api, title.id, watched: to, at: at),
          pending: pendingFor('watched', title),
          askUnwatched: show
              ? askShowUnwatched(title.name, count: title.itemCount)
              : null,
        ),
        favorite: favorite,
        onFavorite: () => toggleFavorite(
          context,
          favorite: favorite,
          send: (api, to) =>
              MediaMarks.favoriteTitle(api, title.id, favorite: to),
          pending: pendingFor('favorite', title),
        ),
        onMore: hasActionsFor(ref, more)
            ? () => showActions(context, more)
            : null,
        trailers: title.trailers,
        started: title.seasons.any((season) => season.watchedCount > 0),
      ),
      // A movie's file: what it holds. A show's differ by episode.
      if (file != null)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: MediaInfo(item: file),
        ),
      if (file != null && files.length > 1)
        FilePicker(
          files: files,
          selected: file,
          onSelected: (picked) => setState(() => _fileId = picked.id),
        ),
    ];
    final page = TitleScaffold(
      sections: [
        if (wide)
          // The poster beside it all, the column a section a frame.
          TitleAside(
            title: title,
            sources: sources,
            sections: [
              heading,
              ...column,
              if (OverviewDetails.any(title, extra: trackingRows))
                OverviewDetails(title: title, extra: trackingRows),
              _MatchNote(title: title),
            ],
          )
        else ...[
          // Phones leave the poster out, for the name to have the width.
          Backdrop(
            sources: sources,
            toneKey: title.id,
            height: titleBackdropHeight(context),
            top: titleTop(context),
            child: heading,
          ),
          ...column,
          if (title.overview case final overview?)
            Overview(text: overview, tagline: title.tagline, lines: 6),
          if (TitleDetails.any(title, extra: trackingRows))
            TitleDetails(title: title, extra: trackingRows),
          _MatchNote(title: title),
        ],
        if (show) ...[
          if (next != null && showsNextUp(title)) NextUpEpisode(item: next),
          // One season, so its episodes go right on the show's page too.
          if (only != null)
            _OnlySeason(title: title, season: only, next: next, gaps: gaps),
          if (onlyMissing.isNotEmpty)
            UpcomingEpisodesSection(toneKey: title.id, episodes: onlyMissing),
          if (SeasonsRail.any(title, gaps: gaps))
            SeasonsRail(title: title, gaps: gaps),
        ],
        if (extras.isNotEmpty) ExtrasRail(items: extras),
        if (CastRail.any(title.credits)) CastRail(credits: title.credits),
        ?(related == null ? null : CatalogRelatedRows(relatedTo: related)),
      ],
    );
    // The gaps' seasons change state as the stream says.
    return gaps == null
        ? page
        : FollowTitles(titles: gaps.followed, child: page);
  }
}

/// Says when a title has no provider match, or waits for one, so a name
/// in a folder isn't mistaken for a match. Nothing once it matched, and
/// nothing for a library with no provider.
class _MatchNote extends ConsumerWidget {
  const _MatchNote({required this.title});

  final Title title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // A matched title has nothing to say, so it doesn't ask.
    if (title.providerId != null) return const SizedBox.shrink();
    final provider = ref.watch(libraryMetadataProvider(title.libraryId)).value;
    if (provider == null) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    final note = title.provider != null
        ? l.webTitleMatchNone(provider.name, title.path)
        : l.webTitleMatchWaiting(provider.name);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: CardMetrics.gutter),
      child: Text(
        note,
        style: KitText.sm.style(
          color: MatineeTheme.of(context).mutedForeground,
        ),
      ),
    );
  }
}

/// A one-season show's episodes as a row of stills, starting at the one up
/// next, under the season's name, as the library's one season may be any of
/// the show's; nothing while they load or when they fail.
class _OnlySeason extends ConsumerWidget {
  const _OnlySeason({
    required this.title,
    required this.season,
    this.next,
    this.gaps,
  });

  final Title title;
  final Season season;
  final MediaItem? next;
  final ShowGaps? gaps;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = AppLocalizations.of(context);
    final items = ref
        .watch(seasonItemsProvider((titleId: title.id, season: season.number)))
        .value;
    if (items == null || items.isEmpty) return const SizedBox.shrink();
    final collapsed = [
      for (final group in groupEpisodes(items, preferredId: next?.id))
        group.primary,
    ];
    final gaps = this.gaps;
    final partial = gaps?.partialOf(season.number);
    return EpisodesRail(
      title: seasonName(season.number, l),
      items: collapsed,
      next: next,
      // The ask for the episodes the server lacks, after the last.
      trailing: gaps == null || partial == null
          ? null
          : RestOfSeasonCard(showName: title.name, gaps: gaps, season: partial),
    );
  }
}
