-- P1a: the venue cancellation policy (docs/specs/13-payments-bookings.md,
-- "Venue cancellation policy (decided by Panos, 7 December)"): the tables.
-- The functions are in 20261207213342_pay_cancel_policy_functions.sql.
--
--   * Each venue picks when refunds stop: 6, 12 or 24 hours before kickoff
--     (app_rules.refund_cutoff_choices), 12 unless it chooses
--     (app_rules.refund_cutoff_default_hours). Set only through
--     set_venue_refund_cutoff.
--   * Each booking keeps the policy it was made with: its own cutoff, its
--     own fee per player (app_rules.cancel_fee_cents, now €0.50) and
--     no_credit_refunds (the 7 December policy: no cancellation gives venue
--     credit). Bookings made before this migration keep today's rules:
--     app_rules' cutoff (6 hours), €1 and credit refunds.
--     This replaces the decision of 15 November (20261115190000_pay_app_rules)
--     that a new refund cutoff also applies to bookings already made.
--   * app_rules.refund_cutoff_hours stays at 6 hours for those bookings and
--     for the timings that aren't refunds (Panos, 7 December): the
--     no-opponent choice and its reminder, switching 5 v 5 <-> 6 v 6 and the
--     short-game notice.
--   * Cancellation lines get two actions for the new policy: keep_and_refund
--     (window 2: the fee kept, the card part refunded, the credit part back
--     to its credit) and refund (the booker or the venue cancelled: all of
--     it back at once, with no card-or-credit choice), and cash_kept_cents
--     (the part of the fee kept from ticked cash, owed by the venue).
--   * A ticked cash payment that goes back is handed back by the venue in
--     person: venue_cash_hand_backs lists it for staff until they tick it.
--   * 5 v 5 -> 6 v 6 on a new booking: the card part of the difference is a
--     partial card refund (switch_refund_cents / switch_refunded_at), never
--     credit.

-- ---- The rules ---------------------------------------------------------------

-- Bookings made before this migration keep the rules they were made with.
alter table public.venue_bookings
  add column refund_cutoff_hours integer,
  add column cancel_fee_cents integer,
  add column no_credit_refunds boolean;

update public.venue_bookings
set refund_cutoff_hours = (select r.refund_cutoff_hours from public.app_rules r where r.id),
    cancel_fee_cents = (select r.cancel_fee_cents from public.app_rules r where r.id),
    no_credit_refunds = false;

-- The defaults are the old policy's, as backfilled: only a row written with
-- triggers off (a restore, or a test writing a past row as it was) uses them;
-- every insert is stamped by venue_bookings_set_cancel_policy below.
alter table public.venue_bookings
  alter column refund_cutoff_hours set default 6,
  alter column cancel_fee_cents set default 100,
  alter column no_credit_refunds set default false,
  alter column refund_cutoff_hours set not null,
  alter column cancel_fee_cents set not null,
  alter column no_credit_refunds set not null,
  add constraint venue_bookings_refund_cutoff_hours_check check (refund_cutoff_hours between 0 and 72),
  add constraint venue_bookings_cancel_fee_cents_check check (cancel_fee_cents between 0 and 10000);

comment on column public.venue_bookings.refund_cutoff_hours is
  'P1a: hours before kickoff when refunds stop, the venue''s when the booking was made (6 for bookings before P1a).';
comment on column public.venue_bookings.cancel_fee_cents is
  'P1a: kept per player in window 2, app_rules.cancel_fee_cents when the booking was made (100 before P1a).';
comment on column public.venue_bookings.no_credit_refunds is
  'P1a: the 7 December policy (no cancellation gives venue credit). False for bookings made before it.';

-- €0.50 kept per player (it replaces the €1).
alter table public.app_rules alter column cancel_fee_cents set default 50;
update public.app_rules set cancel_fee_cents = 50 where id;

-- The venue's choices and its default.
alter table public.app_rules
  add column refund_cutoff_choices integer[] not null default '{6,12,24}'
    check (cardinality(refund_cutoff_choices) between 1 and 10
           and 0 < all (refund_cutoff_choices) and 72 >= all (refund_cutoff_choices)),
  add column refund_cutoff_default_hours integer not null default 12;
alter table public.app_rules
  add constraint app_rules_refund_cutoff_default_is_a_choice
    check (refund_cutoff_default_hours = any (refund_cutoff_choices));

comment on column public.app_rules.refund_cutoff_hours is
  'P1a: the cutoff of bookings made before the venue cancellation policy, and of the timings that are not refunds '
  '(no-opponent choice and reminder, switching, the short-game notice). A booking''s refunds use its own cutoff.';

-- ---- Venues ------------------------------------------------------------------

alter table public.venues add column refund_cutoff_hours integer;
update public.venues set refund_cutoff_hours = (select r.refund_cutoff_default_hours from public.app_rules r where r.id);
alter table public.venues
  alter column refund_cutoff_hours set not null,
  add constraint venues_refund_cutoff_hours_check check (refund_cutoff_hours between 1 and 72);
comment on column public.venues.refund_cutoff_hours is
  'P1a: when refunds stop for bookings made from now on, hours before kickoff (one of app_rules.refund_cutoff_choices). '
  'Changed only through set_venue_refund_cutoff.';

