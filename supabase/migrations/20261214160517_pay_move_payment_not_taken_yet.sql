-- Changing a booking's format while the booker's card payment is only held
-- (Android retest, 14 December, item 7). Spec 13 ("Moving bookings, refunds
-- until kickoff and phone numbers", section 5) allows a format change only
-- once the booker's payment is taken. A card payment held in its free hour
-- is taken at the end of it, so that refusal is temporary: it is now
-- payment_not_taken_yet, with the time the payment is taken (HH:MM, Cyprus
-- time) for the dashboard to show:
--   - booking_move_check: payment_taken_at;
--   - booking_move: the refusal's detail.
-- Paid with venue credit, not paid, or anything else stays not_paid_by_card.
--
-- booking_move_format_refusal, booking_move_check and booking_move are as in
-- 20261213185703_pay_move_format.sql, with this migration's changes marked.

-- When the booker's card payment, only held, is taken: HH:MM in Cyprus, or
-- null when it isn't a card payment (no venue credit) waiting to be taken.
create or replace function public.booking_move_payment_taken_at(p_booking_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
begin
  v_share := public.booking_booker_share(p_booking_id);
  if v_share.id is null or v_share.status <> 'authorized' or v_share.payment_method is distinct from 'card'
     or coalesce(v_share.credit_cents, 0) > 0 or v_share.stripe_payment_intent_id is null or v_share.amount_cents <= 0
     or v_share.capture_due_at is null then
    return null;
  end if;
  return to_char(v_share.capture_due_at at time zone 'Asia/Nicosia', 'HH24:MI');
end;
$$;

revoke all on function public.booking_move_payment_taken_at(uuid) from public, anon, authenticated;
grant execute on function public.booking_move_payment_taken_at(uuid) to service_role;

-- Why p_booking can't change to p_to_format on p_pitch_ids, or null.
create or replace function public.booking_move_format_refusal(p_booking public.venue_bookings, p_to_format text,
                                                              p_pitch_ids uuid[], p_day date, p_start time, p_end time)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_amounts jsonb;
begin
  if p_booking.booking_type <> 'user_booking' or p_booking.payment_mode is distinct from 'pay_all'
     or p_booking.booking_kind in ('half', 'la_rouleta') then
    return 'same_format_only';
  end if;
  if not p_booking.no_credit_refunds then
    return 'old_cancellation_policy';
  end if;
  if not (
    (cardinality(p_pitch_ids) = 1 and exists (
       select 1 from public.pitches p where p.id = p_pitch_ids[1] and p_to_format = any (p.formats)))
    or exists (
       select 1 from public.pitch_combinations c
       where c.venue_id = p_booking.venue_id and c.format = p_to_format
         and c.pitch_ids @> p_pitch_ids and c.pitch_ids <@ p_pitch_ids)
  ) then
    return 'format_not_on_pitches';
  end if;
  if p_booking.switched_at is not null or exists (
       select 1 from public.booking_format_moves m
       where m.booking_id = p_booking.id and m.status in ('moved', 'refund_due', 'refunded')) then
    return 'already_switched';
  end if;
  -- Retest 14 December: held by card, taken at the end of its free hour.
  if public.booking_move_payment_taken_at(p_booking.id) is not null then
    return 'payment_not_taken_yet';
  end if;
  v_share := public.booking_booker_share(p_booking.id);
  if v_share.id is null or v_share.status <> 'paid' or v_share.payment_method is distinct from 'card'
     or coalesce(v_share.credit_cents, 0) > 0 or v_share.stripe_payment_intent_id is null or v_share.amount_cents <= 0 then
    return 'not_paid_by_card';
  end if;
  v_amounts := public.booking_move_format_amounts(p_booking, v_share, p_to_format, p_day, p_start, p_end);
  if v_amounts is null then
    return 'no_price';
  end if;
  if (v_amounts ->> 'direction' = 'bigger' and (v_amounts ->> 'charge_cents')::integer <= 0)
     or (v_amounts ->> 'direction' = 'smaller' and (v_amounts ->> 'refund_cents')::integer < 0) then
    return 'price_difference';
  end if;
  if v_amounts ->> 'direction' = 'smaller'
     and public.booking_spots_taken(p_booking.id) > (v_amounts ->> 'to_capacity')::integer then
    return 'remove_players_first';
  end if;
  return null;
end;
$$;

revoke all on function public.booking_move_format_refusal(public.venue_bookings, text, uuid[], date, time, time)
  from public, anon, authenticated;
grant execute on function public.booking_move_format_refusal(public.venue_bookings, text, uuid[], date, time, time)
  to service_role;

create or replace function public.booking_move_check(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[],
                                                     p_format text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_current uuid[];
  v_to_format text;
  v_change jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, p_format, now());
  select array_agg(bp.pitch_id order by p.sort_order, p.name, p.id) into v_current
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
  where bp.booking_id = p_booking_id;
  if p_pitch_ids is not null and cardinality(p_pitch_ids) > 0 then
    v_to_format := public.booking_move_target_format(v_booking, p_pitch_ids, p_format);
  end if;
  if v_to_format is distinct from v_booking.format and v_to_format is not null and p_day is not null and p_start is not null
     and v_booking.payment_mode = 'pay_all' and public.booking_move_end(v_booking, p_day, p_start) is not null then
    v_change := public.booking_move_format_amounts(v_booking, public.booking_booker_share(p_booking_id), v_to_format,
                                                   p_day, p_start, public.booking_move_end(v_booking, p_day, p_start));
  end if;
  return jsonb_build_object(
    'ok', v_reason is null,
    'reason', v_reason,
    -- Retest 14 December: when the booker's held card payment is taken.
    'payment_taken_at', case when v_reason = 'payment_not_taken_yet'
                             then public.booking_move_payment_taken_at(p_booking_id) end,
    'booking_id', v_booking.id,
    'from', public.booking_move_slot_json(v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_current),
    'to', public.booking_move_slot_json(p_day, p_start, public.booking_move_end(v_booking, p_day, p_start),
                                        array(select x from unnest(p_pitch_ids) x
                                              join public.pitches p on p.id = x and p.venue_id = v_booking.venue_id
                                              order by p.sort_order, p.name, p.id)),
    'format_change', v_change);
end;
$$;

revoke all on function public.booking_move_check(uuid, date, time, uuid[], text) from public, anon;
grant execute on function public.booking_move_check(uuid, date, time, uuid[], text) to authenticated, service_role;

create or replace function public.booking_move(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[],
                                               p_format text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_to_format text;
  v_end time;
  v_from uuid[];
  v_to uuid[];
  v_share public.booking_payment_shares;
  v_amounts jsonb;
  v_change public.booking_format_moves;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check the caller with a plain read first, then lock the
  -- venue (as book_slot does, so no booking can take the target meanwhile)
  -- and the booking with its money.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  perform 1 from public.venues where id = v_booking.venue_id for update;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = p_booking_id for update;
  perform 1 from public.booking_format_moves where booking_id = p_booking_id for update;

  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, p_format, now());
  -- Retest 14 December: when the booker's held card payment is taken, as the detail.
  if v_reason = 'payment_not_taken_yet' then
    raise exception '%', v_reason using detail = public.booking_move_payment_taken_at(p_booking_id);
  end if;
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  v_to_format := public.booking_move_target_format(v_booking, p_pitch_ids, p_format);
  if v_to_format = v_booking.format then
    return public.booking_move_apply(p_booking_id, p_day, p_start, p_pitch_ids, auth.uid(), null)
           || jsonb_build_object('status', 'moved', 'format_change', null);
  end if;

  -- Format change.
  v_end := public.booking_move_end(v_booking, p_day, p_start);
  v_share := public.booking_booker_share(p_booking_id);
  v_amounts := public.booking_move_format_amounts(v_booking, v_share, v_to_format, p_day, p_start, v_end);
  select coalesce(array_agg(bp.pitch_id order by p.sort_order, p.name, p.id), '{}') into v_from
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking_id;
  v_to := array(select p.id from public.pitches p where p.id = any (p_pitch_ids) order by p.sort_order, p.name, p.id);

  insert into public.booking_format_moves (
    booking_id, share_id, requested_by, direction, from_format, from_capacity, from_amount_cents,
    to_day, to_start_time, to_end_time, to_pitch_ids, to_format, to_capacity, to_amount_cents,
    amount_cents, fee_cents, status, pay_by, next_attempt_at)
  values (
    p_booking_id, v_share.id, auth.uid(), v_amounts ->> 'direction', v_booking.format, v_booking.capacity,
    v_booking.amount_cents, p_day, p_start, v_end, v_to, v_to_format, (v_amounts ->> 'to_capacity')::integer,
    (v_amounts ->> 'new_price_cents')::integer,
    case when v_amounts ->> 'direction' = 'bigger' then (v_amounts ->> 'charge_cents')::integer
         else (v_amounts ->> 'refund_cents')::integer end,
    case when v_amounts ->> 'direction' = 'bigger' then (v_amounts ->> 'fee_cents')::integer else 0 end,
    case when v_amounts ->> 'direction' = 'bigger' then 'charging'
         when (v_amounts ->> 'refund_cents')::integer > 0 then 'refund_due' else 'refunded' end,
    case when v_amounts ->> 'direction' = 'bigger' then now() + public.rule_payment_window() end,
    now())
  returning * into v_change;

  if v_change.direction = 'bigger' then
    -- The charge is run-payment-jobs'; the booking moves when it's paid.
    return jsonb_build_object(
      'booking_id', p_booking_id,
      'move_id', v_change.id,
      'status', 'awaiting_payment',
      'pay_by', v_change.pay_by,
      'from', public.booking_move_slot_json(v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_from),
      'to', public.booking_move_slot_json(p_day, p_start, v_end, v_to),
      'format_change', v_amounts);
  end if;

  v_result := public.booking_move_apply(p_booking_id, p_day, p_start, p_pitch_ids, auth.uid(), v_change.id);
  perform public.booking_move_format_settle(v_change);
  if v_change.status = 'refunded' then
    update public.booking_format_moves set done_at = now() where id = v_change.id;
  end if;
  return v_result || jsonb_build_object('status', 'moved', 'format_change', v_amounts);
end;
$$;

revoke all on function public.booking_move(uuid, date, time, uuid[], text) from public, anon;
grant execute on function public.booking_move(uuid, date, time, uuid[], text) to authenticated, service_role;
