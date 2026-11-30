import '../../api/matinee_api.dart';
import '../../l10n/app_localizations.dart';
import '../../media/format.dart';
import '../../query/server_data.dart';

/// What the title, season, and episode pages read and decide.

final titleProvider = serverQueryFamily((api, String id) => api.titles.get(id));

/// One file, for an episode's page.
final itemProvider = serverQueryFamily((api, String id) => api.media.get(id));

/// Which of a title's files to read: one season's, or with [season] null,
/// the files without a season number.
typedef SeasonKey = ({String titleId, int? season});

final seasonItemsProvider = serverQueryFamily(
  (api, SeasonKey key) => key.season == null
      ? api.looseItems(key.titleId)
      : api.titleItems(key.titleId, season: key.season),
);

/// A movie's files, best first as the server orders them, for the picker
/// a movie with more than one has (and its extras).
final movieFilesProvider = serverQueryFamily(
  (api, String titleId) => api.titleItems(titleId),
);

/// A show's extras, fetched separately from its seasons.
final showExtrasProvider = serverQueryFamily(
  (api, String titleId) => api.extraItems(titleId),
);

/// The tracks a file holds as the server lists them for the player, with
/// subtitle files beside the video.
typedef FileTracks = ({List<AudioTrack> audio, List<SubtitleTrack> subtitles});

final fileTracksProvider = serverQueryFamily<FileTracks, String>((
  api,
  String id,
) async {
  final (audio, subtitles) = await (
    api.media.audio(id),
    api.media.subtitles(id),
  ).wait;
  return (audio: audio, subtitles: subtitles.tracks);
});

/// A library title as the catalog knows it, by the provider and id the
/// server matched it to, for its related rows, which the server's
/// `catalog.related` offers a library title that way. Null for a title
/// with no match.
typedef RelatedKey = ({
  String kind,
  String provider,
  String providerId,
  String libraryId,
});

RelatedKey? relatedKey(Title title) {
  final provider = title.provider;
  final id = title.providerId;
  if (provider == null || id == null) return null;
  return (
    kind: title.kind,
    provider: provider,
    providerId: id,
    libraryId: title.libraryId,
  );
}

/// The key that ties multiple versions of the same episode together, matching
/// the server's `episodeOf` logic: main files with both a season and an episode
/// number collapse under that pair; unnumbered files and extras stay separate.
String episodeGroupKey(MediaItem item) {
  if (item.role == MediaItemRole.main &&
      item.seasonNumber != null &&
      item.episodeNumber != null) {
    final base = '${item.seasonNumber}:${item.episodeNumber}';
    return item.partNumber == null ? base : '$base#p${item.partNumber}';
  }
  return 'id:${item.id}';
}

/// One episode entry after collapsing multi-version files.
final class EpisodeGroup {
  const EpisodeGroup({
    required this.key,
    required this.primary,
    required this.versions,
  });

  final String key;
  final MediaItem primary;
  final List<MediaItem> versions;

  bool get watched => versions.any(isWatched);
  bool get resuming => versions.any(isResuming);
}

/// Collapses multiple versions of the same episode in their original order,
/// picking [preferredId], then the latest in-progress version, then the latest
/// completed version, else the first (the server's quality order).
List<EpisodeGroup> groupEpisodes(List<MediaItem> items, {String? preferredId}) {
  final grouped = <String, List<MediaItem>>{};
  for (final item in items) {
    grouped.putIfAbsent(episodeGroupKey(item), () => []).add(item);
  }
  return [
    for (final entry in grouped.entries)
      EpisodeGroup(
        key: entry.key,
        primary: _pickPrimary(entry.value, preferredId),
        versions: entry.value,
      ),
  ];
}

MediaItem _pickPrimary(List<MediaItem> versions, String? preferredId) {
  if (versions.length == 1) return versions.first;
  if (preferredId != null) {
    for (final item in versions) {
      if (item.id == preferredId) return item;
    }
  }
  MediaItem? resuming;
  MediaItem? completed;
  for (final item in versions) {
    final progress = item.progress;
    if (progress == null) continue;
    if (!progress.completed && progress.positionSeconds > 0) {
      if (resuming == null ||
          progress.updatedAt.compareTo(resuming.progress!.updatedAt) > 0) {
        resuming = item;
      }
    } else if (progress.completed) {
      if (completed == null ||
          progress.updatedAt.compareTo(completed.progress!.updatedAt) > 0) {
        completed = item;
      }
    }
  }
  return resuming ?? completed ?? versions.first;
}

