import '../../api/matinee_api.dart';
import '../../l10n/app_localizations.dart';
import '../../query/server_data.dart';

/// What search asks the server: the library's matches for the text in the
/// field, once typing pauses.

/// How long typing has to pause before a search goes out.
const searchDebounce = Duration(milliseconds: 250);

/// The server's matches for a text, trimmed and never empty: as many of
/// each kind as it sends by default, as the web's search page asks for.
final searchProvider = serverQueryFamily(
  (api, String text) => api.search.query(query: text),
);

extension SearchFound on SearchResults {
  /// Nothing at all matched.
  bool get isEmpty =>
      titles.isEmpty &&
      people.isEmpty &&
      genres.isEmpty &&
      studios.isEmpty &&
      users.isEmpty;

  /// The titles by library, the libraries in the server's order, the one
  /// with the best match first, and their titles in the server's order.
  Map<String, List<TitleSummary>> get titlesByLibrary => {
    for (final library in libraries)
      library: [
        for (final title in titles)
          if (title.libraryId == library) title,
      ],
  };
}

/// What a person did for the titles that matched: "Actor", "Director".
String creditKind(String kind, AppLocalizations l) => switch (kind) {
  'director' => l.peopleCreditDirector(1),
  'writer' => l.peopleCreditWriter(1),
  'creator' => l.peopleCreditCreator(1),
  _ => l.peopleCreditActor(1),
};
