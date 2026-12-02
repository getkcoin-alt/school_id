# ID Studio Android app

The Android app uses the production API at `https://idstudio.in/api`. It shares the current web screens and permissions from GitLab web commit `d8c84e84` and backend commit `9f422120`.

School Admin, Regular Agent, Premium Agent and Super Admin accounts sign in with their existing email and password. The backend supplies each account's role and capabilities. Students use their personal invitation and can paste a link from email into the sign-in screen's invitation action.

The native app includes camera capture, Android file sharing for PDF/Excel/ZIP exports, hardware Back navigation, encrypted refresh-token storage in Android Keystore, and refresh-token rotation. Release builds require HTTPS and disable Android backups. The application ID is `in.idstudio.mobile`, version `1.0.0`, with Android 7 or later supported by the native shell.

## Build

Install Node 22 or later, JDK 21, and Android SDK platform 36 with build-tools 35.0.0 and 36.0.0. Then run `npm ci` and `npm run build:android`. Open `android/` in Android Studio, or run `./gradlew assembleRelease` inside that directory.

For a signed release, set `ANDROID_SDK_ROOT`, `IDSTUDIO_KEYSTORE`, and `IDSTUDIO_PASSWORD_FILE`, then run `scripts/build-android-release.sh`. Use the same private release key for every update. The script writes the signed APK into `artifacts/`. Signing credentials and generated artifacts are excluded from Git.

`npm run build` produces the hosted app with a same-origin `/api` proxy configured in `vercel.json`. `npm run build:android` bundles the HTTPS production API URL directly into the native app. `npm run dev` retains the sample-data preview for local frontend work.

## Verification

Run `npm test` for workflow validation and session regressions. Native release validation includes Gradle compilation, APK signature verification, manifest inspection and installation on Android. Test data and account credentials used during QA belong to an isolated database. Production sign-in and delivery use the existing backend configuration.
