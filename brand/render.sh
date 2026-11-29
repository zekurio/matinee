#!/usr/bin/env bash
# Draws the wordmark, then renders the PNGs and web copies from the SVGs in
# this folder. Run it after changing any of them, and commit what it writes.
set -euo pipefail

if ! command -v resvg >/dev/null || ! command -v oxipng >/dev/null ||
  ! python3 -c 'import fontTools, uharfbuzz' 2>/dev/null; then
  if [ "${MATINEE_BRAND_SHELL:-}" = "1" ]; then
    echo "brand/render.sh: required tools (resvg, oxipng, python3 with fontTools/uharfbuzz) are still unavailable" >&2
    exit 1
  fi
  export MATINEE_BRAND_SHELL=1
  # Nix interpolation inside --expr is intentional.
  # shellcheck disable=SC2016
  exec nix shell --impure --expr '
    let pkgs = (builtins.getFlake "nixpkgs").legacyPackages.${builtins.currentSystem};
    in [ pkgs.resvg pkgs.oxipng (pkgs.python3.withPackages (p: [ p.fonttools p.uharfbuzz ])) ]
  ' -c "$0" "$@"
fi

brand="$(cd "$(dirname "$0")" && pwd)"
web="$brand/../apps/web/public"
ios="$brand/../apps/flutter/ios/Runner/Assets.xcassets/AppIcon.appiconset"
tv="$brand/../apps/flutter/tvos/Runner/Assets.xcassets/AppIcon.brandassets"
linux="$brand/../apps/flutter/linux/icons/hicolor"
macos="$brand/../apps/flutter/macos/Runner/Assets.xcassets/AppIcon.appiconset"
windows="$brand/../apps/flutter/windows/runner/resources"

python3 "$brand/wordmark.py"

render() { # <svg> <size> <png>
  resvg --width "$2" --height "$2" "$brand/$1" "$3"
}

render app-icon.svg 1024 "$ios/AppIcon.png"
render app-icon-dark.svg 1024 "$ios/AppIcon-Dark.png"
render app-icon-tinted.svg 1024 "$ios/AppIcon-Tinted.png"
render app-icon.svg 512 "$brand/android/play-store.png"
render app-icon.svg 180 "$web/apple-touch-icon.png"
resvg --width 1280 "$brand/social-preview.svg" "$brand/social-preview.png"

# Desktop app icons (Linux hicolor, macOS AppIcon, Windows .ico) from
# app-icon-desktop.svg, which carries its own rounded corners and margin.
for size in 16 24 32 48 64 128 256 512; do
  dir="$linux/${size}x${size}/apps"
  mkdir -p "$dir"
  render app-icon-desktop.svg "$size" "$dir/io.github.zekurio.matinee.png"
done
for size in 16 32 64 128 256 512 1024; do
  render app-icon-desktop.svg "$size" "$macos/app_icon_${size}.png"
done

# The Apple TV's icon is two layers, the mark over the sky, at 400 by 240
# for the Home screen and 1280 by 768 for the App Store, and its top shelf
# pictures come at two widths.
wide() { # <svg> <width> <png>
  resvg --width "$2" "$brand/$1" "$3"
}
for layer in Front Back; do
  svg="tv-icon-$(echo "$layer" | tr '[:upper:]' '[:lower:]').svg"
  home="$tv/App Icon.imagestack/$layer.imagestacklayer/Content.imageset"
  wide "$svg" 400 "$home/$layer.png"
  wide "$svg" 800 "$home/$layer@2x.png"
  wide "$svg" 1280 "$tv/App Icon - App Store.imagestack/$layer.imagestacklayer/Content.imageset/$layer.png"
done
wide tv-top-shelf.svg 1920 "$tv/Top Shelf Image.imageset/top-shelf.png"
wide tv-top-shelf.svg 3840 "$tv/Top Shelf Image.imageset/top-shelf@2x.png"
wide tv-top-shelf-wide.svg 2320 "$tv/Top Shelf Image Wide.imageset/top-shelf-wide.png"
wide tv-top-shelf-wide.svg 4640 "$tv/Top Shelf Image Wide.imageset/top-shelf-wide@2x.png"
install -m 644 "$brand/mark.svg" "$web/favicon.svg"

# Lossless. It also drops the alpha channel from the opaque icons, which App
# Store Connect requires of an app icon.
oxipng --quiet --opt 4 --strip safe \
  "$ios"/*.png "$macos"/*.png "$brand/android/play-store.png" \
  "$web/apple-touch-icon.png" "$brand/social-preview.png"
find "$tv" "$linux" -name '*.png' -exec oxipng --quiet --opt 4 --strip safe {} +

# Pack the optimized desktop PNGs into Windows' multi-resolution app_icon.ico.
python3 - "$linux" "$windows/app_icon.ico" <<'PY'
import pathlib, struct, sys

hicolor = pathlib.Path(sys.argv[1])
output = pathlib.Path(sys.argv[2])
sizes = [16, 24, 32, 48, 64, 128, 256]
frames = [
    (size, (hicolor / f"{size}x{size}/apps/io.github.zekurio.matinee.png").read_bytes())
    for size in sizes
]

header = struct.pack("<HHH", 0, 1, len(frames))
offset = 6 + 16 * len(frames)
entries = []
for size, data in frames:
    dim = 0 if size == 256 else size
    entries.append(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
    offset += len(data)

output.write_bytes(header + b"".join(entries) + b"".join(data for _, data in frames))
PY
