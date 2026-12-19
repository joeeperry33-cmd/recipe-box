# Pass the Spoon in the App Store and Google Play

The phone apps are the same web app, packaged with [Capacitor](https://capacitorjs.com). The built site (`dist/`) ships inside the app, and it talks to the same Supabase backend as www.passthespoon.app.

- `capacitor.config.ts`: app id `app.passthespoon`, name "Pass the Spoon"
- `android/`: Android Studio project
- `ios/`: Xcode project (Swift Package Manager, no CocoaPods)
- `assets/`: source icon and splash images. Regenerate with `npx capacitor-assets generate` after changing them.

## Building (GitHub Actions, same setup as Nabdrops)

The "Mobile apps" workflow (`.github/workflows/mobile-apps.yml`) builds both apps in the cloud, so no Mac or Android Studio is needed.

- Every pull request that touches the app gets a compile check for Android and iPhone.
- Every merge to main that changes the app builds store files by itself (Actions tab > Mobile apps > Run workflow does the same by hand). Android: a signed `.aab`, sent to Google Play's internal testing track when `PLAY_SERVICE_ACCOUNT_JSON` is set (step 5), and always under the run's Artifacts. iPhone: uploaded straight to TestFlight. The build number is the run number, so it goes up by itself. Change the version name (1.0) in `android/app/build.gradle` and in Xcode's Version field.

### One-time setup

1. **Firebase** (free, for notifications): at console.firebase.google.com create a project "Pass the Spoon". Add an Android app and an iOS app, both with ID `app.passthespoon`. Put `google-services.json` and `GoogleService-Info.plist` in `firebase/` (see `firebase/README.md`).
2. **Apple push key**: developer.apple.com > Keys > + > Apple Push Notifications service (APNs). Download the `.p8` and upload it in Firebase > Project settings > Cloud Messaging > Apple app configuration, with its Key ID and your Team ID. You can reuse the key you made for Nabdrops.
3. **Sending notifications**: Firebase > Project settings > Service accounts > Generate new private key. In Supabase (Edge Functions > Secrets) add `FCM_SERVICE_ACCOUNT` with the whole JSON file as the value. Then deploy the `friends` function.
4. **GitHub repo secrets** (Settings > Secrets and variables > Actions):
   - App Store Connect API key (Users and Access > Integrations > App Store Connect API, role App Manager): `APPSTORE_API_KEY_ID`, `APPSTORE_API_ISSUER_ID`, `APPSTORE_API_KEY_P8` (the whole `.p8` text), `APPLE_TEAM_ID`. The Nabdrops ones work here too.
   - Google Play upload key: make one with `keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`, then add `ANDROID_KEYSTORE_BASE64` (`base64 -i upload.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (upload) and `ANDROID_KEY_PASSWORD`. Keep `upload.jks` somewhere safe. The first `.aab` must be uploaded by hand in Play Console.
5. **Automatic Google Play uploads** (optional): Google only accepts API uploads after the first `.aab` was uploaded by hand.
   - Google Cloud console (console.cloud.google.com): pick or create a project, turn on the **Google Play Android Developer API**, then IAM & Admin > Service accounts > Create (no roles needed) > Keys > Add key > JSON. Copy its email.
   - Play Console > Users and permissions > Invite new users: paste that email, add the Pass the Spoon app, and tick **Release apps to testing tracks** (and **Release to production** if you want that later). Send the invite.
   - GitHub repo secret `PLAY_SERVICE_ACCOUNT_JSON`: the whole JSON file.
   - Until the app's first release has been published in Play Console, add a repo **variable** `PLAY_STATUS` = `draft` (Google refuses anything else before then); delete it afterwards. Builds go to `internal` testing; set variable `PLAY_TRACK` (e.g. `production`) to change that.

### Building on your own computer

You need Node 24 or newer for the Capacitor tools. Copy the two Firebase files into `android/app/` and `ios/App/App/` first.

```sh
npm install
npm run app:android   # builds the site, copies it in, opens Android Studio
npm run app:ios       # same, opens Xcode (Mac only)
```

Web changes reach the phone apps only when you build and submit a new version. The website still updates as soon as main deploys.

## What's different inside the store apps

- No service worker and no "Install app" tab. Notifications go through Firebase instead of web push: My account > Turn on notifications saves the phone's Firebase token in `push_subscriptions` as `fcm:<token>`, and the `friends` function sends to it.
- Share links, invite links and email links point at https://www.passthespoon.app, not the app.
- "Download PDF" and "Share" open the phone's own share sheet.
- Camera and photo library prompts use the text in `ios/App/App/Info.plist`.

## Store rules this covers

- **Account deletion** (Apple 5.1.1(v), Google Play): My account tab > Delete my account. It calls the `friends` edge function, `delete_account` action, which removes the person's photos and then their account. Every table cascades from the account.
- **AI data sharing consent** (Apple 5.1.2(i)): the app asks once, naming Anthropic, before the first recipe read or meal chat (`src/lib/aiConsent.ts`).
- **User-generated content** (Apple 1.2): feed posts only reach accepted friends. Each friend post has Report (emails support), and Remove on the Friends tab works as block.
- **Privacy policy**: `public/privacy.html`, served at https://www.passthespoon.app/privacy.html.

## Notes for App Review (paste into App Store Connect)

> Pass the Spoon saves your family recipes, reads paper recipe cards from photos, plans the week's meals and builds a shopping list. Friends can share recipes with each other.
>
> Demo account: (email) / (password)
>
> AI: reading recipes from photos and the meal plan chat use Anthropic's Claude. The app asks for permission the first time either is used.
> Account deletion: My account tab > Delete my account.
> Friend content: posts and shared recipes are only visible to accepted friends. Report is on each friend post in the Feed, and Remove on the Friends tab stops seeing someone.
