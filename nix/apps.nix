# Repository maintenance apps run via `nix run .#<name>`. Each runs against
# the active git checkout so generated files land in the working tree.
{
  lib,
  pkgs,
}:
let
  brandPython = pkgs.python3.withPackages (p: [
    p.fonttools
    p.uharfbuzz
  ]);

  repoRoot = ''
    root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
  '';

  brand = pkgs.writeShellApplication {
    name = "matinee-brand";
    runtimeInputs = [
      pkgs.bash
      pkgs.coreutils
      pkgs.gitMinimal
      pkgs.resvg
      pkgs.oxipng
      brandPython
    ];
    text = ''
      ${repoRoot}
      if [ ! -f "$root/brand/render.sh" ]; then
        echo "Run this from inside a Matinee checkout." >&2
        exit 1
      fi
      exec bash "$root/brand/render.sh" "$@"
    '';
  };

  updatePnpmHash = pkgs.writeShellApplication {
    name = "matinee-update-pnpm-hash";
    runtimeInputs = [
      pkgs.gitMinimal
      pkgs.nodejs_24
    ];
    text = ''
      ${repoRoot}
      if [ ! -f "$root/tools/nix/update-pnpm-hash.mjs" ]; then
        echo "Run this from inside a Matinee checkout." >&2
        exit 1
      fi
      exec node "$root/tools/nix/update-pnpm-hash.mjs" "$@"
    '';
  };
in
{
  brand = {
    type = "app";
    program = lib.getExe brand;
    meta.description = "Draw the wordmark and render the logo, icons, and favicon from brand/";
  };
  update-pnpm-hash = {
    type = "app";
    program = lib.getExe updatePnpmHash;
    meta.description = "Set pnpmDepsHash in nix/package.nix after pnpm-lock.yaml changes";
  };
}
