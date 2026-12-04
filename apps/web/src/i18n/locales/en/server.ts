import { defineMessages } from "../../catalog"

/*
 * Text the server sends in English, word for word, so `translateKnown()`
 * finds it: error messages, the auth error on sign-in redirects, and what
 * the jobs panel and the library dialog show. Where a placeholder
 * pattern would also match a longer text, the longer one comes first.
 */
export default defineMessages("server", {
  "server.recommendations.tmdbRequired":
    "Choose a TMDB title to change your recommendations.",
  "server.catalog.titleNotFound": "Matinee can't find this title.",
  "server.catalog.lookupDown":
    "Matinee can't look titles up right now. Try again in a minute.",
  "server.catalog.filterGone":
    "One of these filters isn't on offer anymore. Clear it and try again.",
  "server.catalog.filtersRefused":
    "The catalog didn't take these filters. Change them and try again.",
  "server.fulfilment.slugConflict":
    "A connection already uses this slug. Choose another slug.",
  "server.fulfilment.optionsMissing":
    "Choose each of the connection's options.",
  "server.fulfilment.settingsInvalid": "Check the connection's settings.",
  "server.fulfilment.folderLost":
    "{folder} isn't in any library Matinee scans for this kind of title. Choose the library it lands in, or save it to another folder.",
  "server.fulfilment.hiddenLibrary":
    "This connection sends titles to a library you can't see, so you can't change it.",
  "server.fulfilment.defaultFilmsHidden":
    "The default for films sends titles to a library you can't see, so you can't replace it.",
  "server.fulfilment.defaultShowsHidden":
    "The default for shows sends titles to a library you can't see, so you can't replace it.",
  "server.fulfilment.filmFolder": "Choose the folder films are saved to.",
  "server.fulfilment.showFolder": "Choose the folder shows are saved to.",
  "server.fulfilment.noRules": "This connection doesn't take override rules.",
  "server.fulfilment.ruleCondition": "Give the rule at least one condition.",
  "server.fulfilment.ruleSettings":
    "Choose each of the rule's settings from the connection's choices.",
  "server.fulfilment.ruleSetting":
    "Choose at least one setting the rule changes.",
  "server.fulfilment.ruleUsers": "Choose accounts that exist.",
  "server.fulfilment.ruleMissing": "Rule not found.",
  "server.fulfilment.rulesChanged":
    "The rules changed. Reload them and try again.",
  "server.fulfilment.keywordsNeedTmdb":
    "Keywords come from TMDB. Set MATINEE_TMDB_API_KEY first.",
  "server.fulfilment.ruleLanguage": "Choose a language from the list.",
  "server.catalog.matchFailed":
    "This title couldn't be matched at the destination library's metadata provider.",
  "server.requests.missing": "This request isn't available.",
  "server.requests.seasons": "Choose seasons listed for this show.",
  "server.requests.notNow": "You can't request this title right now.",
  "server.requests.filmHere":
    "This film is already here, so there's nothing to request.",
  "server.requests.declined":
    "This title was declined, so it can't be requested until an admin allows it again.",
  "server.requests.declineWaiting":
    "Only a waiting request can be declined. Give up on an accepted one instead.",
  "server.requests.giveUpAccepted":
    "Only an accepted request that hasn't arrived can be given up.",
  "server.requests.notDeclined":
    "This request isn't declined any more. Reload the list.",
  "server.requests.notFailing":
    "This request isn't failing any more. Reload the list.",
  "server.requests.cursor": "Reload this list and try again.",
  "server.requests.noConnection":
    "Choose a usable fulfilment connection for this library.",
  "server.requests.unresolvedTitle":
    "Cannot resolve the title identity. Check its metadata match and retry.",
  "server.requests.deliveryFailed":
    "Request delivery failed. Check the connection and retry.",
  "server.requests.moveTarget": "Choose a library this title can go to.",
  "server.requests.moveWaiting":
    "Only a waiting request can move to another library.",
  "server.requests.moveChanged":
    "This request changed. Reload the list and try again.",
  "server.requests.moveHeld":
    "{library} already has this show, so its new seasons go there too.",
  "server.requests.moveTaken":
    "{library} already has a request for this title. Leave this one where it is, or decline it.",

  "server.fulfilment.keyFile":
    "Cannot read the connection key file. Check its path and permissions.",
  "server.fulfilment.field.baseUrl": "Base URL",
  "server.fulfilment.field.qualityProfile": "Quality profile",
  "server.fulfilment.field.rootFolder": "Root folder",
  "server.fulfilment.field.tags": "Tags",
  "server.fulfilment.field.minimumAvailability": "Minimum availability",
  "server.fulfilment.field.seasonFolders": "Season folders",
  "server.fulfilment.field.monitorNewSeasons": "Monitor new seasons",
  "server.fulfilment.field.animeSeriesType": "Anime series type",
  "server.fulfilment.field.animeQualityProfile": "Anime quality profile",
  "server.fulfilment.field.animeRootFolder": "Anime root folder",
  "server.fulfilment.field.animeTags": "Anime tags",
  "server.fulfilment.field.externalUrl": "External URL",
  "server.fulfilment.field.search": "Automatic search",
  "server.fulfilment.field.tagRequests": "Tag requests",
  "server.fulfilment.availability.announced": "Announced",
  "server.fulfilment.availability.inCinemas": "In cinemas",
  "server.fulfilment.availability.released": "Released",
  "server.fulfilment.field.seriesType": "Series type",
  "server.fulfilment.httpUrl": "Use an HTTP or HTTPS URL.",
  "server.fulfilment.unknownSource": "Choose an available fulfilment source.",
  "server.fulfilment.keyTwice": "Set the connection key or its file, not both.",
  "server.fulfilment.keyMoved":
    "The connection's URL or source changed, so Matinee won't send its saved API key there. Enter the API key for the new server.",
  "server.fulfilment.connectionMissing": "Connection not found.",
  "server.fulfilment.unreachable":
    "Cannot reach the connection. Check its URL and network access.",
  "server.fulfilment.keyRejected":
    "The connection rejected the API key. Check the saved key or environment variable.",
  "server.fulfilment.operationRejected":
    "The connection rejected the operation. Check its configuration and logs.",
  "server.fulfilment.replyTooLarge":
    "The connection sent a reply too large to read. Check its configuration and logs.",
  "server.fulfilment.notRadarr": "This URL is not a Radarr server.",
  "server.fulfilment.notSonarr": "This URL is not a Sonarr server.",
  "server.fulfilment.titleNotFound":
    "The connection could not find this title. Check its external identifier.",
  "server.fulfilment.titleRemoved":
    "The title was removed from the connection. Retry the request.",
  "server.fulfilment.transferFailed":
    "A transfer failed. Check the connection's queue.",
  "server.fulfilment.seriesType.standard": "Standard",
  "server.fulfilment.seriesType.daily": "Daily",
  "server.fulfilment.seriesType.anime": "Anime",
  "server.downloads.tooManyAudioTracks":
    "A download can hold at most 16 audio tracks.",
  "server.downloads.selectedAudioUnavailable":
    "The selected audio tracks aren't available in this file.",
  "server.downloads.noDownloadVideo":
    "The server can't encode video in a codec this device plays.",
  "server.downloads.noDownloadAudio":
    "No audio conversion is available for this device.",
  // rpc/base.ts: every procedure.
  "server.rpc.signInFirst": "Sign in first.",
  "server.rpc.adminsOnly": "Only admins can do this.",
  // {permission} like library.scan, as the API names it.
  "server.rpc.accountPermission":
    "Your account doesn't have the {permission} permission.",
  "server.rpc.tokenPermission":
    "This API token doesn't have the {permission} permission.",
  "server.rpc.wholeAccount":
    "This takes a session, or an API token with all permissions.",
  "server.rpc.mainProfile": "This takes a full sign-in as the main profile.",
  "server.rpc.deviceScope": "This device can't do that. Use a full sign-in.",
  "server.rpc.profileScope":
    "This profile can't do that. Switch to the main profile.",
  // {permissions} like "group.update, invite.create".
  "server.rpc.ownPermissions":
    "You can only grant or take away permissions you have yourself. You don't have {permissions}.",
  "server.rpc.passkeysOff": "Passkeys are turned off on this server.",
  "server.rpc.passwordsOff": "Passwords are turned off on this server.",
  "server.rpc.localAuthOff": "Local sign-in is turned off on this server.",

  // rpc/errors.ts: input that fails its schema, when its own message is no
  // help.
  "server.rpc.checkInput": "Check what you entered and try again.",

  // rpc/auth.ts: setup, sign-up, sign-in, and devices.
  "server.auth.badCredentials": "Wrong username or password.",
  "server.auth.accountDisabled":
    "This account has been disabled. Ask an admin for help.",
  "server.auth.accountExpired":
    "This account has expired. Ask an admin for help.",
  "server.auth.signUpClosed": "Sign-up is closed on this server.",
  "server.auth.signUpOff": "Sign-up is turned off on this server.",
  "server.auth.pendingGone":
    "This sign-in expired. Continue with single sign-on again.",
  "server.auth.accountGone": "This account no longer exists.",
  "server.auth.deviceGone":
    "That code doesn't work. It may have expired, or been used already.",
  "server.auth.setupDone": "Setup is already done.",
  "server.auth.setupTokenMismatch":
    "That setup token doesn't match the one in the log.",
  "server.auth.setupTokenFirst": "Enter the setup token first.",
  "server.auth.setupWithOidc": "Sign in with {provider} to set up Matinee.",
  "server.auth.usernameTaken": "That username is taken.",
  "server.auth.signUpInvalid": "The sign-up request is invalid.",
  "server.auth.setupDoneSignIn": "Setup is already done. Sign in instead.",
  "server.auth.ssoOff": "Single sign-on is turned off.",
  "server.auth.signOutFirst": "Sign out before creating a new account.",
  "server.auth.appSignInGone":
    "This sign-in expired or was used already. Try again.",
  "server.auth.deviceCodeExpired": "This code expired. Get a new one.",
  "server.auth.tooManyTries": "Too many tries. Wait a while and try again.",
  "server.auth.devicePollTooSoon": "Wait {seconds} seconds between polls.",
  "server.auth.inviteGone":
    "This invite link doesn't work. It may have expired, or been used already.",
  "server.auth.inviteOidcLinked":
    "This sign-in is already linked to an account. Sign in instead.",
  "server.auth.recoveryGone":
    "This recovery link doesn't work. It may have expired, or been used already.",
  "server.auth.recoveryInvalid": "The recovery request is invalid.",

  // auth/apps.ts: the sign-in page an app opens, when its request is bad.
  "server.auth.appRequestInvalid":
    "This sign-in request is invalid. Start again in the app.",

  // auth/oidc.ts and auth/oidc-accounts.ts: single sign-on, also as the
  // auth error on redirects.
  "server.oidc.noLinkedAccountBoth":
    "No account is linked to this sign-in. Sign in with your password or passkey, then link it in settings.",
  "server.oidc.noLinkedAccountPassword":
    "No account is linked to this sign-in. Sign in with your password, then link it in settings.",
  "server.oidc.noLinkedAccount":
    "No account is linked to this sign-in. Sign in with a passkey, then link it in settings.",
  // The same, while passkeys are off.
  "server.oidc.noLinkedAccountSso":
    "No account is linked to this sign-in. Ask an admin for access.",
  "server.oidc.linkedElsewhere":
    "This sign-in is already linked to another account.",
  "server.oidc.alreadyLinked":
    "Your account is already linked to another sign-in at this provider. Unlink it in settings first.",
  "server.oidc.setupFirst": "Create the admin account on the setup page first.",
  "server.oidc.setupNotAdminGroups":
    "Only an admin at {provider} can set up Matinee. Add your account to {groups} or give it the {claim} claim with the value admin, then sign in again.",
  "server.oidc.setupNotAdminGroupsOnly":
    "Only an admin at {provider} can set up Matinee. Add your account to {groups}, then sign in again.",
  "server.oidc.setupNotAdmin":
    "Only an admin at {provider} can set up Matinee. Give your account the {claim} claim with the value admin, then sign in again.",
  "server.oidc.notInAllowedGroups":
    "Your account isn't in a group allowed to sign in to Matinee. Ask an admin for access.",
  "server.oidc.groupsUnverified":
    "Couldn't verify your group membership with the sign-in provider. Try again, or ask an admin to check the groups claim.",
  "server.oidc.differentProvider":
    "This account is linked to a different sign-in provider.",
  "server.oidc.noRefreshToken":
    "This account has no refresh token. Include the offline_access scope and have the user sign in again.",
  "server.oidc.syncFailed":
    "Couldn't refresh claims from the sign-in provider. Check the server log for details.",
  "server.oidc.syncRefused":
    "The sign-in provider refused to refresh this account.",
  "server.oidc.unreachable": "Couldn't reach the sign-in provider.",
  "server.oidc.misconfigured":
    "Single sign-on isn't set up correctly. Ask an admin to check the server log.",
  "server.oidc.signInToLink": "Sign in before linking an account.",
  "server.oidc.expired": "Sign-in expired. Try again.",
  "server.oidc.noIdToken":
    "Your provider didn't send the sign-in token Matinee needs. Ask an admin to check the provider's settings.",
  "server.oidc.signInAgainToLink": "Sign in again before linking an account.",
  "server.oidc.refused": "The provider refused the sign-in.",
  "server.oidc.accessDenied":
    "The provider denied access. Try again, or ask an admin to check the provider's access rules.",
  "server.oidc.loginRequired": "Sign in at the provider, then try again.",
  "server.oidc.consentRequired":
    "The provider needs your consent first. Try again and accept the request.",
  "server.oidc.interactionRequired":
    "The provider needs you to finish a step there. Try again.",
  "server.oidc.invalidRequest":
    "The provider rejected the sign-in request. Ask an admin to check the single sign-on settings.",
  "server.oidc.providerError": "The provider had an error. Try again later.",
  "server.oidc.providerUnavailable":
    "The provider is unavailable right now. Try again later.",
  "server.oidc.failed":
    "Sign-in failed. Try again, or ask an admin to check the server log.",

  // auth/passkeys.ts.
  "server.passkeys.requestExpired": "The passkey request expired. Try again.",
  "server.passkeys.checkFailed": "Passkey check failed.",
  "server.passkeys.notVerified": "The passkey could not be verified.",
  "server.passkeys.signInExpired": "The sign-in request expired. Try again.",

  // auth/avatars.ts. Its wrong-type message is validation.avatarType.
  "server.avatars.unreadable": "Couldn't read that image. Try another file.",
  "server.avatars.noPicture":
    "Your provider hasn't sent a picture. Sign in with it once to fetch it.",
  // A failed job's label in the profile pictures queue.
  "server.avatars.uploadLabel": "an upload",

  // rpc/account.ts.
  "server.account.lastMethod":
    "Add another sign-in method before removing your last way to sign in.",
  "server.account.lastLink":
    "Local sign-in is off, so single sign-on is your only way to sign in. Keep it linked.",
  "server.account.currentPasswordRequired": "Enter your current password.",
  "server.account.currentPasswordWrong": "That current password isn't right.",
  "server.account.notFound": "Account not found.",
  "server.account.passkeyOtherAccount":
    "This passkey request belongs to another account.",
  "server.account.passkeyNotFound": "Passkey not found.",
  "server.account.noLinkedAccount": "No account is linked.",
  "server.account.currentSession": "Sign out to end the session you're using.",
  "server.account.sessionGone": "That session already ended.",
  "server.account.apiTokenGone": "That API token was already revoked.",
  "server.account.apiTokenGrant":
    "An API token can't grant permissions it doesn't have.",
  "server.account.apiTokenAccountGrant":
    "You can only give an API token permissions your account has.",
  "server.account.noApiToken": "This request didn't come with an API token.",

  // rpc/admin-users.ts.
  "server.adminUsers.gone": "That user no longer exists. Reload the list.",
  "server.adminUsers.above":
    "{name} is an admin, and only an admin changes an admin's account.",
  "server.adminUsers.lastSignInMethod":
    "Add a password or passkey before unlinking this account's only way to sign in.",
  "server.adminUsers.lastLinkPasskeysOff":
    "Local sign-in is off, so single sign-on is this account's only way to sign in.",
  "server.adminUsers.expiresInPast": "Choose an expiration date in the future.",
  "server.adminUsers.recoveryNoMethod":
    "Turn on passwords or passkeys before creating a recovery link.",
  "server.adminUsers.recoveryDisabled":
    "Enable this account before creating a recovery link.",
  "server.adminInvites.gone": "That invite no longer exists. Reload the list.",
  "server.adminInvites.noMethod":
    "Turn on passwords, passkeys, or single sign-on before creating an invite link.",
  // access/media.ts and rpc/playback-start.ts: an account's limits.
  "server.access.downloadVideoOff":
    "The server may not convert video for your account. Download the file as it is or keep its video.",
  "server.access.overLimitSeek":
    "This file is over the bit rate your account may stream. Pick a lower quality to watch it.",
  "server.access.overLimitNoEncoding":
    "This file is over the bit rate your account may stream, and the server may not convert video for your account. Ask whoever runs the server.",
  "server.access.overLimitEncodeFailed":
    "This file is over the bit rate your account may stream, and converting its video failed. Try again or ask whoever runs the server.",
  "server.access.overLimitNoVersion":
    "This file is over the bit rate your account may stream, and the server can't make a version this device plays under that limit. Try another device or ask whoever runs the server.",
  "server.access.needsEncoding":
    "This device needs the video converted, but the server may not convert video for your account. Try another device or ask whoever runs the server.",
  "server.access.tooManyStreamsOne":
    "Your account is playing on 1 device, the most it may. Stop one to watch here.",
  "server.access.tooManyStreams":
    "Your account is playing on {count} devices, the most it may. Stop one to watch here.",

  // rpc/admin-groups.ts and access/groups.ts: access groups.
  "server.adminGroups.gone": "That group no longer exists. Reload the list.",
  "server.adminGroups.nameTaken": "Another group has that name.",
  "server.adminGroups.everyone":
    "Every account is in this group, so it can't be deleted. Take its libraries away instead.",
  "server.adminUsers.lastAdmin":
    "{name} is the only admin who can sign in. Make someone who can sign in an admin first.",
  "server.adminUsers.lastAdminDemote":
    "You're the only admin who can sign in. Make someone who can sign in an admin before you step down.",
  "server.adminUsers.lastAdminDisable":
    "You're the only admin who can sign in. Make someone who can sign in an admin before you disable your account.",
  "server.adminUsers.lastAdminDelete":
    "You're the only admin who can sign in. Make someone who can sign in an admin before you delete your account.",

  // rpc/admin-auth.ts: saving passwords, passkeys, and single sign-on settings.
  // {url} is the issuer's discovery document URL.
  "server.adminAuth.issuerRequired":
    "Enter an issuer URL to turn on single sign-on.",
  "server.adminAuth.clientIdRequired":
    "Enter a client ID to turn on single sign-on.",
  "server.adminAuth.groupsClaimRequired":
    "Set a groups claim to use admin groups or allowed groups.",
  "server.adminAuth.plainHttp":
    "Use an https issuer URL. Plain http only works for a provider on localhost, unless the server sets MATINEE_OIDC_ALLOW_HTTP=true.",
  "server.adminAuth.secretForOldClient":
    "The saved client secret is for the previous issuer and client ID. Enter the new client's secret, or remove the saved one.",
  "server.adminAuth.noMethod":
    "Keep passwords, passkeys, or single sign-on on. Without any of them, nobody can sign in.",
  "server.adminAuth.passwordsOffLink":
    "Add a passkey or link single sign-on under Settings → Account before turning passwords off.",
  "server.adminAuth.passkeysOffLink":
    "Link your account to single sign-on under Settings → Account before turning passkeys off.",
  "server.adminAuth.passkeysOffSaveFirst":
    "Set a password or save single sign-on and link your account under Settings → Account before turning passkeys off.",
  "server.adminAuth.ssoOnlyIssuer":
    "You sign in only through single sign-on. Set a password or add a passkey before changing the issuer.",
  "server.adminAuth.ssoOnlyOff":
    "You sign in only through single sign-on. Set a password or add a passkey before turning it off.",
  "server.adminAuth.ssoOnlyIssuerPasskeysOff":
    "You sign in only through single sign-on. Turn passwords or passkeys on and add one before changing the issuer.",
  "server.adminAuth.ssoOnlyOffPasskeysOff":
    "You sign in only through single sign-on. Turn passwords or passkeys on and add one before turning it off.",
  "server.adminAuth.discoveryTimeout": "{url} didn't answer within 10 seconds.",
  "server.adminAuth.issuerMismatch":
    "The provider calls itself {issuer}. Use exactly that as the issuer URL.",
  "server.adminAuth.issuerDiffers":
    "The provider's discovery document names a different issuer. Copy it exactly, including any trailing slash.",
  "server.adminAuth.notDiscovery":
    "{url} isn't a discovery document. Check the issuer URL.",
  "server.adminAuth.discoveryRefused":
    "Couldn't load {url}: the connection was refused.",
  "server.adminAuth.discoveryHost":
    "Couldn't load {url}: the host name wasn't found.",
  "server.adminAuth.discoveryTimedOut":
    "Couldn't load {url}: the connection timed out.",
  "server.adminAuth.discoveryCertificate":
    "Couldn't load {url}: its TLS certificate isn't trusted.",
  "server.adminAuth.discoveryFailed":
    "Couldn't load {url}. Check the server log for details.",

  // rpc/admin-jobs.ts and the jobs panel. {name} is a queue's name.
  "server.jobs.noQueue": "There's no such queue.",
  "server.jobs.noTask": "There's no such task.",
  "server.jobs.fixedConcurrencyOne": "{name} always runs 1 job at once.",
  "server.jobs.fixedConcurrency": "{name} always runs {count} jobs at once.",
  "server.jobs.maxConcurrency": "{name} runs at most {count} jobs at once.",
  "server.jobs.maxConcurrencyOne": "{name} runs at most 1 job at once.",
  // The clean-transcodes task, with the cache limits filled in.
  "server.jobs.cleanTranscodes":
    "Delete encodes nobody played for {hours} hours, then the least recently played past {size} GB, and downloads nobody fetched from for {hours} hours.",
  // Failed jobs' labels, with an id.
  "server.jobs.libraryLabel": "library {id}",
  "server.jobs.artworkLabel": "artwork {id}",
  // A failed job's or task's message when its error has none of its own.
  "server.jobs.failed": "This job failed. The server log has the details.",
  "server.jobs.taskFailed": "This task failed. The server log has the details.",
  // The concurrency notes the queues send, in jobs-concurrency.tsx.
  "server.jobs.note.subtitle-prepare":
    "Files whose indexed text subtitles are prepared at once.",
  "server.jobs.note.downloads":
    "Downloads encoded at once. Each one uses an encoder as a stream would; raise it if the server keeps up.",
  "server.jobs.note.download-copies":
    "Downloads copied at once. A copy reads the file and converts at most its audio; raise it if the disks keep up.",
  "server.jobs.note.artwork":
    "Provider images downloaded and resized at once. A library's first metadata fetch queues thousands.",
  "server.jobs.note.media-probe":
    "Files ffprobe reads at once. Raise it to finish the first scan of a large library sooner.",
  "server.jobs.note.trickplay":
    "Videos getting seek bar previews at once. An episode takes about 20 seconds, a movie a few minutes.",

  // rpc/libraries.ts.
  "server.libraries.notFound": "Library not found.",
  "server.libraries.unreadableFolder":
    "{path} isn't a folder the server can read.",
  "server.libraries.noProvider":
    "Pick a metadata provider for this library first.",
  "server.libraries.noStartPoint":
    "Can't find a point to start this file from.",
  "server.libraries.cantRead": "Can't read {path}.",

  // rpc/titles.ts, rpc/playback.ts, rpc/profiles.ts, and rpc/people.ts.
  // rpc/admin-network.ts: the network settings.
  "server.network.invalidRange":
    "{entry} isn't an address or a range like 192.168.0.0/16.",

  // rpc/party.ts: watch parties.
  "server.party.over": "This watch party is over.",
  "server.party.ownerOnly": "Only the party's owner can do this.",
  "server.party.full": "This watch party is full.",
  "server.party.queueFull": "The party's queue is full.",
  "server.party.notEnded":
    "This one hasn't ended yet. Only the party's owner can skip ahead.",
  "server.party.entryGone": "That's no longer in the party's queue.",
  "server.party.removed": "You were removed from this watch party.",
  "server.party.notMember": "That person isn't in the party anymore.",
  "server.party.self": "Pick someone other than yourself.",
  "server.party.notIn": "You aren't in a watch party.",

  "server.titles.notFound": "This title isn't in any library.",
  "server.titles.gone": "This title isn't in any library. Reload the page.",
  "server.titles.fileGone": "This file isn't in any library. Reload the page.",
  "server.titles.fileNotFound": "This file isn't in any library.",
  "server.titles.sameLibrary": "Pick a title in the same library.",
  "server.titles.mergePickOther": "Pick at least one other title to merge.",
  "server.titles.mergeNotFound": "One of those titles isn't in any library.",
  "server.titles.mergeSameKindAndLibrary":
    "You can only merge titles of the same type in the same library.",
  "server.titles.splitNoTitle": "This file doesn't belong to a title yet.",
  "server.titles.splitOnlyFile":
    "This file is already the only file in its title.",
  "server.titles.invalidTrailer": "Enter a valid YouTube link or video ID.",
  "server.favorites.notShow": "Only a show has seasons.",
  "server.favorites.seasonGone":
    "This season has no files anymore. Reload the page.",
  "server.playback.unplayable": "This device can't play this file.",
  "server.playback.segmentOrder":
    "Segment end time must be after its start time.",
  "server.playback.segmentDuration":
    "Segment end time can't exceed the video's duration.",
  "server.profiles.notFound": "Nobody on this server has that username.",
  "server.profiles.importUnreadable":
    "Couldn't read that watch history export. Use Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON.",
  "server.people.noCredits":
    "No movie or show in the libraries credits this person.",
  "server.people.notFound": "Person not found.",

  // rpc/collections.ts.
  "server.collections.notFound": "Collection not found.",

  // rpc/images.ts: editing the images of a title, season, or episode.
  "server.images.needsSeason": "Give the episode's season too.",
  "server.images.noSeasons": "Only shows have seasons and episodes.",
  "server.images.wrongSlot":
    "Movies and shows take a poster, backdrop, or logo, seasons a poster, and episodes a still.",
  "server.images.gone": "That image isn't available any more. Search again.",

  // media/download-encode.ts: what a download spec asks of a file. The
  // longer "audio" text comes before the shorter one it would also match.
  "server.downloads.unreadable":
    "This file can't be read. Try again once the server has scanned it.",
  "server.downloads.notVideo": "Only videos can be downloaded this way.",
  "server.downloads.noDuration":
    "The server doesn't know how long this video is, so it can't make a download of it.",
  "server.downloads.noAudioTrack": "This file has no audio track {index}.",
  "server.downloads.audioTwice": "Pick each audio track once.",
  "server.downloads.subtitleTwice": "Pick each subtitle track once.",
  "server.downloads.noSubtitle":
    "That subtitle isn't in this file anymore. Reload the page and pick again.",
  "server.downloads.textSubtitlesOnly":
    "Only text subtitles go in an MP4 file. Burn this one in, or download a Matroska file.",
  "server.downloads.subtitleUnreadable": "Subtitles {label} can't be read.",
  "server.downloads.audioNotMp4":
    "{format} audio can't go in an MP4 file as it is. Convert that track instead.",
  "server.downloads.cantEncodeAudio": "This server can't encode {codec} audio.",
  "server.downloads.cantEncodeVideo": "This server can't encode {codec}.",
  "server.downloads.burnInNeedsEncode":
    "Burning in subtitles needs the video converted.",
  "server.downloads.noPictureSubtitle":
    "That picture subtitle isn't in this file anymore. Reload the page and pick again.",
  "server.downloads.videoNotMp4":
    "{codec} video can't go in an MP4 file as it is. Convert the video instead.",
  "server.downloads.encodeFailed":
    "The server can't encode this video with its transcoding settings.",

  // The metadata providers, as the library dialog lists them, and their
  // failures in rpc/titles.ts, rpc/libraries.ts, and metadata/refresh.ts.
  "server.metadata.tmdbDescription":
    "The Movie Database. Movies and shows, with episode stills and logos. Radarr uses it.",
  "server.metadata.tmdbSetup":
    "Set MATINEE_TMDB_API_KEY to an API key or read access token.",
  "server.metadata.tmdbNotSetUp":
    "TMDB isn't set up. Set MATINEE_TMDB_API_KEY to an API key or read access token.",
  "server.metadata.tmdbRejectedKey":
    "TMDB rejected the API key. Set MATINEE_TMDB_API_KEY to an API key or read access token.",
  "server.metadata.tmdbKeyMissing": "MATINEE_TMDB_API_KEY isn't set",
  "server.metadata.tmdbKeyEmpty": "Enter a TMDB API key first.",
  "server.metadata.tmdbConnected": "Connected to TMDB.",
  "server.metadata.tmdbRejectedShort": "TMDB rejected the API key.",
  "server.metadata.tvdbDescription":
    "Shows in the season order Sonarr uses, plus movies, logos, and episode images.",
  "server.metadata.tvdbSetup":
    "Set MATINEE_TVDB_API_KEY, and MATINEE_TVDB_PIN if your key needs a subscriber PIN.",
  "server.metadata.tvdbNotSetUp":
    "TheTVDB isn't set up. Set MATINEE_TVDB_API_KEY, and MATINEE_TVDB_PIN if your key needs a subscriber PIN.",
  "server.metadata.tvdbRejectedKey":
    "TheTVDB rejected the API key. Set MATINEE_TVDB_API_KEY, and MATINEE_TVDB_PIN if your key needs a subscriber PIN.",
  "server.metadata.tvdbKeyMissing": "MATINEE_TVDB_API_KEY isn't set",
  "server.metadata.tvdbKeyEmpty": "Enter a TheTVDB API key first.",
  "server.metadata.tvdbConnected": "Connected to TheTVDB.",
  "server.metadata.tvdbRejectedPin": "TheTVDB rejected the API key or PIN.",
  "server.metadata.rejectedKey":
    "{provider} rejected the API key. Check the server's configuration.",
  "server.metadata.noEntry": "{provider} has no entry with that id.",
  "server.metadata.noAnswer":
    "{provider} didn't answer. Try again in a minute.",
  "server.metadata.unreadable":
    "{provider} sent a reply Matinee couldn't read. Try again later.",
  "server.metadata.tooLarge":
    "{provider} sent a reply too large for Matinee to read.",
  "server.metadata.keepsFailing": "{provider} keeps failing, stopping for now.",
  "server.metadata.unreachable": "Couldn't reach {provider}",
  // metadata/http.ts, and media/artwork.ts with an image URL as {name}.
  "server.metadata.answeredFor": "{provider} answered {status} for {path}",
  "server.metadata.answered": "{name} answered {status}",

  // media/process.ts: ffmpeg and ffprobe runs in jobs. What the program
  // printed goes to the log, not here.
  "server.process.startFailed": "Couldn't start {name}.",
  "server.process.timedOut": "{name} timed out after {seconds} s",
  "server.process.exited": "{name} exited with {code}",
  // media/downloads.ts: an encode or copy whose ffmpeg stopped with an error.
  "server.process.stopped": "{name} stopped (exit {code}).",

  // Job failures in media/: ffprobe.ts, blurhash.ts, trickplay.ts, artwork.ts.
  "server.media.subtitlePrepareFailed": "Couldn't prepare subtitles for {path}",
  "server.media.ffprobeNotJson": "ffprobe printed something other than JSON",
  "server.media.ffprobeNoStreams": "ffprobe found no video or audio streams",
  "server.media.noPamHeader": "ffmpeg's output has no PAM header",
  "server.media.notRgba": "ffmpeg's output isn't an RGBA image",
  "server.media.noFrameSize": "ffprobe didn't read the size of a frame",
  "server.media.noFrame":
    "ffmpeg couldn't decode a single frame of the video. The file may be damaged or incomplete.",
  "server.media.tooLarge": "{url} is too large",
  "server.media.notImage": "{url} isn't a JPEG, PNG, or WebP image",
  "server.media.imageFetchFailed":
    "Couldn't download this image. Try again later.",
  // media/subtitles.ts: a container the Matroska or WebM parser can't read.
  "server.media.subtitlesUnreadable":
    "This file's subtitles couldn't be read. Its container may be damaged.",

  // transcode/: the capability checks' errors when ffmpeg printed nothing.
  "server.transcoding.timedOut": "Timed out.",
  "server.transcoding.deviceClosed": "The device didn't open.",
  "server.transcoding.ffmpegDidntRun": "ffmpeg didn't run.",
  "server.transcoding.ffmpegFailed": "ffmpeg failed.",
  "server.transcoding.noEncoder":
    "This ffmpeg has no {codec} encoder. Install a build that includes one, or set MATINEE_FFMPEG_PATH to one that does.",
  "server.transcoding.deviceMissing": "{path} doesn't exist or isn't readable.",
  "server.transcoding.otherEncoder":
    "Matinee would encode with {encoder} instead of this device, so this device isn't used.",

  // notifications/webhooks.ts, stats/live.ts, auth/oidc-inspector.ts.
  "server.webhooks.notFound": "Webhook target not found.",
  "server.webhooks.invalidUrl": "Enter a valid http or https webhook URL.",
  "server.webhooks.schemeOnly": "Webhook URLs must use http or https.",
  "server.webhooks.missingHost": "Webhook URL must include a host name.",
  "server.webhooks.noCredentials":
    "Webhook URLs must not include embedded credentials.",
  "server.webhooks.hostBlocked": "That webhook host isn't allowed.",
  "server.webhooks.addressBlocked": "That webhook address isn't allowed.",
  "server.live.sessionInactive": "That playback session isn't active.",
  "server.live.stoppedByAdmin": "Playback was stopped by an administrator.",
  "server.oidc.invalidInspectClaims":
    "Claims must be a JSON object with valid JSON values.",

  // Viewing profiles.
  "server.profile.locked": "Enter this profile's PIN to switch to it.",
  "server.profile.pinned": "This device stays on its own profile.",
  "server.profile.notFound": "That profile doesn't exist on this account.",
  "server.profile.wrongPin": "That PIN isn't right.",
  "server.profile.pinLocked":
    "Too many wrong PINs. Wait a while and try again.",
  "server.profile.tokenNoPin":
    "An API token acts as its profile without a PIN.",
  "server.profile.tooMany":
    "This account already has as many profiles as it may.",
  "server.profile.primaryLimits":
    "The main profile follows the account's access, so it takes no limits.",
  "server.profile.primaryRemove": "The main profile can't be removed.",
})
