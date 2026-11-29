-- S10B: the tournament entry fee, collected in the app (docs/specs/13-payments-bookings.md,
-- "Tournament entry (S10B)"; decided by Panos 21, 27 and 28 November).
--
--   1. Tables: starters and subs, the waiting list, a tournament's
--      cancelled status, and tournament_entry_payments (one per player
--      paying; RLS: a player reads his own).
--   2. The money ledger: every row belongs to exactly one of a booking or a
--      tournament entry payment (money_ledger_owner_check). Entry rows are
--      captures and refunds only, with no venue part, so payout_rows (which
--      joins bookings) never sees them.
--   3. Paying: plan_tournament_entry and attach_tournament_entry_intent for
--      create-tournament-payment (its verified caller), then the webhook's
--      tournament_entry_paid / tournament_entry_failed. Stripe's fee stays
--      Stripe's; a full refund comes from Futty, which absorbs that fee.
--   4. Refunds: removing a paid player before the deadline, withdrawing a
--      team, the organiser cancelling, the deadline, and a payment that
--      lands late. run-payment-jobs sends them (tournament_entry_refunds_due,
--      then tournament_entry_refunded / tournament_entry_refund_failed).
--   5. The deadline (tournament_deadline_tick, run by run-payment-jobs).
--      Admin alerts: entry_refund_failing (a refund Stripe refused 3 times,
--      one open alert per payment) and entry_payment_orphan (a payment no
--      entry row owns: the webhook refunds it in full).
--   6. Re-created from their latest definitions (diffs in the PR):
--      tournament_set_squad, register_team_for_tournament,
--      set_tournament_squad, admin_set_squad (20261127130200: subs, the
--      waiting list, refunds); admin_update_tournament,
--      admin_open_registration, admin_set_fixture_time, admin_set_groups,
--      admin_draw_groups (20261127130200: the deadline and fee rules, spots
--      only); tournament_header_json, get_tournament (20261127130400: spots,
--      the waiting list, the squad's roles and payments, myEntry);
--      reconcile_money (20261116151505: tournament entries checked apart);
--      admin_get_tournament_squads (20261128200200: each member's role).

-- ---- 1. Tables ------------------------------------------------------------------------------

alter table public.tournaments drop constraint tournaments_status_check;
alter table public.tournaments add constraint tournaments_status_check
  check (status in ('coming_soon', 'registration', 'groups', 'knockout', 'finished', 'cancelled'));
alter table public.tournaments add column deadline_done_at timestamptz;
comment on column public.tournaments.deadline_done_at is
  'S10B: when the deadline job handled this tournament (dropped unpaid subs, released teams, the waiting list).';
comment on table public.tournaments is
  'S10A: tournaments run by admins (match-record.md decision 1o). S10B: the entry fee is collected in the app (spec 13 "Tournament entry").';

-- A team holds a spot, or waits in registration order (registered_at).
alter table public.tournament_teams add column place text not null default 'spot'
  constraint tournament_teams_place_check check (place in ('spot', 'waiting'));
alter table public.tournament_teams add column confirmed_at timestamptz;

-- Starters and subs, marked by the captain (Panos, 28 November). covered: an
-- admin's replacement after the deadline, playing on the paid spot of the
-- player he replaced.
alter table public.tournament_squads add column role text not null default 'starter'
  constraint tournament_squads_role_check check (role in ('starter', 'sub'));
alter table public.tournament_squads add column covered boolean not null default false;

-- Squads from before S10B: the members after the format's starters (in the
-- order they were added) are subs.
update public.tournament_squads s set role = 'sub'
from (
  select s2.tournament_id, s2.profile_id,
         row_number() over (partition by s2.tournament_id, s2.team_id order by s2.added_at, s2.profile_id) as n,
         public.tournament_starters(t.format) as starters
  from public.tournament_squads s2 join public.tournaments t on t.id = s2.tournament_id
) x
where s.tournament_id = x.tournament_id and s.profile_id = x.profile_id and x.n > x.starters;

create table public.tournament_entry_payments (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete restrict,
  -- The team he paid with; kept when the team is released or withdrawn.
  team_id uuid not null,
  profile_id uuid references public.profiles (id) on delete set null,
  amount_cents integer not null constraint tournament_entry_payments_amount_check check (amount_cents > 0),
  status text not null default 'pending' constraint tournament_entry_payments_status_check
    check (status in ('pending', 'paid', 'failed', 'refund_due', 'refunded')),
  refund_reason text constraint tournament_entry_payments_reason_check
    check (refund_reason in ('removed', 'withdrawn', 'released', 'no_spot', 'cancelled', 'late')),
  stripe_intent_id text unique,
  stripe_refund_id text unique,
  refund_attempts integer not null default 0,
  refund_error text,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  refund_due_at timestamptz,
  refunded_at timestamptz,
  constraint tournament_entry_payments_refund_check
    check ((status in ('refund_due', 'refunded')) = (refund_reason is not null))
);

-- One payment going through or made per player per tournament.
create unique index tournament_entry_payments_one_idx on public.tournament_entry_payments (tournament_id, profile_id)
  where status in ('pending', 'paid');
create index tournament_entry_payments_team_idx on public.tournament_entry_payments (tournament_id, team_id);
create index tournament_entry_payments_due_idx on public.tournament_entry_payments (status) where status = 'refund_due';

alter table public.tournament_entry_payments enable row level security;
revoke all on public.tournament_entry_payments from public, anon, authenticated;
grant select on public.tournament_entry_payments to authenticated;
grant select, insert, update on public.tournament_entry_payments to service_role;
create policy "A player reads his own entry payments" on public.tournament_entry_payments
  for select to authenticated using (profile_id = auth.uid());

comment on table public.tournament_entry_payments is
  'S10B: each squad member''s tournament entry fee, charged at once to Futty (spec 13 "Tournament entry"). Written by security definer functions only.';

insert into public.notification_types (type, always_sent) values
  ('tournament_deadline_moved', true),
  ('tournament_sub_dropped', true),
  ('tournament_team_released', true),
  ('tournament_moved_up', true),
  ('tournament_entry_refunded', true),
  ('tournament_cancelled', true)
on conflict (type) do nothing;

-- ---- 2. The money ledger ---------------------------------------------------------------------

alter table public.money_ledger alter column booking_id drop not null;
alter table public.money_ledger add column tournament_payment_id uuid
  references public.tournament_entry_payments (id) on delete restrict;
-- Exactly one owner: a booking or a tournament entry payment (Panos, 28 November).
alter table public.money_ledger add constraint money_ledger_owner_check
  check ((booking_id is null) <> (tournament_payment_id is null));
-- An entry's rows: its capture and its refund, all Futty's, nothing for a venue.
alter table public.money_ledger add constraint money_ledger_tournament_check
  check (tournament_payment_id is null
         or (kind in ('capture', 'refund') and venue_cents = 0 and credit_cents = 0
             and reason in ('tournament_entry', 'tournament_entry_refund')));
create index money_ledger_tournament_payment_idx on public.money_ledger (tournament_payment_id)
  where tournament_payment_id is not null;

-- One entry payment's books: Futty + Stripe + refunds = taken, with no
-- venue part. Futty's part ends at minus Stripe's fee after a full refund.
create function public.tournament_entry_balance(p_payment_id uuid)
returns table (taken_cents integer, refunded_cents integer, venue_cents integer, futty_cents integer,
               stripe_fee_cents integer, balanced boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.taken, t.refunded, t.venue, t.futty, t.stripe,
         t.venue = 0 and t.venue + t.futty + t.stripe + t.refunded = t.taken
  from (
    select coalesce(sum(l.amount_cents) filter (where l.kind = 'capture'), 0)::integer as taken,
           coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0)::integer as refunded,
           coalesce(sum(l.venue_cents), 0)::integer as venue,
           coalesce(sum(l.futty_cents), 0)::integer as futty,
           coalesce(sum(l.stripe_fee_cents), 0)::integer as stripe
    from public.money_ledger l
    where l.tournament_payment_id = p_payment_id
  ) t;
$$;

-- ---- Admin alerts ----------------------------------------------------------------------------

-- entry_refund_failing: an entry's refund Stripe has refused 3 times (one
-- open alert per payment). entry_payment_orphan: a tournament entry payment
-- that succeeded with no entry row to own it; the webhook refunds it in
-- full (it can't go in the ledger: every ledger row has an owner).
alter table public.admin_alerts add column tournament_payment_id uuid
  references public.tournament_entry_payments (id) on delete set null;
alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check
  check (kind in ('capture_failing', 'cancellation_failing', 'hold_cancelled', 'collection_failing', 'match_sync_failed',
                  'payout_failing', 'payout_reversed', 'payout_missing', 'books_unbalanced', 'connect_deauthorized',
                  'minor_report', 'entry_refund_failing', 'entry_payment_orphan'));
create unique index admin_alerts_one_open_entry_idx on public.admin_alerts (kind, tournament_payment_id)
  where resolved_at is null and tournament_payment_id is not null;
create unique index admin_alerts_one_open_orphan_idx on public.admin_alerts ((details ->> 'intent_id'))
  where resolved_at is null and kind = 'entry_payment_orphan';

-- ---- Helpers ------------------------------------------------------------------------------

-- Has the deadline passed (or been handled)? A tournament without one never has.
create function public.tournament_deadline_passed(p public.tournaments)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p.deadline_done_at is not null
      or (p.registration_deadline is not null and now() >= p.registration_deadline);
$$;

-- The tournament's first match: the start of its first day (Cyprus), or its
-- earliest kick-off, whichever comes first; null when neither is known.
create function public.tournament_first_match_at(p public.tournaments)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select least(
    case when p.start_date is not null then (p.start_date::timestamp at time zone 'Asia/Nicosia') end,
    (select min(f.kickoff_at) from public.tournament_fixtures f where f.tournament_id = p.id));
$$;

-- The deadline can be: in the future and before the first match.
create function public.tournament_check_deadline(p public.tournaments)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p.registration_deadline is null then
    if p.entry_fee_cents > 0 then
      raise exception 'deadline_required';
    end if;
    return;
  end if;
  if p.registration_deadline <= now() then
    raise exception 'deadline_past';
  end if;
  if p.registration_deadline >= public.tournament_first_match_at(p) then
    raise exception 'deadline_after_start';
  end if;
end;
$$;

-- Tells p_profiles (one notification each).
create function public.tournament_notify(p_profiles uuid[], p_type text, p_title text, p_body text, p_data jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (profile_id, type, title, body, data)
  select distinct x, p_type, p_title, p_body, p_data from unnest(p_profiles) x where x is not null;
$$;

-- A team's squad in a tournament.
create function public.tournament_squad_ids(p_tournament_id uuid, p_team_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(s.profile_id), '{}') from public.tournament_squads s
  where s.tournament_id = p_tournament_id and s.team_id = p_team_id;
$$;

-- Have all p_team_id's starters paid?
create function public.tournament_starters_paid(p_tournament_id uuid, p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.tournament_squads s
    where s.tournament_id = p_tournament_id and s.team_id = p_team_id and s.role = 'starter' and not s.covered
      and not exists (select 1 from public.tournament_entry_payments p
                      where p.tournament_id = s.tournament_id and p.profile_id = s.profile_id and p.status = 'paid'));
$$;

-- Marks every paid entry of p_profiles (or of the whole team, when null)
-- for a full refund.
create function public.tournament_refund_paid(p_tournament_id uuid, p_team_id uuid, p_profiles uuid[], p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.tournament_entry_payments p
  set status = 'refund_due', refund_reason = p_reason, refund_due_at = now()
  where p.tournament_id = p_tournament_id and p.status = 'paid'
    and (p_team_id is null or p.team_id = p_team_id)
    and (p_profiles is null or p.profile_id = any (p_profiles));
  get diagnostics n = row_count;
  return n;
end;
$$;

-- The first waiting team (registration order) takes a free spot, and is told.
create function public.tournament_move_up(p_tournament_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_team uuid;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
     >= v_tournament.max_teams then
    return null;
  end if;
  select tt.team_id into v_team from public.tournament_teams tt
  where tt.tournament_id = p_tournament_id and tt.place = 'waiting'
  order by tt.registered_at, tt.team_id limit 1;
  if v_team is null then
    return null;
  end if;
  update public.tournament_teams set place = 'spot' where tournament_id = p_tournament_id and team_id = v_team;
  perform public.tournament_notify(public.tournament_squad_ids(p_tournament_id, v_team), 'tournament_moved_up',
    'You''re in', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id, 'teamId', v_team));
  return v_team;
end;
$$;

-- ---- 5 (squads). Re-created: tournament_set_squad --------------------------------------------

-- Change: starters and subs (p_subs; null = the members after the format's
-- starters, in the order given); a paid player the captain removes before
-- the deadline is refunded in full; after the deadline (an admin's change)
-- nobody is refunded and the replacement plays on the paid spot (covered).
drop function public.tournament_set_squad(uuid, uuid, uuid[], uuid, boolean);
create function public.tournament_set_squad(p_tournament_id uuid, p_team_id uuid, p_squad uuid[], p_subs uuid[],
                                            p_by uuid, p_by_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_squad uuid[];
  v_subs uuid[];
  v_min integer;
  v_after boolean;
  v_removed uuid[];
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  v_squad := array(select x from (select distinct on (x) x, n from unnest(coalesce(p_squad, '{}')) with ordinality u(x, n)
                                  where x is not null order by x, n) d order by n);
  v_min := public.tournament_starters(v_tournament.format);
  if cardinality(v_squad) < v_min or cardinality(v_squad) > v_min + v_tournament.squad_subs then
    raise exception 'squad_size';
  end if;
  if exists (select 1 from unnest(v_squad) x
             where not exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.profile_id = x)) then
    raise exception 'not_team_member';
  end if;
  if exists (select 1 from public.tournament_squads s
             where s.tournament_id = p_tournament_id and s.team_id <> p_team_id and s.profile_id = any (v_squad)) then
    raise exception 'player_in_other_squad';
  end if;
  if p_subs is null then
    v_subs := v_squad[v_min + 1:];
  else
    v_subs := array(select distinct x from unnest(p_subs) x where x is not null);
    if exists (select 1 from unnest(v_subs) x where not (x = any (v_squad))) then
      raise exception 'sub_not_in_squad';
    end if;
  end if;
  if cardinality(v_squad) - coalesce(cardinality(v_subs), 0) <> v_min then
    raise exception 'starters_count';
  end if;
  v_after := public.tournament_deadline_passed(v_tournament);

  with gone as (
    delete from public.tournament_squads s
    where s.tournament_id = p_tournament_id and s.team_id = p_team_id and not (s.profile_id = any (v_squad))
    returning s.profile_id
  ),
  logged as (
    insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
    select p_tournament_id, p_team_id, g.profile_id, 'removed', p_by, p_by_admin from gone g
    returning profile_id
  )
  select coalesce(array_agg(profile_id), '{}') into v_removed from logged;

  -- Before the deadline a removed player who paid gets it all back.
  if not v_after and cardinality(v_removed) > 0 then
    perform public.tournament_refund_paid(p_tournament_id, p_team_id, v_removed, 'removed');
  end if;

  with added as (
    insert into public.tournament_squads (tournament_id, team_id, profile_id, covered)
    select p_tournament_id, p_team_id, x, v_after from unnest(v_squad) x
    on conflict (tournament_id, profile_id) do nothing
    returning profile_id
  )
  insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
  select p_tournament_id, p_team_id, a.profile_id, 'added', p_by, p_by_admin from added a;

  update public.tournament_squads s
  set role = case when s.profile_id = any (coalesce(v_subs, '{}')) then 'sub' else 'starter' end
  where s.tournament_id = p_tournament_id and s.team_id = p_team_id;
end;
$$;

-- ---- Re-created: register_team_for_tournament ------------------------------------------------

-- Change: with the subs; a team beyond the maximum waits (registration
-- order) instead of tournament_full; a withdrawn team can register again,
-- at the back of the list.
drop function public.register_team_for_tournament(uuid, uuid, text, uuid[]);
create function public.register_team_for_tournament(p_tournament_id uuid, p_team_id uuid, p_kit_colour text,
                                                    p_squad uuid[], p_subs uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.tournament_require_captain(p_team_id);
  v_tournament public.tournaments;
  v_place text;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'registration_closed';
  end if;
  if public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  if exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id) then
    raise exception 'already_registered';
  end if;
  if p_kit_colour is null
     or p_kit_colour not in ('kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack', 'kitWhite') then
    raise exception 'invalid_kit_colour';
  end if;
  v_place := case
    when (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
         >= v_tournament.max_teams then 'waiting'
    else 'spot' end;
  -- The clock, not the transaction's start: the waiting list's order.
  insert into public.tournament_teams (tournament_id, team_id, kit_colour, registered_by, place, registered_at)
  values (p_tournament_id, p_team_id, p_kit_colour, v_uid, v_place, clock_timestamp());
  perform public.tournament_set_squad(p_tournament_id, p_team_id, p_squad, p_subs, v_uid, false);
end;
$$;

-- ---- Re-created: set_tournament_squad --------------------------------------------------------

-- Change: with the subs.
drop function public.set_tournament_squad(uuid, uuid, uuid[]);
create function public.set_tournament_squad(p_tournament_id uuid, p_team_id uuid, p_squad uuid[],
                                            p_subs uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.tournament_require_captain(p_team_id);
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if not exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id) then
    raise exception 'not_registered';
  end if;
  if v_tournament.status <> 'registration' or public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  perform public.tournament_set_squad(p_tournament_id, p_team_id, p_squad, p_subs, v_uid, false);
end;
$$;

-- ---- Re-created: admin_set_squad -------------------------------------------------------------

-- Change: with the subs; not on a cancelled tournament either.
drop function public.admin_set_squad(uuid, uuid, uuid[]);
create function public.admin_set_squad(p_tournament_id uuid, p_team_id uuid, p_squad uuid[],
                                       p_subs uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_status text;
begin
  select status into v_status from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_status in ('finished', 'cancelled') then
    raise exception 'invalid_status';
  end if;
  if not exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id) then
    raise exception 'not_registered';
  end if;
  perform public.tournament_set_squad(p_tournament_id, p_team_id, p_squad, p_subs, v_admin, true);
end;
$$;

-- ---- Withdrawing a team ----------------------------------------------------------------------

-- The captain withdraws his team until the deadline: every paid player is
-- refunded in full and the first waiting team moves up.
create function public.withdraw_tournament_team(p_tournament_id uuid, p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.tournament_require_captain(p_team_id);
  v_tournament public.tournaments;
  v_place text;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  select place into v_place from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id;
  if v_place is null then
    raise exception 'not_registered';
  end if;
  if v_tournament.status <> 'registration' or public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  perform public.tournament_refund_paid(p_tournament_id, p_team_id, null, 'withdrawn');
  insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
  select p_tournament_id, p_team_id, s.profile_id, 'removed', v_uid, false
  from public.tournament_squads s where s.tournament_id = p_tournament_id and s.team_id = p_team_id;
  delete from public.tournament_teams where tournament_id = p_tournament_id and team_id = p_team_id;
  if v_place = 'spot' then
    perform public.tournament_move_up(p_tournament_id);
  end if;
end;
$$;

-- ---- Cancelling a tournament -------------------------------------------------------------------

-- The organiser cancels it, from any status before finished: its matches are
-- void, every paid player is refunded in full, everyone in a squad is told.
create function public.admin_cancel_tournament(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status in ('finished', 'cancelled') then
    raise exception 'invalid_status';
  end if;
  update public.tournaments set status = 'cancelled', updated_at = now() where id = p_tournament_id;
  update public.matches m set status = 'void'
  from public.tournament_fixtures f
  where f.tournament_id = p_tournament_id and m.tournament_fixture_id = f.id
    and m.status in ('scheduled', 'played', 'disputed', 'no_result');
  perform public.tournament_refund_paid(p_tournament_id, null, null, 'cancelled');
  perform public.tournament_notify(
    array(select s.profile_id from public.tournament_squads s where s.tournament_id = p_tournament_id),
    'tournament_cancelled', 'Tournament cancelled', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id));
end;
$$;

-- ---- 3. Paying --------------------------------------------------------------------------------

-- create-tournament-payment, for its verified caller: what he pays (the
-- tournament's fee, read here) and the payment row it's keyed by. A payment
-- already started is reused.
create function public.plan_tournament_entry(p_tournament_id uuid, p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_team uuid;
  v_payment public.tournament_entry_payments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'registration' or public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  if v_tournament.entry_fee_cents = 0 then
    raise exception 'no_fee';
  end if;
  select s.team_id into v_team from public.tournament_squads s
  where s.tournament_id = p_tournament_id and s.profile_id = p_profile_id;
  if v_team is null then
    raise exception 'not_in_squad';
  end if;
  if exists (select 1 from public.tournament_entry_payments p
             where p.tournament_id = p_tournament_id and p.profile_id = p_profile_id and p.status = 'paid') then
    raise exception 'already_paid';
  end if;
  if public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;

  select * into v_payment from public.tournament_entry_payments p
  where p.tournament_id = p_tournament_id and p.profile_id = p_profile_id and p.status = 'pending'
  for update;
  if not found then
    insert into public.tournament_entry_payments (tournament_id, team_id, profile_id, amount_cents)
    values (p_tournament_id, v_team, p_profile_id, v_tournament.entry_fee_cents)
    returning * into v_payment;
  end if;
  return jsonb_build_object(
    'payment_id', v_payment.id,
    'tournament_id', p_tournament_id,
    'amount_cents', v_payment.amount_cents,
    'stripe_payment_intent_id', v_payment.stripe_intent_id,
    'stripe_customer_id', (select pr.stripe_customer_id from public.profiles pr where pr.id = p_profile_id));
end;
$$;

-- The Stripe payment create-tournament-payment made for the row; refused
-- once the deadline has passed (the function then cancels the intent).
create function public.attach_tournament_entry_intent(p_payment_id uuid, p_profile_id uuid, p_intent_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.tournament_entry_payments;
  v_tournament public.tournaments;
begin
  select * into v_payment from public.tournament_entry_payments where id = p_payment_id for update;
  if not found or v_payment.profile_id is distinct from p_profile_id then
    raise exception 'payment_not_found';
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'already_paid';
  end if;
  select * into v_tournament from public.tournaments where id = v_payment.tournament_id;
  if v_tournament.status <> 'registration' or public.tournament_deadline_passed(v_tournament) then
    raise exception 'deadline_passed';
  end if;
  update public.tournament_entry_payments set stripe_intent_id = p_intent_id where id = p_payment_id;
end;
$$;

-- The webhook: the payment went through. Recorded once (Futty's part is the
-- amount less Stripe's fee); if the player's place went meanwhile (his team
-- released or withdrawn, he was removed or dropped, the tournament
-- cancelled), it is refunded in full ('late').
-- The row is found by its intent, or by p_payment_id (the intent's
-- metadata.payment_id) when the intent was never attached to it. With no
-- row at all: 'orphan', and an entry_payment_orphan alert (one per intent);
-- the webhook then refunds the intent in full.
create function public.tournament_entry_paid(p_intent_id text, p_amount_cents integer, p_stripe_fee_cents integer,
                                             p_payment_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.tournament_entry_payments;
  v_tournament public.tournaments;
  v_in_squad boolean;
begin
  select * into v_payment from public.tournament_entry_payments where stripe_intent_id = p_intent_id for update;
  if not found and p_payment_id is not null then
    select * into v_payment from public.tournament_entry_payments
    where id = p_payment_id and stripe_intent_id is null
    for update;
    if found then
      update public.tournament_entry_payments set stripe_intent_id = p_intent_id where id = v_payment.id;
      v_payment.stripe_intent_id := p_intent_id;
    end if;
  end if;
  if v_payment.id is null then
    insert into public.admin_alerts (kind, details)
    values ('entry_payment_orphan', jsonb_build_object('intent_id', p_intent_id, 'payment_id', p_payment_id,
                                                       'amount_cents', p_amount_cents))
    on conflict ((details ->> 'intent_id')) where resolved_at is null and kind = 'entry_payment_orphan' do nothing;
    return jsonb_build_object('result', 'orphan');
  end if;
  if v_payment.status not in ('pending', 'failed') then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_stripe_fee_cents is null or p_stripe_fee_cents < 0
     or p_stripe_fee_cents > p_amount_cents then
    raise exception 'invalid_split';
  end if;
  insert into public.money_ledger (tournament_payment_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_payment.id, 'capture', p_amount_cents, p_intent_id, p_intent_id,
          0, p_amount_cents - p_stripe_fee_cents, p_stripe_fee_cents, 'tournament_entry')
  on conflict (kind, stripe_id) do nothing;
  update public.tournament_entry_payments
  set status = 'paid', amount_cents = p_amount_cents, paid_at = now()
  where id = v_payment.id;

  select * into v_tournament from public.tournaments where id = v_payment.tournament_id;
  v_in_squad := exists (select 1 from public.tournament_squads s
                        where s.tournament_id = v_payment.tournament_id and s.profile_id = v_payment.profile_id);
  if v_tournament.status = 'cancelled' then
    perform public.tournament_refund_paid(v_payment.tournament_id, null, array[v_payment.profile_id], 'cancelled');
    return jsonb_build_object('result', 'refund', 'reason', 'cancelled');
  end if;
  if not v_in_squad then
    perform public.tournament_refund_paid(v_payment.tournament_id, null, array[v_payment.profile_id], 'late');
    return jsonb_build_object('result', 'refund', 'reason', 'late');
  end if;
  return jsonb_build_object('result', 'paid');
end;
$$;

-- The webhook: the payment was cancelled; nothing moved, he can pay again.
create function public.tournament_entry_failed(p_intent_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.tournament_entry_payments set status = 'failed'
  where stripe_intent_id = p_intent_id and status = 'pending';
$$;

-- ---- 4. Refunds (run-payment-jobs) ----------------------------------------------------------

create function public.tournament_entry_refunds_due()
returns table (payment_id uuid, stripe_intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.stripe_intent_id, p.amount_cents from public.tournament_entry_payments p
  where p.status = 'refund_due' and p.stripe_intent_id is not null
  order by p.refund_due_at, p.id;
$$;

-- The refund went through: the whole amount back, all from Futty (it
-- absorbs Stripe's fee); the player is told. Safe to call twice.
create function public.tournament_entry_refunded(p_payment_id uuid, p_refund_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.tournament_entry_payments;
  v_name text;
begin
  select * into v_payment from public.tournament_entry_payments where id = p_payment_id for update;
  if not found or v_payment.status <> 'refund_due' then
    return false;
  end if;
  insert into public.money_ledger (tournament_payment_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_payment.id, 'refund', v_payment.amount_cents, v_payment.stripe_intent_id, p_refund_id,
          0, -v_payment.amount_cents, 0, 'tournament_entry_refund')
  on conflict (kind, stripe_id) do nothing;
  update public.tournament_entry_payments
  set status = 'refunded', stripe_refund_id = p_refund_id, refunded_at = now(), refund_error = null
  where id = p_payment_id;
  select name into v_name from public.tournaments where id = v_payment.tournament_id;
  perform public.tournament_notify(array[v_payment.profile_id], 'tournament_entry_refunded', 'Entry fee refunded', v_name,
    jsonb_build_object('tournamentId', v_payment.tournament_id, 'amountCents', v_payment.amount_cents));
  return true;
end;
$$;

-- Stripe refused the refund: tried again next run. On the third refusal an
-- admin is alerted (entry_refund_failing, one open alert per payment).
create function public.tournament_entry_refund_failed(p_payment_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts integer;
begin
  update public.tournament_entry_payments
  set refund_attempts = refund_attempts + 1, refund_error = left(p_error, 500)
  where id = p_payment_id and status = 'refund_due'
  returning refund_attempts into v_attempts;
  if v_attempts >= 3 then
    insert into public.admin_alerts (kind, tournament_payment_id, details)
    values ('entry_refund_failing', p_payment_id, jsonb_build_object('attempts', v_attempts, 'error', left(p_error, 500)))
    on conflict (kind, tournament_payment_id) where resolved_at is null and tournament_payment_id is not null do nothing;
  end if;
end;
$$;

-- The webhook refunded an orphan payment: its refund goes on the alert.
create function public.tournament_entry_orphan_refunded(p_intent_id text, p_refund_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.admin_alerts
  set details = details || jsonb_build_object('refund_id', p_refund_id)
  where kind = 'entry_payment_orphan' and resolved_at is null and details ->> 'intent_id' = p_intent_id;
$$;

-- ---- 5. The deadline (run-payment-jobs) ------------------------------------------------------

-- Every tournament whose deadline has passed and isn't handled yet:
--   a spot team whose starters all paid is confirmed, its unpaid subs dropped and told;
--   a spot team whose starters haven't all paid is released and its paid players refunded;
--   released spots go, in registration order, to waiting teams whose starters
--   all paid; every other waiting team is refunded and told.
-- A free tournament confirms every team with a spot.
create function public.tournament_deadline_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_team record;
  v_free integer;
  v_unpaid uuid[];
  v_count integer := 0;
  v_dropped integer := 0;
  v_released integer := 0;
  v_moved integer := 0;
  v_paid boolean;
begin
  for v_t in
    select * from public.tournaments t
    where t.status = 'registration' and t.deadline_done_at is null
      and t.registration_deadline is not null and t.registration_deadline <= now()
    for update skip locked
  loop
    v_count := v_count + 1;

    for v_team in
      select tt.team_id, tt.place from public.tournament_teams tt
      where tt.tournament_id = v_t.id
      order by (tt.place = 'waiting'), tt.registered_at, tt.team_id
    loop
      v_paid := v_t.entry_fee_cents = 0 or public.tournament_starters_paid(v_t.id, v_team.team_id);
      v_free := v_t.max_teams - (select count(*) from public.tournament_teams tt
                                 where tt.tournament_id = v_t.id and tt.place = 'spot');
      if v_paid and (v_team.place = 'spot' or v_free > 0) then
        -- Confirmed; its unpaid subs dropped and told.
        if v_t.entry_fee_cents > 0 then
          select coalesce(array_agg(s.profile_id), '{}') into v_unpaid from public.tournament_squads s
          where s.tournament_id = v_t.id and s.team_id = v_team.team_id and s.role = 'sub' and not s.covered
            and not exists (select 1 from public.tournament_entry_payments p
                            where p.tournament_id = v_t.id and p.profile_id = s.profile_id and p.status = 'paid');
          if cardinality(v_unpaid) > 0 then
            delete from public.tournament_squads s
            where s.tournament_id = v_t.id and s.profile_id = any (v_unpaid);
            insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
            select v_t.id, v_team.team_id, x, 'removed', null, false from unnest(v_unpaid) x;
            perform public.tournament_notify(v_unpaid, 'tournament_sub_dropped', 'Dropped from the squad', v_t.name,
              jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id));
            v_dropped := v_dropped + cardinality(v_unpaid);
          end if;
        end if;
        update public.tournament_teams set place = 'spot', confirmed_at = now()
        where tournament_id = v_t.id and team_id = v_team.team_id;
        if v_team.place = 'waiting' then
          perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_moved_up',
            'You''re in', v_t.name, jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id));
          v_moved := v_moved + 1;
        end if;
      else
        -- Released (starters unpaid), or waiting with no spot left: everyone who paid gets it all back.
        perform public.tournament_refund_paid(v_t.id, v_team.team_id, null, case when v_paid then 'no_spot' else 'released' end);
        perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_team_released',
          'Not in the tournament', v_t.name,
          jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id,
                             'reason', case when v_paid then 'no_spot' else 'not_paid' end));
        insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
        select v_t.id, v_team.team_id, s.profile_id, 'removed', null, false
        from public.tournament_squads s where s.tournament_id = v_t.id and s.team_id = v_team.team_id;
        delete from public.tournament_teams where tournament_id = v_t.id and team_id = v_team.team_id;
        v_released := v_released + 1;
      end if;
    end loop;

    update public.tournaments set deadline_done_at = now(), updated_at = now() where id = v_t.id;
  end loop;
  return jsonb_build_object('tournaments', v_count, 'dropped', v_dropped, 'released', v_released, 'moved_up', v_moved);
end;
$$;

-- ---- Re-created: admin_get_tournament_squads -------------------------------------------------

-- Change (20261128200200): each squad member carries his role ('starter' or
-- 'sub'), so the admin's squad sheet shows and sets them (admin_set_squad's
-- p_subs).
create or replace function public.admin_get_tournament_squads(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v public.tournaments;
begin
  select * into v from public.tournaments where id = p_tournament_id;
  if not found then
    raise exception 'tournament_not_found';
  end if;

  return jsonb_build_object(
    'squadMin', public.tournament_starters(v.format),
    'squadMax', public.tournament_starters(v.format) + v.squad_subs,
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'teamId', tt.team_id,
               'teamName', t.name,
               'kitColour', tt.kit_colour,
               'squad', coalesce((
                 select jsonb_agg(public.competition_player_json(s.profile_id) || jsonb_build_object('role', s.role)
                                 order by s.added_at, s.profile_id)
                 from public.tournament_squads s
                 where s.tournament_id = v.id and s.team_id = tt.team_id), '[]'::jsonb),
               'candidates', coalesce((
                 select jsonb_agg(c.player order by c.player ->> 'name', c.profile_id)
                 from (select distinct tm.profile_id, public.competition_player_json(tm.profile_id) as player
                       from public.team_members tm
                       where tm.team_id = tt.team_id
                         and tm.profile_id is not null
                         and not exists (select 1 from public.tournament_squads s
                                         where s.tournament_id = v.id and s.profile_id = tm.profile_id)) c
                 where c.player is not null), '[]'::jsonb),
               'changes', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'player', public.competition_player_json(l.profile_id),
                          'change', l.change,
                          'byAdmin', l.by_admin,
                          'changedBy', case when l.changed_by is not null then public.competition_player_json(l.changed_by) end,
                          'changedAt', l.changed_at)
                        order by l.changed_at desc, l.id desc)
                 from (select * from public.tournament_squad_changes c
                       where c.tournament_id = v.id and c.team_id = tt.team_id
                       order by c.changed_at desc, c.id desc
                       limit 20) l), '[]'::jsonb))
             order by tt.group_letter nulls last, tt.group_pos, t.name, tt.team_id)
      from public.tournament_teams tt join public.teams t on t.id = tt.team_id
      where tt.tournament_id = v.id), '[]'::jsonb));
end;
$$;

-- ---- 6. Re-created admin functions ---------------------------------------------------------

-- Change (admin_update_tournament): while sign-up is open the fee is fixed
-- (fee_fixed) and the deadline moves later only (deadline_earlier), to a
-- time still in the future and before the first match; every registered
-- and waiting team is told the new deadline. Not once the deadline has
-- been handled.
create or replace function public.admin_update_tournament(p_tournament_id uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_old public.tournaments;
  r public.tournaments;
begin
  select * into v_old from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  r := public.tournament_merge(v_old, p);
  if (r.format <> v_old.format or r.squad_subs <> v_old.squad_subs)
     and exists (select 1 from public.tournament_teams where tournament_id = p_tournament_id) then
    raise exception 'format_locked';
  end if;
  if v_old.status <> 'coming_soon' and r.entry_fee_cents <> v_old.entry_fee_cents then
    raise exception 'fee_fixed';
  end if;
  if v_old.status = 'registration'
     and (r.registration_deadline is distinct from v_old.registration_deadline
          or r.start_date is distinct from v_old.start_date) then
    if v_old.deadline_done_at is not null then
      raise exception 'deadline_passed';
    end if;
    if v_old.registration_deadline is not null
       and (r.registration_deadline is null or r.registration_deadline < v_old.registration_deadline) then
      raise exception 'deadline_earlier';
    end if;
    perform public.tournament_check_deadline(r);
  end if;
  update public.tournaments
  set name = r.name, venue_id = r.venue_id, area = r.area, country = r.country, format = r.format,
      start_date = r.start_date, end_date = r.end_date, registration_deadline = r.registration_deadline,
      squad_subs = r.squad_subs, entry_fee_cents = r.entry_fee_cents, match_minutes = r.match_minutes,
      updated_at = now()
  where id = p_tournament_id;
  if v_old.status = 'registration' and r.registration_deadline is distinct from v_old.registration_deadline then
    perform public.tournament_notify(
      array(select s.profile_id from public.tournament_squads s where s.tournament_id = p_tournament_id),
      'tournament_deadline_moved', 'New deadline', r.name,
      jsonb_build_object('tournamentId', p_tournament_id, 'deadline', r.registration_deadline));
  end if;
end;
$$;

-- Change (admin_open_registration): a fee needs a deadline, in the future
-- and before the first match.
create or replace function public.admin_open_registration(p_tournament_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_tournament public.tournaments;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'coming_soon' then
    raise exception 'invalid_status';
  end if;
  perform public.tournament_check_deadline(v_tournament);
  update public.tournaments set status = 'registration', updated_at = now() where id = p_tournament_id;
end;
$$;

-- Change (admin_set_fixture_time): no kick-off on or before the deadline.
create or replace function public.admin_set_fixture_time(p_fixture_id uuid, p_kickoff_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_fixture public.tournament_fixtures;
  v_deadline timestamptz;
begin
  select * into v_fixture from public.tournament_fixtures where id = p_fixture_id for update;
  if not found then
    raise exception 'fixture_not_found';
  end if;
  if (select status from public.tournaments where id = v_fixture.tournament_id) not in ('groups', 'knockout') then
    raise exception 'invalid_status';
  end if;
  if v_fixture.status = 'completed' then
    raise exception 'fixture_completed';
  end if;
  if p_kickoff_at is null then
    raise exception 'invalid_kickoff';
  end if;
  select registration_deadline into v_deadline from public.tournaments where id = v_fixture.tournament_id;
  if v_deadline is not null and p_kickoff_at <= v_deadline then
    raise exception 'kickoff_before_deadline';
  end if;
  update public.tournament_fixtures set kickoff_at = p_kickoff_at, updated_at = now() where id = p_fixture_id;
  return (select id from public.matches where tournament_fixture_id = p_fixture_id);
end;
$$;

-- Change (admin_set_groups): only once the deadline has been handled (when
-- there is one); the 16 are the teams with a spot; waiting teams (a
-- tournament without a deadline, so free) are removed and told.
create or replace function public.admin_set_groups(p_tournament_id uuid, p_groups jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_tournament public.tournaments;
  v_letter text;
  v_ids uuid[];
  v_all uuid[] := '{}';
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v_tournament.status <> 'registration' then
    raise exception 'invalid_status';
  end if;
  if v_tournament.registration_deadline is not null and v_tournament.deadline_done_at is null then
    raise exception 'deadline_not_passed';
  end if;
  if (select count(*) from public.tournament_teams where tournament_id = p_tournament_id and place = 'spot')
     <> v_tournament.max_teams then
    raise exception 'teams_missing';
  end if;
  if p_groups is null or jsonb_typeof(p_groups) <> 'object'
     or (select array_agg(k order by k) from jsonb_object_keys(p_groups) k) is distinct from array['A', 'B', 'C', 'D'] then
    raise exception 'invalid_groups';
  end if;
  foreach v_letter in array array['A', 'B', 'C', 'D'] loop
    begin
      v_ids := array(select x::uuid from jsonb_array_elements_text(p_groups -> v_letter) x);
    exception when others then
      raise exception 'invalid_groups';
    end;
    if cardinality(v_ids) <> 4 then
      raise exception 'invalid_groups';
    end if;
    v_all := v_all || v_ids;
  end loop;
  if (select count(distinct x) from unnest(v_all) x) <> 16
     or exists (select 1 from unnest(v_all) x
                where not exists (select 1 from public.tournament_teams tt
                                  where tt.tournament_id = p_tournament_id and tt.team_id = x and tt.place = 'spot')) then
    raise exception 'invalid_groups';
  end if;

  perform public.tournament_notify(
    array(select s.profile_id from public.tournament_squads s join public.tournament_teams tt
            on tt.tournament_id = s.tournament_id and tt.team_id = s.team_id
          where s.tournament_id = p_tournament_id and tt.place = 'waiting'),
    'tournament_team_released', 'Not in the tournament', v_tournament.name,
    jsonb_build_object('tournamentId', p_tournament_id, 'reason', 'no_spot'));
  delete from public.tournament_teams where tournament_id = p_tournament_id and place = 'waiting';

  update public.tournament_teams tt
  set group_letter = g.letter, group_pos = g.pos
  from (
    select l.letter, x.team_id::uuid as team_id, x.pos::smallint as pos
    from unnest(array['A', 'B', 'C', 'D']) l(letter)
    cross join lateral jsonb_array_elements_text(p_groups -> l.letter) with ordinality x(team_id, pos)
  ) g
  where tt.tournament_id = p_tournament_id and tt.team_id = g.team_id;

  -- Each group: 1 v 2 and 3 v 4, 1 v 3 and 2 v 4, 1 v 4 and 2 v 3.
  insert into public.tournament_fixtures (tournament_id, stage, group_letter, slot, home_team_id, away_team_id)
  select p_tournament_id, 'group', l.letter, l.letter || '-' || p.n,
         (select tt.team_id from public.tournament_teams tt
          where tt.tournament_id = p_tournament_id and tt.group_letter = l.letter and tt.group_pos = p.home),
         (select tt.team_id from public.tournament_teams tt
          where tt.tournament_id = p_tournament_id and tt.group_letter = l.letter and tt.group_pos = p.away)
  from unnest(array['A', 'B', 'C', 'D']) l(letter)
  cross join (values (1, 1, 2), (2, 3, 4), (3, 1, 3), (4, 2, 4), (5, 1, 4), (6, 2, 3)) p(n, home, away);

  insert into public.tournament_fixtures (tournament_id, stage, slot)
  select p_tournament_id, b.stage, b.slot from public.tournament_bracket() b;

  update public.tournaments set status = 'groups', updated_at = now() where id = p_tournament_id;
  return p_groups;
end;
$$;

-- Change (admin_draw_groups): only the teams with a spot are drawn.
create or replace function public.admin_draw_groups(p_tournament_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := public.require_app_admin();
  v_teams uuid[];
begin
  select array_agg(tt.team_id order by random()) into v_teams
  from public.tournament_teams tt where tt.tournament_id = p_tournament_id and tt.place = 'spot';
  if not exists (select 1 from public.tournaments where id = p_tournament_id) then
    raise exception 'tournament_not_found';
  end if;
  if coalesce(cardinality(v_teams), 0) <> 16 then
    if (select status from public.tournaments where id = p_tournament_id) <> 'registration' then
      raise exception 'invalid_status';
    end if;
    raise exception 'teams_missing';
  end if;
  return public.admin_set_groups(p_tournament_id, jsonb_build_object(
    'A', to_jsonb(v_teams[1:4]), 'B', to_jsonb(v_teams[5:8]), 'C', to_jsonb(v_teams[9:12]), 'D', to_jsonb(v_teams[13:16])));
end;
$$;

-- ---- Re-created reads (20261127130400) -------------------------------------------------------

-- Change (tournament_header_json): teamsCount is the spots; waitingCount;
-- firstKickoffAt (the Events cards' time).
create or replace function public.tournament_header_json(p_tournament public.tournaments)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_tournament.id,
    'name', p_tournament.name,
    'area', p_tournament.area,
    'country', p_tournament.country,
    'format', p_tournament.format,
    'status', p_tournament.status,
    'comingSoon', p_tournament.status = 'coming_soon',
    'startDate', p_tournament.start_date,
    'endDate', p_tournament.end_date,
    'venueId', p_tournament.venue_id,
    'venueName', (select v.name from public.venues v where v.id = p_tournament.venue_id),
    'maxTeams', p_tournament.max_teams,
    'teamsCount', (select count(*) from public.tournament_teams tt
                   where tt.tournament_id = p_tournament.id and tt.place = 'spot'),
    'waitingCount', (select count(*) from public.tournament_teams tt
                     where tt.tournament_id = p_tournament.id and tt.place = 'waiting'),
    'entryFeeCents', p_tournament.entry_fee_cents,
    'firstKickoffAt', (select min(f.kickoff_at) from public.tournament_fixtures f where f.tournament_id = p_tournament.id),
    'championTeamId', p_tournament.champion_team_id);
$$;

-- Change (get_tournament): teams are those with a spot; my teams show their
-- place (and position while waiting), whether they're confirmed and can
-- withdraw, and each squad member's role and paid tick; myEntry says what
-- I pay (the server's amount), by when, and whether I can pay now.
create or replace function public.get_tournament(p_tournament_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.competition_require_player();
  v public.tournaments;
  v_stage text[];
  v_featured uuid;
  v_open boolean;
  v_my_team uuid;
  v_paid boolean;
begin
  select * into v from public.tournaments where id = p_tournament_id;
  if not found then
    raise exception 'tournament_not_found';
  end if;
  if v.status = 'coming_soon' then
    return public.tournament_header_json(v);
  end if;
  v_stage := case v.status when 'groups' then array['group'] else array['qf', 'sf', 'final'] end;
  v_open := v.status = 'registration' and not public.tournament_deadline_passed(v);

  -- Featured: the next fixture with both teams and a time; else the latest result.
  select f.id into v_featured from public.tournament_fixtures f
  where f.tournament_id = v.id and f.status = 'scheduled' and f.kickoff_at >= now()
    and f.home_team_id is not null and f.away_team_id is not null
  order by f.kickoff_at, f.slot limit 1;
  if v_featured is null then
    select f.id into v_featured from public.tournament_fixtures f
    where f.tournament_id = v.id and f.status = 'completed'
    order by f.completed_at desc, f.kickoff_at desc nulls last, f.slot limit 1;
  end if;

  select s.team_id into v_my_team from public.tournament_squads s where s.tournament_id = v.id and s.profile_id = v_me;
  v_paid := exists (select 1 from public.tournament_entry_payments p
                    where p.tournament_id = v.id and p.profile_id = v_me and p.status = 'paid')
            or exists (select 1 from public.tournament_squads s
                       where s.tournament_id = v.id and s.profile_id = v_me and s.covered);

  return public.tournament_header_json(v) || jsonb_build_object(
    'registrationDeadline', v.registration_deadline,
    'matchMinutes', v.match_minutes,
    'squadMin', public.tournament_starters(v.format),
    'squadMax', public.tournament_starters(v.format) + v.squad_subs,
    'progress', jsonb_build_object(
      'played', (select count(*) from public.tournament_fixtures f
                 where f.tournament_id = v.id and f.stage = any (v_stage) and f.status = 'completed'),
      'total', (select count(*) from public.tournament_fixtures f where f.tournament_id = v.id and f.stage = any (v_stage))),
    'featured', case when v_featured is not null then public.tournament_fixture_json(v_featured) end,
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object('teamId', tt.team_id, 'teamName', t.name, 'kitColour', tt.kit_colour,
                                          'group', tt.group_letter, 'groupPos', tt.group_pos)
                       order by tt.group_letter nulls last, tt.group_pos, t.name, tt.team_id)
      from public.tournament_teams tt join public.teams t on t.id = tt.team_id
      where tt.tournament_id = v.id and tt.place = 'spot'), '[]'::jsonb),
    'myTeams', coalesce((
      select jsonb_agg(jsonb_build_object(
               'teamId', tt.team_id, 'teamName', t.name, 'kitColour', tt.kit_colour,
               'isCaptain', exists (select 1 from public.team_members c
                                    where c.team_id = tt.team_id and c.profile_id = v_me and c.role = 'captain'),
               'canEditSquad', exists (select 1 from public.team_members c
                                       where c.team_id = tt.team_id and c.profile_id = v_me and c.role = 'captain')
                               and v_open,
               'canWithdraw', exists (select 1 from public.team_members c
                                      where c.team_id = tt.team_id and c.profile_id = v_me and c.role = 'captain')
                              and v_open,
               'place', tt.place,
               'waitingPosition', case when tt.place = 'waiting' then (
                 select count(*) from public.tournament_teams w
                 where w.tournament_id = v.id and w.place = 'waiting'
                   and (w.registered_at, w.team_id) <= (tt.registered_at, tt.team_id)) end,
               'confirmed', tt.confirmed_at is not null,
               'squad', coalesce((
                 select jsonb_agg(public.competition_player_json(s.profile_id) || jsonb_build_object(
                          'role', s.role,
                          'paid', v.entry_fee_cents = 0 or s.covered
                                  or exists (select 1 from public.tournament_entry_payments p
                                             where p.tournament_id = v.id and p.profile_id = s.profile_id
                                               and p.status = 'paid'))
                          order by (s.role = 'sub'), s.added_at, s.profile_id)
                 from public.tournament_squads s
                 where s.tournament_id = v.id and s.team_id = tt.team_id), '[]'::jsonb))
             order by t.name, tt.team_id)
      from public.tournament_teams tt join public.teams t on t.id = tt.team_id
      where tt.tournament_id = v.id
        and exists (select 1 from public.team_members m where m.team_id = tt.team_id and m.profile_id = v_me)), '[]'::jsonb),
    'myEntry', case when v_my_team is not null and v.entry_fee_cents > 0 then jsonb_build_object(
      'paid', v_paid,
      'canPay', v_open and not v_paid,
      'amountCents', v.entry_fee_cents,
      'deadline', v.registration_deadline) end);
end;
$$;

-- ---- Re-created: reconcile_money (20261116151505) ------------------------------------------

-- Change: bookings only in the booking loop (a ledger row now belongs to a
-- booking or a tournament entry payment); each tournament entry payment is
-- checked on its own (tournament_entry_balance), with no venue part, and an
-- unbalanced one raises books_unbalanced with its id in the details.
create or replace function public.reconcile_money()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checked integer := 0;
  v_unbalanced integer := 0;
  v_missing integer := 0;
  v_entries integer := 0;
  v_entries_unbalanced integer := 0;
  v_booking uuid;
  v_payment uuid;
  v_balance record;
  v_last_run public.payout_runs;
  v_venue uuid;
  v_oldest public.venue_payouts;
begin
  for v_booking in select distinct l.booking_id from public.money_ledger l where l.booking_id is not null loop
    v_checked := v_checked + 1;
    select * into v_balance from public.money_balance(v_booking);
    if not v_balance.balanced then
      v_unbalanced := v_unbalanced + 1;
      if not exists (select 1 from public.admin_alerts a
                     where a.kind = 'books_unbalanced' and a.booking_id = v_booking and a.resolved_at is null) then
        insert into public.admin_alerts (kind, booking_id, details) values ('books_unbalanced', v_booking, to_jsonb(v_balance));
      end if;
    end if;
  end loop;

  for v_payment in select distinct l.tournament_payment_id from public.money_ledger l where l.tournament_payment_id is not null loop
    v_entries := v_entries + 1;
    select * into v_balance from public.tournament_entry_balance(v_payment);
    if not v_balance.balanced then
      v_entries_unbalanced := v_entries_unbalanced + 1;
      v_unbalanced := v_unbalanced + 1;
      if not exists (select 1 from public.admin_alerts a
                     where a.kind = 'books_unbalanced' and a.details ->> 'tournament_payment_id' = v_payment::text
                       and a.resolved_at is null) then
        insert into public.admin_alerts (kind, booking_id, details)
        values ('books_unbalanced', null, to_jsonb(v_balance) || jsonb_build_object('tournament_payment_id', v_payment));
      end if;
    end if;
  end loop;

  select * into v_last_run from public.payout_runs r where r.finished_at is not null
  order by r.started_at desc, r.id limit 1;
  if v_last_run.id is not null then
    for v_venue in
      select a.venue_id from public.venue_stripe_accounts a
      where public.venue_can_receive_payouts(a.venue_id, coalesce(v_last_run.livemode, a.livemode))
    loop
      if (select coalesce(sum(r.venue_cents), 0) from public.payout_rows(v_venue) r where r.due_at < v_last_run.started_at) > 0 then
        for v_booking in
          select r.booking_id from public.payout_rows(v_venue) r
          where r.due_at < v_last_run.started_at
          group by r.booking_id having sum(r.venue_cents) > 0
        loop
          v_missing := v_missing + 1;
          if not exists (select 1 from public.admin_alerts a
                         where a.kind = 'payout_missing' and a.booking_id = v_booking and a.resolved_at is null) then
            insert into public.admin_alerts (kind, booking_id, details)
            values ('payout_missing', v_booking, jsonb_build_object('venue_id', v_venue,
              'unpaid_cents', (select sum(r.venue_cents) from public.payout_rows(v_venue) r where r.booking_id = v_booking)));
          end if;
        end loop;
      end if;
    end loop;
  end if;

  select * into v_oldest from public.venue_payouts p
  where p.status = 'pending' and p.waiting_since is not null
  order by p.created_at, p.id limit 1;

  return jsonb_build_object(
    'checked', v_checked,
    'unbalanced', v_unbalanced,
    'tournament_entries_checked', v_entries,
    'tournament_entries_unbalanced', v_entries_unbalanced,
    'missing_transfers', v_missing,
    'waiting_for_balance_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                                  where p.status = 'pending' and p.waiting_since is not null),
    'oldest_waiting', case when v_oldest.id is null then null else jsonb_build_object(
      'payout_id', v_oldest.id, 'venue_id', v_oldest.venue_id, 'booking_id', v_oldest.booking_id,
      'amount_cents', v_oldest.amount_cents, 'created_at', v_oldest.created_at, 'waiting_since', v_oldest.waiting_since) end);
end;
$$;

-- ---- Grants ----------------------------------------------------------------------------------

-- Internal: the server only.
revoke all on function public.tournament_entry_balance(uuid) from public, anon, authenticated;
revoke all on function public.tournament_deadline_passed(public.tournaments) from public, anon, authenticated;
revoke all on function public.tournament_first_match_at(public.tournaments) from public, anon, authenticated;
revoke all on function public.tournament_check_deadline(public.tournaments) from public, anon, authenticated;
revoke all on function public.tournament_notify(uuid[], text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.tournament_squad_ids(uuid, uuid) from public, anon, authenticated;
revoke all on function public.tournament_starters_paid(uuid, uuid) from public, anon, authenticated;
revoke all on function public.tournament_refund_paid(uuid, uuid, uuid[], text) from public, anon, authenticated;
revoke all on function public.tournament_move_up(uuid) from public, anon, authenticated;
revoke all on function public.tournament_set_squad(uuid, uuid, uuid[], uuid[], uuid, boolean) from public, anon, authenticated;
revoke all on function public.plan_tournament_entry(uuid, uuid) from public, anon, authenticated;
revoke all on function public.attach_tournament_entry_intent(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.tournament_entry_paid(text, integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.tournament_entry_orphan_refunded(text, text) from public, anon, authenticated;
revoke all on function public.tournament_entry_failed(text) from public, anon, authenticated;
revoke all on function public.tournament_entry_refunds_due() from public, anon, authenticated;
revoke all on function public.tournament_entry_refunded(uuid, text) from public, anon, authenticated;
revoke all on function public.tournament_entry_refund_failed(uuid, text) from public, anon, authenticated;
revoke all on function public.tournament_deadline_tick() from public, anon, authenticated;
grant execute on function public.tournament_entry_balance(uuid) to service_role;
grant execute on function public.tournament_deadline_passed(public.tournaments) to service_role;
grant execute on function public.tournament_first_match_at(public.tournaments) to service_role;
grant execute on function public.tournament_check_deadline(public.tournaments) to service_role;
grant execute on function public.tournament_notify(uuid[], text, text, text, jsonb) to service_role;
grant execute on function public.tournament_squad_ids(uuid, uuid) to service_role;
grant execute on function public.tournament_starters_paid(uuid, uuid) to service_role;
grant execute on function public.tournament_refund_paid(uuid, uuid, uuid[], text) to service_role;
grant execute on function public.tournament_move_up(uuid) to service_role;
grant execute on function public.tournament_set_squad(uuid, uuid, uuid[], uuid[], uuid, boolean) to service_role;
grant execute on function public.plan_tournament_entry(uuid, uuid) to service_role;
grant execute on function public.attach_tournament_entry_intent(uuid, uuid, text) to service_role;
grant execute on function public.tournament_entry_paid(text, integer, integer, uuid) to service_role;
grant execute on function public.tournament_entry_orphan_refunded(text, text) to service_role;
grant execute on function public.tournament_entry_failed(text) to service_role;
grant execute on function public.tournament_entry_refunds_due() to service_role;
grant execute on function public.tournament_entry_refunded(uuid, text) to service_role;
grant execute on function public.tournament_entry_refund_failed(uuid, text) to service_role;
grant execute on function public.tournament_deadline_tick() to service_role;

-- For players and admins (each checks the caller itself).
revoke all on function public.register_team_for_tournament(uuid, uuid, text, uuid[], uuid[]) from public, anon;
revoke all on function public.set_tournament_squad(uuid, uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.admin_set_squad(uuid, uuid, uuid[], uuid[]) from public, anon;
revoke all on function public.withdraw_tournament_team(uuid, uuid) from public, anon;
revoke all on function public.admin_cancel_tournament(uuid) from public, anon;
grant execute on function public.register_team_for_tournament(uuid, uuid, text, uuid[], uuid[]) to authenticated, service_role;
grant execute on function public.set_tournament_squad(uuid, uuid, uuid[], uuid[]) to authenticated, service_role;
grant execute on function public.admin_set_squad(uuid, uuid, uuid[], uuid[]) to authenticated, service_role;
grant execute on function public.withdraw_tournament_team(uuid, uuid) to authenticated, service_role;
grant execute on function public.admin_cancel_tournament(uuid) to authenticated, service_role;
