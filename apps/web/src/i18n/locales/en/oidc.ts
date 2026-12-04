import { defineMessages, plural } from "../../catalog"

export default defineMessages("oidc", {
  // The single sign-on settings under Settings → Authentication.
  "oidc.loadFailed": "Couldn't load the sign-in settings. {error}",
  "oidc.checkField": "Check {field}.",
  "oidc.checkFields": "Check the fields.",
  // A check followed by the schema's reason, like "Check CRF. Use 0 to 51."
  "oidc.checkFieldIssue": "{check} {issue}",
  "oidc.field.displayName": "Display name",
  "oidc.field.issuerUrl": "Issuer URL",
  "oidc.field.clientId": "Client ID",
  "oidc.field.scopes": "Scopes",
  "oidc.field.usernameClaim": "Username claim",
  "oidc.field.nameClaim": "Display name claim",
  "oidc.field.roleClaim": "Role claim",
  "oidc.field.clientSecret": "Client secret",
  "oidc.field.groupsClaim": "Groups claim",
  "oidc.field.adminGroups": "Admin groups",
  "oidc.field.allowedGroups": "Allowed groups",
  "oidc.field.policyClaim": "Policy claim",

  // The passwords section, above passkeys.
  "oidc.passwords.title": "Passwords",
  "oidc.passwords.onlyUsers": plural({
    one: "{count} account signs in only with a password. It can't sign in again until passwords are back on.",
    other:
      "{count} accounts sign in only with a password. They can't sign in again until passwords are back on.",
  }),
  "oidc.passwords.allowSignUp": "Create accounts",
  "oidc.passwords.allowSignUpHint":
    "Anyone who can reach this server can create an account with a password. While this is off, a new person needs an invite link from Settings → Users.",

  // The passkeys section, above single sign-on.
  "oidc.passkeys.title": "Passkeys",
  "oidc.passkeys.onlyUsers": plural({
    one: "{count} account signs in only with a passkey. It can't sign in again until passkeys are back on.",
    other:
      "{count} accounts sign in only with a passkey. They can't sign in again until passkeys are back on.",
  }),
  "oidc.passkeys.unlinked": plural({
    one: "{count} account isn't linked to {provider}, so it can't sign in while passkeys are off. While still signed in, it can link {provider} under Settings → Account.",
    other:
      "{count} accounts aren't linked to {provider}, so they can't sign in while passkeys are off. While still signed in, they can link {provider} under Settings → Account.",
  }),
  "oidc.passkeys.allowSignUp": "Create accounts",
  "oidc.passkeys.allowSignUpHint":
    "Anyone who can reach this server can create an account with a passkey. While this is off, a new person needs an invite link from Settings → Users.",

  // The single sign-on section.
  "oidc.title": "Single sign-on",
  "oidc.enabled": "Enabled",
  "oidc.ssoOnly": plural({
    one: "{count} account signs in only through {provider}. It can't sign in again until this is back on.",
    other:
      "{count} accounts sign in only through {provider}. They can't sign in again until this is back on.",
  }),
  "oidc.allowSignUp": "Create accounts",
  "oidc.autoRedirect": "Redirect to provider automatically",
  "oidc.autoRedirect.description":
    "Sends visitors on the login page straight to the provider. Add ?local=1 to the login URL to sign in locally instead.",
  "oidc.syncProfile": "Sync display name from provider",
  "oidc.syncProfile.description":
    "Updates an account's display name and linked provider label on sign-in and background refresh. Usernames stay unchanged.",
  "oidc.rpInitiatedLogout": "Sign out at the provider",
  "oidc.rpInitiatedLogout.description":
    "On browser sign-out, redirects to the provider's end-session endpoint when supported.",
  "oidc.rpInitiatedLogout.noEndpoint":
    "The provider's discovery document didn't advertise an end-session endpoint, so sign-out ends only the Matinee session.",
  "oidc.issuerUrl.override":
    "Overrides MATINEE_OIDC_ISSUER_URL. Changing it unlinks every linked account.",
  "oidc.issuerUrl.description":
    "Changing it later unlinks every linked account.",

  // The client secret's row.
  "oidc.clientSecret.saved": "Saved. Type to replace it.",
  "oidc.clientSecret.fromEnvironment": "Set by MATINEE_OIDC_CLIENT_SECRET",
  "oidc.clientSecret.none": "None",
  "oidc.clientSecret.useEnvironment": "Use the secret from the environment",
  "oidc.clientSecret.remove": "Remove the saved secret",
  "oidc.clientSecret.keep": "Keep the saved secret",
  "oidc.clientSecret.environmentApplies":
    "The environment's secret applies after you save.",
  "oidc.clientSecret.removed": "The secret is removed when you save.",

  // The redirect URI's row.
  "oidc.redirectUri": "Redirect URI",
  "oidc.copy": "Copy",
  "oidc.copied": "Copied",

  // What the provider's claims say about access, under single sign-on.
  "oidc.access.title": "Groups and access",
  // A claim's placeholder while none is set here or in the environment.
  "oidc.claim.off": "Off",
  "oidc.groupsClaim.description":
    "The claim that lists an account's groups at the provider. At each sign-in, an access group holds the accounts in any of the provider groups named in its settings. An account without the claim is in no provider groups.",
  "oidc.adminGroups.placeholder": "None",
  "oidc.adminGroups.description":
    "Accounts in any of these provider groups get the admin role on sign-in, refresh, and first-run setup.",
  "oidc.allowedGroups.placeholder": "Any authenticated user",
  "oidc.allowedGroups.description":
    "Only accounts in one of these provider groups can sign in or create accounts. Empty allows anyone. Admin groups are always allowed.",
  "oidc.policyClaim.description":
    "The claim that holds one account's limits, an object with any of libraries, maxBitrate, transcode, downloads, maxStreams, and maxProfiles. At each sign-in it replaces what's set on the account under Users.",
  "oidc.signOutRefused": "Sign out accounts the provider refuses",
  "oidc.signOutRefused.description":
    "Ends every session and revokes API tokens of an account once the provider refuses to renew its sign-in or removes it from allowed groups. This reaches only accounts with a refresh token, which takes the offline_access scope.",

  // The advanced section.
  "oidc.advanced": "Advanced",
  "oidc.advanced.show": "Show",
  "oidc.advanced.hide": "Hide",
  // Shown by the Android app under the scopes field.
  "oidc.scopes.description": "Separated by spaces. Must include openid.",

  // Claim inspector and dry-run tester.
  "oidc.inspector.title": "Inspect / test claims",
  "oidc.inspector.description":
    "Dry-run your saved or unsaved claim mappings against your last OIDC sign-in or a pasted JSON payload without modifying any account.",
  "oidc.inspector.useLast": "Use my last sign-in",
  "oidc.inspector.loadExample": "Load example",
  "oidc.inspector.test": "Test claims",
  "oidc.inspector.testing": "Testing…",
  "oidc.inspector.claimsLabel": "Claims JSON",
  "oidc.inspector.claimsPlaceholder":
    "Paste an ID token / userinfo JSON object, or click “Use my last sign-in”.",
  "oidc.inspector.invalidJson": "Claims must be a valid JSON object.",
  "oidc.inspector.noRecent":
    "No recent OIDC sign-in claims are cached for your account (claims expire after 30 minutes). Sign in with OIDC or paste sample JSON above.",
  "oidc.inspector.sourceRecent": "From your last OIDC sign-in ({when})",
  "oidc.inspector.sourceProvided": "From pasted JSON",
  "oidc.inspector.allowed": "Allowed",
  "oidc.inspector.refused": "Refused",
  "oidc.inspector.username": "Username",
  "oidc.inspector.displayName": "Display name",
  "oidc.inspector.role": "Role",
  "oidc.inspector.roleUnchanged": "Unchanged",
  "oidc.inspector.groups": "Claimed groups",
  "oidc.inspector.matchedGroups": "Matched access groups",
  "oidc.inspector.policyOverride": "Policy override",
  "oidc.inspector.none": "None",
  "oidc.inspector.rawClaims": "Sanitized claims",
})
