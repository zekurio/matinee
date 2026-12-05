import { defineMessages, plural } from "../../catalog"

export default defineMessages("users", {
  // The users panel under Settings → Users.
  "users.title": "Users",
  "users.loadFailed": "Couldn't load users. {error}",
  "users.retry": "Try again",
  "users.madeAdmin": "{name} is now an admin",
  "users.steppedDown": "You're no longer an admin",
  "users.removedAdmin": "{name} is no longer an admin",
  "users.deleted": "Deleted {name}",
  "users.disabledToast": "Disabled {name}",
  "users.enabledToast": "Enabled {name}",
  "users.syncedOidc": "Synced single sign-on claims for {name}",
  "users.unlinkedOidc": "Unlinked single sign-on from {name}",
  "users.endedOwnSessions": plural({
    one: "Ended {count} session on other devices",
    other: "Ended {count} sessions on other devices",
  }),
  "users.endedSessions": plural({
    one: "Signed {name} out of {count} session",
    other: "Signed {name} out of {count} sessions",
  }),

  // Confirming a sign-out or a deletion.
  "users.revokedTokens": plural({
    one: "Revoked {count} API token of {name}",
    other: "Revoked {count} API tokens of {name}",
  }),
  "users.revokeTokens.ownTitle": "Revoke your API tokens?",
  "users.revokeTokens.title": "Revoke {name}'s API tokens?",
  "users.revokeTokens.description":
    "Every service using one stops working with Matinee. Sessions stay signed in.",
  "users.revokeTokens.confirm": "Revoke tokens",
  "users.unlinkOidc.ownTitle": "Unlink your single sign-on account?",
  "users.unlinkOidc.title": "Unlink {name}'s single sign-on account?",
  "users.unlinkOidc.ownDescription":
    "Groups and limits set by the provider are removed. Your manual access and passkeys stay.",
  "users.unlinkOidc.description":
    "Groups and limits set by the provider are removed. Their manual access and passkeys stay.",
  "users.unlinkOidc.confirm": "Unlink single sign-on",
  "users.signOut.ownTitle": "Sign out your other sessions?",
  "users.signOut.title": "Sign {name} out everywhere?",
  "users.signOut.ownDescription": "Every other device has to sign in again.",
  "users.signOut.description": "Every device has to sign in again.",
  "users.signOut.ownConfirm": "Sign out others",
  "users.signOut.confirm": "Sign out everywhere",
  "users.delete.ownTitle": "Delete your account?",
  "users.delete.title": "Delete {name}?",
  "users.delete.ownDescription":
    "Your passkeys and watch progress go with it. This can't be undone.",
  "users.delete.description":
    "Their passkeys and watch progress go with it. This can't be undone.",
  "users.delete.ownConfirm": "Delete my account",
  "users.delete.confirm": "Delete user",
  "users.disable.ownTitle": "Disable your account?",
  "users.disable.title": "Disable {name}?",
  "users.disable.ownDescription":
    "Your sessions end immediately and your API tokens stop working until another admin enables your account.",
  "users.disable.description":
    "Their sessions end immediately and their API tokens stop working until an admin enables the account.",
  "users.disable.ownConfirm": "Disable my account",
  "users.disable.confirm": "Disable user",
  "users.enable.title": "Enable {name}?",
  "users.enable.description":
    "They can sign in again with their existing credentials and access.",
  "users.enable.confirm": "Enable user",

  // A user's row and its menu.
  "users.admin": "Admin",
  "users.you": "(you)",
  "users.status.disabled": "Disabled",
  "users.status.expired": "Expired",
  "users.status.expiresOn": "Expires {date}",
  "users.status.expiredOn": "Expired {date}",
  "users.actions": "Actions for {name}",
  "users.menu.createRecoveryLink": "Create recovery link",
  "users.menu.disable": "Disable user",
  "users.menu.enable": "Enable user",
  "users.menu.stepDown": "Step down as admin",
  "users.menu.removeAdmin": "Remove admin role",
  "users.menu.makeAdmin": "Make admin",
  "users.menu.signOutOthers": "Sign out other sessions",
  "users.menu.signOut": "Sign out everywhere",
  "users.menu.revokeTokens": "Revoke API tokens",
  "users.menu.syncOidc": "Sync single sign-on",
  "users.menu.unlinkOidc": "Unlink single sign-on",
  "users.menu.deleteOwn": "Delete my account",
  "users.menu.delete": "Delete user",
  "users.lastAdmin": "Make someone else an admin first.",
  "users.expiryFuture": "Choose an expiration date in the future.",
  "users.menu.access": "Edit access",
  "users.menu.profiles": "Profiles",
  "users.adminAccess": "Admins open every library and have no limits.",
  // A group badge in a user's row, for a group the OIDC provider put
  // the account in.
  "users.groupFromProvider": "Set by {provider} at sign-in",
  "users.groupFromProviderShort": "(from {provider})",
  // A badge for an account with access settings of its own.
  "users.ownAccess": "Own limits",
  "users.ownAccessHint": "Has settings of its own over its groups",
  "users.ownAccessFromProvider":
    "Set at sign-in by the policy claim from {provider}",
  "users.apiTokens": plural({
    one: "{count} API token",
    other: "{count} API tokens",
  }),
  "users.password": "Password",
  "users.passwordOff": "Password (off)",
  "users.passkeys": plural({
    one: "{count} passkey",
    other: "{count} passkeys",
  }),
  // While an admin has passkeys off.
  "users.passkeysOff": plural({
    one: "{count} passkey (off)",
    other: "{count} passkeys (off)",
  }),
  "users.oidcOff": "Single sign-on (off)",
  "users.noSignIn": "No way to sign in",
  "users.joined": "Joined {date}",
  "users.activeNow": "Active now",
  "users.signedOut": "Signed out",
  "users.activeRecently": "Active recently",
  "users.lastSeen": "Last seen {when}",

  // The confirm dialog, and a role change's words.
  "users.dialog.cancel": "Cancel",
  "users.role.makeTitle": "Make {name} an admin?",
  "users.role.makeDescription":
    "Admins manage libraries, settings, and every account.",
  "users.role.makeConfirm": "Make admin",
  "users.role.stepDownTitle": "Step down as admin?",
  "users.role.stepDownDescription": "Only another admin can give it back.",
  "users.role.stepDownConfirm": "Step down",
  "users.role.removeTitle": "Remove {name}'s admin role?",
  "users.role.removeDescription": "They keep their account and watch progress.",
  "users.role.removeConfirm": "Remove admin role",

  // Invite links, under the users list.
  "users.invites.title": "Invite links",
  "users.invites.create": "Invite someone",
  "users.invites.passkeysOff":
    "An invite link creates an account with a passkey. Turn on passkeys under Settings → Authentication to make one.",
  "users.invites.noMethod":
    "Turn on passwords, passkeys, or single sign-on under Settings → Authentication to make an invite link.",
  "users.invites.loadFailed": "Couldn't load invite links. {error}",
  "users.invites.empty": "No invite links are waiting to be used.",
  "users.invites.noNote": "No note",
  "users.invites.made": "Made {date}",
  // {when} is relative, like "in 6 days".
  "users.invites.expires": "Expires {when}",
  "users.invites.expiresAt": "Expires {date}",
  // {groups} lists access groups, like "Family and Friends".
  "users.invites.joins": "Joins {groups}",
  "users.invites.revoke": "Revoke invite link",
  "users.invites.revokeNamed": "Revoke the invite link for {note}",
  "users.invites.revoked": "Invite link revoked",
  "users.invites.revokeFailed": "Couldn't revoke the invite link",

  // Making an invite link.
  "users.invites.dialog.description":
    "They open the link and create an account with any enabled sign-in method.",
  "users.invites.dialog.note": "Note",
  "users.invites.dialog.noteHint": "Who it's for. Only admins see it.",
  "users.invites.dialog.expiry": "Works for",
  "users.invites.dialog.groups": "Groups",
  "users.invites.dialog.groupsHint":
    "The new account starts in these groups, and in Everyone.",
  "users.invites.dialog.submit": "Create link",
  "users.invites.link.title": "Send this link",
  "users.invites.link.description":
    "It works once, until {date}. Copy it now, since it can't be shown again.",
  "users.invites.link.label": "Invite link",
  "users.invites.link.copy": "Copy",
  "users.invites.link.copied": "Copied",
  "users.invites.link.done": "Done",

  // Pre-creating a user account and showing one-time recovery links.
  "users.create.button": "Create user",
  "users.create.title": "Create user",
  "users.create.description":
    "Pre-create an account with a temporary password, a one-time recovery link, or access groups.",
  "users.create.username": "Username",
  "users.create.displayName": "Display name (optional)",
  "users.create.password": "Initial password (optional)",
  "users.create.passwordHint":
    "At least 8 characters. Leave empty to let them set it via a recovery link or single sign-on.",
  "users.create.recoveryLink": "Create recovery link",
  "users.create.recoveryLinkHint":
    "Generates a one-time 24-hour link so they can set a password or passkey.",
  "users.create.expiresAt": "Expiration date (optional)",
  "users.create.expiresAtHint":
    "Account stops working automatically after this date.",
  "users.create.groups": "Groups",
  "users.create.groupsHint":
    "The new account starts in these groups, and in Everyone.",
  "users.create.submit": "Create user",
  "users.create.created": "Created {name}",
  "users.recovery.title": "Recovery link for {name}",
  "users.recovery.description":
    "Works once, until {date}. Copy it now, since it can't be shown again.",
  "users.recovery.label": "Recovery link",
  "users.recovery.copy": "Copy",
  "users.recovery.copied": "Copied",
  "users.recovery.done": "Done",
})