/// Localized label for a non-main media item's role.
String extraRoleLabel(String role, AppLocalizations l) => switch (role) {
  MediaItemRole.trailer => l.webTitleExtraTrailer,
  MediaItemRole.featurette => l.webTitleExtraFeaturette,
  MediaItemRole.behindTheScenes => l.webTitleExtraBehindTheScenes,
  MediaItemRole.deletedScene => l.webTitleExtraDeletedScene,
  MediaItemRole.interview => l.webTitleExtraInterview,
  MediaItemRole.scene => l.webTitleExtraScene,
  MediaItemRole.short => l.webTitleExtraShort,
  MediaItemRole.sample => l.webTitleExtraSample,
  _ => l.webTitleExtraOther,
};

/// What Play starts in a season: the episode the server names next for the show
/// when it's in this season; else, since the server names none for a season,
/// the one in progress, the first unwatched, or the first, as the web picks.
MediaItem? seasonNext(List<MediaItem>? items, MediaItem? showNext) {
  if (items == null || items.isEmpty) return null;
  final groups = groupEpisodes(items, preferredId: showNext?.id);
  if (showNext != null) {
    for (final group in groups) {
      if (group.primary.id == showNext.id) return group.primary;
    }
  }
  for (final group in groups) {
    if (group.resuming) return group.primary;
  }
  for (final group in groups) {
    if (!group.watched) return group.primary;
  }
  return groups.first.primary;
}

/// Every episode of the season is watched.
bool seasonWatched(List<MediaItem>? items) =>
    items != null &&
    items.isNotEmpty &&
    groupEpisodes(items).every((group) => group.watched);

/// A show's page leads with the episode up next: one not finished, of a
/// show with more than one season.
bool showsNextUp(Title title) {
  final next = title.next;
  return title.isShow &&
      next != null &&
      next.progress?.completed != true &&
      title.seasons.length > 1;
}

/// A title's facts: its year, then a show's seasons or episodes as the
/// server counts them, or a movie's runtime, then a show's status in the
/// app's language.
List<String> titleFacts(Title title, AppLocalizations l) => [
  ?title.year?.toString(),
  ?switch (title.extent) {
    TitleExtent(unit: 'seasons', :final count) => l.webTitleSeasonCount(count),
    TitleExtent(:final count) => l.mediaEpisodeCount(count),
    null => formatRuntime(title.runtimeMinutes, l),
  },
  if (title.isShow) ?titleStatusName(title.status, l),
];

/// A show's status in the app's language, with the web's words: null for none,
/// or for one from a newer server this build doesn't know, which shows nothing
/// rather than the server's key.
String? titleStatusName(String? status, AppLocalizations l) => switch (status) {
  TitleStatus.continuing => l.webMetadataStatusContinuing,
  TitleStatus.ended => l.webMetadataStatusEnded,
  TitleStatus.unreleased => l.webMetadataStatusUnreleased,
  _ => null,
};

/// An episode's facts: its air date, then the time left while it's in
/// progress or its runtime.
List<String> episodeFacts(MediaItem item, AppLocalizations l) => [
  ?formatDay(item.episode?.airDate, l),
  ?(timeLeft(item, l) ?? formatRuntime(runtimeMinutes(item), l)),
];

/// The trailer to offer: the first in the app's language, else the
/// server's first, which it sorts best first.
Trailer? pickTrailer(List<Trailer> trailers, String localeName) {
  final language = localeName.split(RegExp('[-_]')).first.toLowerCase();
  for (final trailer in trailers) {
    final tag = trailer.language?.split('-').first.toLowerCase();
    if (tag == language) return trailer;
  }
  return trailers.firstOrNull;
}

/// "English, German": the languages of a file's tracks, each once in the
/// order given, named by the server's track labels. A label holds a
/// track's own title after the language, so a track without one names its
/// language; a language whose every track has a title shows its tag.
/// Null when no track says its language.
String? trackLanguages(
  Iterable<({String? language, String? title, String label})> tracks,
) {
  final names = <String, String>{};
  for (final track in tracks) {
    final base = track.language?.split('-').first.toLowerCase();
    if (base == null || base.isEmpty) continue;
    if (track.title == null) {
      final current = names[base];
      if (current == null || current == base.toUpperCase()) {
        names[base] = track.label;
      }
    } else {
      names.putIfAbsent(base, base.toUpperCase);
    }
  }
  return names.isEmpty ? null : names.values.join(', ');
}
