-- D1: the demo venue never shows anything to pay (docs/specs/13-payments-bookings.md
-- "Demo venue", decided by Panos 1 December: no cash prompt, tick,
-- collection, top-up, debt, refund, credit, payout or ledger row, and no
-- Stripe call of any kind there). Bug (Panos, 6 December): after a game at
-- the demo venue, Home and Payments > Debt and credit offered "Pay EUR 60.00
-- by card" for the unticked cash (my_owed's cash_unpaid), and paying failed.
--
--   * my_owed: no item of any kind for the demo venue, in every branch
--     (card_failed, payment_due, cash_unpaid, and the debts with their total).
--     It is the only source of the Home owed banner and of Debt and credit's
--     list (my_payment_activity lists venue_debts rows, which are never made
--     at the demo venue).
--   * plan_debt_payment (pay-owed, step 1) refuses a demo-venue debt with
--     demo_not_available, before any Stripe call, as plan_cash_payment does
--     since 20261201170000_pay_demo_venue.
--
-- Re-created from their latest definitions, word for word apart from the
-- change (diffs in the PR): my_owed (20261117090200_pay_booking_detail_cash),
-- plan_debt_payment (20261110190002_pay_collection_debt). Same signatures, so
-- their grants stay (my_owed: authenticated; plan_debt_payment: service_role).

-- ---- Re-created: my_owed --------------------------------------------------------------------

-- Change: not public.venue_is_demo(...) in each branch.
create or replace function public.my_owed()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  return jsonb_build_object(
    'blocked', public.profile_has_debt(v_uid),
    'debt_cents', coalesce((select sum(d.amount_cents) from public.venue_debts d
                            where d.profile_id = v_uid and d.settled_at is null
                              and not public.venue_is_demo(d.venue_id)
                              and not exists (select 1 from public.venue_bookings db
                                              where db.id = d.booking_id and public.venue_is_demo(db.venue_id))), 0),
    'debts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'debt_id', d.id, 'owed_to', d.owed_to, 'venue_id', d.venue_id, 'venue_name', v.name,
               'booking_id', d.booking_id, 'amount_cents', d.amount_cents, 'reason', d.reason,
               'created_at', d.created_at)
             order by d.created_at, d.id)
      from public.venue_debts d
      left join public.venues v on v.id = d.venue_id
      where d.profile_id = v_uid and d.settled_at is null
        and not public.venue_is_demo(d.venue_id)
        and not exists (select 1 from public.venue_bookings db
                        where db.id = d.booking_id and public.venue_is_demo(db.venue_id))), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(x.item order by x.kickoff, x.kind)
      from (
        select 'card_failed' as kind, public.booking_kickoff_at(b.booking_day, b.start_time) as kickoff,
               jsonb_build_object('kind', 'card_failed', 'booking_id', b.id, 'share_id', null,
                                  'venue_name', v.name, 'booking_day', b.booking_day, 'start_time', b.start_time,
                                  'amount_cents', g.amount_cents) as item
        from public.booking_guarantees g
        join public.venue_bookings b on b.id = g.booking_id
        join public.venues v on v.id = b.venue_id
        where g.profile_id = v_uid and g.status = 'failed' and b.status <> 'cancelled'
          and not public.venue_is_demo(b.venue_id)
          and now() < public.booking_kickoff_at(b.booking_day, b.start_time)
        union all
        select 'payment_due', public.booking_kickoff_at(b.booking_day, b.start_time),
               jsonb_build_object('kind', 'payment_due', 'booking_id', b.id, 'share_id', s.id,
                                  'venue_name', v.name, 'booking_day', b.booking_day, 'start_time', b.start_time,
                                  'amount_cents', s.amount_cents)
        from public.booking_payment_shares s
        join public.venue_bookings b on b.id = s.booking_id
        join public.venues v on v.id = b.venue_id
        where s.profile_id = v_uid and s.status = 'pending' and b.payment_mode is not null
          and not public.venue_is_demo(b.venue_id)
          and now() < public.booking_kickoff_at(b.booking_day, b.start_time)
          and (b.status = 'confirmed'
               or (b.status = 'pending_payment' and s.is_booker and now() <= public.booking_payment_window_ends_at(b)))
        union all
        select 'cash_unpaid', public.booking_kickoff_at(b.booking_day, b.start_time),
               jsonb_build_object('kind', 'cash_unpaid', 'booking_id', b.id, 'share_id', s.id,
                                  'venue_name', v.name, 'booking_day', b.booking_day, 'start_time', b.start_time,
                                  'amount_cents', (select a.due_pitch_cents from public.collection_amounts(b.id) a
                                                   where a.share_id = s.id),
                                  'payment_mode', b.payment_mode,
                                  'booker_name', public.profile_display_name(b.created_by),
                                  'is_booker', b.created_by = v_uid)
        from public.booking_payment_shares s
        join public.venue_bookings b on b.id = s.booking_id
        join public.venues v on v.id = b.venue_id
        where s.profile_id = v_uid and s.payment_method = 'cash' and s.status in ('authorized', 'paid')
          and s.cash_received_at is null and b.status <> 'cancelled'
          and not public.venue_is_demo(b.venue_id)
          and now() >= public.booking_ends_at(b.booking_day, b.end_time)
          and not public.collection_is_due(b)
          and not exists (select 1 from public.booking_collections c where c.booking_id = b.id)
      ) x), '[]'::jsonb)
  );
end;
$$;

-- ---- Re-created: plan_debt_payment ----------------------------------------------------------

-- Change: a debt at the demo venue (by its venue or its booking's) is refused.
create or replace function public.plan_debt_payment(p_debt_id uuid, p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_debt public.venue_debts;
begin
  select * into v_debt from public.venue_debts where id = p_debt_id;
  if v_debt.id is null then
    raise exception 'debt_not_found';
  end if;
  if v_debt.profile_id is distinct from p_profile_id then
    raise exception 'not_your_debt';
  end if;
  if v_debt.settled_at is not null then
    raise exception 'debt_settled';
  end if;
  -- D1 (spec 13 "Demo venue"): no Stripe call there, so never paid by card.
  if public.venue_is_demo(v_debt.venue_id)
     or public.venue_is_demo((select b.venue_id from public.venue_bookings b where b.id = v_debt.booking_id)) then
    raise exception 'demo_not_available';
  end if;
  return jsonb_build_object(
    'kind', 'debt',
    'debt_id', v_debt.id,
    'booking_id', v_debt.booking_id,
    'owed_to', v_debt.owed_to,
    'venue_id', v_debt.venue_id,
    'amount_cents', v_debt.amount_cents,
    'venue_cents', v_debt.venue_cents,
    'futty_cents', v_debt.futty_cents,
    'stripe_payment_intent_id', v_debt.stripe_payment_intent_id,
    'stripe_customer_id', (select stripe_customer_id from public.profiles where id = p_profile_id)
  );
end;
$$;
