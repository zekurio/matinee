import { oc } from "@orpc/contract"

import { LoginBackdropTiles } from "./branding"
import { del, get, patch, post, put } from "./contract-routes"
import { LibraryPreferences, PlaybackPreferences } from "./preferences"
import { t } from "./schema"
import {
  ApiToken,
  ApiTokenInput,
  ApiTokenUpdate,
  AppDevice,
  AppSession,
  AuthConfig,
  AuthenticationResponse,
  AvatarUpload,
  ClientIdentity,
  CreatedApiToken,
  CodeVerifier,
  DeviceCode,
  DeviceRequest,
  DeviceSignIn,
  DisplayName,
  IdInput,
  InviteToken,
  OidcAccount,
  Passkey,
  PasskeyCreation,
  PasskeyName,
  PasskeyRequest,
  Password,
  PasswordAttempt,
  PendingOidcLink,
  ProfileCreateInput,
  ProfileList,
  ProfileLockInput,
  ProfilePinInput,
  ProfileSharing,
  ProfileUnlockInput,
  ProfileUpdateInput,
  RecoveryCompleteInput,
  RecoveryInfo,
  RecoveryToken,
  RegistrationResponse,
  Session,
  SessionScope,
  User,
  UserCode,
  Username,
  ViewerProfile,
} from "./schemas"

