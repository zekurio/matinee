import { defineMessages, plural } from "../../catalog"

export default defineMessages("account", {
  // The profile: picture, display name, and what it shares.
  "account.profile.title": "Profile",
  // The link text in account.profile.description.
  "account.picture.changeFailed": "Couldn't change your picture",
  "account.picture.change": "Change picture",
  "account.picture.upload": "Upload picture",
  "account.picture.useProvider": "Use {provider} picture",
  "account.picture.remove": "Remove picture",
  // Errors preparing a picture for upload, in lib/avatar.ts.
  "account.picture.unreadable": "Couldn't read that image. Try another file.",
  "account.picture.noResize": "Your browser can't resize images.",
  "account.picture.prepareFailed": "Couldn't prepare that image.",
  "account.displayName.label": "Display name",
  "account.displayName.saveFailed": "Couldn't save your name. {reason}",

  // What the profile shows to others, in profile-sharing.tsx.
  "account.sharing.failed": "Couldn't change what your profile shows",
  "account.sharing.favorites": "Show my favorites",
  "account.sharing.stats": "Show my statistics",

  // Password.
  "account.password.title": "Password",
  "account.password.set": "Set password",
  "account.password.change": "Change password",
  "account.password.none": "No password set.",
  "account.password.configured": "Password set",
  "account.password.configuredHint":
    "Signs in with your username and password.",
  "account.password.disabledHint":
    "Stored on your account, but passwords are turned off on this server.",
  "account.password.remove": "Remove password",
  "account.password.setTitle": "Set a password",
  "account.password.setDescription":
    "Use it to sign in with your username on any browser or device.",
  "account.password.changeTitle": "Change your password",
  "account.password.changeDescription":
    "Changing your password signs out your other sessions.",
  "account.password.current": "Current password",
  "account.password.new": "New password",
  "account.password.saved": "Password set",
  "account.password.changed": "Password changed",
  "account.password.saveFailed": "Couldn't save password",
  "account.password.removeTitle": "Remove your password?",
  "account.password.removeDescription":
    "You won't be able to sign in with a password until you set a new one.",
  "account.password.removed": "Removed password",
  "account.password.removeFailed": "Couldn't remove password",

  // Passkeys.
  "account.passkeys.title": "Passkeys",
  "account.passkeys.empty": "No passkeys yet.",
  // A passkey without a name.
  "account.passkeys.unnamed": "Passkey",
  "account.passkeys.synced": "Synced",
  // {time} is relative, like "3 days ago".
  "account.passkeys.used": "Used {time}",
  "account.passkeys.added": "Added {date}",
  "account.passkeys.remove": "Remove passkey",
  "account.passkeys.removeNamed": "Remove {name}",
  "account.passkeys.removeTitle": "Remove {name}?",
  "account.passkeys.removeTitleUnnamed": "Remove this passkey?",
  "account.passkeys.removeDescription":
    "You won't be able to sign in with it again.",
  "account.passkeys.removed": "Removed passkey",
  "account.passkeys.removeFailed": "Couldn't remove passkey",
  "account.passkeys.add": "Add passkey",
  "account.passkeys.addTitle": "Add a passkey",
  "account.passkeys.addDescription": "Your browser will ask you to confirm.",
  "account.passkeys.name": "Name (optional)",
  "account.passkeys.namePlaceholder": "Work laptop",
  "account.passkeys.waiting": "Waiting for your device…",
  "account.passkeys.addSucceeded": "Added passkey",
  "account.passkeys.addFailed": "Couldn't add passkey",

  // The single sign-on account linked to this one.
  "account.oidc.link": "Link {provider}",
  "account.oidc.linked": "Linked {date}",
  // A link from before single sign-on changed issuer.
  "account.oidc.stale":
    "Linked to an earlier {provider} setup, so it can't sign you in. Link it again.",
  "account.oidc.unlink": "Unlink",
  "account.oidc.unlinked": "Unlinked {provider}",
  "account.oidc.unlinkFailed": "Couldn't unlink {provider}",
  "account.oidc.none": "No {provider} account linked.",

  // Sessions.
  "account.sessions.title": "Sessions",
  "account.sessions.signOutOthers": "Sign out other sessions",
  "account.sessions.loadFailed": "Couldn't load your sessions. {reason}",
  "account.sessions.signedOut": "Signed out {session}",
  "account.sessions.signOutFailed": "Couldn't sign out that session",
  "account.sessions.signedOutCount": plural({
    one: "Signed out {count} session",
    other: "Signed out {count} sessions",
  }),
  "account.sessions.signOutOthersFailed":
    "Couldn't sign out the other sessions",
  "account.sessions.signOutTitle": "Sign out {session}?",
  "account.sessions.signOutTitleUnnamed": "Sign out this session?",
  "account.sessions.signOutDescription":
    "It has to sign in again to use Matinee.",
  "account.sessions.signOut": "Sign out",
  "account.sessions.signOutNamed": "Sign out {session}",
  "account.sessions.signOutOthersTitle": "Sign out every other session?",
  "account.sessions.signOutOthersDescription":
    "Every browser and app but this one has to sign in again.",
  "account.sessions.signOutOthersConfirm": "Sign out others",
  "account.sessions.thisDevice": "This device",
  // A session that stays on one viewing profile; {name} is the profile's.
  "account.sessions.pinned": "Stays on {name}",
  // A session signed in to watch only, as a TV approved by its code.
  "account.sessions.playbackOnly": "Playback only",
  "account.sessions.playbackOnlyHint":
    "Signed in to watch only. It can't change the account, its sign-ins, or the server.",
  "account.sessions.signedIn": "Signed in {date}",
  "account.sessions.activeNow": "Active now",
  "account.sessions.activeLastHour": "Active in the last hour",
  // {time} is relative, like "3 days ago".
  "account.sessions.active": "Active {time}",

  // API tokens, for services that call the API as the account.
  "account.apiTokens.title": "API tokens",
  "account.apiTokens.empty": "No API tokens yet.",
  // In place of the empty list, when no group lets the account make one.
  "account.apiTokens.notAllowed": "Your account may not create API tokens.",
  "account.apiTokens.loadFailed": "Couldn't load your API tokens. {reason}",
  "account.apiTokens.create": "Create token",
  "account.apiTokens.createTitle": "Create an API token",
  "account.apiTokens.createDescription":
    "Name it after what will use it, and give it only what that needs.",
  "account.apiTokens.name": "Name",
  "account.apiTokens.namePlaceholder": "Home automation",
  // What a token may do. The permissions themselves show as the API
  // names them, like library.scan.
  "account.apiTokens.permissions": "What it may do",
  "account.apiTokens.allPermissions": "All permissions",
  "account.apiTokens.allPermissionsHint":
    "Everything you can do in Matinee, including changing this account and its tokens.",
  // On a token in the list.
  "account.apiTokens.permissionCount": plural({
    one: "{count} permission",
    other: "{count} permissions",
  }),
  "account.apiTokens.editNamed": "Change {name}",
  "account.apiTokens.editTitle": "Change {name}",
  "account.apiTokens.editDescription":
    "The token keeps its secret. Changes apply from its next request.",
  "account.apiTokens.save": "Save",
  "account.apiTokens.saved": "Saved {name}",
  "account.apiTokens.saveFailed": "Couldn't save the API token",
  "account.apiTokens.createFailed": "Couldn't create the API token",
  "account.apiTokens.secretTitle": "Copy the token for {name}",
  "account.apiTokens.secretDescription":
    "This is the only time Matinee shows it. Keep it where the service keeps secrets.",
  "account.apiTokens.secretLabel": "API token",
  "account.apiTokens.copy": "Copy",
  "account.apiTokens.copied": "Copied",
  "account.apiTokens.done": "Done",
  "account.apiTokens.neverUsed": "Never used",
  "account.apiTokens.usedNow": "Used just now",
  // {time} is relative, like "3 days ago".
  "account.apiTokens.used": "Used {time}",
  "account.apiTokens.created": "Created {date}",
  "account.apiTokens.revoke": "Revoke",
  "account.apiTokens.revokeNamed": "Revoke {name}",
  "account.apiTokens.revokeTitle": "Revoke {name}?",
  "account.apiTokens.revokeDescription":
    "The service using it stops working with Matinee until you give it a new token.",
  "account.apiTokens.revoked": "Revoked {name}",
  "account.apiTokens.revokeFailed": "Couldn't revoke the API token",

  // Devices, in lib/devices.ts. {platform} is a name like Android or iOS.
  "account.device.app": "{platform} app",
  "account.device.browser": "Browser",

  // Watch history export and import.
  "account.history.title": "Watch history",
  "account.history.description":
    "Export your watch history as JSON or CSV, or import history from Matinee, Jellyfin, or Trakt.",
  "account.history.export": "Export",
  "account.history.exportJson": "Export as JSON",
  "account.history.exportCsv": "Export as CSV",
  "account.history.exportSucceeded": plural({
    one: "Exported {count} watch history entry as {format}",
    other: "Exported {count} watch history entries as {format}",
  }),
  "account.history.exportFailed": "Couldn't export watch history",
  "account.history.import": "Import",
  "account.history.importTitle": "Import watch history",
  "account.history.importDescription":
    "Import plays from a Matinee JSON/CSV export, Jellyfin user data JSON, or Trakt history JSON. Existing plays are skipped.",
  "account.history.formatLabel": "Format",
  "account.history.format.auto": "Auto-detect",
  "account.history.format.matinee": "Matinee (JSON or CSV)",
  "account.history.format.jellyfin": "Jellyfin JSON",
  "account.history.format.trakt": "Trakt JSON",
  "account.history.fileLabel": "Export file",
  "account.history.chooseFile": "Choose file",
  "account.history.noFile": "No file chosen",
  "account.history.importAction": "Import",
  "account.history.importSucceeded": plural({
    one: "Imported {count} play",
    other: "Imported {count} plays",
  }),
  "account.history.importFailed": "Couldn't import watch history",
  "account.history.result.matched": "Matched items",
  "account.history.result.imported": "Imported plays",
  "account.history.result.skipped": "Already recorded",
  "account.history.result.unmatched": "Unmatched",
  "account.history.result.showUnmatched": plural({
    one: "Show {count} unmatched item",
    other: "Show {count} unmatched items",
  }),

  "account.cancel": "Cancel",
})
