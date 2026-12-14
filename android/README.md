# Portfolio Android app

A small Android app that shows the portfolio page from the repository root (`index.html`)
inside a WebView, so it works offline and installs like any other app.

- Package: `com.megahedz.portfolio`
- Min Android version: 7.0 (API 24), target API 35
- No third-party libraries: one activity, the page in `app/src/main/assets/index.html`
- Links to other sites, email, phone numbers and WhatsApp open in the app that owns them
- The Android back button walks back through the page before leaving the app

## Build

The page is copied in from the repository root at build time, so `index.html` stays the
single source of truth:

```bash
cp ../index.html app/src/main/assets/index.html
gradle assembleRelease        # needs JDK 17 and the Android SDK
```

The APK lands in `app/build/outputs/apk/release/app-release.apk`.

CI does the same on every push to `main` (`.github/workflows/android.yml`) and attaches the
result to the rolling `apk-latest` release:

https://github.com/megahedz/megahed/releases/tag/apk-latest

## Signing

The release build is signed with the build machine's debug key, so no keystore or password
lives in the repository or in CI. That means every CI build uses a different key: if Android
refuses to install over an older copy, uninstall the old app first. For stable updates the
app needs its own keystore, kept in repository secrets and wired into the build.