export const authContract = oc.tag("Auth").router({
  config: get("/auth/config").output(AuthConfig),
  /**
   * Artwork for the login backdrop, picked at random on every call from the
   * libraries the built-in group opens. Empty while the backdrop is off.
   */
  loginBackdrop: get("/auth/login-backdrop").output(LoginBackdropTiles),
  session: get("/auth/session").output(t.object({ user: User.nullable() })),
  /**
   * End the current session. For a browser session linked to an OIDC provider
   * with RP-initiated logout enabled and an `end_session_endpoint`, `logoutUrl`
   * gives the provider's sign-out URL to navigate to; otherwise null.
   */
  signOut: post("/auth/sign-out").output(
    t.object({ logoutUrl: t.string().nullable() }),
  ),
  /** Prove the setup token once; the server remembers it in a cookie. */
  unlockSetup: post("/auth/setup/unlock")
    .input(
      t.object({
        token: t.string().min(1, "Enter the setup token to claim this server."),
      }),
    )
    .output(t.void()),
  setup: {
    /**
     * Create the first admin account with a username and password. Works even
     * over plain HTTP on a LAN IP where WebAuthn is unavailable. Requires
     * either an unlocked setup cookie from `unlockSetup` or `token`.
     */
    password: post("/auth/setup/password")
      .input(
        t.object({
          username: Username,
          password: Password,
          token: t.string().min(1).optional(),
        }),
      )
      .output(User),
  },
  password: {
    /** Sign in with a username and password. */
    signIn: post("/auth/password/sign-in")
      .input(
        t.object({
          username: t.string().trim().min(1, "Enter your username.").max(64),
          password: PasswordAttempt,
        }),
      )
      .output(User),
    /** Create an account with a password, via open registration or an invite. */
    signUp: post("/auth/password/sign-up")
      .input(
        t.object({
          username: Username,
          password: Password,
          inviteToken: InviteToken.optional(),
        }),
      )
      .output(User),
    /**
     * Verify a local username and password to sign in and link the browser's
     * pending OIDC identity in one step.
     */
    linkOidc: post("/auth/password/link-oidc")
      .input(
        t.object({
          username: t.string().trim().min(1, "Enter your username.").max(64),
          password: PasswordAttempt,
        }),
      )
      .output(t.object({ user: User, redirect: t.string() })),
  },
  /**
   * One-time account recovery links from `admin.users.createRecoveryLink` or
   * the CLI. Lets an existing account set a new password or register a new
   * passkey without wiping watch history.
   */
  recovery: {
    check: post("/auth/recovery/check")
      .input(t.object({ token: RecoveryToken }))
      .output(RecoveryInfo),
    passkeyOptions: post("/auth/recovery/passkey/options")
      .input(t.object({ token: RecoveryToken }))
      .output(PasskeyCreation),
    complete: post("/auth/recovery/complete")
      .input(RecoveryCompleteInput)
      .output(User),
  },
  passkey: {
    /** Every passkey procedure fails while an admin has passkeys off. */
    signInOptions: post("/auth/passkey/sign-in/options").output(PasskeyRequest),
    signIn: post("/auth/passkey/sign-in")
      .input(
        t.object({ challengeId: t.uuid(), response: AuthenticationResponse }),
      )
      .output(User),
    /**
     * Start creating an account. Works during setup, while passkey sign-up
     * is open, or with an invite. The invite is used up when `signUp`
     * succeeds, so a passkey prompt someone cancels leaves it working.
     */
    signUpOptions: post("/auth/passkey/sign-up/options")
      .input(
        t.object({ username: Username, inviteToken: InviteToken.optional() }),
      )
      .output(PasskeyCreation),
    signUp: post("/auth/passkey/sign-up")
      .input(
        t.object({ challengeId: t.uuid(), response: RegistrationResponse }),
      )
      .output(User),
  },
  /**
   * Invite links from `admin.invites`. The invite page reads the token from
   * its fragment and creates the account with password, passkey, or OIDC.
   */
  invite: {
    /**
     * Whether the link still works, before the page asks for a username. A
     * POST, so the token stays out of URLs. Fails with NOT_FOUND once it was
     * used, revoked, or expired.
     */
    check: post("/auth/invite/check")
      .input(t.object({ token: InviteToken }))
      .output(t.object({ expiresAt: t.date() })),
  },
  /**
   * An OIDC sign-in whose username claim matched an existing account. The
   * callback keeps it for this browser for ten minutes, in an HttpOnly
   * cookie, and sends the browser to the login page with
   * `OIDC_LINK_QUERY_KEY` set. There the person signs in to that account and
   * links it, or creates a new account from it, without going back to the
   * provider.
   */
  oidc: {
    pending: {
      /** The sign-in this browser holds, or null. Doesn't use it up. */
      get: get("/auth/oidc/pending").output(PendingOidcLink.nullable()),
      /** Link it to the signed-in account. Returns where sign-in started. */
      link: post("/auth/oidc/pending/link", "oidcAccount.create").output(
        t.object({ redirect: t.string() }),
      ),
      /**
       * Create a new account from it instead, and sign in. Fails while
       * signed in, or when the provider doesn't allow sign-up.
       */
      signUp: post("/auth/oidc/pending/sign-up").output(
        t.object({ user: User, redirect: t.string() }),
      ),
      /** Drop it. It also expires on its own. */
      discard: del("/auth/oidc/pending").output(t.void()),
    },
  },
  /**
   * Sign-in for apps that can open a browser, as in OAuth for native apps
   * (RFC 8252) with PKCE. The app opens `appAuthorizePagePath()` in the
   * system browser. Once the person approves there, the browser goes to the
   * app's redirect URI with `code` and `state`, and the app trades the code
   * for a session here. A code works once, for two minutes.
   */
  app: {
    token: post("/auth/app/token")
      .input(t.object({ code: t.uuid(), codeVerifier: CodeVerifier }))
      .output(AppSession),
    /**
     * Sign a native app in with a username and password, creating a
     * device-tagged bearer session without relying on browser cookies.
     */
    password: post("/auth/app/password")
      .input(
        AppDevice.extend({
          username: t.string().trim().min(1, "Enter your username.").max(64),
          password: PasswordAttempt,
        }),
      )
      .output(AppSession),
  },
  /**
   * Sign-in for apps without a browser, like TV apps, as in the OAuth device
   * grant (RFC 8628). The app calls `start` and shows the user code and the
   * page to enter it on. Someone signed in enters it there and approves,
   * and the app's next `poll` gets the session.
   */
  device: {
    start: post("/auth/device").input(AppDevice).output(DeviceCode),
    /**
     * Pending until someone approves. Fails with NOT_FOUND once the code
     * expired, so the app should start again. For the `web` platform the
     * answer also sets the session cookie, so the browser is signed in.
     */
    poll: post("/auth/device/token")
      .input(t.object({ deviceCode: t.string().min(1).max(128) }))
      .output(DeviceSignIn),
    /** The device a code belongs to, for the person to check. */
    get: get("/auth/device/{userCode}", "session.create")
      .input(t.object({ userCode: UserCode }))
      .output(DeviceRequest),
    /**
     * Sign the device in as the user who calls this, as `profileId`, the
     * primary profile when left out. With `pin` the session stays on that
     * profile. A profile other than the primary one is pinned unless
     * `pin` is false, and always signs in as `device`. A TV signs in as
     * `device` unless `scope` says `full`.
     */
    approve: post("/auth/device/{userCode}/approve", "session.create")
      .input(
        t.object({
          userCode: UserCode,
          profileId: t.uuid().optional(),
          pin: t.boolean().optional(),
          scope: SessionScope.optional(),
        }),
      )
      .output(t.void()),
  },
})

