import { defineMessages } from "../../catalog"

export default defineMessages("auth", {
  // Sign-in and first-run setup.
  "auth.username": "Username",
  "auth.usernameHint": "Your browser or password manager stores the passkey.",
  "auth.password": "Password",
  "auth.passwordHint": "At least 8 characters.",
  "auth.confirmPassword": "Confirm password",
  "auth.password.mismatch": "Passwords don't match.",
  "auth.method.password": "Password",
  "auth.method.passkey": "Passkey",
  "auth.signIn.title": "Sign in to Matinee",
  "auth.signIn.password": "Sign in",
  "auth.signIn.passkey": "Sign in with a passkey",
  "auth.signIn.or": "or",
  // Signing in by a code someone approves on a device that's signed in,
  // in code-sign-in.tsx.
  "auth.code.button": "Sign in with a code",
  "auth.code.title": "Sign in with a code",
  // {page} is the address of the page to enter the code on.
  "auth.code.instructions":
    "On a phone or computer that's signed in to Matinee, open {page} and enter this code.",
  "auth.code.codeLabel": "Sign-in code",
  "auth.code.waiting": "Waiting for approval…",
  "auth.code.expired": "This code has expired.",
  "auth.code.again": "Get a new code",
  "auth.code.back": "Other ways to sign in",
  "auth.signIn.oidc": "Continue with {provider}",
  "auth.signIn.redirecting": "Redirecting to {provider}…",
  "auth.signIn.errorHint":
    "Use your password or a passkey from this server, or ask the admin for access.",
  "auth.signIn.errorHintSso": "Ask the admin for access.",
  // The sign-in redirect brought back an error Matinee doesn't recognise.
  "auth.signIn.failed": "Sign-in failed. Try again.",
  // Local sign-in is off and single sign-on isn't set up.
  "auth.signIn.noMethod":
    "There's no way to sign in to this server right now. Ask the admin.",
  "auth.signIn.newHere": "New to this server?",
  "auth.signIn.createAccount": "Create account with a passkey",
  "auth.signIn.createAccountPassword": "Create account",

  // WebAuthn preflight warnings when the current origin cannot run passkeys.
  "auth.passkey.preflight.insecureTitle": "Passkeys require HTTPS",
  "auth.passkey.preflight.insecure":
    "This page is loaded over plain HTTP. Open Matinee over HTTPS on a domain name, or localhost, to use passkeys.",
  "auth.passkey.preflight.insecureWithPassword":
    "This page is loaded over plain HTTP, so passkeys can't run here. Use a password, or open Matinee over HTTPS on a domain name.",
  "auth.passkey.preflight.ipTitle": "Passkeys don't work on IP addresses",
  "auth.passkey.preflight.ip":
    "Browsers block WebAuthn on raw IP addresses. Open Matinee on a domain name over HTTPS, or localhost, to use passkeys.",
  "auth.passkey.preflight.ipWithPassword":
    "Browsers block passkeys on raw IP addresses. Use a password, or open Matinee on a domain name over HTTPS.",
  "auth.passkey.preflight.unsupportedTitle": "Passkeys aren't supported here",
  "auth.passkey.preflight.unsupported":
    "This browser doesn't support WebAuthn passkeys. Try another browser.",
  "auth.passkey.preflight.unsupportedWithPassword":
    "This browser doesn't support passkeys. Sign in with a password or try another browser.",

  // The page an invite link from Settings → Users opens.
  "auth.invite.title": "You're invited to Matinee",
  "auth.invite.description":
    "Create your account to join this server. This link works until {date}.",
  "auth.invite.checking": "Checking the invite link",
  "auth.invite.checkFailed": "Couldn't check the invite link",
  "auth.invite.retry": "Try again",
  "auth.invite.brokenTitle": "This invite link doesn't work",
  "auth.invite.brokenDescription":
    "It may have expired, been used, or been revoked, or part of it is missing. Ask whoever sent it for a new one.",
  "auth.invite.unusableTitle": "This invite link can't be used",
  "auth.invite.passkeysOff":
    "Invite links create an account with a passkey, and passkeys are turned off on this server. Ask whoever sent it for another way in.",
  "auth.invite.noMethod":
    "No sign-in method is enabled on this server right now. Ask whoever sent this invite for help.",
  "auth.invite.toSignIn": "Go to sign-in",
  "auth.invite.signedInTitle": "You already have an account here",
  "auth.invite.signedInDescription":
    "You're signed in as {username}, so the invite stays unused. Leave it for the person it's meant for.",
  "auth.invite.continue": "Continue to Matinee",

  // One-time account recovery link (/recover).
  "auth.recover.title": "Recover {name}'s account",
  "auth.recover.description":
    "Set a new password or add a passkey for @{username}. This link works once, until {date}.",
  "auth.recover.checking": "Checking the recovery link",
  "auth.recover.checkFailed": "Couldn't check the recovery link",
  "auth.recover.brokenTitle": "This recovery link doesn't work",
  "auth.recover.brokenDescription":
    "It may have expired or already been used, or part of it is missing. Ask an admin for a new link.",
  "auth.recover.noMethod":
    "Passwords and passkeys are both turned off on this server. Ask an admin to enable one before using this link.",
  "auth.recover.newPassword": "New password",
  "auth.recover.submitPassword": "Set password and sign in",
  "auth.recover.passkeyName": "Passkey name (optional)",
  "auth.recover.passkeyNamePlaceholder": "Work laptop",
  "auth.recover.submitPasskey": "Add passkey and sign in",
  "auth.recover.succeeded": "Account recovered",

  "auth.setup.title": "Set up Matinee",
  "auth.setup.createAdmin": "Create the admin account.",
  "auth.setup.oidc":
    "Sign in with {provider} to create the admin account. Only an admin there can.",
  "auth.setup.enterToken": "Enter the setup token to claim this server.",
  "auth.setup.token": "Setup token",
  "auth.setup.tokenHint": "The server prints it to its log on start.",
  "auth.setup.continue": "Continue",
  "auth.setup.adminPassword": "Create admin account",
  "auth.setup.adminPasskey": "Create admin with a passkey",
  "auth.setup.adminOidc": "Create admin with {provider}",
  "auth.setup.noMethod":
    "Passwords and passkeys are off and single sign-on isn't set up, so nothing can create the admin account.",
  "auth.setup.noMethodHint":
    "Set MATINEE_PASSWORDS_ENABLED=true, MATINEE_PASSKEYS_ENABLED=true, or the MATINEE_OIDC_* variables, then restart the server.",

  // The steps after the admin account exists.
  "auth.setup.step": "Step {current} of {total}",
  "auth.setup.back": "Back",
  "auth.setup.skip": "Skip",
  "auth.setup.transcoding.title": "Transcoding",
  "auth.setup.transcoding.description":
    "When a browser can't play a file as it is, Matinee converts it as it plays. A GPU does that faster and leaves the CPU free. The rest is under Settings → Transcoding.",
  "auth.setup.libraries.title": "Libraries",
  "auth.setup.libraries.description":
    "Add the folders that hold your movies and shows. Matinee scans them and fetches posters and details. You can add more under Settings → Libraries.",
  "auth.setup.done.title": "Matinee is ready",
  "auth.setup.done.description":
    "Scans and metadata keep going in the background. Everything set up here can change later under Settings.",
  "auth.setup.finish": "Go to Home",
})
