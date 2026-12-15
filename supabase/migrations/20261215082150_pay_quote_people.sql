-- The cancel quote's people (Dimitris's review on #535; CLAUDE.md rule 2:
-- the app only shows amounts the server returns). After a format change to a
-- bigger size the plan has two lines for the booker, the original payment
-- and the difference (docs/specs/13-payments-bookings.md worked example E:
-- €64.50 + €41.80), and the venue's sheet added them up in the app for its
-- words. cancellation_quote now also sends `people`: one line per person
-- with a share, their share line and their format difference already added
-- up (example J: €106.30 back to the booker). The sheet shows these.
--
-- `lines`, `quote` and everything the cancel itself uses don't change: the
-- quote token is the plan's md5 of its lines, and cancel-booking still
-- confirms against it. A guarantee or an other-half payment has no person
-- line (the sheet words them from `lines`, as before).
--
-- A person line: profile_id, share_id, is_booker, window, action (their
-- first line's that gives something back, else their share line's), and the
-- sum of each amount: paid, fee, credit used, value, kept, credit, refund,
-- cash, cash back, cash credit, cash kept. In the order of the lines.
--
-- cancellation_quote is copied from 20261124150000_pay_cancel_hold_amounts.sql
-- with only the people field added; its grants are unchanged.

create or replace function public.cancellation_quote(p_booking_id uuid, p_scope text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_plan jsonb;
  v_booking public.venue_bookings;
  v_people jsonb;
begin
  -- A walk-in or phone booking is never an app booking. Only its own staff
  -- (and the staff member who added it) are told so; anyone else gets the
  -- error they'd get for someone else's app booking, so it can't be probed.
  select * into v_booking from public.venue_bookings b where b.id = p_booking_id;
  if v_booking.booking_type = 'counter' then
    if auth.uid() is null then
      raise exception 'not_authenticated';
    end if;
    if p_scope is null or p_scope not in ('my_spot', 'whole_team', 'venue') then
      raise exception 'invalid_scope';
    end if;
    if v_booking.created_by = auth.uid() or public.is_venue_staff(v_booking.venue_id) then
      raise exception 'counter_booking';
    end if;
    raise exception '%', case p_scope when 'whole_team' then 'not_your_booking'
                                      when 'venue' then 'not_your_venue'
                                      else 'not_in_booking' end;
  end if;
  v_plan := public.cancellation_plan(p_booking_id, p_scope, auth.uid(), now());
  -- Each person's lines (their share, and their format difference) as one,
  -- added up here so the app never adds amounts.
  v_people := coalesce((
    select jsonb_agg(x.person order by x.first)
    from (
      select min(l.n) as first, jsonb_build_object(
        'profile_id', l.e ->> 'profile_id',
        'share_id', (array_agg(l.e ->> 'share_id' order by l.n) filter (where l.e ->> 'share_id' is not null))[1],
        'is_booker', bool_or(coalesce((l.e ->> 'is_booker')::boolean, false)),
        'window', (array_agg(l.e ->> 'window' order by l.n))[1],
        'action', coalesce((array_agg(l.e ->> 'action' order by l.n)
                              filter (where l.e ->> 'action' not in ('none', 'keep')))[1],
                           (array_agg(l.e ->> 'action' order by l.n))[1]),
        'paid_cents', sum(coalesce((l.e ->> 'paid_cents')::integer, 0))::integer,
        'fee_cents', sum(coalesce((l.e ->> 'fee_cents')::integer, 0))::integer,
        'credit_used_cents', sum(coalesce((l.e ->> 'credit_used_cents')::integer, 0))::integer,
        'value_cents', sum(coalesce((l.e ->> 'value_cents')::integer, 0))::integer,
        'kept_cents', sum(coalesce((l.e ->> 'kept_cents')::integer, 0))::integer,
        'credit_cents', sum(coalesce((l.e ->> 'credit_cents')::integer, 0))::integer,
        'refund_cents', sum(coalesce((l.e ->> 'refund_cents')::integer, 0))::integer,
        'cash_cents', sum(coalesce((l.e ->> 'cash_cents')::integer, 0))::integer,
        'cash_back_cents', sum(coalesce((l.e ->> 'cash_back_cents')::integer, 0))::integer,
        'cash_credit_cents', sum(coalesce((l.e ->> 'cash_credit_cents')::integer, 0))::integer,
        'cash_kept_cents', sum(coalesce((l.e ->> 'cash_kept_cents')::integer, 0))::integer) as person
      from jsonb_array_elements(v_plan -> 'lines') with ordinality as l(e, n)
      where l.e ->> 'share_id' is not null or l.e ->> 'move_charge_id' is not null
      group by l.e ->> 'profile_id'
    ) x), '[]'::jsonb);
  return v_plan || jsonb_build_object('people', v_people) || jsonb_build_object(
    'guarantee_hold_placed',
    p_scope <> 'my_spot' and exists (
      select 1 from public.booking_guarantees g
      where g.booking_id = p_booking_id and g.status = 'held'),
    -- QA 24 November (T5): the amount of each held guarantee this releases,
    -- so the sheet names the captain's guarantee hold with the server's amount.
    'guarantee_hold_cents',
    case when p_scope = 'my_spot' then 0 else coalesce((
      select sum(g.amount_cents)::integer from public.booking_guarantees g
      where g.booking_id = p_booking_id and g.status = 'held'
        and g.id in (select (l ->> 'guarantee_id')::uuid from jsonb_array_elements(v_plan -> 'lines') l
                     where l ->> 'action' = 'release' and l ->> 'guarantee_id' is not null)), 0) end)
  || case when p_scope = 'venue' then jsonb_build_object(
       'venue_stripe_fee_cents', coalesce((
         -- One capture fee per line, as cancellation_venue_payable reads it.
         select sum((select m.stripe_fee_cents from public.money_ledger m
                     where m.kind = 'capture' and m.stripe_id = l ->> 'stripe_intent_id'
                     limit 1))
         from jsonb_array_elements(v_plan -> 'lines') l
         where l ->> 'window' = 'venue'
           and l ->> 'stripe_intent_id' is not null
           and l ->> 'share_id' is not null
           and (l ->> 'paid_cents')::integer > 0
           and not exists (select 1 from public.venue_payables vp
                           where vp.share_id = (l ->> 'share_id')::uuid
                             and vp.reason = 'venue_cancelled_stripe_fee')), 0)::integer)
     else '{}'::jsonb end;
end;
$$;
