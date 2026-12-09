-- N4c-1d: notifications for bookings, opponents and Gipedo Pano in the
-- player's language (no money; the types with an amount are N4c-1e's).
--
-- Each converted writer keeps storing today's English in title and body and
-- adds its values and the marker "words": "values" to data (#420's pattern).
-- The inbox (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words in the reader's language.
--
-- Converted here: booking_spot_released, booking_spot_lapsed,
-- venue_closed_new_bookings, booking_pitch_moved, booking_slot (direct
-- insert, no push), booking_invite, opposition_invite, opposition_found,
-- opposition_left, opposition_lapsed, opponent_none_left, opponent_matched,
-- opponent_pay_now, opponent_search_resumed, opponent_search_stopped,
-- saved_search_match, gipedo_opponent_left, gipedo_pulled_out.
-- Left for N4c-1e (they carry amounts): no_opponent (no_opponent_play_words)
-- and booking_switched (switch_notice_body, cancellation_refund_words).
--
-- Each writer below is re-created from its latest definition, word for word
-- apart from the lines marked N4c-1d. No signature changes.

-- ---- Helpers --------------------------------------------------------------

-- The values of booking_label ('%s on %s at %s': venue, 'FMDay DD Mon',
-- HH24:MI): the venue, the booking's Cyprus day (booking_day is already the
-- Cyprus date) shown as 'FMDay DD Mon' ({game_fullday}), and the start time.
-- N4c-1e reuses it.
create function public.booking_label_values(p_booking public.venue_bookings)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'venue', (select v.name from public.venues v where v.id = p_booking.venue_id),
    'game_fullday', to_char(p_booking.booking_day, 'YYYY-MM-DD'),
    'time', to_char(p_booking.start_time, 'HH24:MI'));
$$;

revoke all on function public.booking_label_values(public.venue_bookings) from public, anon, authenticated;
grant execute on function public.booking_label_values(public.venue_bookings) to service_role;

-- A duration as whole minutes, with rule_duration_words's rounding; the words
-- ("2 hours", "90 minutes") are built from it as rule_duration_words writes them.
create function public.rule_duration_minutes(p_duration interval)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (extract(epoch from p_duration) / 60)::integer;
$$;

revoke all on function public.rule_duration_minutes(interval) from public, anon, authenticated;
grant execute on function public.rule_duration_minutes(interval) to service_role;

-- ---- The writers ----------------------------------------------------------

-- cancel_booking_internal_modes: latest definition in 20261209120000_pay_la_rouleta.sql
CREATE OR REPLACE FUNCTION public.cancel_booking_internal_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_expected_quote text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_venue_name text;
  v_plan jsonb;
  v_line jsonb;
  v_row public.booking_cancellation_lines;
  v_cancellation_id uuid;
  v_fee_id uuid;
  v_status text;
  v_work boolean;
  v_pm text;
  v_who text;
  v_body text;
  v_profile uuid;
  v_side_id uuid;                              -- B1c fix: the side this cancel ends
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  -- A walk-in or phone booking is never an app booking.
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.id is not null and v_booking.payment_mode is null then
    return jsonb_build_object('legacy', true);
  end if;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = p_booking_id for update;
  perform 1 from public.booking_cancellation_lines where booking_id = p_booking_id and work = 'pending' for update;

  v_plan := public.cancellation_plan(p_booking_id, p_scope, p_profile_id, now());
  if p_expected_quote is null then
    raise exception 'quote_required';
  end if;
  if v_plan ->> 'quote' is distinct from p_expected_quote then
    raise exception 'quote_changed';
  end if;

  -- B1c fix: on a half pitch a captain's cancel is his side's (the plan's
  -- side, still in the game: the booking row is locked above, so it can't be
  -- relabelled in between). Each side cancels once; the booking once.
  if p_scope = 'whole_team' and v_plan ->> 'side' is not null then
    select id into v_side_id from public.booking_sides
    where booking_id = p_booking_id and side = v_plan ->> 'side' and left_at is null;
  end if;

  insert into public.booking_cancellations (booking_id, scope, cancelled_by, quote, plan, side_id)
  values (p_booking_id, p_scope, p_profile_id, v_plan ->> 'quote', v_plan, v_side_id)
  returning id into v_cancellation_id;

  for v_line in select * from jsonb_array_elements(v_plan -> 'lines') loop
    v_work := case v_line ->> 'action'
      when 'release' then v_line ->> 'stripe_intent_id' is not null
      when 'keep' then (v_line ->> 'needs_capture')::boolean
      when 'keep_and_credit' then (v_line ->> 'needs_capture')::boolean
      when 'refund_choice' then true
      -- P1a: a card refund (or a capture first), or credit going back.
      when 'keep_and_refund' then (v_line ->> 'needs_capture')::boolean or (v_line ->> 'refund_cents')::integer > 0
      when 'refund' then true
      else false end;

    if p_scope = 'venue' and v_line ->> 'share_id' is not null then
      update public.booking_cancellation_lines
      set work = 'done', outcome = 'superseded', done_at = now()
      where share_id = (v_line ->> 'share_id')::uuid and work = 'pending' and action in ('keep', 'keep_and_credit');
    end if;

    insert into public.booking_cancellation_lines (
      cancellation_id, booking_id, share_id, guarantee_id, profile_id, venue_id, is_booker, "window", action,
      paid_cents, fee_cents, credit_used_cents, value_cents, kept_cents, credit_cents, refund_cents, needs_capture,
      stripe_intent_id, reason, work, next_attempt_at, choose_by, cash_cents, cash_back_cents, cash_credit_cents, other_half_id,
      cash_kept_cents)
    values (
      v_cancellation_id, p_booking_id, (v_line ->> 'share_id')::uuid, (v_line ->> 'guarantee_id')::uuid,
      (v_line ->> 'profile_id')::uuid, v_booking.venue_id, (v_line ->> 'is_booker')::boolean, v_line ->> 'window',
      v_line ->> 'action', (v_line ->> 'paid_cents')::integer, (v_line ->> 'fee_cents')::integer,
      (v_line ->> 'credit_used_cents')::integer, (v_line ->> 'value_cents')::integer, (v_line ->> 'kept_cents')::integer,
      (v_line ->> 'credit_cents')::integer, (v_line ->> 'refund_cents')::integer, (v_line ->> 'needs_capture')::boolean,
      v_line ->> 'stripe_intent_id', p_scope || '_' || (v_line ->> 'action'),
      case when v_work then 'pending' else 'none' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice()
           -- P1a: nothing waits for a choice; refunds are due at once.
           when v_line ->> 'action' in ('refund', 'keep_and_refund') then now()
           when v_work then now() + interval '2 minutes' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice() end,
      coalesce((v_line ->> 'cash_cents')::integer, 0), coalesce((v_line ->> 'cash_back_cents')::integer, 0),
      coalesce((v_line ->> 'cash_credit_cents')::integer, 0), (v_line ->> 'other_half_id')::uuid,
      coalesce((v_line ->> 'cash_kept_cents')::integer, 0))
    returning * into v_row;

    if v_row.guarantee_id is not null then
      update public.booking_guarantees set status = 'cancelled', next_attempt_at = null where id = v_row.guarantee_id;
      continue;
    end if;

    -- P1a: keep_and_refund is a middle-window cancel, as keep_and_credit
    -- (partly kept, the rest given back); refund waits for its refund.
    v_status := case v_row.action
      when 'none' then 'cancelled' when 'release' then 'cancelled' when 'keep' then 'forfeited'
      when 'keep_and_credit' then 'credited' when 'refund_choice' then 'refund_due'
      when 'keep_and_refund' then 'credited' when 'refund' then 'refund_due' end;
    -- La Rouleta (P4a): €0.50 taken from a hold in window 2 is a middle-window
    -- cancel (the rest released), not a forfeited share.
    if v_booking.booking_kind = 'la_rouleta' and v_row.action = 'keep' and v_row."window" = 'middle' then
      v_status := 'credited';
    end if;
    update public.booking_payment_shares set status = v_status where id = v_row.share_id;
    if not v_row.needs_capture then
      -- P1a: under the new policy nothing becomes credit.
      if v_booking.no_credit_refunds then
        perform public.cancellation_settle_refund_line(v_row);
      else
        perform public.cancellation_issue_credit(v_row, p_scope);
      end if;
    end if;
    -- Ticked cash a card player would get back: the venue hands it back
    -- (once; a reversing cash_received row). P1a: only what isn't kept, and
    -- listed for its staff until they tick it as handed back.
    if v_row.cash_back_cents > 0 then
      if v_booking.no_credit_refunds then
        perform public.reverse_cash_received_part(v_row.share_id, v_row.cash_back_cents);
      else
        perform public.reverse_cash_received(v_row.share_id);
      end if;
      insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, cancellation_line_id, reason,
                                               amount_cents)
      values (v_row.venue_id, v_row.booking_id, v_row.share_id, v_row.profile_id, v_row.id, 'cancelled', v_row.cash_back_cents)
      on conflict (share_id, reason) do nothing;
    end if;
  end loop;

  -- B1c: on a half pitch a captain's cancel ends his side; the booking goes
  -- only with its last side.
  if (v_plan ->> 'cancels_booking')::boolean then
    update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  elsif p_scope = 'whole_team' and v_booking.booking_kind = 'la_rouleta' then
    -- La Rouleta (P4a): the captain's team leaves; the other teams play on.
    perform public.la_rouleta_team_left(p_booking_id, p_profile_id, coalesce((v_plan ->> 'team_free')::boolean, false));
  elsif p_scope = 'whole_team' then
    perform public.booking_side_left(p_booking_id, p_profile_id);
  end if;

  if v_plan -> 'booker_fee' <> 'null'::jsonb then
    select coalesce(s.stripe_payment_method_id, g.stripe_payment_method_id) into v_pm
    from public.booking_payment_shares s
    left join public.booking_guarantees g on g.booking_id = s.booking_id and g.profile_id = s.profile_id
    where s.booking_id = p_booking_id and s.profile_id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid;
    insert into public.booking_cancellation_fees (cancellation_id, booking_id, profile_id, players, amount_cents,
      stripe_customer_id, stripe_payment_method_id, next_attempt_at, stop_at)
    values (v_cancellation_id, p_booking_id, (v_plan -> 'booker_fee' ->> 'profile_id')::uuid,
      (v_plan -> 'booker_fee' ->> 'players')::integer,
      (v_plan -> 'booker_fee' ->> 'amount_cents')::integer,
      (select stripe_customer_id from public.profiles where id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid), v_pm,
      now() + interval '2 minutes', (v_plan ->> 'kickoff_at')::timestamptz)
    returning id into v_fee_id;
  end if;

  select name into v_venue_name from public.venues where id = v_booking.venue_id;
  if p_scope = 'my_spot' then
    for v_profile in
      select distinct profile_id from public.booking_payment_shares
      where booking_id = p_booking_id and profile_id <> p_profile_id
        and status in ('pending', 'authorized', 'paid', 'covered')
        -- La Rouleta (P4a): his own team, whose captain can fill the spot.
        and (v_booking.booking_kind is distinct from 'la_rouleta'
             or rouleta_team_id = (select s.rouleta_team_id from public.booking_payment_shares s
                                   where s.booking_id = p_booking_id and s.profile_id = p_profile_id))
    loop
      perform public.send_notification(v_profile, 'booking_spot_released', jsonb_build_object(
        'title', 'A spot opened up',
        'body', format('A player dropped out of your game at %s on %s at %s. Invite someone to fill the spot.',
                       v_venue_name, to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'bookingId', p_booking_id
      -- N4c-1d: the variant and the booking label's values the words are built from.
      ) || jsonb_build_object('words', 'values', 'variant', 'dropped_out') || public.booking_label_values(v_booking));
    end loop;
  else
    v_who := case when p_scope = 'venue' then v_venue_name
                  when v_booking.booking_kind in ('half', 'la_rouleta') then 'Your captain' else 'The booker' end;  -- La Rouleta (P4a)
    for v_row in
      select * from public.booking_cancellation_lines
      where cancellation_id = v_cancellation_id and share_id is not null and profile_id <> p_profile_id
    loop
      v_body := format('%s cancelled your game at %s on %s at %s. ', v_who, v_venue_name,
                       to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI'))
        || case v_row.action
             when 'refund_choice' then format('You get %s back. Choose venue credit within ' || public.rule_duration_words(public.rule_refund_choice()) || ', or it goes back to your card.',
                                              public.money_format_euros(v_row.refund_cents))
             when 'release' then case when v_row.refund_cents > 0 then 'Your payment hold was released, so you won''t be charged.'
                                      else 'You weren''t charged.' end
             -- P1a: back at once, to the card (and the credit that paid), no choice.
             when 'refund' then public.cancellation_refund_words(v_row.paid_cents, v_row.credit_used_cents,
                                                                 v_row.cash_back_cents, v_venue_name)
             -- P1a: the booking's own cutoff.
             when 'keep' then 'It was cancelled less than '
                              || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))
                              || ' before kickoff, so no money goes back.'
             else 'You weren''t charged.'
           end;
      perform public.send_notification(v_row.profile_id, 'booking_cancelled', jsonb_build_object(
        'title', 'Game cancelled',
        'body', v_body,
        'bookingId', p_booking_id,
        'cancellationLineId', v_row.id,
        'action', v_row.action,
        'refundCents', v_row.refund_cents
      ));
    end loop;
  end if;

  return v_plan || jsonb_build_object('cancellation_id', v_cancellation_id, 'fee_id', v_fee_id);
