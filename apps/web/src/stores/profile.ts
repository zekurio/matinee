import type { User } from "@matinee/contracts"
import { PROFILE_COOKIE } from "@matinee/contracts/paths"
import { t } from "@matinee/contracts/schema"
import { createSignal } from "solid-js"

/*
 * The viewing profile this tab acts as. Each tab keeps its own in
 * `sessionStorage`, so two people can watch as themselves in two tabs of
 * one browser. Requests name it with `PROFILE_HEADER`; the cookie of the
 * same name is for what a page loads without the client, like pictures,
 * subtitles, and streams, so it follows whichever tab was last in front.
 */

const PROFILE_KEY = "matinee.profileId"
/** Set once the tab picked a profile, so "Who's watching?" asks only once. */
const CHOSEN_KEY = "matinee.profileChosen"

const ProfileId = t.uuid()

function readStorage(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    // Storage that's blocked: the choice lasts for this page.
    return null
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, value)
  } catch {
    // As above.
  }
}

/** The profile id the cookie holds, as another tab may have set it. */
function cookieProfile(): string | null {
  const prefix = `${PROFILE_COOKIE}=`
  const entry = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
  const parsed = ProfileId.safeParse(entry?.slice(prefix.length))
  return parsed.success ? parsed.data : null
}

function writeCookie(id: string | null) {
  // Not HttpOnly: it only names a profile, and the session cookie still
  // decides whose it may be.
  document.cookie =
    id === null
      ? `${PROFILE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
      : `${PROFILE_COOKIE}=${id}; Path=/; SameSite=Lax`
}

const stored = ProfileId.safeParse(readStorage(PROFILE_KEY))

/**
 * Plain, as the client reads it on every request, and a signal's write
 * shows only after the next flush, which a request sent right after a
 * switch can't wait for.
 */
let current: string | null = stored.success ? stored.data : null
/** Plain for the router, which reads it outside Solid; the signal for views. */
let chosenNow = current !== null && readStorage(CHOSEN_KEY) === "1"
const [chosen, setChosen] = createSignal(chosenNow)
/** Bumped on each switch, so the views below it are built again. */
const [epoch, setEpoch] = createSignal(1)

/** The profile requests from this tab act as; null leaves it to the server. */
export function activeProfileId(): string | null {
  return current
}

/** Whether this tab picked its profile, or was given one. */
export const profileChosen = chosen

/** As `profileChosen`, without waiting for a flush, for the router. */
export function isProfileChosen(): boolean {
  return chosenNow
}

/** Changes with each switch, for a boundary that builds its views again. */
export const profileEpoch = epoch

/** Puts the tab's profile in the cookie, as when the tab comes to the front. */
function claimCookie() {
  if (current !== null && cookieProfile() !== current) writeCookie(current)
}

function setCurrent(id: string | null) {
  current = id
  writeStorage(PROFILE_KEY, id)
  writeCookie(id)
}

/**
 * Takes the profile the server says this tab acts as, when it isn't the
 * one the tab asked for: a fresh tab that asked for none, a profile
 * removed since, or a session pinned to another. Nothing was shown under
 * the old one, so nothing is built again.
 */
export function adoptProfile(user: User): void {
  const id = user.activeProfile.id
  if (current === id) {
    claimCookie()
    return
  }
  setCurrent(id)
  // A pinned session has no choice to make.
  if (user.pinnedProfileId !== null) markProfileChosen()
}

/** Don't ask "Who's watching?" in this tab, as when there's one to pick. */
export function markProfileChosen(): void {
  chosenNow = true
  writeStorage(CHOSEN_KEY, "1")
  setChosen(true)
}

/**
 * Act as `id` from now on. The caller forgets what the server sent for
 * the old one and asks again, then `rebuildProfileViews` builds the views.
 */
export function selectProfile(id: string): void {
  setCurrent(id)
  markProfileChosen()
}

/** Ask "Who's watching?" again, as after locking the profile in use. */
export function forgetProfileChoice(): void {
  chosenNow = false
  writeStorage(CHOSEN_KEY, null)
  setChosen(false)
}

/** Build every view under the profile boundary again. */
export function rebuildProfileViews(): void {
  setEpoch((value) => value + 1)
}

/** Forget the profile entirely, as on signing out. */
export function clearProfile(): void {
  current = null
  chosenNow = false
  writeStorage(PROFILE_KEY, null)
  writeStorage(CHOSEN_KEY, null)
  writeCookie(null)
  setChosen(false)
}

// A tab in front owns the cookie, so its pictures and subtitles load as
// its own profile even after another tab switched.
window.addEventListener("focus", claimCookie)
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") claimCookie()
})
if (current !== null) claimCookie()
