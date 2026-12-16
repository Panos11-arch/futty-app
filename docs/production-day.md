# Production day

One ordered list for taking production (`ospztpemchfpvvostisw`) to where staging (`wpxgnoilipnvbyodalmg`) is, written 16 December 2026 when every launch PR was merged. Only Panos runs it. Tick each box before the next. The older, longer [release-checklist.md](release-checklist.md) still holds the App Store parts (sections 6 to 13): this page points to them instead of repeating them.

Rules that hold all day:

- **Check the target every time.** Every Supabase CLI command prints `Target: … (ospztpemchfpvvostisw)` or `(wpxgnoilipnvbyodalmg)` first. If it isn't the one you meant, press Ctrl+C.
- **Check the project name** at the top of the Supabase dashboard before running any SQL.
- **No secrets in chat, screenshots or the repo.** Never paste `CRON_SECRET`, a key or the database password; never select `command` from `cron.job` where anyone can see it; don't save SQL that holds a secret in the SQL editor.
- Everything runs from the main folder, `C:\Users\palep\Downloads\futty-app-git`, on an up-to-date master (`git checkout master`, `git pull`), with no Claude Code session working there.

## 0. Before you start

- [ ] Laptop clock synced (Settings → Time & language → Date & time → Set time automatically → **Sync now**). A fast clock gives "JWT issued at future".
- [ ] No open PRs, and master's CI is green.
- [ ] Staging works on the iPhone development build (sign in, book up to checkout, venue dashboard).
- [x] **Edge Function secrets: done 16 December.** Production has every secret staging has; the APNs and WeatherKit keys match staging's. Still to confirm: `STRIPE_SECRET_KEY` is the **live** key (`sk_live_…`), in section 6.

## 1. Back up production

