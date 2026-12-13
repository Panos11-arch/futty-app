-- booking_moved's values in the "Dy DD Mon" date style (Anghelo, 13 December).
-- The words for booking_moved print the short date padded in English
-- ("Sun 06 Dec"), as booking_invite and the other 'Dy DD Mon' types do, and the
-- drift guard compares the stored English with them word for word. So the stored
-- body uses 'Dy DD Mon', and the dates are game_padday (the new day) and
-- was_padday (the day before the move), in place of game_fullday and was_fullday.
-- Only the notification changes; the move itself is as in 20261213142721_pay_move_bookings.

create or replace function public.booking_move(p_booking_id uuid, p_day date, p_start time, p_pitch_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_reason text;
  v_end time;
  v_from uuid[];
  v_to uuid[];
  v_move public.booking_moves;
  v_kickoff timestamptz;
  v_collect timestamptz;
  v_guarantee public.booking_guarantees;
  v_due timestamptz;
  v_profile uuid;
  v_pitches text;
  v_was public.venue_bookings;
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

  v_reason := public.booking_move_refusal_at(v_booking, p_day, p_start, p_pitch_ids, now());
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;
  v_was := v_booking;
  v_end := public.booking_move_end(v_booking, p_day, p_start);
  select coalesce(array_agg(bp.pitch_id order by p.sort_order, p.name, p.id), '{}') into v_from
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id where bp.booking_id = p_booking_id;
  v_to := array(select p.id from public.pitches p where p.id = any (p_pitch_ids) order by p.sort_order, p.name, p.id);

  insert into public.booking_moves (booking_id, moved_by, from_day, from_start_time, from_end_time, from_pitch_ids,
                                    to_day, to_start_time, to_end_time, to_pitch_ids)
  values (p_booking_id, auth.uid(), v_booking.booking_day, v_booking.start_time, v_booking.end_time, v_from,
          p_day, p_start, v_end, v_to)
  returning * into v_move;

  -- The pitches first, at the new time, then the booking (its trigger then
  -- finds them already there).
  delete from public.booking_pitches where booking_id = p_booking_id;
  begin
    insert into public.booking_pitches (booking_id, pitch_id, slot)
    select p_booking_id, unnest(v_to), public.booking_slot_range(p_day, p_start, v_end);
  exception when exclusion_violation then
    raise exception 'slot_taken';
  end;
  begin
    update public.venue_bookings
    set booking_day = p_day, start_time = p_start, end_time = v_end, pitches = cardinality(v_to)
    where id = p_booking_id
    returning * into v_booking;
  exception when unique_violation then
    raise exception 'duplicate_booking';
  end;

  v_kickoff := public.booking_kickoff_at(p_day, p_start);
  v_collect := public.booking_ends_at(p_day, v_end) + public.rule_collection_delay();

  -- A payment only held is taken at the end of its free hour, counted from
  -- the new kickoff's cutoff.
  update public.booking_payment_shares s
  set capture_due_at = public.money_capture_due_at(s.held_at, v_kickoff, make_interval(hours => v_booking.refund_cutoff_hours))
  where s.booking_id = p_booking_id and s.status = 'authorized' and s.held_at is not null
    and s.capture_method is distinct from 'immediate';
  -- An invited player pays before kickoff.
  update public.booking_payment_shares s
  set pay_by = least(s.pay_by, public.booking_invite_closes_at(v_booking))
  where s.booking_id = p_booking_id and s.status = 'pending' and s.pay_by is not null;

  -- The booker's guarantee: held 3 days before the new kickoff. A hold
  -- already placed stays when the new kickoff is within 3 days and the hold
  -- lasts until collection; otherwise it is released and placed again.
  for v_guarantee in
    select * from public.booking_guarantees
    where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed', 'held')
  loop
    v_due := public.money_guarantee_hold_due_at(v_booking.created_at, v_kickoff);
    if v_guarantee.status = 'held' then
      if v_kickoff > now() + public.rule_guarantee_hold_lead()
         or v_guarantee.held_at + public.rule_card_hold() < v_collect then
        if v_guarantee.stripe_payment_intent_id is not null
           and not exists (select 1 from public.money_releases r
                           where r.stripe_intent_id = v_guarantee.stripe_payment_intent_id and r.status = 'pending') then
          insert into public.money_releases (booking_id, guarantee_id, stripe_intent_id, reason)
          values (p_booking_id, v_guarantee.id, v_guarantee.stripe_payment_intent_id, 'booking_moved');
        end if;
        update public.booking_guarantees
        set status = 'scheduled', stripe_payment_intent_id = null, held_at = null,
            hold_due_at = v_due, next_attempt_at = v_due, last_error = null
        where id = v_guarantee.id;
      end if;
    elsif v_guarantee.status = 'failed' then
      update public.booking_guarantees
      set hold_due_at = v_due, next_attempt_at = greatest(coalesce(next_attempt_at, v_due), v_due)
      where id = v_guarantee.id;
    else
      update public.booking_guarantees
      set hold_due_at = v_due, next_attempt_at = case when status = 'scheduled' then v_due else next_attempt_at end
      where id = v_guarantee.id;
    end if;
  end loop;

  -- Everyone on an app booking, and everyone invited who hasn't answered.
  -- Anghelo writes the words and the push from the values.
  if v_booking.booking_type = 'user_booking' then
    v_pitches := public.pitch_choice_label(v_to);
    for v_profile in
      select v_booking.created_by
      union
      select s.profile_id from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid', 'covered')
      union
      select sd.captain_id from public.booking_sides sd where sd.booking_id = p_booking_id and sd.left_at is null
      union
      select i.invited_profile_id from public.invites i
      where i.booking_id = p_booking_id and i.kind = 'booking' and i.status = 'pending'
    loop
      continue when v_profile is null;
      perform public.send_notification(v_profile, 'booking_moved', jsonb_build_object(
        'title', 'Your booking was moved',
        'body', format('Your booking was moved: %s, %s, %s', to_char(p_day, 'Dy DD Mon'), to_char(p_start, 'HH24:MI'),
                       v_pitches),
        'bookingId', p_booking_id,
        'venueId', v_booking.venue_id,
        'moveId', v_move.id,
        'words', 'values',
        'pitches', v_pitches,
        'was_padday', to_char(v_was.booking_day, 'YYYY-MM-DD'),
        'was_time', to_char(v_was.start_time, 'HH24:MI'),
        'was_pitches', public.pitch_choice_label(v_from))
        || (public.booking_label_values(v_booking) - 'game_fullday')
        || jsonb_build_object('game_padday', to_char(p_day, 'YYYY-MM-DD')));
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'move_id', v_move.id,
    'from', public.booking_move_slot_json(v_move.from_day, v_move.from_start_time, v_move.from_end_time, v_from),
    'to', public.booking_move_slot_json(p_day, p_start, v_end, v_to));
end;
$$;

revoke all on function public.booking_move(uuid, date, time, uuid[]) from public, anon;
grant execute on function public.booking_move(uuid, date, time, uuid[]) to authenticated, service_role;
