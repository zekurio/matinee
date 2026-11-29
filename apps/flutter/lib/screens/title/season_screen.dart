import 'package:flutter/widgets.dart' hide Title;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../api/matinee_api.dart';
import '../../kit/kit.dart';
import '../../l10n/app_localizations.dart';
import '../../media/actions.dart';
import '../../media/artwork.dart';
import '../../media/format.dart';
import '../../media/layout.dart';
import '../../query/failure_view.dart';
import '../../query/refresh.dart';
import '../../router.dart';
import '../requests/requests_hub.dart' show FollowTitles;
import '../requests/show_gaps.dart';
import 'pending_marks.dart';
import 'title_data.dart';
import 'title_parts.dart';

/// One season of a show: its poster, counts, and score over the show's
/// backdrop, Play for the episode up next in it, its episodes as a list,
/// and the show's other seasons. [season] is null for the files without a
/// season number.
class SeasonScreen extends ConsumerStatefulWidget {
  const SeasonScreen({super.key, required this.titleId, required this.season});

  final String titleId;
  final int? season;

  @override
  ConsumerState<SeasonScreen> createState() => _SeasonScreenState();
}

class _SeasonScreenState extends ConsumerState<SeasonScreen> with PendingMarks {
  SeasonKey get _key => (titleId: widget.titleId, season: widget.season);

  void _refresh() {
    ref
      ..invalidate(titleProvider(widget.titleId))
      ..invalidate(seasonItemsProvider(_key));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    ref.listen(mediaChangesProvider, (_, _) => _refresh());
    final async = ref.watch(titleProvider(widget.titleId));
    final title = async.value;
    final Widget page;
    // Which of the three the page shows, for the fade from one to the next.
    final String shown;
    if (title == null) {
      shown = 'loading';
      page = PageState(
        error: async.error,
        errorTitle: l.titleSeasonShowError,
        onRetry: () => ref.invalidate(titleProvider(widget.titleId)),
      );
    } else if (_find(title) case final season?) {
      shown = 'season';
      page = _page(context, title, season);
    } else {
      shown = 'missing';
      page = TitleScaffold(
        sections: [
          const SizedBox(height: 120),
          EmptyState(
            icon: Lucide.searchX,
            title: l.titleSeasonMissing(title.name),
          ),
        ],
      );
    }
    return ReturnWatcher(
      path: seasonRoute(widget.titleId, widget.season),
      onReturn: _refresh,
      child: FadeSwitcher(value: shown, child: page),
    );
  }

  /// The season in the title, or its specials, which still open from a
  /// link when the library hides them.
  Season? _find(Title title) {
    for (final season in title.seasons) {
      if (season.number == widget.season) return season;
    }
    final specials = title.specials;
    return specials != null && specials.number == widget.season
        ? specials
        : null;
  }

