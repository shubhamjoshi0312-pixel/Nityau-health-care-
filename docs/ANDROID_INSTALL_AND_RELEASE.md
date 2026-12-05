# NityaAyu Android installation and release-readiness guide

## Why Samsung Auto Blocker may warn

Samsung Auto Blocker is a device security feature. It can block installation of APK files obtained outside approved distribution channels. The app must not try to disable, bypass, hide from, or weaken this protection. Do not ask patients or testers to turn Auto Blocker off.

A warning labelled **Auto Blocker** is different from a **Google Play Protect** warning. Record the exact wording and, if possible, a screenshot before diagnosing the issue. Do not instruct users to ignore an unknown warning.

## Safe installation routes

1. **Developer testing:** install a debug APK only on a developer-controlled test device, using the normal Android installation flow. Debug APKs are not public release packages.
2. **Closed/internal testing:** publish a properly signed Android App Bundle to Google Play Console internal or closed testing and invite testers. Testers install through the Play Store testing link.
3. **Public distribution:** release through Google Play after the Play policy, privacy, security, signing, and production-readiness checks are complete.

Play Store distribution is the preferred route for patients. It does not justify claiming that every security warning will disappear; investigate any Play Protect or device-specific warning on its own merits.

## Current repository signing configuration

The Android application module is configured with:

- Application ID: `com.aistudio.nityaayu.healthcare`
- Debug signing: Android debug keystore (development only).
- Release signing: a dedicated keystore is required; release signing is not configured by falling back to the debug key.
- Required release environment variables:
  - `RELEASE_STORE_FILE`
  - `RELEASE_STORE_PASSWORD`
  - `RELEASE_KEY_ALIAS`
  - `RELEASE_KEY_PASSWORD`

The four release values must be supplied only through a secure local environment or protected CI secrets. Never commit a keystore, passwords, signing properties, or Play service-account credentials to GitHub. Keep an encrypted offline backup of the upload key and restrict access.

## Before creating a Play testing build

- Confirm the legal publisher/developer account details and privacy policy URL.
- Confirm application ID, version code, version name, app icon, and user-facing app name.
- Create and verify a dedicated upload keystore; document secure backup and recovery ownership.
- Enable Play App Signing in Play Console when creating the app, and securely retain the upload key.
- Build a release Android App Bundle (AAB), not a debug APK.
- Verify the release certificate and bundle; run install/update tests from Play internal testing.
- Test on Samsung devices with Auto Blocker left enabled, plus supported Android versions and other OEM devices.
- Review Play Console pre-launch reports, crashes, permissions, Data safety declarations, privacy disclosures, and policy status.
- Do not distribute to patients or collect real patient data until backend HTTPS, authentication, privacy controls, legal disclosures, support contacts, and operational safeguards are production-ready.

## Warning diagnosis checklist

Ask the tester to share the exact warning title and screenshot (hide personal notifications and account details). Classify it as one of:

- **Auto Blocker / unauthorized source:** use the Play testing route instead of asking the user to disable device protection.
- **Google Play Protect:** review the exact Play Protect message and investigate the package/signing/build provenance. Do not tell users to bypass it.
- **Package conflict / app not installed:** check whether an older build with a different signing certificate is installed, package ID, Android version compatibility, and available storage. Never ask users to uninstall an app if doing so could erase data without first explaining backup/data-loss risk.

This guide documents the intended safe distribution process. It does not certify that a release build, Play Console listing, or production app is currently ready.