end;
$function$;

-- booking_player_lapse_due: latest definition in 20261128200000_pay_s20a_booking_invites.sql
create or replace function public.booking_player_lapse_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due record;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_captain uuid;
  v_name text;
  v_count integer := 0;
begin
  for v_due in
    select s.id, s.booking_id from public.booking_payment_shares s
    where s.status = 'pending' and s.pay_by is not null and now() >= s.pay_by
    order by s.pay_by, s.id
  loop
    select * into v_booking from public.venue_bookings where id = v_due.booking_id for update;
    select * into v_share from public.booking_payment_shares where id = v_due.id for update;
    if v_share.status <> 'pending' or v_share.pay_by is null or now() < v_share.pay_by then
      continue;
    end if;

    update public.booking_payment_shares set status = 'cancelled', pay_by = null where id = v_share.id;
    if v_share.stripe_payment_intent_id is not null then
      insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
      values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'player_lapsed')
      on conflict (stripe_intent_id) where status = 'pending' do nothing;
    end if;
    update public.invites set status = 'lapsed', responded_at = now()
    where kind = 'booking' and booking_id = v_booking.id and invited_profile_id = v_share.profile_id
      and status = 'accepted';

    perform public.send_notification(v_share.profile_id, 'booking_spot_lapsed', jsonb_build_object(
      'title', 'Your spot was released',
      'body', format('You didn''t pay within %s for %s, so your spot went back to the game.',
                     public.rule_duration_words(public.rule_payment_window()), public.booking_label(v_booking)),
      'bookingId', v_booking.id,
      -- N4c-1d: the values the words are built from.
      'words', 'values', 'window_minutes', public.rule_duration_minutes(public.rule_payment_window()))
      || public.booking_label_values(v_booking));
    v_captain := coalesce((select s.captain_id from public.booking_sides s
                           where s.booking_id = v_booking.id and s.side = v_share.side), v_booking.created_by);
    select coalesce(username, full_name, 'A player') into v_name from public.profiles where id = v_share.profile_id;
    if v_captain is not null and v_captain <> v_share.profile_id then
      perform public.send_notification(v_captain, 'booking_spot_released', jsonb_build_object(
        'title', 'A spot opened up',
        'body', format('%s didn''t pay in time for %s, so a spot is free again.', v_name, public.booking_label(v_booking)),
        'bookingId', v_booking.id,
        -- N4c-1d: the variant and values the words are built from.
        'words', 'values', 'variant', 'not_paid', 'name', v_name)
        || public.booking_label_values(v_booking));
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- notify_closed_new_bookings: latest definition in 20261117120506_pay_venue_setup.sql
create or replace function public.notify_closed_new_bookings(p_venue_id uuid, p_booking_ids uuid[], p_event jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venue_name text;
  v_row record;
begin
  select name into v_venue_name from public.venues where id = p_venue_id;

  for v_row in
    select distinct b.id as booking_id, b.booking_day, b.start_time, player.profile_id
    from public.venue_bookings b
    cross join lateral (
      select s.profile_id from public.booking_payment_shares s
      where s.booking_id = b.id and s.status in ('pending', 'authorized', 'paid', 'covered')
      union
      select b.created_by
      where not exists (select 1 from public.booking_payment_shares s where s.booking_id = b.id)
    ) as player
    where b.id = any (p_booking_ids)
      and b.venue_id = p_venue_id
      and b.booking_type = 'user_booking'
      and b.status <> 'cancelled'
      and b.booking_day + b.end_time > (now() at time zone 'Asia/Nicosia')
      and player.profile_id is not null
  loop
    perform public.send_notification(
      v_row.profile_id,
      'venue_closed_new_bookings',
      jsonb_build_object(
        'title', coalesce(v_venue_name, 'The venue') || ' has closed new bookings',
        'body', 'Your game on ' || to_char(v_row.booking_day, 'FMDay FMDD FMMonth') || ' at '
                || to_char(v_row.start_time, 'HH24:MI') || ' is still on.',
        'bookingId', v_row.booking_id,
        'venueId', p_venue_id,
        -- N4c-1d: the values the words are built from (the day as 'FMDay FMDD FMMonth').
        'words', 'values', 'venue', coalesce(v_venue_name, 'The venue'),
        'game_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_row.start_time, 'HH24:MI')
      ) || coalesce(p_event, '{}'::jsonb)
    );
  end loop;
end;
$$;

-- notify_venue_block: latest definition in 20261118212511_pay_block_clashes.sql
create or replace function public.notify_venue_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venue_name text;
  v_row record;
begin
  select name into v_venue_name from public.venues where id = new.venue_id;

  for v_row in
    select distinct on (b.id, player.profile_id) b.id as booking_id, b.booking_day, b.start_time, player.profile_id
    from public.venue_bookings b
    cross join lateral (
      select b.created_by as profile_id
      union
      select s.profile_id from public.booking_payment_shares s where s.booking_id = b.id
    ) as player
    where b.venue_id = new.venue_id
      and b.booking_day = new.block_day
      and b.booking_type = 'user_booking'
      and b.status <> 'cancelled'
      and (new.starts_at is null or (b.start_time < new.ends_at and b.end_time > new.starts_at))
      and (new.pitch_id is null
           or exists (select 1 from public.booking_pitches bp where bp.booking_id = b.id and bp.pitch_id = new.pitch_id))
      -- Not a game that has kicked off.
      and public.booking_kickoff_at(b.booking_day, b.start_time) > now()
      and player.profile_id is not null
      -- Already told about this block for this game.
      and not exists (
        select 1 from public.notifications n
        where n.profile_id = player.profile_id
          and n.type = 'venue_closed_new_bookings'
          and n.data ->> 'blockId' = new.id::text
          and n.data ->> 'bookingId' = b.id::text
      )
  loop
    perform public.send_notification(
      v_row.profile_id,
      'venue_closed_new_bookings',
      jsonb_build_object(
        'title', coalesce(v_venue_name, 'The venue') || ' has closed new bookings',
        'body', 'Your game on ' || to_char(v_row.booking_day, 'FMDay FMDD FMMonth') || ' at '
                || to_char(v_row.start_time, 'HH24:MI') || ' is still on.',
        'bookingId', v_row.booking_id,
        'venueId', new.venue_id,
        'blockId', new.id,
        -- N4c-1d: the values the words are built from (the day as 'FMDay FMDD FMMonth').
        'words', 'values', 'venue', coalesce(v_venue_name, 'The venue'),
        'game_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_row.start_time, 'HH24:MI')
      )
    );
  end loop;

  return null;
end;
$$;

-- venue_move_booking: latest definition in 20261118212511_pay_block_clashes.sql
create or replace function public.venue_move_booking(p_booking_id uuid, p_pitch_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_refusal text;
  v_venue_name text;
  v_names text;
  v_profile uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check the caller with a plain read first, then lock the
  -- venue (as book_slot does) and the booking.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select name into v_venue_name from public.venues where id = v_booking.venue_id for update;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;

  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.booking_type <> 'user_booking' then
    raise exception 'invalid_pitches';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'game_started';
  end if;
  v_refusal := public.booking_move_refusal(v_booking, p_pitch_ids);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  delete from public.booking_pitches where booking_id = p_booking_id;
  begin
    insert into public.booking_pitches (booking_id, pitch_id, slot)
    select p_booking_id, unnest(p_pitch_ids),
           public.booking_slot_range(v_booking.booking_day, v_booking.start_time, v_booking.end_time);
  exception when exclusion_violation then
    raise exception 'slot_full';
  end;
  if v_booking.pitches <> cardinality(p_pitch_ids) then
    update public.venue_bookings set pitches = cardinality(p_pitch_ids) where id = p_booking_id;
  end if;

  select string_agg(name, ' + ' order by sort_order, name) into v_names
  from public.pitches where id = any (p_pitch_ids);
  for v_profile in
    select v_booking.created_by
    union
    select s.profile_id from public.booking_payment_shares s
    where s.booking_id = p_booking_id and s.status in ('pending', 'authorized', 'paid', 'covered')
  loop
    continue when v_profile is null;
    perform public.send_notification(v_profile, 'booking_pitch_moved', jsonb_build_object(
      'title', 'Your game moved to ' || v_names,
      'body', format('Your game at %s on %s at %s is now on %s. Everything else stays the same.',
                     v_venue_name, to_char(v_booking.booking_day, 'FMDay DD Mon'),
                     to_char(v_booking.start_time, 'HH24:MI'), v_names),
      'bookingId', p_booking_id,
      'venueId', v_booking.venue_id,
      'pitchIds', to_jsonb(p_pitch_ids),
      -- N4c-1d: the values the words are built from (the pitch names as stored).
      'words', 'values', 'pitches', v_names)
      || public.booking_label_values(v_booking));
  end loop;
end;
$$;

-- notify_booking_slot_freed: latest definition in 20261130174549_pay_slot_notice_date.sql
create or replace function public.notify_booking_slot_freed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_venue_name text;
begin
  if new.status <> 'cancelled' or old.status is not distinct from new.status then
    return new;
  end if;

  select name into v_venue_name from public.venues where id = new.venue_id;

  for v_recipient in
    select distinct posted_by from public.squad_posts
    where venue_id = new.venue_id
      and status = 'open'
      and posted_by is not null
      and (scheduled_at at time zone 'Asia/Nicosia')::date = new.booking_day
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'booking_slot',
      'A slot just opened up',
      coalesce(v_venue_name, 'A venue') || ' has a free slot on ' || to_char(new.booking_day, 'Dy FMDD Mon'),
      jsonb_build_object('venueId', new.venue_id, 'day', new.booking_day,
        -- N4c-1d: the values the words are built from ("day" is already the Cyprus date).
        'words', 'values', 'venue', coalesce(v_venue_name, 'A venue'))
    );
  end loop;

  return new;
end;
$$;

-- booking_invite_send: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.booking_invite_send(p_booking public.venue_bookings, p_inviter uuid, p_profile uuid)
 RETURNS public.invites
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_inviter text;
  v_venue_name text;
  v_invite public.invites;
begin
  select coalesce(username, full_name, 'A player') into v_inviter from public.profiles where id = p_inviter;
  select name into v_venue_name from public.venues where id = p_booking.venue_id;
  insert into public.invites (kind, booking_id, invited_profile_id, invited_by)
  values ('booking', p_booking.id, p_profile, p_inviter)
  returning * into v_invite;
  perform public.send_notification(p_profile, 'booking_invite', jsonb_build_object(
    'title', 'Game invite',
    'body', format('%s invited you to play at %s on %s at %s.', v_inviter, v_venue_name,
                   to_char(p_booking.booking_day, 'Dy DD Mon'), to_char(p_booking.start_time, 'HH24:MI')),
    'inviteId', v_invite.id, 'bookingId', p_booking.id,
    -- Cash is hidden for a player in debt.
    'cashOk', public.booking_cash_allowed(p_booking) and not public.profile_has_debt(p_profile),
    -- N4c-1d: the values the words are built from (the day as 'Dy DD Mon').
    'words', 'values', 'inviter', v_inviter, 'venue', v_venue_name,
    'game_padday', to_char(p_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(p_booking.start_time, 'HH24:MI'))
    || public.notice_ids(public.visible_profile_id(p_profile, p_inviter), null));
  return v_invite;
end;
$function$;

-- invite_opposition: latest definition in 20261201170000_pay_demo_venue.sql
CREATE OR REPLACE FUNCTION public.invite_opposition(p_booking_id uuid, p_profile_ids uuid[] DEFAULT '{}'::uuid[], p_team_ids uuid[] DEFAULT '{}'::uuid[], p_side_a_team_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_error text;
  v_inviter text;
  v_invite public.booking_opposition_invites;
  v_captain uuid;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.created_by is distinct from auth.uid()
     and not exists (select 1 from public.booking_sides s
                     where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  -- S20C: inviting a team with another Play as team (or none) changes side
  -- A's team, which an offer out names: refused only then, as
  -- set_my_side_a_team. Searching or none left, the next offer uses it.
  if cardinality(coalesce(p_team_ids, '{}')) > 0
     and p_side_a_team_id is distinct from (select s.team_id from public.booking_sides s
                                            where s.booking_id = p_booking_id and s.side = 'a')
     and (exists (select 1 from public.opponent_requests r where r.booking_id = p_booking_id and r.status = 'offered')
          or exists (select 1 from public.opponent_offers o where o.booking_id = p_booking_id and o.status = 'open')) then
    raise exception 'opponent_search_open';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  perform public.assert_not_demo_venue(v_booking.venue_id);
  select coalesce(username, full_name, 'A player') into v_inviter from public.profiles where id = auth.uid();

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_profile_id, invited_by)
    select p_booking_id, p.id, auth.uid()
    from (select distinct unnest(coalesce(p_profile_ids, '{}')) as id) x
    join public.profiles p on p.id = x.id
    where p.id <> auth.uid()
      and not exists (select 1 from public.booking_payment_shares s
                      where s.booking_id = p_booking_id and s.profile_id = p.id
                        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'))
    on conflict (booking_id, invited_profile_id) where invited_profile_id is not null do nothing
    returning *
  loop
    perform public.send_notification(v_invite.invited_profile_id, 'opposition_invite', jsonb_build_object(
      'title', 'Play against us?',
      'body', format('%s invited you to bring a team and play against them at %s.', v_inviter, public.booking_label(v_booking)),
      'bookingId', p_booking_id, 'inviteId', v_invite.id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'you', 'inviter', v_inviter)
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, case when cardinality(coalesce(p_team_ids, '{}')) > 0 then p_side_a_team_id
                                 else (select s.team_id from public.booking_sides s
                                       where s.booking_id = p_booking_id and s.side = 'a') end));
    v_count := v_count + 1;
  end loop;

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_team_id, invited_by)
    select p_booking_id, t.id, auth.uid()
    from (select distinct unnest(coalesce(p_team_ids, '{}')) as id) x
    join public.teams t on t.id = x.id
    on conflict (booking_id, invited_team_id) where invited_team_id is not null do nothing
    returning *
  loop
    for v_captain in
      select tm.profile_id from public.team_members tm
      where tm.team_id = v_invite.invited_team_id and tm.role = 'captain' and tm.profile_id <> auth.uid()
    loop
      perform public.send_notification(v_captain, 'opposition_invite', jsonb_build_object(
        'title', 'Play against us?',
        'body', format('%s invited your team to play against them at %s.', v_inviter, public.booking_label(v_booking)),
        'bookingId', p_booking_id, 'inviteId', v_invite.id, 'teamId', v_invite.invited_team_id,
        -- N4c-1d: the variant and values the words are built from.
        'words', 'values', 'variant', 'team', 'inviter', v_inviter)
        || public.booking_label_values(v_booking));
    end loop;
    v_count := v_count + 1;
  end loop;

  -- S20A: inviting a team sets the team he plays as. After the invites, so
  -- it can't be one of them; a refusal undoes the invites.
  if cardinality(coalesce(p_team_ids, '{}')) > 0 then
    perform public.set_booking_side_a_team(p_booking_id, auth.uid(), p_side_a_team_id);
  end if;
  return v_count;
end;
$function$;

-- accept_opposition_internal: latest definition in 20261201170000_pay_demo_venue.sql
CREATE OR REPLACE FUNCTION public.accept_opposition_internal(p_booking_id uuid, p_team_id uuid, p_mode text, p_losers_pay boolean DEFAULT false, p_captain uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_captain uuid := coalesce(p_captain, auth.uid());
  v_booking public.venue_bookings;
  v_error text;
  v_premium boolean;
  v_half integer;
  v_players integer;
  v_money record;
  v_share_id uuid;
  v_name text;
begin
  if p_mode = 'cash' then
    raise exception 'cash_whole_pitch_only';
  elsif p_mode = 'each_pays_own_spot' then
    raise exception 'just_my_spot_removed';
  elsif p_mode = 'gipedo_pano' then
    raise exception 'losers_pay_needs_way_to_pay';  -- B1d: side B keeps its own way to pay
  elsif p_mode is null or p_mode not in ('pay_all', 'each_pays_responsible') then
    raise exception 'invalid_payment_mode';
  end if;
  if v_captain is null then
    raise exception 'not_authenticated';
  end if;

  -- The booking's row lock: of two captains accepting at once, the second
  -- waits here and then finds side B taken.
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  -- B1d: side B sees Losers pay and accepts it; there's no way to accept without it.
  if v_booking.losers_pay and not coalesce(p_losers_pay, false) then
    raise exception 'accept_losers_pay';
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = v_booking.id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  if exists (select 1 from public.booking_payment_shares s
             where s.booking_id = v_booking.id and s.profile_id = v_captain
               and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
    raise exception 'already_in_booking';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  perform public.assert_not_demo_venue(v_booking.venue_id);

  v_premium := exists (select 1 from public.profiles where id = v_captain and is_premium);
  v_half := v_booking.amount_cents / 2;   -- rounded down: Futty absorbs an odd cent
  v_players := v_booking.capacity / 2;
  insert into public.booking_sides (booking_id, side, captain_id, payment_mode, pitch_cents, players, accepted_at, team_id, paid_at)
  values (v_booking.id, 'b', v_captain, p_mode, v_half, v_players, now(), p_team_id,
          case when v_half = 0 then now() end);

  if v_half > 0 then
    if v_booking.losers_pay then
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_money
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, p_mode, true, v_premium) x;
    else
      select * into v_money from public.money_share(v_half, v_players, p_mode, true, v_premium, 'card');
    end if;
    -- A captain whose earlier acceptance lapsed has a cancelled share here:
    -- it starts again, keeping the intent it replaced (as offer_opposition).
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, side, gipedo_side)
    values
      (v_booking.id, v_captain, v_money.card_cents, v_money.pitch_cents, v_money.fee_cents, 0, false, 'pending', 'b',
       case when v_booking.losers_pay then 'b' end)
    on conflict (booking_id, profile_id) do update
      set amount_cents = excluded.amount_cents, pitch_cents = excluded.pitch_cents, fee_cents = excluded.fee_cents,
          cash_cents = 0, status = 'pending', side = 'b', gipedo_side = excluded.gipedo_side, created_at = now(),
          replaced_intent_ids = case
            when public.booking_payment_shares.stripe_payment_intent_id is null then public.booking_payment_shares.replaced_intent_ids
            else array_append(public.booking_payment_shares.replaced_intent_ids,
                              public.booking_payment_shares.stripe_payment_intent_id) end,
          stripe_payment_intent_id = null, stripe_setup_intent_id = null, payment_method = 'card',
          credit_cents = 0, held_at = null, capture_due_at = null
    returning id into v_share_id;

    -- Pay for myself: he covers his side's unpaid spots, his side's half
    -- (decided 23 November).
    if p_mode = 'each_pays_responsible' and v_booking.losers_pay then
      perform public.losers_pay_add_guarantee(v_booking.id, v_captain);
    elsif p_mode = 'each_pays_responsible' then
      insert into public.booking_guarantees (booking_id, profile_id, amount_cents, hold_due_at)
      values (v_booking.id, v_captain, v_half,
              public.money_guarantee_hold_due_at(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time)))
      on conflict (booking_id, profile_id) do update
        set amount_cents = excluded.amount_cents, hold_due_at = excluded.hold_due_at, status = 'awaiting_card',
            stripe_customer_id = null, stripe_payment_method_id = null, stripe_payment_intent_id = null,
            attempts = 0, next_attempt_at = null, last_error = null, failure_notified_at = null, held_at = null;
    end if;
  end if;

  -- B1e: a public opposition post for this booking is matched.
  update public.squad_posts set status = 'matched'
  where venue_booking_id = v_booking.id and type = 'opposition' and status = 'open';

  select coalesce(username, full_name, 'A captain') into v_name from public.profiles where id = v_captain;
  perform public.send_notification(v_booking.created_by, 'opposition_found', jsonb_build_object(
    'title', 'Opposition found',
    'body', format('%s accepted your invite for %s.', v_name, public.booking_label(v_booking)),
    'bookingId', v_booking.id,
    -- N4c-1d: the variant and values the words are built from.
    'words', 'values', 'variant', 'accepted', 'name', v_name)
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, p_team_id));

  return jsonb_build_object(
    'booking_id', v_booking.id, 'side', 'b', 'share_id', v_share_id, 'payment_mode', p_mode,
    'amount_cents', coalesce(v_money.card_cents, 0),
    'pay_by', public.money_payment_window_ends_at(now()));