  Widget _page(BuildContext context, Title title, Season season) {
    final l = AppLocalizations.of(context);
    final desktop = PageGutter.isDesktop(context);
    final gutter = PageGutter.of(context);
    final wide = isWide(context);
    final itemsAsync = ref.watch(seasonItemsProvider(_key));
    final items = itemsAsync.value;
    final name = seasonName(season.number, l);
    final number = season.number;
    final summary = title.summary;
    final next = seasonNext(items, title.next);
    final watched = marked('watched', items, seasonWatched(items));
    final favorite = marked('favorite', title, season.favorite);
    final more = SeasonActions(summary, season, here: true);
    final backdrop = title.images.backdrop;
    final up = Routes.title(title.id);
    final gaps = watchShowGaps(ref, title);
    final partial = gaps?.partialOf(number);
    final missingEpisodes =
        gaps?.missingEpisodesOf(number) ?? const <MissingEpisode>[];
    final aired = formatDayRange([season.firstAired, season.lastAired], l);
    final hasDetails = TitleDetails.any(
      title,
      crew: const [CreditKind.creator],
      aired: aired,
      airedOnly: true,
    );
    final actions = ActionRow(
      play: next,
      watched: watched,
      onWatched: () => toggleWatched(
        context,
        watched: watched,
        name: l.titleSeasonOf(title.name, name),
        send: (api, to, at) =>
            MediaMarks.season(api, title.id, number, watched: to, at: at),
        pending: items == null ? null : pendingFor('watched', items),
        askUnwatched: askSeasonUnwatched(
          title.name,
          name,
          count: season.itemCount,
        ),
      ),
      favorite: favorite,
      // The files without a season number aren't a season to mark.
      onFavorite: number == null
          ? null
          : () => toggleFavorite(
              context,
              favorite: favorite,
              send: (api, to) => MediaMarks.favoriteSeason(
                api,
                title.id,
                number,
                favorite: to,
              ),
              pending: pendingFor('favorite', title),
            ),
      onMore: hasActionsFor(ref, more)
          ? () => showActions(context, more)
          : null,
    );
    final page = TitleScaffold(
      gap: desktop ? 12 : 20,
      parent: title.name,
      onParent: () => goUp(context, up),
      sections: [
        if (wide)
          TitleAside(
            toneKey: title.id,
            poster: season.poster ?? title.images.poster,
            posterName: l.titleSeasonOf(title.name, name),
            sources: [if (backdrop != null) ArtSource(backdrop)],
            sections: [
              _SeasonHeading(
                title: title,
                season: season,
                name: name,
                onTitle: () => goUp(context, up),
              ),
              actions,
              if (season.overview != null || hasDetails)
                OverviewDetails.parts(
                  overview: season.overview,
                  details: hasDetails
                      ? TitleDetails(
                          title: title,
                          padding: EdgeInsets.zero,
                          crew: const [CreditKind.creator],
                          aired: aired,
                          airedOnly: true,
                        )
                      : null,
                ),
            ],
          )
        else ...[
          Backdrop(
            sources: [if (backdrop != null) ArtSource(backdrop)],
            toneKey: title.id,
            top: headingTop(context),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: gutter),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                spacing: 16,
                children: [
                  HeadingPoster(
                    name: l.titleSeasonOf(title.name, name),
                    toneKey: title.id,
                    art: season.poster ?? title.images.poster,
                  ),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: _SeasonHeading(
                        title: title,
                        season: season,
                        name: name,
                        onTitle: () => goUp(context, up),
                        padding: EdgeInsets.zero,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (season.overview case final overview?) Overview(text: overview),
          if (hasDetails)
            TitleDetails(
              title: title,
              crew: const [CreditKind.creator],
              aired: aired,
              airedOnly: true,
            ),
          actions,
        ],
        Padding(
          padding: EdgeInsets.fromLTRB(gutter, desktop ? 20 : 0, gutter, 0),
          child: SectionTitle(title: l.titleEpisodes),
        ),
        if (items != null)
          ...seasonEpisodeRows(context, items)
        else if (itemsAsync.error case final error?)
          FailureState(
            title: l.titleEpisodesFailed,
            error: error,
            onRetry: () => ref.invalidate(seasonItemsProvider(_key)),
          )
        else
          Padding(
            padding: const EdgeInsets.all(32),
            child: LoadingState(label: l.loadingInProgress),
          ),
        // The ask for the episodes the server lacks, after the last.
        if (gaps != null && partial != null && items != null)
          Padding(
            padding: EdgeInsets.symmetric(horizontal: gutter),
            child: Align(
              alignment: AlignmentDirectional.centerStart,
              child: SizedBox(
                width: railCardSize(context, RailArt.wide).width,
                child: RestOfSeasonCard(
                  showName: title.name,
                  gaps: gaps,
                  season: partial,
                ),
              ),
            ),
          ),
        if (missingEpisodes.isNotEmpty && items != null)
          UpcomingEpisodesSection(toneKey: title.id, episodes: missingEpisodes),
        if (SeasonsRail.any(title, onSeason: true, current: number, gaps: gaps))
          Padding(
            padding: EdgeInsets.only(top: desktop ? 20 : 0),
            child: SeasonsRail(
              title: title,
              onSeason: true,
              current: number,
              gaps: gaps,
            ),
          ),
      ],
    );
    return gaps == null
        ? page
        : FollowTitles(titles: gaps.followed, child: page);
  }
}

/// A season's show link, season name, and facts (including its rating).
class _SeasonHeading extends StatelessWidget {
  const _SeasonHeading({
    required this.title,
    required this.season,
    required this.name,
    required this.onTitle,
    this.padding,
  });

  final Title title;
  final Season season;
  final String name;
  final VoidCallback onTitle;
  final EdgeInsetsGeometry? padding;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final colors = MatineeTheme.of(context);
    final desktop = PageGutter.isDesktop(context);
    return Padding(
      padding:
          padding ?? EdgeInsets.symmetric(horizontal: PageGutter.of(context)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          PressIndication(
            onPressed: onTitle,
            label: title.name,
            shape: const BorderRadius.all(Radius.circular(4)),
            builder: (context, state) {
              final style = desktop
                  ? KitText.xxl
                        .style(
                          color: colors.foreground,
                          weight: FontWeight.w600,
                        )
                        .copyWith(letterSpacing: KitText.xxl.size * -.025)
                  : KitText.lg.style(
                      color: colors.mutedForeground,
                      weight: FontWeight.w500,
                    );
              return ExcludeSemantics(
                child: Text(
                  title.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: state == PressState.idle
                      ? style
                      : style.copyWith(decoration: TextDecoration.underline),
                ),
              );
            },
          ),
          if (desktop) const SizedBox(height: 4),
          Semantics(
            header: true,
            child: Text(name, style: desktopHeadlineStyle(context, colors)),
          ),
          SizedBox(height: desktop ? 8 : 6),
          HeadingFacts(
            facts: [
              ?season.firstAired?.substring(0, 4),
              l.mediaEpisodeCount(season.itemCount),
              if (season.watchedCount >= season.itemCount)
                l.webTitleSeasonWatched
              else if (season.watchedCount > 0)
                l.titleSeasonWatchedCount(season.watchedCount),
            ],
            contentRating: title.contentRating,
            rating: season.rating,
          ),
        ],
      ),
    );
  }
}
