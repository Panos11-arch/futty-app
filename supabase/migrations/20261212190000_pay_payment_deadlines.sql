-- Android re-check, 12 December (N1, N2, N3): the 15-minute payment window
-- (spec 13, "When money is held and taken" rule 5; "Every player who accepts
-- has 15 minutes") is shown wherever an unpaid booking or share appears, from
-- the deadline the server holds, and a payment that ran out says so.
--
--   * share_pay_by(share, booking): when a share still waiting for payment
--     must be paid. The booker of a booking still waiting for payment:
--     booking_payment_window_ends_at. Any other pending share: its pay_by
--     (S20A; null when it has none). Not pending: null.
--   * booking_payment_shares.payment_expired_at: set when a pending share is
--     cancelled after its deadline passed (expire_unpaid_booking and the
--     money release after it for the booker; booking_player_lapse_due for an
--     invited card player). A BEFORE UPDATE trigger sets it, so none of those
--     functions changes. Shares cancelled for any other reason keep null.
--   * my_owed: each payment_due item gains pay_by (share_pay_by) and
--     is_booker (the share's), so the expiry names the booking or the spot. Re-created
--     from 20261206104152_pay_d1_demo_nothing_owed.sql, word for word apart
--     from that field. Same signature, so its grant stays.
--   * my_share_payment(p_booking_id): the caller's own share in a booking,
--     picked as booking_detail picks `me`: its status, its deadline and
--     whether it expired unpaid. The pay screen asks it before opening
--     Stripe's sheet and again after the sheet fails.
--
-- No amount, rule or time limit is new: the deadlines are the ones every
-- function already applies.

alter table public.booking_payment_shares add column payment_expired_at timestamptz;
comment on column public.booking_payment_shares.payment_expired_at is
  'When this share was cancelled because its 15-minute payment window ran out unpaid; null otherwise.';

-- ---- share_pay_by ----------------------------------------------------------------------------

create function public.share_pay_by(p_share public.booking_payment_shares, p_booking public.venue_bookings)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
           when p_share.status is distinct from 'pending' then null
           when p_share.is_booker and p_booking.payment_mode is not null and p_booking.status = 'pending_payment'
             then public.booking_payment_window_ends_at(p_booking)
           else p_share.pay_by
         end;
$$;

revoke all on function public.share_pay_by(public.booking_payment_shares, public.venue_bookings) from public, anon, authenticated;
grant execute on function public.share_pay_by(public.booking_payment_shares, public.venue_bookings) to service_role;

-- ---- payment_expired_at ----------------------------------------------------------------------

create function public.booking_shares_mark_payment_expired()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
begin
  if old.status = 'pending' and new.status = 'cancelled' and new.payment_expired_at is null then
    -- An invited card player's 15 minutes (pay_by is cleared in the same update).
    if old.pay_by is not null and now() >= old.pay_by then
      new.payment_expired_at := now();
    elsif old.is_booker then
      select * into v_booking from public.venue_bookings where id = old.booking_id;
      if v_booking.payment_mode is not null and v_booking.status in ('pending_payment', 'cancelled')
         and now() > public.booking_payment_window_ends_at(v_booking) then
        new.payment_expired_at := now();
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger booking_shares_mark_payment_expired
before update of status on public.booking_payment_shares
for each row execute function public.booking_shares_mark_payment_expired();

revoke all on function public.booking_shares_mark_payment_expired() from public, anon, authenticated;
grant execute on function public.booking_shares_mark_payment_expired() to service_role;

-- ---- my_share_payment ------------------------------------------------------------------------

create function public.my_share_payment(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  -- The same share booking_detail shows as `me`.
  select * into v_share from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = v_uid
  order by (status not in ('cancelled', 'refunded')) desc, created_at desc
  limit 1;
  if v_booking.id is null or v_share.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'share_id', v_share.id,
    'status', v_share.status,
    'pay_by', public.share_pay_by(v_share, v_booking),
    'expired', v_share.status = 'cancelled' and v_share.payment_expired_at is not null);
end;
$$;

revoke all on function public.my_share_payment(uuid) from public, anon;
grant execute on function public.my_share_payment(uuid) to authenticated, service_role;

-- ---- Re-created: my_owed --------------------------------------------------------------------

-- Change: 'pay_by' and 'is_booker' on each payment_due item.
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
                                  'amount_cents', s.amount_cents,
                                  -- Re-check N2: when it must be paid.
                                  'pay_by', public.share_pay_by(s, b),
                                  'is_booker', s.is_booker)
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
