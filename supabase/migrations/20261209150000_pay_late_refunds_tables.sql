-- P1d: the refund for a filled late-cancelled spot, and the venue's
-- goodwill refund (docs/specs/13-payments-bookings.md, "Venue cancellation
-- policy": "A late canceller whose spot is filled" and "Goodwill refund for
-- one player", Panos, 8 December). New-policy bookings only.

-- One row per share given money back after the cutoff, either way, so a
-- share gets one of them once and never both:
--   kind               filled    a new player paid after this late cancel
--                      goodwill  the venue's staff refunded the player
--   filled_by_share_id the new player's share whose payment set it off
--                      (one refund per new paying player)
--   staff_profile_id   who gave the goodwill refund
--   kept_cents         what is kept: the booking's cancel_fee_cents
--                      (filled) or the share's service fee (goodwill), from
--                      the card part first, then the credit, then the cash
--   card_back_cents    refunded to the card by run-payment-jobs
--   credit_back_cents  back to the credit that paid, at once
--   cash_back_cents    handed back in cash (venue_cash_hand_backs)
--   cash_kept_cents    kept from ticked cash: owed by the venue
--                      (cancel_fee_from_cash)
--   work               pending while the card refund is still to make
create table public.late_share_refunds (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('filled', 'goodwill')),
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  share_id uuid not null unique references public.booking_payment_shares (id) on delete cascade,
  profile_id uuid not null,
  filled_by_share_id uuid unique references public.booking_payment_shares (id) on delete cascade,
  staff_profile_id uuid,
  stripe_intent_id text,
  kept_cents integer not null default 0 check (kept_cents >= 0),
  card_back_cents integer not null default 0 check (card_back_cents >= 0),
  credit_back_cents integer not null default 0 check (credit_back_cents >= 0),
  cash_back_cents integer not null default 0 check (cash_back_cents >= 0),
  cash_kept_cents integer not null default 0 check (cash_kept_cents >= 0),
  work text not null default 'done' check (work in ('pending', 'done')),
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  last_error text,
  stripe_refund_id text,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  check ((kind = 'filled') = (filled_by_share_id is not null)),
  check ((kind = 'goodwill') = (staff_profile_id is not null)),
  check (card_back_cents + credit_back_cents + cash_back_cents > 0),
  check (work = 'done' or card_back_cents > 0)
);

create index late_share_refunds_booking_idx on public.late_share_refunds (booking_id);
create index late_share_refunds_due_idx on public.late_share_refunds (next_attempt_at) where work = 'pending';

alter table public.late_share_refunds enable row level security;

-- Read through venue_goodwill_refund_options and the notices; nobody writes
-- it directly.
revoke all on public.late_share_refunds from public, anon, authenticated;
grant select, insert, update, delete on public.late_share_refunds to service_role;

-- Cash handed back after a filled late cancel or a goodwill refund.
alter table public.venue_cash_hand_backs drop constraint venue_cash_hand_backs_reason_check;
alter table public.venue_cash_hand_backs add constraint venue_cash_hand_backs_reason_check
  check (reason in ('cancelled', 'format_switch', 'switch_removed', 'late_filled', 'goodwill'));

-- A late refund Stripe keeps refusing.
alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check
  check (kind in ('capture_failing', 'cancellation_failing', 'hold_cancelled', 'collection_failing', 'match_sync_failed',
                  'payout_failing', 'payout_reversed', 'payout_missing', 'books_unbalanced', 'connect_deauthorized',
                  'minor_report', 'entry_refund_failing', 'entry_payment_orphan',
                  'credit_purchase_refunded', 'credit_purchase_disputed', 'credit_purchase_mismatch',
                  'tournament_not_premium',
                  'venue_order_mismatch', 'venue_order_refund_failing',
                  'late_refund_failing'));  -- P1d

-- The player is always told (money).
insert into public.notification_types (type, always_sent) values
  ('booking_late_refund_filled', true),
  ('booking_goodwill_refund', true)
on conflict (type) do nothing;
