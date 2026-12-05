-- F1 (docs/specs/13-payments-bookings.md "Answered on 4 December (Panos):
-- fees"): the players' service fee is €0.45 per player however they pay,
-- and the venue pays Futty €0.05 for each player booked in the app, taken
-- from that booking's payout, only when the game goes ahead.
--   * app_rules: fee_each_pays_cents, fee_pay_all_cents and gipedo_fee_cents
--     become 45 (and their column defaults); a new venue_fee_per_player_cents
--     (5, 0 to 100), kept in app_rules_history like the others (the history
--     trigger copies the whole row).
--   * venue_bookings.venue_fee_per_player_cents: the venue's rate, stored
--     when the booking is made (a trigger, so the app can't set it), like the
--     service fee per player. Bookings made before this migration store 0
--     and never pay it; walk-ins, blocks and the demo venue store 0 too.
--   * venue_app_fee_players: who counts (Panos, 4 December): each player of
--     a booking that went ahead whose part of the pitch reached the venue
--     through Futty, by card or venue credit: on a side paying for myself,
--     the card players still in the game, a late drop-out whose share was
--     kept and an unpaid spot the guarantee covered included, cash players
--     and drop-outs refunded or credited left out; on a side paying for
--     everyone, the spots that payment covers; on Losers pay, every spot.
--   * record_venue_app_fee (service role): once per booking, when its money
--     is final (payout_ready_at), a venue_payables row (reason
--     venue_app_fee, with the players and the rate) and a venue_payable
--     ledger entry (the venue -fee, Futty +fee). prepare_payouts records it
--     before it builds the booking's transfer; payout_sent and
--     payout_reversed settle and unsettle it as the other payables.
--   * The venue's screens and CSVs show it as its own line:
--     booking_money_breakdown (app_fee_cents, app_fee_players,
--     app_fee_per_player_cents, no longer in owed_to_futty_cents),
--     revenue_rows (players), revenue_report (app_fee) and
--     venue_payouts_export (app_fee_cents, app_fee_players).
-- Every other function is re-created from its latest definition with only
-- these changes. money_share and money_fee_per_player_cents read app_rules,
-- so they need no change.

-- ---- The rules -----------------------------------------------------------------------------

alter table public.app_rules
  alter column fee_each_pays_cents set default 45,
  alter column fee_pay_all_cents set default 45,
  alter column gipedo_fee_cents set default 45,
  add column venue_fee_per_player_cents integer not null default 5
    check (venue_fee_per_player_cents between 0 and 100);
update public.app_rules set fee_each_pays_cents = 45, fee_pay_all_cents = 45, gipedo_fee_cents = 45;

-- ---- The booking's rate ---------------------------------------------------------------------

-- Bookings made before this migration: 0, so they never pay it.
alter table public.venue_bookings
  add column venue_fee_per_player_cents integer not null default 0
    check (venue_fee_per_player_cents between 0 and 100);
comment on column public.venue_bookings.venue_fee_per_player_cents is
  'What the venue pays Futty for each player booked in the app (F1, 4 December), stored when the booking is made; 0 for bookings made before then, walk-ins, blocks and the demo venue.';

-- Set when the booking is made, whatever the insert says: app players'
-- bookings at a venue that isn't the demo venue get today's rate.
create or replace function public.venue_bookings_set_venue_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.venue_fee_per_player_cents := case
    when new.booking_type = 'user_booking' and not public.venue_is_demo(new.venue_id)
      then (select r.venue_fee_per_player_cents from public.app_rules r where r.id)
    else 0 end;
  return new;
end;
$$;

create trigger venue_bookings_set_venue_fee
  before insert on public.venue_bookings
  for each row execute function public.venue_bookings_set_venue_fee();

-- ---- What the venue owes Futty --------------------------------------------------------------

alter table public.venue_payables drop constraint venue_payables_reason_check;
alter table public.venue_payables add constraint venue_payables_reason_check
  check (reason in ('venue_cancelled_stripe_fee', 'venue_settled_debt_fee', 'venue_app_fee'));
alter table public.venue_payables
  add column players integer check (players > 0),
  add column per_player_cents integer check (per_player_cents > 0),
  add constraint venue_payables_app_fee_check check (
    (reason = 'venue_app_fee') = (players is not null and per_player_cents is not null)
    and (reason <> 'venue_app_fee' or amount_cents = players * per_player_cents));
create unique index venue_payables_app_fee_once on public.venue_payables (booking_id) where reason = 'venue_app_fee';

-- How many of a booking's players the venue pays its fee for (0 when it
-- pays none). Read when the booking's money is final.
-- An unpaid spot the booker's guarantee paid for: its collection item was
-- covered and the guarantee was collected. A spot owed as a debt never is.
create or replace function public.venue_app_fee_covered(p_share_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.booking_collection_items i
    join public.booking_collections c on c.id = i.collection_id
    join public.booking_guarantees g on g.id = c.guarantee_id
    where i.share_id = p_share_id and i.kind = 'unpaid_share' and i.status = 'covered'
      and g.status = 'collected');
$$;

create or replace function public.venue_app_fee_players(p_booking public.venue_bookings)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Only spots whose pitch money is in the venue's payout through Futty
  -- (Panos, 5 December): card players who paid (by card or venue credit), a
  -- late drop-out whose share was kept (forfeited), and a spot left unpaid
  -- that the booker's guarantee covered (responsible mode: its collection
  -- item 'covered' and the guarantee collected). Not a spot that became the
  -- player's own debt to the venue (each pays own spot), even once he pays
  -- it; not cash players (Panos, "for cash, don't take money from the
  -- venue"); not drop-outs refunded or credited.
  v_paid constant text[] := array['authorized', 'paid', 'forfeited'];
begin
  if p_booking.id is null or p_booking.booking_type <> 'user_booking' or p_booking.status <> 'confirmed'
     or p_booking.venue_fee_per_player_cents = 0 then
    return 0;
  end if;

  -- Losers pay: the holds pay for every spot.
  if p_booking.losers_pay or p_booking.payment_mode = 'gipedo_pano' then
    return p_booking.capacity;
  end if;

  -- A half pitch, side by side: a side paying for everyone counts the
  -- spots it paid for (the other half the booker paid is a side B of his).
  if p_booking.booking_kind = 'half' then
    return coalesce((
      select sum(case
                   when sd.payment_mode in ('pay_all', 'gipedo_pano') then sd.players
                   else (select count(*) from public.booking_payment_shares s
                         where s.booking_id = p_booking.id and s.side = sd.side
                           and s.payment_method = 'card'
                           and (s.status = any (v_paid) or public.venue_app_fee_covered(s.id)))
                 end)
      from public.booking_sides sd
      where sd.booking_id = p_booking.id and sd.left_at is null), 0)::integer;
  end if;

  -- A whole pitch the booker paid for everyone: the players he paid for
  -- (kept when the booking is switched 5 v 5 / 6 v 6).
  if p_booking.payment_mode = 'pay_all' then
    return coalesce(p_booking.booked_capacity, p_booking.capacity);
  end if;

  return (select count(*) from public.booking_payment_shares s
          where s.booking_id = p_booking.id and s.payment_method = 'card'
            and (s.status = any (v_paid) or public.venue_app_fee_covered(s.id)))::integer;
end;
$$;

-- Records the venue's fee for one booking, once, when its money is final.
-- Returns what it recorded (0 when nothing: not final, nobody counts, or
-- already recorded).
create or replace function public.record_venue_app_fee(p_booking_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_players integer;
  v_cents integer;
  v_id uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or public.payout_ready_at(v_booking) is null
     or exists (select 1 from public.venue_payables vp where vp.booking_id = p_booking_id and vp.reason = 'venue_app_fee') then
    return 0;
  end if;
  v_players := public.venue_app_fee_players(v_booking);
  if v_players = 0 then
    return 0;
  end if;
  v_cents := v_players * v_booking.venue_fee_per_player_cents;
  insert into public.venue_payables (venue_id, booking_id, share_id, debt_id, amount_cents, reason, players, per_player_cents)
  values (v_booking.venue_id, v_booking.id, null, null, v_cents, 'venue_app_fee', v_players, v_booking.venue_fee_per_player_cents)
  on conflict (booking_id) where reason = 'venue_app_fee' do nothing
  returning id into v_id;
  if v_id is null then
    return 0;
  end if;
  perform public.record_ledger_entry(v_booking.id, null, null, 'venue_payable', v_cents,
    'venue-app-fee-' || v_booking.id, 'venue_app_fee', -v_cents, v_cents, 0);
  return v_cents;
end;
$$;

-- ---- Payouts -------------------------------------------------------------------------------

-- As in 20261116151505_pay_payouts_live.sql, and (F1) the venue's fee is recorded first.
create or replace function public.prepare_payouts(p_livemode boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid;
  v_account public.venue_stripe_accounts;
  v_booking record;
  v_total integer;
  v_rows uuid[];
  v_payout uuid;
begin
  insert into public.payout_runs (livemode) values (p_livemode) returning id into v_run;

  -- F1: the venue's fee for each booking whose money is final, before its
  -- transfer is built (once per booking).
  perform public.record_venue_app_fee(b.id)
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  where b.booking_type = 'user_booking' and b.status = 'confirmed' and b.venue_fee_per_player_cents > 0
    and v.payouts_from is not null and b.created_at >= v.payouts_from
    and public.venue_can_receive_payouts(b.venue_id, p_livemode)
    and not exists (select 1 from public.venue_payables vp where vp.booking_id = b.id and vp.reason = 'venue_app_fee')
    and public.payout_ready_at(b) is not null;

  for v_account in
    select a.* from public.venue_stripe_accounts a
    where public.venue_can_receive_payouts(a.venue_id, p_livemode)
    order by a.venue_id
    for update skip locked
  loop
    v_total := 0;
    v_rows := '{}';
    for v_booking in
      select r.booking_id, min(r.ready_at) as ready_at, sum(r.venue_cents)::integer as cents, array_agg(r.ledger_id) as ids
      from public.payout_rows(v_account.venue_id) r
      group by r.booking_id
      order by sum(r.venue_cents) > 0, min(r.ready_at), r.booking_id
    loop
      v_total := v_total + v_booking.cents;
      v_rows := v_rows || v_booking.ids;
      if v_booking.cents > 0 and v_total > 0 then
        insert into public.venue_payouts (venue_id, booking_id, amount_cents, stripe_account_id)
        values (v_account.venue_id, v_booking.booking_id, v_total, v_account.stripe_account_id)
        returning id into v_payout;
        insert into public.venue_payout_items (payout_id, ledger_id, booking_id, venue_cents)
        select v_payout, l.id, l.booking_id, l.venue_cents from public.money_ledger l where l.id = any (v_rows);
        v_total := 0;
        v_rows := '{}';
      end if;
    end loop;
  end loop;
  return v_run;
end;
$$;

-- As in 20261116151505_pay_payouts_live.sql, and (F1) it settles the venue's fee too.
create or replace function public.payout_sent(p_payout_id uuid, p_transfer_id text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  select * into v_payout from public.venue_payouts where id = p_payout_id for update;
  if v_payout.id is null then
    raise exception 'payout_not_found';
  end if;
  if v_payout.status <> 'pending' and v_payout.stripe_transfer_id = p_transfer_id then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_payout.status <> 'pending' then
    raise exception 'payout_not_pending';
  end if;
  if p_amount_cents is distinct from v_payout.amount_cents then
    raise exception 'amount_mismatch';
  end if;

  update public.venue_payouts
  set status = 'sent', stripe_transfer_id = p_transfer_id, sent_at = now(), attempts = attempts + 1, last_error = null,
      waiting_since = null
  where id = p_payout_id;
  insert into public.money_ledger (booking_id, kind, amount_cents, stripe_id, ref, reason)
  values (v_payout.booking_id, 'payout', v_payout.amount_cents, p_transfer_id, 'payout-' || v_payout.id, 'venue_payout')
  on conflict do nothing;

  update public.venue_payables vp set settled_at = now()
  where vp.settled_at is null
    and exists (select 1 from public.venue_payout_items i
                join public.money_ledger l on l.id = i.ledger_id
                where i.payout_id = p_payout_id and i.released_at is null and l.kind = 'venue_payable'
                  and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id)
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
  return jsonb_build_object('result', 'sent');
end;
$$;

-- As in 20261116144010_pay_payouts_functions.sql, and (F1) the venue's fee is unsettled too.
create or replace function public.payout_reversed(
  p_transfer_id text,
  p_reversal_id text,
  p_amount_cents integer,
  p_reversed_total_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payout public.venue_payouts;
begin
  select * into v_payout from public.venue_payouts where stripe_transfer_id = p_transfer_id for update;
  if v_payout.id is null then
    return jsonb_build_object('result', 'unknown');
  end if;
  insert into public.money_ledger (booking_id, kind, amount_cents, stripe_id, ref, reason)
  values (v_payout.booking_id, 'payout_reversed', p_amount_cents, p_reversal_id, 'payout-reversal-' || p_reversal_id,
          'venue_payout_reversed')
  on conflict do nothing;
  if not found then
    return jsonb_build_object('result', 'duplicate');
  end if;

  if p_reversed_total_cents >= v_payout.amount_cents and v_payout.status = 'sent' then
    update public.venue_payouts set status = 'reversed', reversed_at = now() where id = v_payout.id;
    update public.venue_payables vp set settled_at = null
    where exists (select 1 from public.venue_payout_items i
                  join public.money_ledger l on l.id = i.ledger_id
                  where i.payout_id = v_payout.id and i.released_at is null and l.kind = 'venue_payable'
                    and l.ref in ('venue-payable-' || vp.share_id, 'venue-payable-debt-' || vp.debt_id, 'venue-app-fee-' || vp.booking_id)
                  and (vp.reason = 'venue_app_fee') = (l.reason = 'venue_app_fee'));
    update public.venue_payout_items set released_at = now() where payout_id = v_payout.id and released_at is null;
  end if;
  insert into public.admin_alerts (kind, booking_id, details)
  values ('payout_reversed', v_payout.booking_id, jsonb_build_object(
    'payout_id', v_payout.id, 'venue_id', v_payout.venue_id, 'transfer_id', p_transfer_id,
    'reversal_id', p_reversal_id, 'amount_cents', p_amount_cents, 'reversed_total_cents', p_reversed_total_cents));
  return jsonb_build_object('result', case when p_reversed_total_cents >= v_payout.amount_cents then 'reversed' else 'partial' end);
end;
$$;

-- ---- The venue's screens and CSVs -----------------------------------------------------------


-- As in 20261202222121_pay_r7a_credit_pays_fee.sql, and (F1) the venue's fee is its own line, not in what it owes Futty.
create or replace function public.booking_money_breakdown(p_booking_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'booking_id', b.id,
    'label', public.booking_label(b),
    'booking_day', b.booking_day,
    'start_time', b.start_time,
    'status', b.status,
    'ready', public.payout_ready_at(b) is not null,
    'before_payouts', v.payouts_from is null or b.created_at < v.payouts_from,
    'taken_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'capture'), 0),
    'refunded_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'refund'), 0),
    'futty_cents', coalesce(sum(l.futty_cents) filter (where l.kind not in ('venue_payable', 'venue_payable_cancelled', 'payout', 'payout_reversed')), 0),
    'stripe_fee_cents', coalesce(sum(l.stripe_fee_cents), 0),
    'owed_to_futty_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'venue_payable' and l.reason <> 'venue_app_fee'), 0)
                           - coalesce(sum(l.amount_cents) filter (where l.kind = 'venue_payable_cancelled'), 0),
    -- F1: the venue's fee for its players booked in the app, its own line.
    'app_fee_cents', coalesce(sum(l.amount_cents) filter (where l.kind = 'venue_payable' and l.reason = 'venue_app_fee'), 0),
    'app_fee_players', (select vp.players from public.venue_payables vp where vp.booking_id = b.id and vp.reason = 'venue_app_fee'),
    'app_fee_per_player_cents', (select vp.per_player_cents from public.venue_payables vp
                                 where vp.booking_id = b.id and vp.reason = 'venue_app_fee'),
    'paid_at_venue_cents', coalesce(sum(l.venue_cents) filter (where l.kind in ('cash_received', 'counter_paid', 'debt_cash_received')), 0),
    'venue_cents', coalesce(sum(l.venue_cents) filter (where l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received')), 0),
    'transferred_cents', (select coalesce(sum(i.venue_cents), 0) from public.venue_payout_items i
                          join public.venue_payouts p on p.id = i.payout_id
                          where i.booking_id = b.id and i.released_at is null and p.status = 'sent'),
    'credit_held_cents', coalesce(sum(l.credit_cents), 0))
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  left join public.money_ledger l on l.booking_id = b.id
  where b.id = p_booking_id
  group by b.id, v.payouts_from;
$$;

-- As in 20261202222121_pay_r7a_credit_pays_fee.sql, and (F1) the players the venue's fee is for. A new column, so dropped first.
drop function public.revenue_rows(uuid, timestamptz, timestamptz);
create or replace function public.revenue_rows(p_venue_id uuid, p_from timestamptz, p_to timestamptz)
returns table (
  ledger_id uuid,
  moved_on date,
  moved_at text,
  source text,
  kind text,
  reason text,
  booking_id uuid,
  booking_day date,
  start_time time,
  who text,
  venue_cents integer,
  futty_cents integer,
  stripe_fee_cents integer,
  venue_price_cents integer,
  charged_cents integer,
  players integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.money_ledger l
             join public.venue_bookings b on b.id = l.booking_id
             where b.venue_id = p_venue_id and l.kind = 'counter_paid'
               and l.created_at >= p_from and l.created_at < p_to
               and not exists (select 1 from public.venue_counter_bookings c where c.booking_id = l.booking_id)) then
    raise exception 'counter_paid_without_source';
  end if;

  return query
  select l.id,
         (l.created_at at time zone 'Asia/Nicosia')::date,
         to_char(l.created_at at time zone 'Asia/Nicosia', 'HH24:MI'),
         case
           when l.kind = 'counter_paid' then c.source
           when l.kind in ('cash_received', 'debt_cash_received') then 'app_cash'
           when l.kind = 'venue_payable' and l.reason = 'venue_settled_debt_fee' then 'app_cash'
           else 'app_card'
         end,
         l.kind,
         l.reason,
         l.booking_id,
         b.booking_day,
         b.start_time,
         case
           when l.kind = 'counter_paid' then ct.name
           when coalesce(s.profile_id, d.profile_id, g.profile_id) is not null
             then public.profile_display_name(coalesce(s.profile_id, d.profile_id, g.profile_id))
         end,
         l.venue_cents,
         l.futty_cents,
         l.stripe_fee_cents,
         case when l.kind = 'counter_paid' then c.venue_price_cents end,
         case when l.kind = 'counter_paid' then c.charged_cents end,
         -- F1: how many players the venue's fee is for.
         (select vp.players from public.venue_payables vp
          where l.kind = 'venue_payable' and l.reason = 'venue_app_fee'
            and vp.booking_id = l.booking_id and vp.reason = 'venue_app_fee')
  from public.money_ledger l
  join public.venue_bookings b on b.id = l.booking_id
  left join public.venue_counter_bookings c on c.booking_id = l.booking_id
  left join public.venue_contacts ct on ct.id = c.contact_id
  left join public.booking_payment_shares s on s.id = l.share_id
  left join public.venue_debts d on d.id = l.debt_id
  left join public.booking_guarantees g on g.id = l.guarantee_id
  where b.venue_id = p_venue_id
    and l.kind in ('capture', 'refund', 'transfer', 'venue_payable', 'venue_payable_cancelled', 'cash_received', 'counter_paid',
                   'debt_cash_received')
    and l.created_at >= p_from and l.created_at < p_to
  order by l.created_at, l.id;
end;
$$;

revoke all on function public.revenue_rows(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.revenue_rows(uuid, timestamptz, timestamptz) to service_role;


-- As in 20261113235802_pay_dashboard_revenue.sql, and (F1) the venue's fee on its own.
create or replace function public.revenue_report(p_venue_id uuid, p_period text, p_day date, p_export boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date;
  v_to date;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
begin
  select r.from_day, r.to_day into v_from, v_to from public.revenue_period(p_period, p_day) r;
  -- Cyprus midnight at the start of the first day, and after the last.
  v_from_ts := v_from::timestamp at time zone 'Asia/Nicosia';
  v_to_ts := (v_to + 1)::timestamp at time zone 'Asia/Nicosia';

  return (
    with rows as (
      select * from public.revenue_rows(p_venue_id, v_from_ts, v_to_ts) with ordinality
    )
    select jsonb_build_object(
      'period', p_period,
      'from', v_from,
      'to', v_to,
      'sources', (
        select jsonb_agg(t.item order by t.ord)
        from (
          select src.ord, jsonb_build_object(
                   'source', src.source,
                   'venue_cents', coalesce(sum(r.venue_cents), 0)::integer,
                   'futty_cents', coalesce(sum(r.futty_cents), 0)::integer,
                   'stripe_fee_cents', coalesce(sum(r.stripe_fee_cents), 0)::integer,
                   'rows', count(r.ledger_id)::integer) as item
          from unnest(array['app_card', 'app_cash', 'walk_in', 'phone']) with ordinality as src (source, ord)
          left join rows r on r.source = src.source
          group by src.source, src.ord
        ) t),
      'totals', (
        select jsonb_build_object(
                 'venue_cents', coalesce(sum(r.venue_cents), 0)::integer,
                 'futty_cents', coalesce(sum(r.futty_cents), 0)::integer,
                 'stripe_fee_cents', coalesce(sum(r.stripe_fee_cents), 0)::integer,
                 'rows', count(*)::integer)
        from rows r),
      -- F1: the venue's fee for its players booked in the app, in the
      -- totals above already (app card), and on its own.
      'app_fee', (
        select jsonb_build_object('cents', coalesce(-sum(r.venue_cents), 0)::integer,
                                  'players', coalesce(sum(r.players), 0)::integer)
        from rows r where r.kind = 'venue_payable' and r.reason = 'venue_app_fee'))
    || case
         when p_export then jsonb_build_object('rows', coalesce((
           select jsonb_agg(to_jsonb(r) - 'ordinality' order by r.ordinality) from rows r), '[]'::jsonb))
         else jsonb_build_object('overrides', coalesce((
           select jsonb_agg(jsonb_build_object(
                    'booking_id', c.booking_id,
                    'source', c.source,
                    'contact_name', ct.name,
                    'booking_day', b.booking_day,
                    'start_time', b.start_time,
                    'moved_on', (c.paid_at at time zone 'Asia/Nicosia')::date,
                    'venue_price_cents', c.venue_price_cents,
                    'charged_cents', c.charged_cents)
                  order by c.paid_at, c.booking_id)
           from public.venue_counter_bookings c
           join public.venue_bookings b on b.id = c.booking_id
           join public.venue_contacts ct on ct.id = c.contact_id
           where c.venue_id = p_venue_id
             and c.paid_at >= v_from_ts and c.paid_at < v_to_ts
             and c.charged_cents is distinct from c.venue_price_cents), '[]'::jsonb))
       end
  );
end;
$$;

-- As in 20261117090100_pay_payouts_export.sql, and (F1) the venue's fee in each line.
create or replace function public.venue_payouts_export(p_venue_id uuid, p_period text, p_day date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date;
  v_to date;
  v_from_ts timestamptz;
  v_to_ts timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select r.from_day, r.to_day into v_from, v_to from public.revenue_period(p_period, p_day) r;
  -- Cyprus midnight at the start of the first day, and after the last.
  v_from_ts := v_from::timestamp at time zone 'Asia/Nicosia';
  v_to_ts := (v_to + 1)::timestamp at time zone 'Asia/Nicosia';

  return (
    with payouts as (
      select p.id, p.status, p.amount_cents, p.stripe_transfer_id, p.sent_at,
             row_number() over (order by p.sent_at, p.id) as ord
      from public.venue_payouts p
      where p.venue_id = p_venue_id
        and p.status in ('sent', 'reversed')
        and p.sent_at >= v_from_ts and p.sent_at < v_to_ts
    ),
    rows as (
      select p.id as payout_id,
             (p.sent_at at time zone 'Asia/Nicosia')::date as sent_on,
             to_char(p.sent_at at time zone 'Asia/Nicosia', 'HH24:MI') as sent_at,
             p.stripe_transfer_id,
             p.status,
             b.id as booking_id,
             b.booking_day,
             b.start_time,
             sum(i.venue_cents)::integer as venue_cents,
             -- F1: the venue's fee in that payout for that booking.
             coalesce(-sum(i.venue_cents) filter (where l.kind = 'venue_payable' and l.reason = 'venue_app_fee'), 0)::integer
               as app_fee_cents,
             max(vp.players) filter (where l.kind = 'venue_payable' and l.reason = 'venue_app_fee') as app_fee_players,
             row_number() over (order by p.ord, b.booking_day, b.start_time, b.id) as ord
      from payouts p
      join public.venue_payout_items i on i.payout_id = p.id
      join public.venue_bookings b on b.id = i.booking_id
      join public.money_ledger l on l.id = i.ledger_id
      left join public.venue_payables vp on vp.booking_id = b.id and vp.reason = 'venue_app_fee'
      group by p.id, p.ord, p.sent_at, p.stripe_transfer_id, p.status, b.id, b.booking_day, b.start_time
    )
    select jsonb_build_object(
      'period', p_period,
      'from', v_from,
      'to', v_to,
      'rows', coalesce((select jsonb_agg(to_jsonb(r) - 'ord' order by r.ord) from rows r), '[]'::jsonb),
      'payouts', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'payout_id', p.id,
                 'status', p.status,
                 'amount_cents', p.amount_cents,
                 'rows', (select count(*) from rows r where r.payout_id = p.id)::integer)
               order by p.ord)
        from payouts p), '[]'::jsonb),
      'totals', jsonb_build_object(
        'sent_cents', (select coalesce(sum(p.amount_cents) filter (where p.status = 'sent'), 0) from payouts p)::integer,
        'reversed_cents', (select coalesce(sum(p.amount_cents) filter (where p.status = 'reversed'), 0) from payouts p)::integer,
        'rows', (select count(*) from rows)::integer))
  );
end;
$$;

-- ---- Grants -------------------------------------------------------------------------------

-- Internal: the server only.
revoke all on function public.venue_bookings_set_venue_fee() from public, anon, authenticated;
revoke all on function public.venue_app_fee_covered(uuid) from public, anon, authenticated;
revoke all on function public.venue_app_fee_players(public.venue_bookings) from public, anon, authenticated;
revoke all on function public.record_venue_app_fee(uuid) from public, anon, authenticated;
grant execute on function public.venue_app_fee_covered(uuid) to service_role;
grant execute on function public.venue_app_fee_players(public.venue_bookings) to service_role;
grant execute on function public.record_venue_app_fee(uuid) to service_role;
