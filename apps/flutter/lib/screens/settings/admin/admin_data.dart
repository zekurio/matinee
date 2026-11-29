import '../../../api/matinee_api.dart';
import '../../../query/server_data.dart';

/// What the admin pages read from the server, each kept only while a page
/// shows it. A change invalidates the read it moved, so the page shows
/// what the server has now.

final adminLibrariesProvider = serverQuery((api) => api.libraries.list());
final metadataProvidersProvider = serverQuery(
  (api) => api.metadata.providers(),
);
final metadataLanguagesProvider = serverQuery(
  (api) => api.metadata.languages(),
);
final metadataSettingsProvider = serverQuery((api) => api.metadata.settings());

/// One folder of the server's, or where it starts with null.
final folderProvider = serverQueryFamily(
  (api, String? path) => api.admin.browse(path: path),
);

/// The services requests can go through, each describing its own fields.
final fulfilmentSourcesProvider = serverQuery(
  (api) => api.admin.fulfilment.sources(),
);
final adminConnectionsProvider = serverQuery(
  (api) => api.admin.fulfilment.connections(),
);

/// The library the folder of a kind of title lands in, by the folders
/// Matinee scans.
final fulfilmentLandingProvider = serverQueryFamily(
  (api, ({String kind, String folder}) query) =>
      api.admin.fulfilment.landing(kind: query.kind, folder: query.folder),
);

final adminUsersProvider = serverQuery((api) => api.admin.users.list());
final adminInvitesProvider = serverQuery((api) => api.admin.invites.list());
final inviteOptionsProvider = serverQuery((api) => api.admin.invites.options());
final adminGroupsProvider = serverQuery((api) => api.admin.groups.list());

/// The group names the provider sent for linked accounts, which a
/// group's editor offers as it names one to follow.
final adminProviderGroupsProvider = serverQuery(
  (api) => api.admin.groups.providerGroups(),
);

/// The sign-in methods the server offers, which the user list reads to
/// tell whether an account can sign in.
final authConfigProvider = serverQuery((api) => api.auth.config());

/// The queues and tasks as `admin.jobs.live` sends them: how they stand,
/// then again on each change, so a reconnect loses nothing. The server
/// waits a second after a change before it sends, so an action invalidates
/// it to open it again, which starts with the change.
final jobsProvider = serverStream((api) => api.admin.jobs.live());

final transcodingProvider = serverQuery((api) => api.admin.transcoding.get());
final trickplayProvider = serverQuery((api) => api.admin.trickplay.get());
final authSettingsProvider = serverQuery((api) => api.admin.auth.get());
final brandingProvider = serverQuery((api) => api.admin.branding.get());
final networkProvider = serverQuery((api) => api.admin.network.get());

/// Whether a library is busy: the page asks again while one is.
bool libraryBusy(Library library) => library.scanning || library.refreshing;
