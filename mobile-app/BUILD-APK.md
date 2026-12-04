# Building the Android APK

The `mobile-app` folder sits inside your Calc folder. It packages the same HTML, CSS and JS files into an Android app using Capacitor. When you change the calculator files, rebuild to update the app.

## Option A: build on your PC

Install once:
1. Node.js 22 or newer: https://nodejs.org
2. Android Studio (it brings the Android SDK and a suitable JDK 21): https://developer.android.com/studio
3. Set the environment variable `ANDROID_HOME` to the SDK folder (Android Studio > Settings > Android SDK shows the path; on Windows it is usually `C:\Users\<you>\AppData\Local\Android\Sdk`).

Build (in a terminal, inside the `mobile-app` folder):

```
npm install
npm run apk
```

The APK is created at:
`android/app/build/outputs/apk/debug/app-debug.apk`

Copy it to the phone (USB, WhatsApp to yourself, Drive) and open it. Android will ask you to allow installing from that source. This is a debug-signed APK, which is fine for your own devices.

To update after changing the calculator: run `npm run apk` again and reinstall.

## Option B: free cloud build with GitHub (no Android Studio)

1. Create a GitHub repository and upload your whole Calc folder (HTML, CSS, JS, `lib`, `mobile-app`).
2. Copy `mobile-app/github-workflow-build-apk.yml` to `.github/workflows/build-apk.yml` in the repo. If the Calc folder is not the repo root, change `APP_DIR` in that file to the path of `mobile-app`.
3. On GitHub open Actions > Build APK > Run workflow.
4. When it finishes (about 5 to 10 minutes), download `DC-Rate-Calculator-APK` from the run's Artifacts and install `app-debug.apk`.

A private repository works too.

## What is different inside the app

- **Saved cases** are kept in the app and also written as `.json` files to `Documents/SavedCases` on the phone. If Android refuses that location, the app falls back to the app's own folder and says so in Saved cases.
- **Print receipt** becomes **Share receipt (PDF)**. It builds a one-page A4 PDF and opens the Android share sheet, where you can save it, send it on WhatsApp, or print it. Party names in non-Latin scripts (for example Urdu) show as `?` in the PDF.
- Copy summary, autosave, the area calculator and all calculations are unchanged.

## App name, icon, id

- Name and id: `capacitor.config.json` (`appName`, `appId`). Change the id before publishing anywhere.
- Icon: replace `assets/icon-only.png` (1024x1024) and `assets/splash.png` (2732x2732), then rebuild.

## Playing it on the Play Store (optional)

You would need a release-signed Android App Bundle instead of the debug APK, plus a Google Play developer account (one-time fee). Ask if you want that set up.

## Troubleshooting

- `ANDROID_HOME` / SDK not found: set it as above and open a new terminal.
- Java version error: Android Studio's bundled JDK 21 works; set `JAVA_HOME` to it.
- Changed a calculator file but the app looks old: run `npm run apk` again; it recopies the files first.
