#!/bin/sh
# Every part of Matinee takes its version from the repository's root
# package.json, which `just tag` updates.
# The Xcode target's "Version" build phase runs this after Xcode processes
# Info.plist, writing CFBundleShortVersionString and CFBundleVersion into
# the built app bundle:
#
#   version.sh <package.json> <built Info.plist>
#
# The build number matches Android's versionCode: major * 10000 + minor * 100 + patch.
# With --check, it verifies a built app's Info.plist instead:
#
#   version.sh --check <package.json> <built Info.plist>
#
# Uses only tools shipped with macOS, since Xcode's PATH has no Node.
set -eu

check=
if [ "${1:-}" = "--check" ]; then
  check=1
  shift
fi
if [ $# -ne 2 ]; then
  echo "usage: version.sh [--check] <package.json> <Info.plist>" >&2
  exit 2
fi
package=$1
plist=$2
plistbuddy=${PLISTBUDDY:-/usr/libexec/PlistBuddy}

fail() {
  echo "error: $*" >&2
  exit 1
}

[ -f "$package" ] || fail "$package doesn't exist"
[ -f "$plist" ] || fail "$plist doesn't exist"

version=$(sed -n -E 's/.*"version"[[:space:]]*:[[:space:]]*"([^"]*)".*/\1/p' "$package" | head -n 1)
[ -n "$version" ] || fail "$package has no version"
expr "$version" : '[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*$' >/dev/null \
  || fail "Version $version in $package isn't major.minor.patch"

# shellcheck disable=SC2003
number() { expr "$1" + 0 || true; }
major=$(number "${version%%.*}")
rest=${version#*.}
minor=$(number "${rest%%.*}")
patch=$(number "${rest#*.}")
[ "$minor" -lt 100 ] && [ "$patch" -lt 100 ] \
  || fail "Version $version: minor and patch must stay under 100 to fit the build number"
build=$((major * 10000 + minor * 100 + patch))

if [ -n "$check" ]; then
  name=$("$plistbuddy" -c "Print :CFBundleShortVersionString" "$plist" 2>/dev/null || true)
  number=$("$plistbuddy" -c "Print :CFBundleVersion" "$plist" 2>/dev/null || true)
  [ "$name" = "$version" ] && [ "$number" = "$build" ] \
    || fail "$plist has version '$name' ($number), not $version ($build)"
  echo "$plist has version $version ($build)"
  exit 0
fi

set_string() {
  "$plistbuddy" -c "Set :$1 $2" "$plist" 2>/dev/null || "$plistbuddy" -c "Add :$1 string $2" "$plist"
}
set_string CFBundleShortVersionString "$version"
set_string CFBundleVersion "$build"
echo "Version $version ($build) from $package"