end;
$function$;

-- opponent_on_side_b_joined: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.opponent_on_side_b_joined()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_own boolean;
  v_captain uuid;
begin
  begin
    v_own := exists (select 1 from public.opponent_offers o
                     where o.booking_id = new.booking_id and o.status = 'agreed'
                       and o.team_b_id is not distinct from new.team_id);
    update public.opponent_requests
    set status = case when v_own then 'matched' else 'closed' end,
        closed_reason = case when v_own then null else 'opposition_found' end,
        updated_at = now()
    where booking_id = new.booking_id and status in ('searching', 'offered', 'exhausted');

    select * into v_booking from public.venue_bookings where id = new.booking_id;
    for v_offer in
      update public.opponent_offers set status = 'closed', closed_reason = 'opposition_found', answered_at = now()
      where booking_id = new.booking_id and status = 'open'
      returning *
    loop
      perform public.opponent_free_locks(v_offer.id);
      for v_captain in select c from public.opponent_team_captains(v_offer.team_b_id) c loop
        perform public.send_notification(v_captain, 'opposition_found', jsonb_build_object(
          'title', 'Opposition found',
          'body', format('%s found an opponent another way.', public.booking_label(v_booking)),
          'bookingId', v_booking.id, 'offerId', v_offer.id,
          -- N4c-1d: the variant and values the words are built from.
          'words', 'values', 'variant', 'other_way')
          || public.booking_label_values(v_booking)
          || public.notice_ids(null, v_offer.team_a_id));
      end loop;
    end loop;
  exception when others then
    -- Closing offers must never make an opposition accept fail.
    raise warning 'opponent_on_side_b_joined: %', sqlerrm;
  end;
  return null;
