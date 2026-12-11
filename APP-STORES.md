# Pass the Spoon in the App Store and Google Play

The phone apps are the same web app, packaged with [Capacitor](https://capacitorjs.com). The built site (`dist/`) ships inside the app, and it talks to the same Supabase backend as www.reciperolodex.app.

- `capacitor.config.ts`: app id `app.passthespoon`, name "Pass the Spoon"
- `android/`: Android Studio project
- `ios/`: Xcode project (Swift Package Manager, no CocoaPods)
- `assets/`: source icon and splash images. Regenerate with `npx capacitor-assets generate` after changing them.

## Building

You need Node 24 or newer for the Capacitor tools.

```sh
npm install
npm run app:android   # builds the site, copies it in, opens Android Studio
npm run app:ios       # same, opens Xcode (Mac only)
```

Web changes reach the phone apps only when you rebuild and submit a new version. The website still updates as soon as main deploys.

Before each store release, bump the version: `versionCode` / `versionName` in `android/app/build.gradle`, and Version / Build in Xcode.

## What's different inside the store apps

- No service worker, no "Install app" tab, and no web push notifications (iPhone and Android web views don't support them). Notifications would need the native push plugin, Firebase and an Apple push key, so they're left for later.
- Share links, invite links and email links point at https://www.reciperolodex.app, not the app.
- "Download PDF" and "Share" open the phone's own share sheet.
- Camera and photo library prompts use the text in `ios/App/App/Info.plist`.

## Store rules this covers

- **Account deletion** (Apple 5.1.1(v), Google Play): Friends > Your account > Delete my account. It calls the `friends` edge function, `delete_account` action, which removes the person's photos and then their account. Every table cascades from the account.
- **AI data sharing consent** (Apple 5.1.2(i)): the app asks once, naming Anthropic, before the first recipe read or meal chat (`src/lib/aiConsent.ts`).
- **User-generated content** (Apple 1.2): feed posts only reach accepted friends. Each friend post has Report (emails support), and Remove on the Friends tab works as block.
- **Privacy policy**: `public/privacy.html`, served at https://www.reciperolodex.app/privacy.html.

## Notes for App Review (paste into App Store Connect)

> Pass the Spoon saves your family recipes, reads paper recipe cards from photos, plans the week's meals and builds a shopping list. Friends can share recipes with each other.
>
> Demo account: (email) / (password)
>
> AI: reading recipes from photos and the meal plan chat use Anthropic's Claude. The app asks for permission the first time either is used.
> Account deletion: Friends tab > Your account > Delete my account.
> Friend content: posts and shared recipes are only visible to accepted friends. Report is on each friend post in the Feed, and Remove on the Friends tab stops seeing someone.
