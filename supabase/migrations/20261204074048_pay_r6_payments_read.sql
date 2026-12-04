-- R6: Payments (docs/specs/13-payments-bookings.md, "Seeing your money
-- (Payments)", "Venue credit", "Credit pays the service fee; adding credit"
-- and "Short games, top-ups and 6 v 6"). Read-only: no table changes, no
-- change to any existing function, nothing written anywhere.
--
--   my_payments_overview()       total credit and the credit at each venue,
--                                from the same rows as my_credit()
--   my_payment_activity(...)     every money movement of the caller, newest
--                                first, paged by (at, id), filtered
--   my_booking_payments(id)      what the caller paid for one booking
--
-- Both lists come from one internal function, payment_movements(profile), so
-- a movement is never counted twice or left out, and a booking's total is
-- exactly minus the sum of its movements that count.
--
-- Where each movement comes from (one row each):
--   share_card        the card part of a share (cardChargeCents in
--                     _shared/money.ts: pitch + fee + credit fee - credit; a
--                     cash share's card part is its fee). Held (status
--                     authorized): that amount, status held, not counted.
--                     Taken: the capture the ledger recorded on the share's
--                     own intent (the same amount for every share priced
--                     this way; where only part of a hold was taken, as in
--                     Losers pay's pull-out fee, the ledger is exact).
--                     A share marked paid before the ledger existed uses
--                     the formula. Top-ups, debts and cash paid by card are
--                     on their own intents, so they never show here too.
--   cash_card         a cash part paid by card in the app after the match
--                     (ledger capture, reason cash_paid_by_card)
--   credit_spent      a credit spend (venue_credit_spends) that was set
--                     aside (reserved, not counted) or spent, including the
--                     spent part of one that later went back
--   credit_returned   a spent spend that went back to its credit
--   credit_issued     a venue_credits row given to the caller, with source
--   credit_expired    each expiry the ledger recorded (credit_expired), the
--                     exact amount that expired; no booking
--   top_up            a short game's top-up item; counted once paid
--   refund            a card refund (ledger refund) on the intent of a
--                     counted card payment above or below
--   unpaid_spots      a capture of the caller's own guarantee for unpaid
--                     spots (reason collection_guarantee)
--   losers_pay        any other capture of the caller's guarantee (Losers
--                     pay, Gipedo Pano: the losing side's hold)
--   debt              each of the caller's debts: owed (not money moved,
--                     not counted), paid by card (status paid), or settled at
--                     the venue (spec 13, "A debt settled at the venue": the
--                     player paid the venue in person, so method cash, status
--                     paid_at_venue, counted, at settled_at; recorded once
--                     as debt_cash_received, which the cash row below never
--                     reads, so it is never counted twice)
--   other_half        "Pay the whole pitch and play", paid
--   cancellation_fee  the whole-team cancellation charge paid by card at
--                     cancelling (once it became a debt, the debt row shows it)
--   cash              cash ticked as received at the venue (ledger
--                     cash_received, with any reversal): only on a booking's
--                     payments, never in the activity list
-- cash_card, other_half, cancellation_fee and the switch credit's title were
-- decided by Panos on 3 December (the step's list didn't name them).
-- Chosen in R6, for Panos to confirm: guarantee captures other than
-- collection_guarantee are "Losers pay"; a taken share is the ledger's capture
-- amount; a spend reserved and then returned is not listed; refunds only on
-- the intents of counted card payments; debts are lines on a booking's
-- payments; cash at the venue only on a booking's payments.
-- Shares still waiting for payment (the owed banner covers them) and
-- tournament entries (not in R6) are not listed.

-- ---- Every movement of one player -----------------------------------------------------------