end;
$function$;

-- booking_side_left: latest definition in 20261208120005_pay_cancel_policy_functions.sql
CREATE OR REPLACE FUNCTION public.booking_side_left(p_booking_id uuid, p_profile_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_left public.booking_sides;
  v_stays public.booking_sides;
  v_kickoff timestamptz;
  v_name text;
  v_money record;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_left from public.booking_sides
  where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null order by side limit 1;
  select * into v_stays from public.booking_sides
  where booking_id = p_booking_id and side <> v_left.side and left_at is null;
  if v_left.booking_id is null or v_stays.booking_id is null then
    return;
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  select coalesce(username, full_name, 'The other captain') into v_name from public.profiles where id = p_profile_id;

  -- Under 6 hours: nothing comes back and nothing reopens; the game goes ahead.
  if now() >= v_kickoff - make_interval(hours => v_booking.refund_cutoff_hours) then
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_left.side;
    perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side cancelled',
      'body', format('%s cancelled their side of %s less than %s before kickoff. Your game goes ahead.',
                     v_name, public.booking_label(v_booking), public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'late', 'name', v_name,
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours)))
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, v_left.team_id));
    return;
  end if;

  delete from public.booking_sides where booking_id = p_booking_id and side = v_left.side;
  if v_left.side = 'a' then
    -- Side B keeps the slot: it becomes side A, its captain the booker.
    update public.booking_sides set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set is_booker = (profile_id = v_stays.captain_id)
    where booking_id = p_booking_id and (is_booker or profile_id = v_stays.captain_id);
    update public.venue_bookings set created_by = v_stays.captain_id where id = p_booking_id;
    v_stays.side := 'a';
  end if;
  perform public.reopen_opposition_post(p_booking_id);  -- B1e

  if now() >= v_kickoff - public.rule_gipedo_opponent_lead() then
    -- Within 24 hours: the 24-hour choice applies again.
    update public.venue_bookings set no_opponent_at = now(), no_opponent_choice = null where id = p_booking_id;
    select * into v_booking from public.venue_bookings where id = p_booking_id;
    select * into v_money from public.no_opponent_amounts(v_booking, v_stays);
    perform public.send_notification(v_stays.captain_id, 'no_opponent', jsonb_build_object(
      'title', 'No opponent any more',
      'body', format('%s cancelled their side of %s. %s, or cancel free and '
                     || 'everyone gets their money back. If you don''t choose by %s before kickoff, it''s cancelled free.',
                     v_name, public.booking_label(v_booking), public.no_opponent_play_words(v_booking, v_stays),
                     public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id)
      || public.notice_ids(null, v_left.team_id));
  else
    update public.venue_bookings set no_opponent_at = null, no_opponent_choice = null where id = p_booking_id;
  end if;

  perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
    'title', case when v_left.side = 'a' then 'The slot is yours' else 'Your opponent cancelled' end,
    'body', case when v_left.side = 'a'
                 then format('%s cancelled their half of %s. The slot is yours: invite an opponent.', v_name, public.booking_label(v_booking))
                 else format('%s cancelled their side of %s, so your invite is open again.', v_name, public.booking_label(v_booking)) end,
    'bookingId', p_booking_id,
    -- N4c-1d: the variant and values the words are built from.
    'words', 'values', 'variant', case when v_left.side = 'a' then 'slot_yours' else 'invite_open' end, 'name', v_name)
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, v_left.team_id));
end;
$function$

