# TestFlight beta for friends

Decided by Panos, 1 December. Before the App Store submission, a group of friends tests Futty through TestFlight and sends feedback. The beta runs on **staging** with **Stripe test keys only**. It never reaches production data or real money.

> **Warning: a beta build runs on staging and must never be submitted for App Store review.**
> At release, choose the build made with the **production** profile and check its build number (release checklist, section 8). Beta and production builds share one App Store Connect app and one build-number sequence, so the newest build may be a beta.

## What keeps the beta on staging

- `eas.json` has a `beta` build profile:
  - store distribution, with `autoIncrement`;
  - channel `beta`;
  - `EXPO_PUBLIC_BETA=1`;
  - staging's Supabase URL, staging's anon key and the `pk_test` Stripe key, the same public keys as `e2e-test`.
- The `beta` profile sets `"environment": "preview"`, the same EAS environment the `e2e-test` profile uses. A store build with no `environment` would read EAS's **production** environment variables.
- The app checks this before any Supabase client exists (`assertBetaAppTarget` in `lib/e2e-guard.ts`, called from `lib/supabase.ts`). A beta build with any other Supabase URL, or a Stripe key that isn't `pk_test`, stops at launch, even if an EAS environment variable overrode the profile's values.
- Channel `beta` is not `production`, and a beta build never counts as live for ads (`isLiveAdsBuild` in `lib/ads.ts`). If ads are ever switched on, a beta build shows only Google's test units. On staging, ads are off anyway (`app_rules.ads_live`).

## Development and preview builds: staging only

Decided by Panos, 2 December: testers and developers never touch production. Only the `production` profile, built for the App Store, talks to production.

- **Preview builds** (`eas build --profile preview`, shared by link for internal testing) set the same staging values and `EXPO_PUBLIC_BETA=1` as `beta`. The same launch check and the ads rule apply. EAS's preview environment held production's Supabase URL and keys. The profile no longer relies on them, and if one ever wins over the profile, the launch check stops the build at launch.
- **Development builds and Expo Go** take their JavaScript from the laptop running `npx expo start`. That means from its `.env` files, where `.env.local` wins over `.env`. In development (`__DEV__`), `lib/supabase.ts` stops before any Supabase client exists if the URL is production's or the Stripe key is a `pk_live` key (`assertDevAppTarget` in `lib/e2e-guard.ts`).
- **Everyone's laptop** needs a `.env.local` in the project folder with staging's three public values: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (the `pk_test` key). Use the values in the `beta` profile in `eas.json`. `.env.local` is never committed. After changing it, run `npx expo start --dev-client --clear`.
- **Panos, once:** in EAS's **preview** environment, set those three variables to staging's values, or delete them, so that no non-production build can read production's.

## Before the first beta build: staging

Panos does each of these. None of them is done by this PR.

1. **Database:** every migration pushed to staging (`supabase db push` against the staging project).
2. **Sign-in:** Apple and Google enabled in staging's Supabase Auth providers, with the same iOS bundle id and client ids as production (docs/p13-provider-setup.md). Include the app's redirect URL.
3. **Edge Functions deployed to staging, with their secrets:**
   - **`live-activity-pushes`, scheduled every minute,** with `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` and `APNS_BUNDLE_ID`. `APNS_ENVIRONMENT` may stay `sandbox`. A TestFlight build's tokens are production tokens: the first push to each token gets BadDeviceToken from sandbox, is sent to production, and production is remembered for that token. This is covered by `supabase/functions/live-activity-pushes/testflight.test.ts`.
   - **`notify-send-pushes`,** scheduled with `CRON_SECRET` as on production. Ordinary notifications go through Expo's push service, which knows a TestFlight build's tokens are production ones, so nothing changes on staging. Two things are needed on Expo:
     - the iOS push key in the project's EAS credentials (the same one production builds use);
     - if "Enhanced security for push notifications" is on in the Expo project, `EXPO_ACCESS_TOKEN` as a staging secret.
   - **`verify-purchase`, `verify-team-purchase` and `apple-server-notifications`,** with `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_PRIVATE_KEY`. TestFlight purchases are Apple sandbox purchases. These functions ask Apple's production host first, then the sandbox host, so sandbox transactions verify with no other setting.
   - **The Stripe test webhook** pointing at staging's `stripe-webhook`, with its test signing secret.
4. **App Store Server Notifications:** App Store Connect has one **Sandbox** URL per app. To have sandbox renewals and refunds reach staging during the beta, set it to staging's `apple-server-notifications`. App Review's own sandbox purchases then notify staging too. Purchases still verify in the app either way, so this only affects background renewals and refunds. Point it back before submission if you prefer.
5. **Check the build gets the profile's values:**
   - The `beta` profile reads EAS's **preview** environment.
   - Make sure no preview environment variable sets `EXPO_PUBLIC_SUPABASE_URL` or `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` to production values (see "Development and preview builds" above). If one does, the guard stops the beta at launch, so it fails safe.
6. **Android only:** `app.config.js` stops an Android EAS build without `GOOGLE_MAPS_ANDROID_API_KEY`. Make the key available in the preview environment.

## Build and submit (iOS)

```sh
eas build --profile beta --platform ios
eas submit --profile beta --platform ios --latest
```

`--latest` is fine here, right after the beta build. Never use it for the App Store release.

## App Store Connect: the "Friends" group

1. **Create the group:** TestFlight → External Testing → **+** → group **"Friends"**. Add friends by email, or turn on a public link.
2. **Add the build:** add the uploaded build to the group and fill in Test Information:
   - a feedback email;
   - the "What to Test" text below;
   - a staging demo account for Beta App Review (an email account on staging; Apple can't use anyone's real login).
3. **Beta App Review:** the first build of each version goes through it before external testers can install. It usually takes about a day. Later builds of the same version usually go straight to testers.
4. **Feedback:** friends install TestFlight and send feedback with a screenshot (take a screenshot in Futty, then Share Beta Feedback). It appears under TestFlight → Feedback.

## Optional: Android internal testing

```sh
eas build --profile beta --platform android
```

Upload the `.aab` to Play Console → Testing → **Internal testing**, and add the friends' Google accounts to the testers list.

## "What to Test" (paste into TestFlight)

> Thanks for testing Futty! Please try:
> - Sign up or sign in (email, Apple or Google).
> - Book a pitch and pay, join a game, and cancel one.
> - Create a team, invite friends, message a captain.
> - Browse leagues, fixtures and rankings, and play today's Futty Games.
> - Turn on notifications and check they arrive.
>
> This is a test version. All payments are test payments: no real money moves. To pay, use the test card 4242 4242 4242 4242 with any future expiry date and any CVC.
>
> Premium purchases are free sandbox purchases from Apple: you won't be charged.
>
> To send feedback, take a screenshot in Futty and tap Share Beta Feedback, or open TestFlight and tap Send Beta Feedback. Tell us what was confusing, what broke, and what you liked.
