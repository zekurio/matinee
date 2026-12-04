import { defineMessages, plural } from "../../catalog"

export default defineMessages("profiles", {
  // Viewing profiles: one per person on an account, each with its own
  // progress, favorites, and recommendations. The account's own profile is
  // its "main profile".
  "profiles.kind.primary": "Main profile",
  // A profile with limits of its own, such as a child's.
  "profiles.kind.limited": "Limited",

  // The full-screen picker in profile-picker.tsx.
  "profiles.picker.title": "Who's watching?",
  // On a device that stays on one profile, whose PIN it needs again.
  "profiles.picker.locked": "Enter the PIN to keep watching",
  "profiles.picker.pick": "Watch as {name}",
  "profiles.picker.pickLocked": "Watch as {name}, with its PIN",
  "profiles.pin.title": "Enter the PIN for {name}",
  "profiles.pin.description": "This profile is locked with a PIN.",
  "profiles.pin.label": "PIN",
  "profiles.pin.unlock": "Unlock",

  // In the account menu.
  "profiles.menu.switch": "Switch profile",
  "profiles.menu.lock": "Lock profile",

  // Settings → Profiles, in profiles-panel.tsx.
  "profiles.title": "Profiles",
  "profiles.add": "Add profile",
  "profiles.loadFailed": "Couldn't load the profiles: {reason}",
  "profiles.retry": "Try again",
  // {used} and {max} are numbers.
  "profiles.used": "{used} of {max} extra profiles in use",
  "profiles.noneAllowed":
    "This account can't add profiles. An admin can allow some under Users or Access.",
  "profiles.row.primary": "The account's own access",
  "profiles.row.follows": "Same access as the account",
  "profiles.row.active": "In use",
  "profiles.row.pin": "Has a PIN",
  "profiles.edit": "Edit {name}",
  "profiles.removeNamed": "Remove {name}",
  "profiles.removeTitle": "Remove {name}?",
  "profiles.removeDescription":
    "Its watch progress, favorites, and history go with it. This can't be undone.",
  "profiles.remove": "Remove",
  "profiles.removed": "Removed {name}",
  "profiles.removeFailed": "Couldn't remove the profile",

  // The dialog that creates or edits a profile, in profile-dialog.tsx.
  "profiles.dialog.newTitle": "New profile",
  "profiles.dialog.editTitle": "Edit {name}",
  "profiles.dialog.description":
    "A profile keeps its own progress, favorites, and recommendations for one person on the account.",
  "profiles.dialog.primaryDescription":
    "The account's own profile. It always has the account's full access.",
  "profiles.dialog.profile": "Profile",
  "profiles.dialog.name": "Name",
  "profiles.dialog.namePlaceholder": "Alex",
  "profiles.dialog.primaryLimits":
    "The main profile follows the account's access, so it has no limits of its own.",
  "profiles.dialog.noPrimaryPin":
    "The main profile has no PIN, so anyone using this profile on a shared device can switch to the main profile and its full access. Give the main profile a PIN to keep these limits in place.",
  "profiles.dialog.pictureFailed": "Couldn't change the picture",
  "profiles.dialog.save": "Save",
  "profiles.dialog.create": "Create profile",
  "profiles.pin.section": "PIN",
  "profiles.pin.sectionHint":
    "A PIN keeps others on a shared device from switching to this profile.",
  "profiles.pin.isSet": "This profile has a PIN.",
  "profiles.pin.clear": "Remove PIN",
  "profiles.pin.cleared": "Removed the PIN from {name}",
  "profiles.pin.new": "PIN",
  "profiles.pin.newHint": "4 to 8 digits. Leave it empty for no PIN.",
  "profiles.pin.change": "New PIN",
  "profiles.pin.changeHint":
    "4 to 8 digits. Leave it empty to keep the current PIN.",

  // A profile's limits, which only ever narrow the account's access.
  "profiles.limits.hint": "A profile never gets more than the account has.",
  "profiles.limits.follow": "Same as the account",
  "profiles.limits.switchHint": "Off holds it back from this profile.",
  "profiles.limits.parties": "Watch parties",
  "profiles.limits.noParties": "No watch parties",
  "profiles.limits.parentalHint":
    "On top of the account's own rules. The stricter rule wins.",
  "profiles.limits.parentalOwn": "Stricter rules",
  "profiles.limits.libraryCount": plural({
    one: "{count} library",
    other: "{count} libraries",
  }),

  // An admin's view of another account's profiles, in
  // user-profiles-dialog.tsx.
  "profiles.admin.title": "{name}'s profiles",
  "profiles.admin.description":
    "Set up profiles for this account, or remove a PIN someone forgot. Only the account itself can set a PIN or a picture.",
})
