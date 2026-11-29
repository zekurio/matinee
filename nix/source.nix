{
  lib,
  root,
}:

let
  rootStr = toString root;
  rootOnly = [
    ".devenv"
    ".devenv.flake.nix"
    ".direnv"
    ".env"
    "data"
    "devenv.local.nix"
    "nix"
    "result"
  ];
  anywhere = [
    ".git"
    "dist"
    "node_modules"
  ];
in
lib.cleanSourceWith {
  src = root;
  filter =
    path: _type:
    let
      name = baseNameOf path;
      rel = lib.removePrefix "${rootStr}/" path;
      top = builtins.head (lib.splitString "/" rel);
    in
    # Drop build outputs and git metadata at every depth, and local workspace
    # state or Nix configuration only at the repository root so nested paths
    # like `src/data/` are never filtered out silently.
    !(builtins.elem name anywhere) && !(builtins.elem top rootOnly);
}
