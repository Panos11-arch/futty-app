<p align="center">
  <img src="assets/images/logo-mark.png" alt="Futty logo" width="96" />
</p>

<h1 align="center">Futty</h1>

<p align="center">
  Book a pitch, find players and run your league: football in Cyprus, in one app.<br />
  <strong>Status: beta on TestFlight (iOS)</strong> · <a href="https://futty.app">futty.app</a>
</p>

---

## What it does

Futty is a mobile app for 5- to 11-a-side football in Cyprus. Players and venues use it for:

- **Booking pitches** at real venues across four Cypriot cities. Each player pays their own share, or the booker covers the whole team, by card, Apple Pay or Google Pay, or their share in cash at the venue.
- **Matchmaking.** Post a "need players" squad call, or have the app find an opposing team at a similar level.
- **Leagues and tournaments,** with fixtures, captain-logged results, player stats, ratings, Team of the Week and a power ranking for each format.
- **A venue dashboard** for owners to manage pitches, opening hours, prices, closures, bookings and payouts.
- **Premium plans:** a longer booking window and no service fee on your own spot; Premium Plus also removes ads.

## Tech stack

| Layer | Technology |
| --- | --- |
| App | React Native 0.83, Expo SDK 55, Expo Router, TypeScript |
| Backend | Supabase: Postgres with row-level security on every table, Auth, 38 Deno Edge Functions |
| Payments | Stripe Connect (split payments and venue payouts), Apple Pay / Google Pay, in-app subscriptions |
| Other | Push notifications, Sentry, Google Mobile Ads, react-native-maps |
| Delivery | EAS Build, TestFlight |

## Engineering

- **Money handled on the server.** All amounts are integer cents, calculated on the server from venue data. Every Stripe call has an idempotency key, every money movement goes into a ledger, and payment states only change through verified webhooks.
- **Tested at three levels.** Jest for the app, Deno tests for the Edge Functions and SQL tests against the migrated schema. Together that's 850+ test files, with 100% line coverage required on the money code.
- **CI on every pull request.** GitHub Actions runs lint, type-checking and all three test suites. There are also 38 Maestro end-to-end flows on EAS.
- **Database as code.** 190+ versioned migrations, plus a seed that can only run locally.
- **Built for under-18 safety.** Minimum age is 14, with no private chats or friend requests between adults and minors.

## Team

Futty is built by three co-founders: **Panagiotis Alepis** (lead developer, payments and production), **Dimitris** and **Anghelo**. We develop with AI-assisted tools (Claude Code) and every change goes through pull requests and code review.

## Running it locally

```sh
npm install
cp .env.example .env        # add your own Supabase and Stripe test keys
npx supabase start          # local Postgres, Auth and Edge Functions
npx supabase db reset       # applies the migrations and loads the seed data
npx expo run:ios            # or: npx expo run:android
```

Auth links need a development build or a store build, because Expo Go can't reliably handle the `futtyapp://` callback. Add `futtyapp://` and `futtyapp://reset-password` to Supabase → Authentication → URL Configuration → Redirect URLs.

Tests:

```sh
npx jest                                                    # app
deno test --node-modules-dir=none supabase/functions/       # Edge Functions
supabase/tests/run.sh                                       # SQL (needs the local database running)
```

---

© 2026 Futty. All rights reserved.