create function public.payment_movements(p_profile uuid)
returns table (
  id text,
  kind text,
  at timestamptz,
  venue_id uuid,
  booking_id uuid,
  amount_cents integer,      -- signed: negative = the player paid, positive = came back
  method text,               -- card, credit, cash or null
  status text,
  counts boolean,            -- money (or credit) actually moved
  share_id uuid,
  intent_id text,            -- the card payment's intent, for its refunds
  extra jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with shares as (
    select s.*,
           case when s.pitch_cents is null and s.fee_cents is null then s.amount_cents
                when s.payment_method = 'cash' then coalesce(s.fee_cents, 0)
                else coalesce(s.pitch_cents, 0) + coalesce(s.fee_cents, 0) + s.credit_fee_cents - s.credit_cents
           end as card_cents
    from public.booking_payment_shares s
    where s.profile_id = p_profile
  ),
  my_credits as (
    select c.* from public.venue_credits c where c.profile_id = p_profile
  ),
  my_guarantees as (
    select g.* from public.booking_guarantees g where g.profile_id = p_profile
  ),
  paid as (
    -- Card payments: the share's own intent, held or taken.
    select 'share:' || s.id as id, 'share_card' as kind,
           coalesce(s.held_at, s.created_at) as at, null::uuid as venue_id, s.booking_id,
           -s.card_cents as amount_cents, 'card' as method, 'held' as status, false as counts,
           s.id as share_id, s.stripe_payment_intent_id as intent_id, '{}'::jsonb as extra
    from shares s
    where s.status = 'authorized' and s.card_cents > 0
    union all
    select 'share:' || s.id, 'share_card', coalesce(s.paid_at, l.created_at), null, s.booking_id,
           -l.amount_cents, 'card', 'paid', true, s.id, l.stripe_intent_id, '{}'::jsonb
    from shares s
    join public.money_ledger l
      on l.kind = 'capture' and l.share_id = s.id and l.stripe_intent_id = s.stripe_payment_intent_id
    where s.status <> 'authorized' and l.amount_cents > 0
    union all
    -- Paid before the ledger recorded captures.
    select 'share:' || s.id, 'share_card', coalesce(s.paid_at, s.created_at), null, s.booking_id,
           -s.card_cents, 'card', 'paid', true, s.id, s.stripe_payment_intent_id, '{}'::jsonb
    from shares s
    where s.status = 'paid' and s.card_cents > 0
      and not exists (select 1 from public.money_ledger l
                      where l.kind = 'capture' and l.share_id = s.id and l.stripe_intent_id = s.stripe_payment_intent_id)
    union all
    select 'cash_card:' || l.id, 'cash_card', l.created_at, null, s.booking_id,
           -l.amount_cents, 'card', 'paid', true, s.id, l.stripe_intent_id, '{}'::jsonb
    from shares s
    join public.money_ledger l on l.kind = 'capture' and l.share_id = s.id and l.reason = 'cash_paid_by_card'
    union all
    select 'top_up:' || i.id, 'top_up', coalesce(i.done_at, i.created_at), null, i.booking_id,
           -i.amount_cents, 'card', i.status, i.status = 'paid', i.share_id,
           case when i.status = 'paid' then i.stripe_payment_intent_id end,
           jsonb_build_object('joined_players', col.joined_players, 'capacity', b.capacity)
    from public.booking_collection_items i
    join public.booking_collections col on col.id = i.collection_id
    join public.venue_bookings b on b.id = i.booking_id
    where i.profile_id = p_profile and i.kind = 'top_up'
    union all
    select case when l.reason = 'collection_guarantee' then 'unpaid_spots:' else 'losers_pay:' end || l.id,
           case when l.reason = 'collection_guarantee' then 'unpaid_spots' else 'losers_pay' end,
           l.created_at, null, g.booking_id, -l.amount_cents, 'card', 'paid', true, null, l.stripe_intent_id,
           '{}'::jsonb
    from my_guarantees g
    join public.money_ledger l on l.kind = 'capture' and l.guarantee_id = g.id
    union all
    select 'debt:' || d.id, 'debt', coalesce(d.settled_at, d.created_at), d.venue_id, d.booking_id,
           -d.amount_cents,
           case when d.settled_at is null then null when d.settled_by = 'payment' then 'card' else 'cash' end,
           case when d.settled_at is null then 'owed' when d.settled_by = 'payment' then 'paid' else 'paid_at_venue' end,
           d.settled_at is not null, null, case when d.settled_by = 'payment' then d.paid_intent_id end,
           jsonb_build_object('reason', d.reason, 'owed_to', d.owed_to)
    from public.venue_debts d
    where d.profile_id = p_profile
    union all
    select 'other_half:' || o.id, 'other_half', coalesce(o.paid_at, o.created_at), null, o.booking_id,
           -o.amount_cents, 'card', 'paid', true, null, o.stripe_payment_intent_id, '{}'::jsonb
    from public.booking_other_half_payments o
    where o.profile_id = p_profile and o.status = 'paid'
    union all
    select 'cancellation_fee:' || f.id, 'cancellation_fee', coalesce(f.paid_at, f.created_at), null, f.booking_id,
           -f.amount_cents, 'card', 'paid', true, null, f.paid_intent_id, '{}'::jsonb
    from public.booking_cancellation_fees f
    where f.profile_id = p_profile and f.status = 'paid'
      and not exists (select 1 from public.venue_debts d where d.cancellation_fee_id = f.id)
  ),
  credit as (
    select 'credit_spent:' || sp.id as id, 'credit_spent' as kind, coalesce(sp.spent_at, sp.created_at) as at,
           c.venue_id, sp.booking_id, -sp.amount_cents as amount_cents, 'credit' as method,
           case when sp.status = 'reserved' then 'reserved' else 'spent' end as status,
           sp.status <> 'reserved' as counts, sp.share_id, null::text as intent_id, '{}'::jsonb as extra
    from public.venue_credit_spends sp
    join my_credits c on c.id = sp.credit_id
    where sp.status in ('reserved', 'spent') or (sp.status = 'returned' and sp.spent_at is not null)
    union all
    select 'credit_returned:' || sp.id, 'credit_returned', coalesce(sp.returned_at, sp.created_at), c.venue_id,
           sp.booking_id, sp.amount_cents, 'credit', 'returned', true, sp.share_id, null, '{}'::jsonb
    from public.venue_credit_spends sp
    join my_credits c on c.id = sp.credit_id
    where sp.status = 'returned' and sp.spent_at is not null
    union all
    select 'credit_issued:' || c.id, 'credit_issued', c.issued_at, c.venue_id, c.source_booking_id,
           c.amount_cents, 'credit', 'issued', true, c.source_share_id, null,
           jsonb_build_object('source', c.source)
    from my_credits c
    union all
    select 'credit_expired:' || l.id, 'credit_expired', l.created_at, c.venue_id, null,
           -l.amount_cents, 'credit', 'expired', true, null, null, '{}'::jsonb
    from my_credits c
    join public.money_ledger l on l.kind = 'credit_expired' and l.credit_id = c.id
  ),
  refunds as (
    -- Refunds on a counted card payment's intent: the money came back.
    select 'refund:' || l.id as id, 'refund' as kind, l.created_at as at, null::uuid as venue_id, p.booking_id,
           l.amount_cents as amount_cents, 'card' as method, 'refunded' as status, true as counts,
           p.share_id, l.stripe_intent_id as intent_id, '{}'::jsonb as extra
    from (select distinct on (intent_id) * from paid where counts and intent_id is not null order by intent_id, id) p
    join public.money_ledger l on l.kind = 'refund' and l.stripe_intent_id = p.intent_id
  ),
  cash as (
    -- Cash ticked at the venue, less any the venue handed back.
    select 'cash:' || s.id as id, 'cash' as kind, max(l.created_at) as at, null::uuid as venue_id, s.booking_id,
           -sum(l.venue_cents)::integer as amount_cents, 'cash' as method, 'paid' as status, true as counts,
           s.id as share_id, null::text as intent_id, '{}'::jsonb as extra
    from shares s
    join public.money_ledger l on l.kind = 'cash_received' and l.share_id = s.id
    group by s.id, s.booking_id
    having sum(l.venue_cents) > 0
  ),
  everything as (
    select * from paid union all select * from credit union all select * from refunds union all select * from cash
  )
  select e.id, e.kind, e.at, coalesce(e.venue_id, b.venue_id), e.booking_id, e.amount_cents, e.method, e.status,
         e.counts, e.share_id, e.intent_id, e.extra
  from everything e
  left join public.venue_bookings b on b.id = e.booking_id;
$$;

revoke all on function public.payment_movements(uuid) from public, anon, authenticated;
grant execute on function public.payment_movements(uuid) to service_role;

-- ---- my_payments_overview -------------------------------------------------------------------

-- The rows of my_credit() (the caller's credit, not expired, something
-- left), the same order, with the total, the number of venues and, per
-- venue, how much expires on the soonest expiry day (Cyprus day).
create function public.my_payments_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venues jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'venue_id', t.venue_id, 'venue_name', t.venue_name, 'available_cents', t.available_cents,
           'soonest_expires_at', t.soonest, 'soonest_expiring_cents', t.soonest_cents, 'credits', t.credits)
         order by t.soonest, t.venue_name), '[]'::jsonb)
  into v_venues
  from (
    select c.venue_id, v.name as venue_name, sum(c.remaining_cents)::integer as available_cents,
           min(c.expires_at) as soonest,
           sum(c.remaining_cents) filter (
             where (c.expires_at at time zone 'Asia/Nicosia')::date
                   = (select (min(c2.expires_at) at time zone 'Asia/Nicosia')::date
                      from public.venue_credits c2
                      where c2.profile_id = auth.uid() and c2.venue_id = c.venue_id
                        and c2.expires_at > now() and c2.remaining_cents > 0))::integer as soonest_cents,
           jsonb_agg(jsonb_build_object('credit_id', c.id, 'remaining_cents', c.remaining_cents,
                                        'expires_at', c.expires_at)
                     order by c.expires_at, c.id) as credits
    from public.venue_credits c
    join public.venues v on v.id = c.venue_id
    where c.profile_id = auth.uid() and c.expires_at > now() and c.remaining_cents > 0
    group by c.venue_id, v.name
  ) t;
  return jsonb_build_object(
    'total_credit_cents', coalesce((select sum((x ->> 'available_cents')::integer) from jsonb_array_elements(v_venues) x), 0),
    'venue_count', jsonb_array_length(v_venues),
    'venues', v_venues);
