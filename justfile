# Shortcuts for the repository. `just` lists them. The native app's are
# under `just native`, from apps/native/justfile.

mod native "apps/native"

[private]
default:
    @just --list --unsorted --list-submodules

# Start the server on :8420 and the web app on :5173
dev:
    pnpm dev

# Format check, lint, typecheck, and the generated file checks, as CI runs
verify:
    pnpm verify

# Draw the wordmark and render the logo, icons, and favicon from brand/
brand:
    brand/render.sh

# Build the server package and run the NixOS module's tests
check:
    nix flake check

# Generate the native app's API client, themes, icons, logo, and strings again
codegen:
    pnpm codegen

# Check the repository's shell scripts with shellcheck
lint-sh:
    shellcheck nix/dev-postgres.sh brand/render.sh apps/native/apple/scripts/version.sh apps/native/apple/scripts/build-framework.sh apps/native/apple/scripts/copy-resources.sh

# Set pnpmDepsHash in nix/package.nix after pnpm-lock.yaml changes
update-pnpm-hash:
    node tools/nix/update-pnpm-hash.mjs

# Set the version, commit and tag it on main, and push, which releases it
tag *args:
    node tools/release/tag.mjs {{ args }}