;

-- losers_pay_pull_out: latest definition in 20261208120005_pay_cancel_policy_functions.sql
CREATE OR REPLACE FUNCTION public.losers_pay_pull_out(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_other public.booking_sides;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_kind text;
  v_fee integer;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_side := public.losers_pay_pulling_side(v_booking, auth.uid());
  v_kind := public.losers_pay_pull_out_kind(v_booking, v_side);

  if v_kind = 'cancel_free' then
    -- Rule 4: once the 24-hour choice is open, "Cancel free" instead.
    update public.venue_bookings set no_opponent_choice = 'cancel' where id = p_booking_id;
    perform public.booking_cancel_free(p_booking_id, 'The captain cancelled it free, so everyone gets their money back.');
    return jsonb_build_object('result', 'cancelled_free', 'holds', 0);
  end if;

  if v_kind = 'lost' then
    -- Rule 3: as the losing side. Its guarantee is counted first if due.
    perform public.losers_pay_count_guarantees();
    -- B1d follow-up (b): from now on the remaining side plays for nothing.
    update public.venue_bookings set losers_pay_pulled_out_at = now() where id = p_booking_id;
    v_count := public.losers_pay_settle_booking(p_booking_id, case when v_side.side = 'a' then 'side_b_won' else 'side_a_won' end);
    update public.booking_payment_shares set status = 'cancelled'
    where booking_id = p_booking_id and side = v_side.side and status in ('pending', 'covered');
    update public.squad_posts set status = 'closed'
    where venue_booking_id = p_booking_id and type = 'players' and side = v_side.side and status = 'open';
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_side.side;
    select * into v_other from public.booking_sides where booking_id = p_booking_id and side <> v_side.side;
    -- Question 1 from #185 (24 November): every player on the remaining side
    -- who hasn't placed a hold yet is covered: no hold is asked, and a hold
    -- request he started is cancelled at Stripe (money_releases) and
    -- remembered, so a late confirmation of it is released, never taken.
    -- Players who already hold were settled as the winning side above.
    for v_share in
      select * from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.side = v_other.side and s.status = 'pending' and s.gipedo_side is not null
      order by s.created_at
      for update
    loop
      if v_share.stripe_payment_intent_id is not null then
        insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
        values (p_booking_id, v_share.id, v_share.stripe_payment_intent_id, 'losers_pay_covered')
        on conflict (stripe_intent_id) where status = 'pending' do nothing;
      end if;
      update public.booking_payment_shares
      set status = 'covered', amount_cents = 0, pitch_cents = 0, fee_cents = 0, cash_cents = 0, gipedo_side = null,
          stripe_payment_intent_id = null,
          replaced_intent_ids = case when v_share.stripe_payment_intent_id is null then replaced_intent_ids
                                     else array_append(replaced_intent_ids, v_share.stripe_payment_intent_id) end
      where id = v_share.id;
    end loop;
    perform public.send_notification(v_other.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side pulled out',
      -- B1d follow-up (c): Panos's words (24 November).
      'body', 'The other team pulled out. They pay for the pitch, and your hold is released.',
      'bookingId', p_booking_id,
      'words', 'values', 'variant', 'pulled_out')  -- N4c-1d: fixed words, the variant only.
      || public.notice_ids(null, v_side.team_id));
    return jsonb_build_object('result', 'lost', 'holds', v_count);
  end if;

  -- 'fee' and 'alone': €1 per player of his side.
  for v_share in
    select * from public.booking_payment_shares s
    where s.booking_id = p_booking_id and s.side = v_side.side and s.gipedo_side is not null and s.status = 'authorized'
      and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id)
    order by s.created_at
    for update
  loop
    if v_side.payment_mode = 'pay_all' then
      -- Rule 2 (24 November): from the captain's hold, for every player of his side.
      v_fee := least(v_booking.cancel_fee_cents * v_side.players, v_share.pitch_cents + v_share.fee_cents);
    else
      -- Rule 2 (23 November): from each player's own hold.
      v_fee := least(v_booking.cancel_fee_cents, v_share.pitch_cents + v_share.fee_cents);
    end if;
    insert into public.gipedo_settlements
      (booking_id, share_id, profile_id, side, reason, capture_cents, venue_cents, futty_cents)
    values (p_booking_id, v_share.id, v_share.profile_id, v_side.side, 'pull_out_fee', v_fee, 0, v_fee);
    v_count := v_count + 1;
  end loop;
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and side = v_side.side and status in ('pending', 'covered');

  if v_kind = 'alone' then
    -- Rule 4: nobody is left, so the booking is cancelled; the release step
    -- gives back the guarantee and whatever isn't being settled.
    update public.squad_posts set status = 'closed' where venue_booking_id = p_booking_id and status = 'open';
    perform public.booking_cancel_free(p_booking_id,
      format('The captain pulled the side out, so %s per player was kept and the rest is released.',
             public.money_format_euros(v_booking.cancel_fee_cents)));
    return jsonb_build_object('result', 'cancelled', 'holds', v_count);
  end if;

  select * into v_guarantee from public.booking_guarantees
  where booking_id = p_booking_id and profile_id = v_side.captain_id and status <> 'cancelled' for update;
  if v_guarantee.id is not null then
    if v_guarantee.status = 'held' then
      insert into public.gipedo_settlements
        (booking_id, guarantee_id, profile_id, side, reason, capture_cents, venue_cents, futty_cents)
      values (p_booking_id, v_guarantee.id, v_guarantee.profile_id, v_side.side, 'pull_out_fee', 0, 0, 0);
    else
      update public.booking_guarantees set status = 'cancelled', next_attempt_at = null where id = v_guarantee.id;
    end if;
  end if;

  update public.squad_posts set status = 'closed'
  where venue_booking_id = p_booking_id and type = 'players' and side = v_side.side and status = 'open';
  perform public.booking_side_left(p_booking_id, auth.uid());
  return jsonb_build_object('result', 'pulled_out', 'holds', v_count);
end;
$function$

;

-- booking_side_b_lapse_due: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.booking_side_b_lapse_due()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_due record;
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_share public.booking_payment_shares;
  v_name text;
  v_count integer := 0;
