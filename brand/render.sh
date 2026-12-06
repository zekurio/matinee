#!/usr/bin/env bash
# Draws the wordmark, then renders the PNGs and web copies from the SVGs in
# this folder. Run it after changing any of them, and commit what it writes.
set -euo pipefail

brand="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$brand/.." && pwd)"
web="$root/apps/web/public"

if ! command -v resvg >/dev/null || ! command -v oxipng >/dev/null ||
  ! python3 -c 'import fontTools, uharfbuzz' 2>/dev/null; then
  if [ "${MATINEE_BRAND_SHELL:-}" = "1" ]; then
    echo "brand/render.sh: required tools (resvg, oxipng, python3 with fontTools/uharfbuzz) are still unavailable" >&2
    exit 1
  fi
  export MATINEE_BRAND_SHELL=1
  exec nix run "$root#brand" -- "$@"
fi

python3 "$brand/wordmark.py"

render() { # <svg> <size> <png>
  resvg --width "$2" --height "$2" "$brand/$1" "$3"
}

render app-icon.svg 512 "$brand/android/play-store.png"
render app-icon.svg 180 "$web/apple-touch-icon.png"
resvg --width 1280 "$brand/social-preview.svg" "$brand/social-preview.png"

install -m 644 "$brand/mark.svg" "$web/favicon.svg"

# Lossless. It also drops the alpha channel from the opaque icons.
oxipng --quiet --opt 4 --strip safe \
  "$brand/android/play-store.png" "$web/apple-touch-icon.png" \
  "$brand/social-preview.png"
