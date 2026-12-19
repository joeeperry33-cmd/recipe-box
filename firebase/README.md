# Firebase app configs

Put the two files from the Firebase console here (Project settings > Your apps), for the apps with ID `app.passthespoon`:

- `google-services.json` (Android app)
- `GoogleService-Info.plist` (iOS app)

They ship inside the app, so they aren't secret. The "Mobile apps" workflow copies them into `android/app/` and `ios/App/App/` before it builds. You can instead save their contents as the repo secrets `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICE_INFO_PLIST`.