begin
  for v_due in
    select s.booking_id from public.booking_sides s
    where s.side = 'b' and s.paid_at is null and now() > public.money_payment_window_ends_at(s.accepted_at)
  loop
    select * into v_booking from public.venue_bookings where id = v_due.booking_id for update;
    select * into v_side from public.booking_sides where booking_id = v_due.booking_id and side = 'b' for update;
    if v_side.booking_id is null or v_side.paid_at is not null then
      continue;
    end if;

    select * into v_share from public.booking_payment_shares
    where booking_id = v_booking.id and profile_id = v_side.captain_id and side = 'b' and status = 'pending' for update;
    if v_share.id is not null then
      update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
      if v_share.stripe_payment_intent_id is not null then
        insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
        values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'side_b_lapsed')
        on conflict (stripe_intent_id) where status = 'pending' do nothing;
      end if;
    end if;
    update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
    where booking_id = v_booking.id and profile_id = v_side.captain_id and status in ('awaiting_card', 'scheduled', 'failed');
    delete from public.booking_sides where booking_id = v_booking.id and side = 'b';
    perform public.reopen_opposition_post(v_booking.id);  -- B1e

    select coalesce(username, full_name, 'Your opponent') into v_name from public.profiles where id = v_side.captain_id;
    perform public.send_notification(v_booking.created_by, 'opposition_lapsed', jsonb_build_object(
      'title', 'Your opponent didn''t pay',
      'body', format('%s didn''t pay within %s for %s, so your invite is open again.',
                     v_name, public.rule_duration_words(public.rule_payment_window()), public.booking_label(v_booking)),
      'bookingId', v_booking.id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'opponent_window', 'name', v_name,
      'window_minutes', public.rule_duration_minutes(public.rule_payment_window()))
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, v_side.team_id));
    perform public.send_notification(v_side.captain_id, 'opposition_lapsed', jsonb_build_object(
      'title', 'Your place was released',
      'body', format('You didn''t pay within %s for %s, so the place went back to the invite.',
                     public.rule_duration_words(public.rule_payment_window()), public.booking_label(v_booking)),
      'bookingId', v_booking.id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'self_window',
      'window_minutes', public.rule_duration_minutes(public.rule_payment_window()))
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, (select s.team_id from public.booking_sides s
                                  where s.booking_id = v_booking.id and s.side = 'a')));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- opponent_lapse_side_b: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.opponent_lapse_side_b(p_booking_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_share public.booking_payment_shares;
  v_name text;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_side from public.booking_sides where booking_id = p_booking_id and side = 'b' for update;
  if v_side.booking_id is null or v_side.paid_at is not null then
    return false;
  end if;

  select * into v_share from public.booking_payment_shares
  where booking_id = v_booking.id and profile_id = v_side.captain_id and side = 'b' and status = 'pending' for update;
  if v_share.id is not null then
    update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
    if v_share.stripe_payment_intent_id is not null then
      insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
      values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'side_b_lapsed')
      on conflict (stripe_intent_id) where status = 'pending' do nothing;
    end if;
  end if;
  update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
  where booking_id = v_booking.id and profile_id = v_side.captain_id and status in ('awaiting_card', 'scheduled', 'failed');
  delete from public.booking_sides where booking_id = v_booking.id and side = 'b';
  perform public.reopen_opposition_post(v_booking.id);

  select coalesce(username, full_name, 'Your opponent') into v_name from public.profiles where id = v_side.captain_id;
  perform public.send_notification(v_booking.created_by, 'opposition_lapsed', jsonb_build_object(
    'title', 'Your opponent didn''t pay',
    'body', format('%s didn''t pay before the opposition deadline for %s.', v_name, public.booking_label(v_booking)),
    'bookingId', v_booking.id,
    -- N4c-1d: the variant and values the words are built from.
    'words', 'values', 'variant', 'opponent_deadline', 'name', v_name)
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, v_side.team_id));
  perform public.send_notification(v_side.captain_id, 'opposition_lapsed', jsonb_build_object(
    'title', 'Your place was released',
    'body', format('You didn''t pay before the opposition deadline for %s, so the place was released.',
                   public.booking_label(v_booking)),
    'bookingId', v_booking.id,
    -- N4c-1d: the variant and values the words are built from.
    'words', 'values', 'variant', 'self_deadline')
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, (select s.team_id from public.booking_sides s
                                where s.booking_id = v_booking.id and s.side = 'a')));
  return true;
end;
$function$;