- [ ] Dashboard → Database → Backups: the latest daily backup is there and recent.
- [ ] Your own copy, outside the repo (it asks for production's database password; type it, never paste it anywhere else):
  ```
  npx supabase db dump --db-url "postgresql://postgres:[PASSWORD]@db.ospztpemchfpvvostisw.supabase.co:5432/postgres" -f ..\futty-backups\2026-12-production-schema.sql
  npx supabase db dump --db-url "postgresql://postgres:[PASSWORD]@db.ospztpemchfpvvostisw.supabase.co:5432/postgres" --data-only -f ..\futty-backups\2026-12-production-data.sql
  ```
  Clear the terminal afterwards (`Clear-History; cls`). Nothing below starts until both files are there.

## 2. Link the CLI to production

The CLI is linked to staging. `db push` always goes to the linked project, so link production for the push and **link staging back in section 9**.

- [ ] ```
  npx supabase link --project-ref ospztpemchfpvvostisw
  ```
- [ ] ```
  npx supabase projects list
  ```
  The `●` (linked) mark is on `ospztpemchfpvvostisw`.

## 3. Migrations

- [ ] Count what staging has, for the check after the push. In **staging's** SQL editor:
  ```sql
  select count(*) from supabase_migrations.schema_migrations;
  ```
- [ ] Dry run (applies nothing):
  ```
  npx supabase db push --dry-run --include-all
  ```
  `Target:` must say `ospztpemchfpvvostisw`. It lists every migration production hasn't got, oldest first. Nothing in the list may be dated after the newest file in `supabase/migrations/`.
- [ ] The push:
  ```
  npx supabase db push --include-all
  ```
  If it stops on an error, **stop here** and send the error (not the command) to Claude. Don't retry or edit anything.
- [ ] In **production's** SQL editor, the same count as staging:
  ```sql
  select count(*) from supabase_migrations.schema_migrations;
  ```
- [ ] The rules row is there and has the spec's numbers:
  ```sql
  select * from public.app_rules;
  ```

## 4. Edge Functions

All of them, from master. These are called by the app with the player's sign-in, so they keep JWT verification:

- [ ] ```
  foreach ($f in @('cancel-booking','cancel-order','choose-cancellation-refund','community-post','connect-onboarding','create-booking-payment','create-credit-purchase','create-order-payment','create-setup-intent','create-share-payment','create-tournament-payment','delete-account','delete-payment-method','futty-ai-chat','list-payment-methods','notify-opposition-matched','notify-squad-post','notify-squad-post-created','pay-move-difference','pay-other-half','pay-owed','read-menu','refund-order','review-text','update-guarantee-card','venue-weather','verify-purchase','verify-team-purchase')) { npx supabase functions deploy $f --project-ref ospztpemchfpvvostisw }
  ```

These are called by a schedule, Stripe, Apple, Google or WhatsApp, which send no player sign-in, so they are deployed **without** JWT verification (each checks its own secret or signature):

- [ ] ```
  foreach ($f in @('admob-reward','apple-server-notifications','cancel-unpaid-bookings','connect-return','futty-ai-cleanup','live-activity-pushes','notify-founder-kpis','notify-send-pushes','notify-send-whatsapp','notify-urgent-reports','notify-venue-weekly-report','reconcile-money','run-collection','run-payment-jobs','run-payouts','settle-gipedo-pano','stripe-webhook','whatsapp-webhook')) { npx supabase functions deploy $f --no-verify-jwt --project-ref ospztpemchfpvvostisw }
  ```
  `apple-server-notifications`: its own comment says to deploy it with JWT verification, but Apple's server sends no Supabase sign-in, so with verification on every App Store notification is refused. It doesn't trust the payload: it reads the transaction ID and asks Apple's API for the real state. Check with Claude before production day whether staging's copy has the same problem (are renewals and refunds reaching `premium_subscriptions`?).
- [ ] Compare the two lists; production must have every function staging has:
  ```
  npx supabase functions list --project-ref wpxgnoilipnvbyodalmg
  npx supabase functions list --project-ref ospztpemchfpvvostisw
  ```

## 5. Schedules (pg_cron)

Production needs the same jobs as staging, with **production's** URL and `CRON_SECRET`.

- [ ] In **staging's** SQL editor (names and times only, never the `command` column):
  ```sql
  select jobname, schedule, active from cron.job order by jobname;
  ```
- [ ] The same in **production's**. Every job staging has must be on production, active.
- [ ] For each one missing on production:
  - **Plain SQL, no secret** (paste as is):
    ```sql
    select cron.schedule('games-pick-puzzles', '5 * * * *', $$ select public.games_pick_puzzles(now()) $$);
    select cron.schedule('games-reminders', '*/15 * * * *', $$ select public.games_reminders_tick(now()) $$);
    select cron.schedule('venue-notifications', '*/5 * * * *', $$ select public.venue_notifications_tick() $$);
    select cron.schedule('competition-premium', '*/15 * * * *', $$ select public.competition_premium_tick(now()) $$);
    select cron.schedule('match-jobs-tick', '*/15 * * * *', $$ select public.match_jobs_tick() $$);
    ```
  - **Edge Function jobs** (`run-payment-jobs`, `run-collection`, `run-payouts` every 5 minutes, `reconcile-money` at 04:00, `notify-send-pushes`, `notify-send-whatsapp`, `live-activity-pushes` every minute, `notify-urgent-reports` every 5 minutes, `futty-ai-cleanup` at 03:00, `notify-founder-kpis` and `notify-venue-weekly-report` on Monday mornings, and `cancel-unpaid-bookings` / `settle-gipedo-pano` if staging has them): the exact `cron.schedule` SQL is in the comment at the top or bottom of each function's `index.ts`. Copy it into the SQL editor, replace the project URL with `https://ospztpemchfpvvostisw.supabase.co` and the secret placeholder with production's `CRON_SECRET` (from your password manager), run it, then **delete the text from the editor without saving**.
- [ ] Ten minutes later, nothing failing:
  ```sql
  select j.jobname, d.status, d.start_time
  from cron.job_run_details d join cron.job j using (jobid)
  where d.start_time > now() - interval '15 minutes' and d.status <> 'succeeded'
  order by d.start_time desc;
  ```
  No rows is right. For an Edge Function job, also check its logs in the dashboard (Edge Functions → the function → Logs): `200`, never `401`.

## 6. Stripe (live mode)

- [ ] Developers → API keys: the secret key on production is this **live** key. If unsure, set it again: `STRIPE_SECRET_KEY=sk_live_…` in a temporary env file outside the repo, `npx supabase secrets set --env-file <file> --project-ref ospztpemchfpvvostisw`, delete the file.
- [ ] Connect: Express accounts on; branding (name, icon, colour); the platform responsible for fees and negative balances; Express dashboard on.
- [ ] Webhooks → endpoint `https://ospztpemchfpvvostisw.supabase.co/functions/v1/stripe-webhook`, **your account**, with the same events as staging's test endpoint: `payment_intent.amount_capturable_updated`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `setup_intent.succeeded`, `setup_intent.canceled`, `transfer.created`, `transfer.reversed`. Its signing secret is production's `STRIPE_WEBHOOK_SECRET`; if you made a new endpoint, set it again (as above).
- [ ] A second endpoint, same URL, **connected accounts**: `account.updated`, `account.application.deauthorized`. Its signing secret is `STRIPE_CONNECT_WEBHOOK_SECRET`.
- [ ] Card disputes: decide who bears a chargeback (release-checklist section 10) before taking live payments.

## 7. Auth

Dashboard → Authentication, on **production**:

- [ ] **SMTP** (Emails → SMTP settings): host `smtp.resend.com`, port `465`, user `resend`, password production's Resend API key, sender `no-reply@futty.app`, name `Futty`.
- [ ] **Email templates**: "Confirm signup" and "Reset password". Paste the body from `supabase/templates/confirmation.html` and `supabase/templates/recovery.html` (master), and the subject lines from `supabase/config.toml` (`[auth.email.template.confirmation]` and `[auth.email.template.recovery]`).
- [ ] **URL configuration**: the same Site URL and redirect URLs as staging's (including `futtyapp://**`).
- [ ] **Providers**: Apple and Google set up as in `docs/p13-provider-setup.md`, sections 1 to 9, for production.
- [ ] Test: request a password reset for your own account; the email arrives from `no-reply@futty.app`, in your language, and the link opens the app.

## 8. Data

- [ ] **Admins: only you.**
  ```sql
  select a.profile_id, u.email from public.app_admins a join auth.users u on u.id = a.profile_id;
  ```
  Exactly one row, yours. Remove anyone else: `delete from public.app_admins where profile_id = '<id>';`
- [ ] **The founder count SQL and app_rules labels** from your production-day notes.
- [ ] **Footballers** (Futty Games, dream teams), as in `scripts/import-footballers/README.md`, with production's URL and service role key and `--allow-remote`. Then: `select count(*) from public.footballers;` in the thousands.
- [ ] **Venues** (release-checklist section 4 and 3a): `signed_at` for every signed venue; `unlive-unsigned` for the rest; each live venue's phone, prices, refund cutoff and map coordinates; `payouts_from` only after the venue has onboarded again on **live** Stripe keys.
- [ ] **Demo venue and demo account** (release-checklist sections 0 and 6), then:
  ```
  node scripts/release/run.mjs check --allow-remote
  ```
  (with production's `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set in that terminal only). It must print `Ready`. Close that terminal afterwards.
- [ ] Clear the service role key: close the terminal it was typed in.

## 9. Link the CLI back to staging

- [ ] ```
  npx supabase link --project-ref wpxgnoilipnvbyodalmg
  npx supabase projects list
  ```
  The `●` is on `wpxgnoilipnvbyodalmg` again. From now on, every everyday command goes to staging, as before.

## 10. Smoke test on production (about 15 minutes, your own account, no real payments)

On a build pointing at production (section 11), or the TestFlight production build:

- [ ] Sign in (email, Apple, Google); sign out.
- [ ] Home, Book, a venue page (prices, the weather strip, the venue's phone).
- [ ] Checkout opens with the right amounts; **stop before paying**.
- [ ] Tina answers a question about cancelling.
- [ ] Futty Games has today's puzzles.
- [ ] Venue dashboard opens for a venue you own.
- [ ] A push notification arrives (for example, follow yourself from a second account, or any action that notifies you).
- [ ] Settings → Terms of Use says 14, with «Μετακίνηση και αλλαγή κράτησης».
- [ ] Dashboard → Edge Functions logs: no `401` or `500` in the last 15 minutes.

## 11. Build and App Store

From release-checklist sections 6 to 13: the Premium subscription, `app.json` name `Futty` (own small PR, new build), `eas build --profile production --platform ios` and `eas submit` with that build's id (never a `beta` build), the website public again, the App Privacy answers (now including: **phone numbers are shared with the venues players book**, and players from 14), Support and Terms URLs, the review notes and the screen recording.

Release the app only after sections 1 to 10 are done.
