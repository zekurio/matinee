#!/bin/sh
# Builds and embeds the MatineeApp Kotlin/Native static framework for Xcode.
set -eu

if [ "${ENABLE_PREVIEWS:-NO}" = "YES" ]; then
  echo "Skipping Gradle framework build during Xcode Previews"
  exit 0
fi

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"

./gradlew :ui-compose:embedAndSignAppleFrameworkForXcode -Pmatinee.android=false