-- opponent_offer_next: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.opponent_offer_next(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_req public.opponent_requests;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_error text;
  v_cand record;
  v_offer public.opponent_offers;
  v_name_a text;
  v_name_b text;
  v_captain uuid;
  v_booking_id uuid;
begin
  -- Lock order (every S20C function): the booking, the search, the offer,
  -- the team locks, as accept_opposition and the lapses take the booking
  -- before the booking_sides triggers touch the search.
  select booking_id into v_booking_id from public.opponent_requests where id = p_request_id;
  if v_booking_id is null then
    return null;
  end if;
  select * into v_booking from public.venue_bookings where id = v_booking_id for update;
  select * into v_req from public.opponent_requests where id = p_request_id for update;
  if v_req.id is null or v_req.status not in ('searching', 'exhausted') then
    return null;
  end if;
  select * into v_side_a from public.booking_sides where booking_id = v_req.booking_id and side = 'a';
  v_error := public.opposition_open_error(v_booking);
  if v_error is null and exists (select 1 from public.booking_sides s where s.booking_id = v_booking.id and s.side = 'b') then
    v_error := 'opposition_found';
  end if;
  if v_error is null and v_side_a.team_id is null then
    v_error := 'no_side_a_team';
  end if;
  if v_error is not null then
    update public.opponent_requests set status = 'closed', closed_reason = v_error, updated_at = now()
    where id = v_req.id;
    return null;
  end if;
  -- Side A's team is in another open offer: wait for it (the job retries).
  if exists (select 1 from public.opponent_offer_locks k where k.team_id = v_side_a.team_id) then
    return null;
  end if;

  for v_cand in select * from public.opponent_candidates(v_booking.id, v_req.level_band) loop
    begin
      insert into public.opponent_offers (request_id, booking_id, team_a_id, team_b_id, captain_a_id, level_a, level_b,
                                          expires_at)
      values (v_req.id, v_booking.id, v_side_a.team_id, v_cand.candidate_team_id, v_side_a.captain_id,
              (select l.level from public.team_level(v_side_a.team_id, v_booking.format) l), v_cand.candidate_level,
              least(now() + public.opponent_offer_window(), public.opponent_deadline(v_booking)))
      returning * into v_offer;
      insert into public.opponent_offer_locks (team_id, offer_id)
      values (v_side_a.team_id, v_offer.id), (v_cand.candidate_team_id, v_offer.id);
      exit;
    exception when unique_violation then
      -- Another booking locked one of the teams first: try the next one.
      v_offer := null;
    end;
  end loop;

  if v_offer.id is null then
    update public.opponent_requests set status = 'exhausted', updated_at = now(),
                                        none_left_notified_at = coalesce(none_left_notified_at, now())
    where id = v_req.id;
    if v_req.none_left_notified_at is null then
      perform public.send_notification(v_side_a.captain_id, 'opponent_none_left', jsonb_build_object(
        'title', 'No opponent yet',
        'body', 'No team at your level is free yet. We''re still looking.',
        'bookingId', v_booking.id,
        'words', 'values'));  -- N4c-1d: fixed words, no values.
    end if;
    return null;
  end if;

  update public.opponent_requests set status = 'offered', updated_at = now() where id = v_req.id;
  select name into v_name_a from public.teams where id = v_offer.team_a_id;
  select name into v_name_b from public.teams where id = v_offer.team_b_id;
  for v_captain in
    select v_offer.captain_a_id
    union
    select c from public.opponent_team_captains(v_offer.team_b_id) c
  loop
    perform public.send_notification(v_captain, 'opponent_matched', jsonb_build_object(
      'title', 'You''ve been matched',
      'body', format('%s v %s at %s.', v_name_a, v_name_b, public.booking_label(v_booking)),
      'bookingId', v_booking.id, 'offerId', v_offer.id,
      -- N4c-1d: the values the words are built from (the team names as the English shows them).
      'words', 'values', 'team_a', v_name_a, 'team_b', v_name_b)
      || public.booking_label_values(v_booking)
      || public.notice_ids(null, case when v_captain = v_offer.captain_a_id then v_offer.team_b_id else v_offer.team_a_id end));
  end loop;
  return v_offer.id;
end;
$function$;

-- answer_opponent_offer: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.answer_opponent_offer(p_offer_id uuid, p_accept boolean, p_mode text DEFAULT NULL::text, p_losers_pay boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_is_a boolean;
  v_is_b boolean;
  v_error text;
  v_result jsonb;
  v_deadline timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_offer from public.opponent_offers where id = p_offer_id;
  if v_offer.id is null then
    raise exception 'offer_not_found';
  end if;
  -- The lock order of every S20C function: the booking, the search, the offer.
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id for update;
  perform 1 from public.opponent_requests where id = v_offer.request_id for update;
  select * into v_offer from public.opponent_offers where id = p_offer_id for update;

  v_is_a := v_offer.captain_a_id = auth.uid() and public.is_team_captain(v_offer.team_a_id, auth.uid());
  v_is_b := public.is_team_captain(v_offer.team_b_id, auth.uid());
  if not v_is_a and not v_is_b then
    if exists (select 1 from public.team_members tm
               where tm.team_id in (v_offer.team_a_id, v_offer.team_b_id) and tm.profile_id = auth.uid()) then
      raise exception 'not_captain';
    end if;
    raise exception 'offer_not_found';
  end if;
  if v_offer.status = 'closed' and v_offer.closed_reason = 'opposition_found' then
    raise exception 'opposition_found';
  end if;
  if v_offer.status <> 'open' then
    raise exception 'offer_closed';
  end if;
  if now() >= v_offer.expires_at then
    raise exception 'offer_expired';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  v_deadline := public.opponent_deadline(v_booking);

  if not coalesce(p_accept, false) then
    update public.opponent_offers
    set status = 'declined', answered_at = now(), closed_reason = case when v_is_b then 'declined_b' else 'declined_a' end
    where id = v_offer.id;
    perform public.opponent_free_locks(v_offer.id);
    update public.opponent_requests set status = 'searching', updated_at = now() where id = v_offer.request_id;
    perform public.opponent_offer_next(v_offer.request_id);
    return jsonb_build_object('status', 'declined', 'offer_id', v_offer.id);
  end if;

  if v_is_b and v_offer.b_accepted_at is null then
    if p_mode = 'cash' then
      raise exception 'cash_whole_pitch_only';
    elsif p_mode is null or p_mode not in ('pay_all', 'each_pays_responsible') then
      raise exception 'invalid_payment_mode';
    end if;
    if v_booking.losers_pay and not coalesce(p_losers_pay, false) then
      raise exception 'accept_losers_pay';
    end if;
    if exists (select 1 from public.booking_payment_shares s
               where s.booking_id = v_booking.id and s.profile_id = auth.uid()
                 and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
      raise exception 'already_in_booking';
    end if;
    update public.opponent_offers
    set b_accepted_at = now(), b_accepted_by = auth.uid(), b_mode = p_mode, b_losers_pay = coalesce(p_losers_pay, false)
    where id = v_offer.id
    returning * into v_offer;
  elsif v_is_a and v_offer.a_accepted_at is null then
    update public.opponent_offers set a_accepted_at = now() where id = v_offer.id returning * into v_offer;
  end if;

  if v_offer.a_accepted_at is null or v_offer.b_accepted_at is null then
    return jsonb_build_object('status', 'waiting', 'offer_id', v_offer.id);
  end if;

  -- Both accepted: agreed first, so the side B trigger keeps this offer.
  update public.opponent_offers set status = 'agreed', answered_at = now() where id = v_offer.id;
  v_result := public.accept_opposition_internal(v_booking.id, v_offer.team_b_id, v_offer.b_mode, v_offer.b_losers_pay,
                                                v_offer.b_accepted_by);
  v_result := v_result || jsonb_build_object(
    'pay_by', least((v_result ->> 'pay_by')::timestamptz, v_deadline));
  if auth.uid() = v_offer.b_accepted_by then
    return jsonb_build_object('status', 'agreed', 'offer_id', v_offer.id) || v_result;
  end if;
  -- Side A's captain accepted last: side B's captain pays now.
  perform public.send_notification(v_offer.b_accepted_by, 'opponent_pay_now', jsonb_build_object(
    'title', 'Pay to play',
    'body', format('Both captains accepted %s. Pay by %s.', public.booking_label(v_booking),
                   to_char((v_result ->> 'pay_by')::timestamptz at time zone 'Asia/Nicosia', 'HH24:MI')),
    'bookingId', v_booking.id, 'offerId', v_offer.id, 'shareId', v_result ->> 'share_id',
    -- N4c-1d: the values the words are built from; the pay-by time in Cyprus
    -- time, as the English (no day, as the English has none).
    'words', 'values',
    'pay_by_time', to_char((v_result ->> 'pay_by')::timestamptz at time zone 'Asia/Nicosia', 'HH24:MI'))
    || public.booking_label_values(v_booking)
    || public.notice_ids(null, v_offer.team_a_id));
  return jsonb_build_object('status', 'agreed', 'offer_id', v_offer.id, 'booking_id', v_booking.id);
end;
$function$;

-- opponent_on_side_removed: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.opponent_on_side_removed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_req public.opponent_requests;
begin
  begin
    -- The caller holds the booking; the search before the offers.
    perform 1 from public.opponent_requests where booking_id = old.booking_id for update;
    if old.side = 'b' then
      for v_offer in
        update public.opponent_offers set status = 'lapsed', closed_reason = 'side_b_removed', answered_at = now()
        where booking_id = old.booking_id and status = 'agreed'
        returning *
      loop
        perform public.opponent_free_locks(v_offer.id);
      end loop;

      select * into v_booking from public.venue_bookings where id = old.booking_id;
      select * into v_side_a from public.booking_sides where booking_id = old.booking_id and side = 'a';
      if v_booking.id is not null and v_side_a.team_id is not null
         and public.opposition_open_error(v_booking) is null then
        update public.opponent_requests
        set status = 'searching', closed_reason = null, updated_at = now()
        where booking_id = old.booking_id
          and (status = 'matched' or (status = 'closed' and closed_reason = 'opposition_found'))
        returning * into v_req;
        if v_req.id is not null then
          perform public.send_notification(v_side_a.captain_id, 'opponent_search_resumed', jsonb_build_object(
            'title', 'Looking again',
            'body', format('Your opponent for %s dropped out. We''re looking for another team.',
                           public.booking_label(v_booking)),
            'bookingId', v_booking.id,
            'words', 'values')  -- N4c-1d: the booking label's values the words are built from.
            || public.booking_label_values(v_booking)
            || public.notice_ids(null, old.team_id));
          perform public.opponent_offer_next(v_req.id);
        end if;
      end if;
      -- Not reopened (past the deadline, booking cancelled): the search ends.
      update public.opponent_requests
      set status = 'closed', closed_reason = coalesce(public.opposition_open_error(v_booking), 'side_b_removed'),
          updated_at = now()
      where booking_id = old.booking_id and status = 'matched';
    elsif old.side = 'a' then
      for v_offer in
        update public.opponent_offers set status = 'closed', closed_reason = 'side_a_left', answered_at = now()
        where booking_id = old.booking_id and status in ('open', 'agreed')
        returning *
      loop
        perform public.opponent_free_locks(v_offer.id);
      end loop;
      update public.opponent_requests set status = 'closed', closed_reason = 'side_a_left', updated_at = now()
      where booking_id = old.booking_id and status <> 'closed';
    end if;
  exception when others then
    raise warning 'opponent_on_side_removed: %', sqlerrm;
  end;
  return null;
end;
$function$;

-- stop_looking: latest definition in 20261129231000_match_s20c_followups_2.sql
create or replace function public.stop_looking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_req public.opponent_requests;
  v_offer public.opponent_offers;
  v_name_a text;
  v_captain uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  -- The booker or side A's captain, as set_my_side_a_team.
  if v_booking.created_by is distinct from auth.uid()
     and not exists (select 1 from public.booking_sides s
                     where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  select * into v_req from public.opponent_requests where booking_id = p_booking_id for update;
  -- Side B is paying: too late to stop.
  if exists (select 1 from public.opponent_offers o where o.booking_id = p_booking_id and o.status = 'agreed') then
    raise exception 'offer_agreed';
  end if;
  if v_req.id is null or v_req.status not in ('searching', 'offered', 'exhausted') then
    raise exception 'no_search';
  end if;

  for v_offer in
    update public.opponent_offers set status = 'closed', closed_reason = 'stopped', answered_at = now()
    where booking_id = p_booking_id and status = 'open'
    returning *
  loop
    perform public.opponent_free_locks(v_offer.id);
    -- Follow-up 2: side B's captain(s) are told the offer closed.
    select name into v_name_a from public.teams where id = v_offer.team_a_id;
    for v_captain in select c from public.opponent_team_captains(v_offer.team_b_id) c loop
      perform public.send_notification(v_captain, 'opponent_search_stopped', jsonb_build_object(
        'title', 'Offer closed',
        'body', format('%s stopped looking for an opponent.', v_name_a),
        'offerId', v_offer.id, 'bookingId', p_booking_id,
        'words', 'values', 'team', v_name_a));  -- N4c-1d: the values the words are built from.
    end loop;
  end loop;
  update public.opponent_requests set status = 'closed', closed_reason = 'stopped', updated_at = now()
  where id = v_req.id;
  return jsonb_build_object('status', 'closed', 'booking_id', p_booking_id, 'request_id', v_req.id,
                            'closed_reason', 'stopped');
end;
$$;

-- saved_searches_tick: latest definition in 20261118175212_pay_saved_searches.sql
create or replace function public.saved_searches_tick(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (p_now at time zone 'Asia/Nicosia')::date;
  v_event public.saved_search_events;
  v_search record;
  v_venue public.venues;
  v_exclude uuid[];
  v_lo time;
  v_hi time;
  v_format text;
  v_start time;
  v_found boolean;
  v_sent integer := 0;
begin
  -- Dated searches whose day has passed.
  delete from public.saved_searches where day < v_today;

  for v_event in
    select * from public.saved_search_events where processed_at is null order by id for update skip locked
  loop
    select * into v_venue from public.venues where id = v_event.venue_id;

    -- Who caused it: whoever was signed in, whoever cancelled (a cancel
    -- runs in an Edge Function with no session), else the booker (an unpaid
    -- booking cancelled when its payment window closes).
    v_exclude := array_remove(array[v_event.caused_by], null);
    if v_event.kind = 'booking_cancelled' then
      v_exclude := v_exclude || coalesce((select array_agg(c.cancelled_by) from public.booking_cancellations c
                                          where c.booking_id = v_event.booking_id and c.scope <> 'my_spot'), '{}');
      if cardinality(v_exclude) = 0 then
        v_exclude := array_remove(array[(select b.created_by from public.venue_bookings b where b.id = v_event.booking_id)], null);
      end if;
    end if;

    -- A squad post: still open, still to come.
    if v_event.kind = 'squad_post' and not exists (
         select 1 from public.squad_posts p
         where p.id = v_event.post_id and p.status = 'open' and p.scheduled_at > p_now) then
      update public.saved_search_events set processed_at = p_now where id = v_event.id;
      continue;
    end if;

    for v_search in
      select s.*, coalesce(pr.is_premium, false) as is_premium
      from public.saved_searches s
      join public.profiles pr on pr.id = s.profile_id
      where (s.day = v_event.day or (s.day is null and s.weekday = extract(isodow from v_event.day)))
        and not (s.profile_id = any (v_exclude))
        and (s.format is null or v_event.format is null or s.format = v_event.format)
        and (s.city is null or s.city = public.venue_city_part(v_venue.city))
        and (s.area is null or s.area = v_venue.city)
        and not exists (select 1 from public.saved_search_sends x
                        where x.saved_search_id = s.id and x.cyprus_day = v_today)
      order by s.created_at, s.id
    loop
      v_found := false;
      if v_event.kind = 'squad_post' then
        -- The game inside the window.
        v_start := v_event.starts_at;
        v_format := v_event.format;
        v_found := v_start >= v_search.from_local
                   and coalesce(v_event.ends_at, v_start) <= v_search.to_local
                   and v_start < v_search.to_local;
      elsif v_event.day <= v_today + public.rule_window_days(v_search.is_premium) then
        -- A slot the player can book: a free slot of the search's length and
        -- format inside both the freed range and the window. venue_free_slots
        -- leaves out the past, closed venues and pitches still taken.
        v_lo := greatest(coalesce(v_event.starts_at, time '00:00'), v_search.from_local);
        v_hi := least(coalesce(v_event.ends_at, time '24:00'), v_search.to_local);
        if v_hi > v_lo and extract(epoch from v_hi - v_lo) >= v_search.minutes * 60 then
          for v_format in
            select f from unnest(case when coalesce(v_search.format, v_event.format) is not null
                                      then array[coalesce(v_search.format, v_event.format)]
                                      else array['5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side'] end)
                          with ordinality as u(f, n)
            order by n
          loop
            select fs.start_time into v_start
            from public.venue_free_slots(v_event.venue_id, v_event.day, v_format, v_search.minutes) fs
            where fs.start_time >= v_lo and fs.end_time <= v_hi
            order by fs.start_time
            limit 1;
            if found then
              v_found := true;
              exit;
            end if;
          end loop;
        end if;
      end if;
      continue when not v_found;

      insert into public.saved_search_sends (saved_search_id, cyprus_day, event_id)
      values (v_search.id, v_today, v_event.id)
      on conflict do nothing;
      continue when not found;

      perform public.send_notification(v_search.profile_id, 'saved_search_match',
        case when v_event.kind = 'squad_post' then
          jsonb_build_object(
            'title', 'A game you were looking for needs players',
            'body', format('%s, %s at %s: %s.', v_venue.name, public.venue_notice_day(v_event.day),
                           to_char(v_start, 'HH24:MI'), v_format),
            'kind', 'squad_post', 'postId', v_event.post_id, 'venueId', v_event.venue_id,
            'day', v_event.day, 'start', to_char(v_start, 'HH24:MI'), 'format', v_format,
            'savedSearchId', v_search.id,
            -- N4c-1d: the variant and values the words are built from (the day as venue_notice_day writes it).
            'words', 'values', 'variant', 'squad_post', 'venue', v_venue.name,
            'notice_longdate', to_char(v_event.day, 'YYYY-MM-DD'), 'time', to_char(v_start, 'HH24:MI'))
        else
          jsonb_build_object(
            'title', 'A pitch you were looking for is free',
            'body', format('%s, %s at %s: %s for %s minutes.', v_venue.name, public.venue_notice_day(v_event.day),
                           to_char(v_start, 'HH24:MI'), v_format, v_search.minutes),
            'kind', 'slot', 'venueId', v_event.venue_id, 'day', v_event.day, 'start', to_char(v_start, 'HH24:MI'),
            'minutes', v_search.minutes, 'format', v_format, 'savedSearchId', v_search.id,
            -- N4c-1d: the variant and values the words are built from (the day as venue_notice_day writes it).
            'words', 'values', 'variant', 'slot', 'venue', v_venue.name,
            'notice_longdate', to_char(v_event.day, 'YYYY-MM-DD'), 'time', to_char(v_start, 'HH24:MI'))
        end);
      v_sent := v_sent + 1;
    end loop;

    update public.saved_search_events set processed_at = p_now where id = v_event.id;
  end loop;

  return v_sent;
end;
$$;

-- gipedo_withdraw_offer: latest definition in 20261201110754_pay_notification_ids.sql
CREATE OR REPLACE FUNCTION public.gipedo_withdraw_offer(p_post_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_team text;
  v_reopened boolean;
  v_next text;
begin
  select * into v_post from public.squad_posts where id = p_post_id for update;
  if v_post.id is null or v_post.status <> 'matched' then
    return false;
  end if;
  select * into v_booking from public.venue_bookings where id = v_post.venue_booking_id for update;
  select * into v_share from public.booking_payment_shares
  where booking_id = v_booking.id and gipedo_side = 'b' and status = 'pending' for update;
  if v_share.id is null then
    return false;
  end if;

  update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
  if v_share.stripe_payment_intent_id is not null then
    insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
    values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'gipedo_offer_' || p_reason)
    on conflict (stripe_intent_id) where status = 'pending' do nothing;
  end if;
  update public.friendly_matches set status = 'cancelled'
  where squad_post_id = p_post_id and coalesce(status, '') <> 'cancelled';
  select name into v_team from public.teams where id = v_post.matched_team_id;
  v_reopened := now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_gipedo_opponent_lead();
  update public.squad_posts
  set status = case when v_reopened then 'open' else 'closed' end,
      matched_team_id = null
  where id = p_post_id;
  perform public.booking_match_drop_friendly(v_booking.id);

  v_next := case when v_reopened then 'so your post is open again.'
                 else 'It''s less than ' || public.rule_duration_words(public.rule_gipedo_opponent_lead()) || ' to kickoff, so the post stays closed and you''ll be asked how to play it.' end;
  perform public.send_notification(v_booking.created_by, 'gipedo_opponent_left', jsonb_build_object(
    'title', case when p_reason = 'withdrawn' then 'Your opponent withdrew' else 'Your opponent didn''t confirm' end,
    'body', case when p_reason = 'withdrawn'
                 then format('%s withdrew their offer for your Gipedo Pano game at %s, %s',
                             coalesce(v_team, 'The other team'), public.booking_label(v_booking), v_next)
                 else format('%s didn''t place their hold within ' || public.rule_duration_words(public.rule_payment_window()) || ' for your Gipedo Pano game at %s, %s',
                             coalesce(v_team, 'The other team'), public.booking_label(v_booking), v_next) end,
    'bookingId', v_booking.id,
    'reason', p_reason,
    -- N4c-1d: the reason and v_next make the variant; the values the words are built from.
    'words', 'values',
    'variant', case when p_reason = 'withdrawn' then 'withdrawn' else 'not_confirmed' end
               || case when v_reopened then '_reopened' else '_closed' end,
    'team', coalesce(v_team, 'The other team'),
    'window_minutes', public.rule_duration_minutes(public.rule_payment_window()),
    'lead_minutes', public.rule_duration_minutes(public.rule_gipedo_opponent_lead()))
  || public.booking_label_values(v_booking)
  || public.notice_ids(null, v_post.matched_team_id));
  return true;
end;
$function$;

-- gipedo_pull_out: latest definition in 20261208120005_pay_cancel_policy_functions.sql
CREATE OR REPLACE FUNCTION public.gipedo_pull_out(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_quote jsonb;
  v_side text;
  v_match public.matches;
  v_post public.squad_posts;
  v_other uuid;
  v_team text;
  v_opponent_share public.booking_payment_shares;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.losers_pay then
    raise exception 'use_losers_pay_pull_out';  -- B1d
  end if;
  v_quote := public.gipedo_pull_out_quote(p_booking_id, v_uid);
  if v_quote is null then
    raise exception 'cannot_pull_out';
  end if;
  v_side := v_quote ->> 'side';
  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'opposition' order by created_at desc limit 1 for update;
  select * into v_opponent_share from public.booking_payment_shares
  where booking_id = p_booking_id and gipedo_side = 'b' and status in ('pending', 'authorized')
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = booking_payment_shares.id);

  if v_quote ->> 'kind' = 'free' then
    -- An offer not yet held goes with the booking.
    if v_opponent_share.id is not null then
      update public.booking_payment_shares set status = 'cancelled' where id = v_opponent_share.id;
    end if;
    perform public.gipedo_cancel_booking(p_booking_id, 'The booking team cancelled before anyone took it on; holds are released.');
    return jsonb_build_object('result', 'cancelled', 'cents', 0);
  end if;

  v_other := case when v_side = 'a' then v_opponent_share.profile_id else v_booking.created_by end;
  select name into v_team from public.teams
  where id = case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end;

  if v_quote ->> 'kind' = 'forfeit' then
    select * into v_match from public.matches where booking_id = p_booking_id;
    if v_match.id is null then
      perform public.create_match_for_booking(p_booking_id);
      select * into v_match from public.matches where booking_id = p_booking_id;
    end if;
    if v_match.id is null then
      raise exception 'match_not_ready';
    end if;
    perform public.record_match_forfeit(v_match.id, v_side, 'pulled_out');
    perform public.send_notification(v_other, 'gipedo_pulled_out', jsonb_build_object(
      'title', 'Your opponent pulled out',
      'body', format('%s pulled out of your Gipedo Pano game at %s less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ' before kickoff, so they pay the '
                     || 'pitch and your hold is released.', coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'forfeit', 'team', coalesce(v_team, 'The other team'),
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours))
    ) || public.booking_label_values(v_booking) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
    return jsonb_build_object('result', 'forfeit', 'cents', (v_quote ->> 'cents')::integer);
  end if;

  perform public.gipedo_add_settlement((v_quote ->> 'share_id')::uuid, 'pull_out_fee');
  if v_side = 'a' then
    perform public.gipedo_cancel_booking(p_booking_id,
      'The booking team pulled out, so the slot is freed and the other team''s hold is released.');
  else
    update public.friendly_matches set status = 'cancelled'
    where squad_post_id = v_post.id and coalesce(status, '') <> 'cancelled';
    update public.squad_posts
    set status = case when now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_gipedo_opponent_lead()
                      then 'closed' else 'open' end,
        matched_team_id = null
    where id = v_post.id;
    perform public.booking_match_drop_friendly(p_booking_id);
    perform public.send_notification(v_other, 'gipedo_pulled_out', jsonb_build_object(
      'title', 'Your opponent pulled out',
      'body', format('%s pulled out of your Gipedo Pano game at %s. Your hold stays and your post is open again.',
                     coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'reopened', 'team', coalesce(v_team, 'The other team')
    ) || public.booking_label_values(v_booking) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
  end if;
  return jsonb_build_object('result', 'pulled_out', 'cents', (v_quote ->> 'cents')::integer);
end;
$function$

;