end;
$$;

revoke all on function public.my_payments_overview() from public, anon;
grant execute on function public.my_payments_overview() to authenticated;

-- ---- my_payment_activity --------------------------------------------------------------------

-- Every movement of the caller except cash at the venue, newest first.
--   p_filter   all | credit (credit_*) | card (paid by card, refunds,
--              top-ups) | owed (debts)
--   p_before_at, p_before_id  the last item of the previous page: strictly
--              older items only (both, or neither)
--   p_limit    1..50
create function public.my_payment_activity(
  p_filter text default 'all',
  p_before_at timestamptz default null,
  p_before_id text default null,
  p_limit integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if coalesce(p_filter, '') not in ('all', 'credit', 'card', 'owed') then
    raise exception 'invalid_filter';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'kind', m.kind, 'at', m.at, 'venue_id', m.venue_id, 'venue_name', v.name,
             'booking_id', m.booking_id, 'booking_day', b.booking_day, 'start_time', b.start_time, 'format', b.format,
             'amount_cents', m.amount_cents, 'method', m.method, 'status', m.status, 'counts', m.counts)
           || m.extra
           order by m.at desc, m.id desc)
    from (
      select * from public.payment_movements(auth.uid()) x
      where x.kind <> 'cash'
        and case p_filter
              when 'all' then true
              when 'credit' then x.kind like 'credit\_%'
              when 'owed' then x.kind = 'debt'
              else x.method = 'card' and (x.kind <> 'debt' or x.status = 'paid')
            end
        and (p_before_at is null or p_before_id is null or (x.at, x.id) < (p_before_at, p_before_id))
      order by x.at desc, x.id desc
      limit v_limit
    ) m
    left join public.venues v on v.id = m.venue_id
    left join public.venue_bookings b on b.id = m.booking_id), '[]'::jsonb);
