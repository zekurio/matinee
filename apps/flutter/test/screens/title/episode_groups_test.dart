import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/api/matinee_api.dart';
import 'package:matinee/downloads/offline_item.dart';
import 'package:matinee/screens/title/title_data.dart';

import '../../media/fixtures.dart';

MediaItem _item(
  String id, {
  String role = MediaItemRole.main,
  String? edition,
  int? season = 1,
  int? episode = 1,
  double? position,
  bool completed = false,
  String updatedAt = '2026-01-01T00:00:00.000Z',
}) {
  final json = itemJson(
    id,
    title: titleJson('show', kind: 'show', name: 'The Show'),
    role: role,
    edition: edition,
    season: season,
    episode: episode,
    position: position,
    completed: completed,
  );
  if (json['progress'] case final Map<String, Object?> progress) {
    progress['updatedAt'] = updatedAt;
  }
  return MediaItem.fromJson(json);
}

void main() {
  group('groupEpisodes', () {
    test('collapses multiple versions of the same numbered episode', () {
      final ep1a = _item('ep1-4k', season: 1, episode: 1);
      final ep1b = _item(
        'ep1-1080p',
        season: 1,
        episode: 1,
        edition: 'Extended',
      );
      final ep2 = _item('ep2', season: 1, episode: 2);

      final groups = groupEpisodes([ep1a, ep1b, ep2]);
      expect(groups, hasLength(2));
      expect(groups[0].primary.id, 'ep1-4k');
      expect(groups[0].versions.map((v) => v.id), ['ep1-4k', 'ep1-1080p']);
      expect(groups[1].primary.id, 'ep2');
      expect(groups[1].versions.map((v) => v.id), ['ep2']);
    });

    test(
      'prefers preferredId, then latest resuming, then latest completed',
      () {
        final a = _item('a', season: 1, episode: 1, completed: true);
        final b = _item(
          'b',
          season: 1,
          episode: 1,
          position: 120,
          updatedAt: '2026-01-02T00:00:00.000Z',
        );
        final c = _item('c', season: 1, episode: 1);

        expect(groupEpisodes([a, b, c]).single.primary.id, 'b');
        expect(
          groupEpisodes([a, b, c], preferredId: 'c').single.primary.id,
          'c',
        );

        final done = _item(
          'done',
          season: 1,
          episode: 1,
          completed: true,
          updatedAt: '2026-01-03T00:00:00.000Z',
        );
        expect(groupEpisodes([c, done]).single.primary.id, 'done');
      },
    );

    test('keeps unnumbered files and extras separate', () {
      final loose1 = _item('l1', season: 1, episode: null);
      final loose2 = _item('l2', season: 1, episode: null);
      final extra1 = _item(
        'x1',
        role: MediaItemRole.featurette,
        season: 1,
        episode: 1,
      );
      final extra2 = _item(
        'x2',
        role: MediaItemRole.featurette,
        season: 1,
        episode: 1,
      );

      final groups = groupEpisodes([loose1, loose2, extra1, extra2]);
      expect(groups.map((g) => g.primary.id), ['l1', 'l2', 'x1', 'x2']);
    });
  });

  group('seasonNext and seasonWatched with multi-version episodes', () {
    test('treats an episode as watched when any version is completed', () {
      final ep1a = _item('ep1-a', season: 1, episode: 1, completed: true);
      final ep1b = _item('ep1-b', season: 1, episode: 1);
      final ep2 = _item('ep2', season: 1, episode: 2);

      expect(seasonNext([ep1a, ep1b, ep2], null)?.id, 'ep2');
      expect(seasonWatched([ep1a, ep1b, ep2]), isFalse);
      expect(seasonWatched([ep1a, ep1b]), isTrue);
    });
  });

  test('DownloadMeta.decode defaults missing role to main', () {
    final legacyItem = itemJson('legacy')
      ..remove('role')
      ..remove('edition');
    final encoded = jsonEncode({
      'item': legacyItem,
      'audio': <Object?>[],
      'subtitles': <Object?>[],
    });

    final decoded = DownloadMeta.decode(encoded);
    expect(decoded, isNotNull);
    expect(decoded!.item.role, MediaItemRole.main);
    expect(decoded.item.edition, isNull);
  });
}
