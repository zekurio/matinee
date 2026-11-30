# Only what fetching the pnpm dependencies and building @matinee/server and
# @matinee/web read, so a change to the native app, docs, tests, or CI
# scripts doesn't rebuild the package or miss the binary cache.
{
  lib,
  root,
}:

let
  inherit (lib) fileset;

  # Build outputs and installed dependencies, at any depth. The filter
  # prunes them as directories, so nothing walks into node_modules.
  withoutOutputs = fileset.fromSource (
    lib.cleanSourceWith {
      src = root;
      filter =
        path: type:
        !(
          type == "directory"
          && builtins.elem (baseNameOf path) [
            "dist"
            "node_modules"
          ]
        );
    }
  );

  included = fileset.unions [
    (root + "/package.json")
    (root + "/pnpm-lock.yaml")
    (root + "/pnpm-workspace.yaml")
    (root + "/tsconfig.base.json")
    (root + "/LICENSE")
    (root + "/packages")
    (root + "/apps/server")
    (root + "/apps/web")
  ];

  unused = fileset.unions [
    (fileset.fileFilter (
      file: file.hasExt "md" || lib.hasSuffix ".test.ts" file.name || lib.hasSuffix ".test.mjs" file.name
    ) root)
    (fileset.maybeMissing (root + "/packages/db/src/smoke.ts"))
    # The Kotlin API generator, run by `pnpm api:kotlin`, not the build.
    (root + "/apps/server/scripts")
  ];
in
fileset.toSource {
  inherit root;
  fileset = fileset.difference (fileset.intersection included withoutOutputs) unused;
}
