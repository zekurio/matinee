{
  description = "Self-hosted media server";

  nixConfig = {
    extra-substituters = [ "https://zekurio.cachix.org" ];
    extra-trusted-public-keys = [
      "zekurio.cachix.org-1:mv0mACvSLZtBkXXh5YDPPXmFBJ/eO+VkSzep6LJZrAg="
    ];
  };

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      packagesFor = pkgs: {
        matinee = pkgs.callPackage ./nix/package.nix { };
      };
    in
    {
      devShells = lib.genAttrs systems (
        system:
        {
          default = nixpkgs.legacyPackages.${system}.callPackage ./nix/dev-shell.nix { };
        }
        # Google ships Android SDK binaries for x86_64-linux and aarch64-darwin,
        # not aarch64-linux.
        // lib.optionalAttrs (builtins.elem system [
          "x86_64-linux"
          "aarch64-darwin"
        ]) (import ./nix/android.nix { inherit nixpkgs system; })
      );

      apps = forAllSystems (pkgs: import ./nix/apps.nix { inherit lib pkgs; });

      overlays.default = final: _prev: packagesFor final;

      packages = forAllSystems (
        pkgs:
        let
          packages = packagesFor pkgs;
        in
        packages // { default = packages.matinee; }
      );

      nixosModules.default =
        { pkgs, ... }:
        {
          imports = [ ./nix/module.nix ];
          # The package the module defaults to, built with this flake's
          # nixpkgs, so it comes from the binary cache.
          _module.args.matineePackages = self.packages.${pkgs.stdenv.hostPlatform.system};
        };

      checks = forAllSystems (
        pkgs:
        let
          module = self.nixosModules.default;
        in
        {
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) matinee;
          shellcheck = pkgs.runCommand "matinee-shellcheck" { nativeBuildInputs = [ pkgs.shellcheck ]; } ''
            shellcheck ${./nix/dev-postgres.sh} ${./brand/render.sh}
            touch "$out"
          '';
        }
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          eval = import ./nix/tests/eval.nix {
            inherit lib pkgs module;
            inherit (nixpkgs.lib) nixosSystem;
          };
          instance = import ./nix/tests/instance.nix { inherit pkgs module; };
        }
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt-tree);
    };
}