end;
$$;

revoke all on function public.my_payment_activity(text, timestamptz, text, integer) from public, anon;
grant execute on function public.my_payment_activity(text, timestamptz, text, integer) to authenticated;

-- ---- my_booking_payments --------------------------------------------------------------------

-- What the caller paid for one booking: a line per way the share was paid
-- (card, credit, cash), cash paid by card, unpaid spots or Losers pay from
-- their guarantee, top-ups, other payments, then what came back. Only for a
-- booking the caller has a share, a guarantee, a collection item or a debt
-- on; anything else is not_found.
create function public.my_booking_payments(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
  v_lines jsonb;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if not (exists (select 1 from public.booking_payment_shares where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.booking_guarantees where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.booking_collection_items where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.venue_debts where booking_id = p_booking_id and profile_id = v_me)) then
    raise exception 'not_found';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', l.kind, 'amount_cents', abs(l.amount_cents), 'method', l.method, 'status', l.status, 'at', l.at,
           'joined_players', l.joined_players, 'capacity', l.capacity, 'reason', l.reason,
           'counts_in_total', l.counts, 'sign', case when l.amount_cents < 0 then 1 else -1 end)
         order by l.place, l.at, l.kind), '[]'::jsonb)
  into v_lines
  from (
    -- One line per way and status: two credits spent on one share are one line.
    select case when m.kind in ('share_card', 'credit_spent', 'cash') then 'share' else m.kind end as kind,
           m.method, m.status, m.counts, min(m.at) as at, sum(m.amount_cents)::integer as amount_cents,
           (m.extra ->> 'joined_players')::integer as joined_players, (m.extra ->> 'capacity')::integer as capacity,
           m.extra ->> 'reason' as reason,
           case when m.kind in ('share_card', 'credit_spent', 'cash', 'cash_card') then 1
                when m.kind in ('unpaid_spots', 'losers_pay') then 2
                when m.kind = 'top_up' then 3
                when m.kind in ('other_half', 'cancellation_fee', 'debt') then 4
                when m.kind = 'refund' then 5
                when m.kind = 'credit_issued' then 6
                else 7 end as place
    from public.payment_movements(v_me) m
    where m.booking_id = p_booking_id and m.kind <> 'credit_expired'
    group by 1, m.kind, m.method, m.status, m.counts, 7, 8, 9, 10
  ) l;

  return jsonb_build_object(
    'booking_id', v_booking.id, 'venue_id', v_booking.venue_id,
    'venue_name', (select name from public.venues where id = v_booking.venue_id),
    'booking_day', v_booking.booking_day, 'start_time', v_booking.start_time, 'format', v_booking.format,
    'lines', v_lines,
    'total_paid_cents', coalesce((
      select -sum(m.amount_cents) from public.payment_movements(v_me) m
      where m.booking_id = p_booking_id and m.counts and m.kind <> 'credit_expired'), 0)::integer,
    'short_game', exists (select 1 from public.booking_collections c
                          where c.booking_id = p_booking_id and c.joined_players < v_booking.capacity));
end;
$$;

revoke all on function public.my_booking_payments(uuid) from public, anon;
grant execute on function public.my_booking_payments(uuid) to authenticated;