-- A new venue starts on the default.
create or replace function public.venues_set_refund_cutoff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.refund_cutoff_hours is null then
    new.refund_cutoff_hours := (select r.refund_cutoff_default_hours from public.app_rules r where r.id);
  end if;
  return new;
end;
$$;

revoke all on function public.venues_set_refund_cutoff() from public, anon, authenticated;

create trigger venues_set_refund_cutoff
  before insert on public.venues
  for each row execute function public.venues_set_refund_cutoff();

-- ---- Bookings ----------------------------------------------------------------

-- Every booking made from now on takes the venue's cutoff, today's fee and
-- the new policy, whatever the insert sends (as venue_bookings_set_venue_fee
-- does for the venue's fee, 20261205085622_pay_f1_fees).
create or replace function public.venue_bookings_set_cancel_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.refund_cutoff_hours := coalesce(
    (select v.refund_cutoff_hours from public.venues v where v.id = new.venue_id),
    (select r.refund_cutoff_default_hours from public.app_rules r where r.id));
  new.cancel_fee_cents := (select r.cancel_fee_cents from public.app_rules r where r.id);
  new.no_credit_refunds := true;
  return new;
end;
$$;

revoke all on function public.venue_bookings_set_cancel_policy() from public, anon, authenticated;

create trigger venue_bookings_set_cancel_policy
  before insert on public.venue_bookings
  for each row execute function public.venue_bookings_set_cancel_policy();

-- The app can update a few bookings directly (a venue owner's own blocks),
-- never their cancellation policy. Security invoker on purpose: current_user
-- is the app's role only for a direct update, not inside our functions.
create or replace function public.venue_bookings_policy_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.refund_cutoff_hours is distinct from old.refund_cutoff_hours
          or new.cancel_fee_cents is distinct from old.cancel_fee_cents
          or new.no_credit_refunds is distinct from old.no_credit_refunds) then
    raise exception 'booking_policy_fixed';
  end if;
  return new;
end;
$$;

revoke all on function public.venue_bookings_policy_fixed() from public, anon;

create trigger venue_bookings_policy_fixed
  before update of refund_cutoff_hours, cancel_fee_cents, no_credit_refunds on public.venue_bookings
  for each row execute function public.venue_bookings_policy_fixed();

-- ---- Cancellation lines --------------------------------------------------------

alter table public.booking_cancellation_lines drop constraint booking_cancellation_lines_action_check;
alter table public.booking_cancellation_lines add constraint booking_cancellation_lines_action_check
  check (action in ('none', 'release', 'keep', 'keep_and_credit', 'refund_choice', 'keep_and_refund', 'refund'));

-- For keep_and_refund and refund, credit_cents is what goes back to the
-- credit that paid for the share (never new credit), refund_cents what goes
-- back to the card.
alter table public.booking_cancellation_lines
  add column cash_kept_cents integer not null default 0 check (cash_kept_cents >= 0);
alter table public.booking_cancellation_lines drop constraint booking_cancellation_lines_cash_check;
alter table public.booking_cancellation_lines add constraint booking_cancellation_lines_cash_check
  check (cash_back_cents + cash_credit_cents + cash_kept_cents <= cash_cents);

-- The fee kept from ticked cash is Futty's money the venue holds.
alter table public.venue_payables drop constraint venue_payables_reason_check;
alter table public.venue_payables add constraint venue_payables_reason_check
  check (reason in ('venue_cancelled_stripe_fee', 'venue_settled_debt_fee', 'venue_app_fee',
                    'credit_purchase_refunded', 'credit_purchase_stripe_fee', 'credit_dispute_lost', 'credit_dispute_fee',
                    'cancel_fee_from_cash'));

-- ---- Switch refunds ------------------------------------------------------------

-- 5 v 5 -> 6 v 6 on a booking under the new policy: what goes back to the
-- card (switch_credit_cents stays the difference owed, as for every booking;
-- switch_credit_back_cents what went back to the credit that paid).
alter table public.booking_payment_shares
  add column switch_refund_cents integer not null default 0 check (switch_refund_cents >= 0),
  add column switch_refunded_at timestamptz,
  add column switch_refund_id text;

create index booking_payment_shares_switch_refund_due_idx on public.booking_payment_shares (booking_id)
  where switch_refund_cents > 0 and switch_refunded_at is null;

-- ---- Cash to hand back -----------------------------------------------------------

create table public.venue_cash_hand_backs (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  share_id uuid not null references public.booking_payment_shares (id) on delete cascade,
  profile_id uuid not null,
  cancellation_line_id uuid references public.booking_cancellation_lines (id) on delete cascade,
  reason text not null check (reason in ('cancelled', 'format_switch')),
  amount_cents integer not null check (amount_cents > 0),
  created_at timestamptz not null default now(),
  handed_back_at timestamptz,
  handed_back_by uuid,
  unique (share_id, reason)
);

create index venue_cash_hand_backs_open_idx on public.venue_cash_hand_backs (venue_id) where handed_back_at is null;

alter table public.venue_cash_hand_backs enable row level security;

-- Staff read their venue's list through venue_cash_to_hand_back; nobody
-- writes it directly.
revoke all on public.venue_cash_hand_backs from public, anon, authenticated;
grant select, insert, update, delete on public.venue_cash_hand_backs to service_role;
