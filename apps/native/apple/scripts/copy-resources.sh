#!/bin/sh
# Copies Compose Multiplatform resources into the built Apple app bundle so
# fonts and license files load on both iOS and tvOS (compose-tvos expects
# compose-resources/composeResources inside the app bundle).
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
SRC="$ROOT/ui-compose/build/generated/compose/resourceGenerator/preparedResources/commonMain/composeResources"
if [ ! -d "$SRC" ]; then
  SRC="$ROOT/ui-compose/src/commonMain/composeResources"
fi
DEST="${TARGET_BUILD_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}/compose-resources/composeResources"

mkdir -p "$DEST"
if [ -d "$SRC" ]; then
  cp -R "$SRC"/. "$DEST"/
fi
