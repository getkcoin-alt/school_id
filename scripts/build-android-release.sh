#!/usr/bin/env bash
set -euo pipefail

: "${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT to your Android SDK directory}"
: "${IDSTUDIO_KEYSTORE:?Set IDSTUDIO_KEYSTORE to your private release keystore}"
: "${IDSTUDIO_PASSWORD_FILE:?Set IDSTUDIO_PASSWORD_FILE to the keystore password file}"

npm run build:android
(cd android && ./gradlew assembleRelease)
mkdir -p artifacts
build_tools="$ANDROID_SDK_ROOT/build-tools/36.0.0"
"$build_tools/zipalign" -p -f 4 android/app/build/outputs/apk/release/app-release-unsigned.apk artifacts/id-studio-aligned.apk
"$build_tools/apksigner" sign --ks "$IDSTUDIO_KEYSTORE" --ks-key-alias idstudio \
  --ks-pass "file:$IDSTUDIO_PASSWORD_FILE" \
  --out artifacts/ID_Studio_1.0.0.apk artifacts/id-studio-aligned.apk
"$build_tools/apksigner" verify --verbose artifacts/ID_Studio_1.0.0.apk
rm artifacts/id-studio-aligned.apk