export const accountContract = oc.tag("Account").router({
  /** Change how the account shows to others. Returns the user. */
  profile: {
    /** Fields left out stay as they are. */
    update: patch("/account/profile", "account.update")
      .input(
        t.object({
          displayName: DisplayName.optional(),
          sharing: ProfileSharing.partial().optional(),
        }),
      )
      .output(User),
  },
  avatar: {
    /** A multipart upload. Fails with BAD_REQUEST for unreadable images. */
    upload: put("/account/avatar", "account.update")
      .input(t.object({ file: AvatarUpload }))
      .output(User),
    /**
     * Use the picture of a linked OIDC account, and follow it from now on.
     * Fails with BAD_REQUEST when no provider sent one or it won't load.
     */
    useProvider: post("/account/avatar/provider", "account.update").output(
      User,
    ),
    /** Show the initial, and stop taking the provider's picture. */
    remove: del("/account/avatar", "account.update").output(User),
  },
  passkeys: {
    list: get("/account/passkeys", "passkey.read").output(t.array(Passkey)),
    /** Adding a passkey fails while an admin has passkeys off. */
    registerOptions: post("/account/passkeys/options", "passkey.create").output(
      PasskeyCreation,
    ),
    register: post("/account/passkeys", "passkey.create")
      .input(
        t.object({
          challengeId: t.uuid(),
          response: RegistrationResponse,
          name: PasskeyName.optional(),
        }),
      )
      .output(Passkey),
    rename: patch("/account/passkeys/{id}", "passkey.update")
      .input(t.object({ id: t.uuid(), name: PasskeyName }))
      .output(Passkey),
    remove: del("/account/passkeys/{id}", "passkey.delete")
      .input(IdInput)
      .output(t.void()),
  },
  password: {
    /**
     * Set an initial password, or change the existing password (requiring
     * `currentPassword`). Revokes all other sessions for the account.
     */
    set: put("/account/password", "account.update")
      .input(
        t.object({
          currentPassword: PasswordAttempt.optional(),
          newPassword: Password,
        }),
      )
      .output(User),
    /** Remove the account's password. Fails if it is the last sign-in method. */
    remove: del("/account/password", "account.update").output(User),
  },
  oidc: {
    /** The linked account, or null when none is. */
    get: get("/account/oidc", "oidcAccount.read").output(
      OidcAccount.nullable(),
    ),
    unlink: del("/account/oidc", "oidcAccount.delete").output(t.void()),
  },
  /** Where the account is signed in: browsers and apps. */
  sessions: {
    /** The current session first, then the most recently used. */
    list: get("/account/sessions", "session.read").output(t.array(Session)),
    /** Sign out another session. The current one uses `auth.signOut`. */
    revoke: del("/account/sessions/{id}", "session.delete")
      .input(IdInput)
      .output(t.void()),
    /** Sign out everywhere else. Returns how many sessions ended. */
    revokeOthers: post(
      "/account/sessions/revoke-others",
      "session.delete",
    ).output(t.object({ revoked: t.number().int() })),
    /**
     * Say what this client calls itself, for the sessions list, watching
     * now, and the server's client stats. Every client sends it when it
     * starts, as Jellyfin's send their client and device names; the
     * server keeps it on the session and shows it as sent.
     */
    identify: put("/account/sessions/current/client", "session.update")
      .input(ClientIdentity)
      .output(t.void()),
  },
  /**
   * Credentials for services and apps that call the API as this account,
   * sent as `Authorization: Bearer <token>`. They never expire on their
   * own. Each does what its permissions cover, see `API_TOKEN_PERMISSIONS`,
   * within what the account may do.
   *
   * A token with these permissions manages the account's tokens too, but
   * only hands on what it holds: it can't make, change, or rotate a token
   * to hold a permission it lacks.
   */
  apiTokens: {
    /** Newest first. */
    list: get("/account/api-tokens", "apiToken.read").output(t.array(ApiToken)),
    /** Returns the secret, which the server never shows again. */
    create: post("/account/api-tokens", "apiToken.create")
      .input(ApiTokenInput)
      .output(CreatedApiToken),
    /**
     * The token the request came with, for a service to check what it was
     * given. Fails with FORBIDDEN for a session.
     */
    me: get("/account/api-tokens/me", false).output(ApiToken),
    /** Rename it or change what it may do, from its next request on. */
    update: patch("/account/api-tokens/{id}", "apiToken.update")
      .input(ApiTokenUpdate)
      .output(ApiToken),
    /**
     * Give it a new secret, which the old one stops working for at once.
     * Returns it, this once.
     */
    rotate: post("/account/api-tokens/{id}/rotate", "apiToken.rotate")
      .input(IdInput)
      .output(CreatedApiToken),
    /** It stops working at once; open live streams end within ten minutes. */
    revoke: del("/account/api-tokens/{id}", "apiToken.delete")
      .input(IdInput)
      .output(t.void()),
  },
  /** The audio, subtitle, and skip choices the active profile syncs. */
  playback: {
    /** Save them. Returns the user with them. */
    setPreferences: put("/account/playback", "preference.update")
      .input(PlaybackPreferences)
      .output(User),
  },
  /** How shows list for the active profile, on every device. */
  library: {
    /** Fields left out stay as they are. Returns the user with them. */
    setPreferences: patch("/account/library", "preference.update")
      .input(LibraryPreferences.partial())
      .output(User),
  },
  /**
   * The account's viewing profiles. Adding, changing, and removing them
   * takes the primary profile on a `full` session. Each request picks
   * the profile it acts as with `PROFILE_HEADER`.
   */
  profiles: {
    /** Works while the profile asked for is locked, so a client can ask for its PIN. */
    list: get("/account/profiles", false).output(ProfileList),
    /** Fails with BAD_REQUEST once the account has as many as its access allows. */
    create: post("/account/profiles", "account.update")
      .input(ProfileCreateInput)
      .output(ViewerProfile),
    update: patch("/account/profiles/{id}", "account.update")
      .input(ProfileUpdateInput)
      .output(ViewerProfile),
    /** Deletes its progress, favorites, and history with it. Not the primary one. */
    remove: del("/account/profiles/{id}", "account.update")
      .input(IdInput)
      .output(t.void()),
    setPin: put("/account/profiles/{id}/pin", "account.update")
      .input(ProfilePinInput)
      .output(ViewerProfile),
    clearPin: del("/account/profiles/{id}/pin", "account.update")
      .input(IdInput)
      .output(ViewerProfile),
    /**
     * Let this session act as the profile for twelve hours. Five wrong
     * PINs in a row lock it for fifteen minutes.
     */
    unlock: post("/account/profiles/{id}/unlock", false)
      .input(ProfileUnlockInput)
      .output(ViewerProfile),
    /** Lock it on this session again, or every profile with `id` left out. */
    lock: post("/account/profiles/lock", false)
      .input(ProfileLockInput)
      .output(t.void()),
    avatar: {
      /** A multipart upload. Fails with BAD_REQUEST for unreadable images. */
      upload: put("/account/profiles/{id}/avatar", "account.update")
        .input(t.object({ id: t.uuid(), file: AvatarUpload }))
        .output(ViewerProfile),
      remove: del("/account/profiles/{id}/avatar", "account.update")
        .input(IdInput)
        .output(ViewerProfile),
    },
  },
})
