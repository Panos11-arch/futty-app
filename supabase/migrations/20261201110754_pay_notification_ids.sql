-- Every player or team notice carries the id its disc shows (notifications
-- inbox, #309): data.profileId for the player who caused it, only when the
-- recipient may see that player (visible_profile_id, #299: not across a
-- block, adult to minor, or a deleted account), and data.teamId for the team
-- it's about. Each function below is re-created from its latest definition;
-- the only change is `|| public.notice_ids(...)` on a notice's data. Titles,
-- bodies, other keys, recipients and timing are unchanged. Notices already
-- sent are not touched.

-- The ids a notice adds, leaving out any that is null, so a hidden player is
-- no key at all (never "profileId": null).
create function public.notice_ids(p_profile_id uuid, p_team_id uuid)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object('profileId', p_profile_id, 'teamId', p_team_id));
$$;

revoke all on function public.notice_ids(uuid, uuid) from public, anon, authenticated;
grant execute on function public.notice_ids(uuid, uuid) to service_role;

-- send_message: from its latest definition.
CREATE OR REPLACE FUNCTION public.send_message(p_conversation_id uuid, p_body text, p_client_id uuid)
 RETURNS TABLE(id uuid, client_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_side uuid;
  v_others uuid[];
  v_refusal text;
  v_body text;
  v_row public.messages;
  v_other uuid;
  v_title text;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if p_client_id is null then
    raise exception 'client_id_required';
  end if;

  -- A retry of a send that already went through returns it again.
  select * into v_row from public.messages m where m.sender_id = v_me and m.client_id = p_client_id;
  if found then
    if v_row.conversation_id <> p_conversation_id then
      raise exception 'client_id_reused';
    end if;
    return query select v_row.id, v_row.client_id, v_row.created_at;
    return;
  end if;

  v_side := public.my_conversation_side(p_conversation_id);
  select array_agg(o.profile_id) into v_others from public.conversation_others(p_conversation_id, v_me) o;
  if v_others is null then
    raise exception 'no_captain';
  end if;
  v_refusal := public.message_refusal(v_me, v_others);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  v_body := public.message_body(p_body);
  perform public.assert_message_rate(v_me);

  insert into public.messages (conversation_id, sender_id, sender_team_id, body, client_id)
  values (p_conversation_id, v_me, v_side, v_body, p_client_id)
  returning * into v_row;

  update public.conversations set last_message_at = v_row.created_at where conversations.id = p_conversation_id;

  insert into public.conversation_reads as r (conversation_id, profile_id, last_read_at, last_delivered_at)
  values (p_conversation_id, v_me, v_row.created_at, v_row.created_at)
  on conflict (conversation_id, profile_id)
  do update set last_read_at = greatest(r.last_read_at, excluded.last_read_at),
                last_delivered_at = greatest(r.last_delivered_at, excluded.last_delivered_at);

  -- Push the other side, once per unread run.
  v_title := public.message_display_name(v_me);
  foreach v_other in array v_others loop
    if not exists (
      select 1 from public.messages m
      left join public.conversation_reads r on r.conversation_id = m.conversation_id and r.profile_id = v_other
      where m.conversation_id = p_conversation_id
        and m.id <> v_row.id
        and m.sender_id is distinct from v_other
        and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
    ) then
      perform public.send_notification(v_other, 'message_new', jsonb_build_object(
        'title', v_title,
        'body', left(v_body, 100),
        'conversationId', p_conversation_id)
        || public.notice_ids(public.visible_profile_id(v_other, v_me), null));
    end if;
  end loop;

  return query select v_row.id, v_row.client_id, v_row.created_at;
end;
$function$;

-- booking_invite_send: from its latest definition.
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
    'cashOk', public.booking_cash_allowed(p_booking) and not public.profile_has_debt(p_profile))
    || public.notice_ids(public.visible_profile_id(p_profile, p_inviter), null));
  return v_invite;
end;
$function$;

-- notify_fixture_agreed: from its latest definition.
CREATE OR REPLACE FUNCTION public.notify_fixture_agreed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_recipient uuid;
  v_home_name text;
  v_away_name text;
begin
  if new.status <> 'agreed' or old.status is not distinct from new.status then
    return new;
  end if;

  select name into v_home_name from public.teams where id = new.home_team_id;
  select name into v_away_name from public.teams where id = new.away_team_id;

  for v_recipient in
    select profile_id from public.team_members
    where team_id in (new.home_team_id, new.away_team_id) and role = 'captain'
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'fixture_agreed',
      'Fixture confirmed',
      coalesce(v_home_name, 'Home') || ' vs ' || coalesce(v_away_name, 'Away') || ' is locked in.',
      jsonb_build_object('fixtureId', new.id)
        || public.notice_ids(null, case when exists (select 1 from public.team_members tm
                                                  where tm.team_id = new.home_team_id and tm.profile_id = v_recipient
                                                    and tm.role = 'captain')
                                      then new.away_team_id else new.home_team_id end)
    );
  end loop;

  return new;
end;
$function$;

-- notify_fixture_message: from its latest definition.
CREATE OR REPLACE FUNCTION public.notify_fixture_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_home uuid;
  v_away uuid;
  v_other_team uuid;
  v_recipient uuid;
  v_sender_name text;
begin
  select home_team_id, away_team_id into v_home, v_away
  from public.league_fixtures where id = new.fixture_id;

  v_other_team := case when new.sender_team_id = v_home then v_away else v_home end;

  select profile_id into v_recipient
  from public.team_members
  where team_id = v_other_team and role = 'captain'
  limit 1;

  if v_recipient is null then
    return new;
  end if;

  select name into v_sender_name from public.teams where id = new.sender_team_id;

  insert into public.notifications (profile_id, type, title, body, data)
  values (
    v_recipient,
    'fixture_message',
    coalesce(v_sender_name, 'The other captain') || ' sent a message',
    left(new.message, 120),
    jsonb_build_object('fixtureId', new.fixture_id)
      || public.notice_ids(null, new.sender_team_id)
  );

  return new;
end;
$function$;

-- opponent_offer_next: from its latest definition.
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
        'bookingId', v_booking.id));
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
      'bookingId', v_booking.id, 'offerId', v_offer.id)
      || public.notice_ids(null, case when v_captain = v_offer.captain_a_id then v_offer.team_b_id else v_offer.team_a_id end));
  end loop;
  return v_offer.id;
end;
$function$;

-- answer_opponent_offer: from its latest definition.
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
    'bookingId', v_booking.id, 'offerId', v_offer.id, 'shareId', v_result ->> 'share_id')
    || public.notice_ids(null, v_offer.team_a_id));
  return jsonb_build_object('status', 'agreed', 'offer_id', v_offer.id, 'booking_id', v_booking.id);
end;
$function$;

-- opponent_on_side_b_joined: from its latest definition.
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
          'bookingId', v_booking.id, 'offerId', v_offer.id)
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

-- accept_opposition_internal: from its latest definition.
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
    'bookingId', v_booking.id)
    || public.notice_ids(null, p_team_id));

  return jsonb_build_object(
    'booking_id', v_booking.id, 'side', 'b', 'share_id', v_share_id, 'payment_mode', p_mode,
    'amount_cents', coalesce(v_money.card_cents, 0),
    'pay_by', public.money_payment_window_ends_at(now()));
end;
$function$;

-- invite_opposition: from its latest definition.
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
      'bookingId', p_booking_id, 'inviteId', v_invite.id)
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
        'bookingId', p_booking_id, 'inviteId', v_invite.id, 'teamId', v_invite.invited_team_id));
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

-- opponent_on_side_removed: from its latest definition.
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
            'bookingId', v_booking.id)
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

-- booking_side_left: from its latest definition.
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
  if now() >= v_kickoff - public.rule_refund_cutoff() then
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_left.side;
    perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side cancelled',
      'body', format('%s cancelled their side of %s less than %s before kickoff. Your game goes ahead.',
                     v_name, public.booking_label(v_booking), public.rule_duration_words(public.rule_refund_cutoff())),
      'bookingId', p_booking_id)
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
                     public.rule_duration_words(public.rule_refund_cutoff())),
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
    'bookingId', p_booking_id)
    || public.notice_ids(null, v_left.team_id));
end;
$function$;

-- losers_pay_pull_out: from its latest definition.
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
      'bookingId', p_booking_id)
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
      v_fee := least(public.rule_cancel_fee_cents() * v_side.players, v_share.pitch_cents + v_share.fee_cents);
    else
      -- Rule 2 (23 November): from each player's own hold.
      v_fee := least(public.rule_cancel_fee_cents(), v_share.pitch_cents + v_share.fee_cents);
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
             public.money_format_euros(public.rule_cancel_fee_cents())));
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
$function$;

-- booking_side_b_lapse_due: from its latest definition.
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
      'bookingId', v_booking.id)
      || public.notice_ids(null, v_side.team_id));
    perform public.send_notification(v_side.captain_id, 'opposition_lapsed', jsonb_build_object(
      'title', 'Your place was released',
      'body', format('You didn''t pay within %s for %s, so the place went back to the invite.',
                     public.rule_duration_words(public.rule_payment_window()), public.booking_label(v_booking)),
      'bookingId', v_booking.id)
      || public.notice_ids(null, (select s.team_id from public.booking_sides s
                                  where s.booking_id = v_booking.id and s.side = 'a')));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- opponent_lapse_side_b: from its latest definition.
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
    'bookingId', v_booking.id)
    || public.notice_ids(null, v_side.team_id));
  perform public.send_notification(v_side.captain_id, 'opposition_lapsed', jsonb_build_object(
    'title', 'Your place was released',
    'body', format('You didn''t pay before the opposition deadline for %s, so the place was released.',
                   public.booking_label(v_booking)),
    'bookingId', v_booking.id)
    || public.notice_ids(null, (select s.team_id from public.booking_sides s
                                where s.booking_id = v_booking.id and s.side = 'a')));
  return true;
end;
$function$;

-- gipedo_withdraw_offer: from its latest definition.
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
    'reason', p_reason
  ) || public.notice_ids(null, v_post.matched_team_id));
  return true;
end;
$function$;

-- gipedo_pull_out: from its latest definition.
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
      'body', format('%s pulled out of your Gipedo Pano game at %s less than ' || public.rule_duration_words(public.rule_refund_cutoff()) || ' before kickoff, so they pay the '
                     || 'pitch and your hold is released.', coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id
    ) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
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
      'bookingId', p_booking_id
    ) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
  end if;
  return jsonb_build_object('result', 'pulled_out', 'cents', (v_quote ->> 'cents')::integer);
end;
$function$;

-- remove_team_member: from its latest definition.
CREATE OR REPLACE FUNCTION public.remove_team_member(p_team_id uuid, p_profile_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if public.my_team_role_locked(p_team_id) is distinct from 'captain' then
    raise exception 'not_captain';
  end if;
  if p_profile_id = auth.uid() then
    raise exception 'use_leave';
  end if;
  delete from public.team_members where team_id = p_team_id and profile_id = p_profile_id;
  if not found then
    raise exception 'not_member';
  end if;

  select * into v_team from public.teams where id = p_team_id;
  perform public.send_notification(p_profile_id, 'team_member_removed', jsonb_build_object(
    'title', 'Removed from team',
    'body', format('You''re no longer in %s.', v_team.name))
    || public.notice_ids(null, p_team_id));
end;
$function$;

-- notify_squad_post_created: from its latest definition.
CREATE OR REPLACE FUNCTION public.notify_squad_post_created()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue_name text;
  v_poster_name text;
  v_team_name text;
  v_when text;
  v_title text;
  v_body text;
  v_recipient uuid;
begin
  select name into v_venue_name from public.venues where id = new.venue_id;
  -- "Sat 18:00" — Cyprus local time, same zone convention as
  -- supabase/scores.sql etc. Kept short: this also has to fit a push
  -- notification body alongside the subject/position/venue.
  v_when := to_char(new.scheduled_at at time zone 'Asia/Nicosia', 'Dy HH24:MI');

  if new.type = 'players' then
    select username into v_poster_name from public.profiles where id = new.posted_by;
    -- Items 2/5 — naming the specific position (when given) up front is what
    -- lets a recipient tell at a glance whether this post is relevant to
    -- them, instead of a generic "needs players" every time.
    v_title := case when new.position_needed is not null then 'Needs a ' || new.position_needed
      else 'Looking for players' end;
    v_body := coalesce(v_poster_name, 'Someone') ||
      (case when new.position_needed is not null then ' needs a ' || new.position_needed
        else ' needs players' end) ||
      ' — ' || new.format || ' at ' || coalesce(v_venue_name, 'a venue') || ', ' || v_when;
  else
    select name into v_team_name from public.teams where id = new.team_id;
    -- Item 3 — informational only, never a hard filter (see
    -- squad_post_notification_recipients — matching stays city+format only).
    v_title := case when new.level_needed is not null then 'Looking for a ' || new.level_needed || '-level opponent'
      else 'Looking for opposition' end;
    v_body := coalesce(v_team_name, 'A team') ||
      (case when new.level_needed is not null then ' is looking for a ' || new.level_needed || '-level opponent'
        else ' wants a match' end) ||
      ' — ' || new.format || ' at ' || coalesce(v_venue_name, 'a venue') || ', ' || v_when;
  end if;

  for v_recipient in select recipients.profile_id from public.squad_post_notification_recipients(new.id) as recipients
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (v_recipient, 'squad_post', v_title, v_body, jsonb_build_object('postId', new.id, 'postType', new.type)
      || public.notice_ids(public.visible_profile_id(v_recipient, new.posted_by), null));
  end loop;

  return new;
end;
$function$;

-- notify_squad_post_joiner: from its latest definition.
CREATE OR REPLACE FUNCTION public.notify_squad_post_joiner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_joiner_name text;
begin
  select * into v_post from public.squad_posts where id = new.post_id;

  if v_post.posted_by is null or v_post.posted_by = new.profile_id then
    return new;
  end if;

  select username into v_joiner_name from public.profiles where id = new.profile_id;

  insert into public.notifications (profile_id, type, title, body, data)
  values (
    v_post.posted_by,
    'squad_post',
    'New player joined',
    coalesce(v_joiner_name, 'A player') || ' joined your "need players" post',
    jsonb_build_object('postId', v_post.id, 'postType', v_post.type)
      || public.notice_ids(public.visible_profile_id(v_post.posted_by, new.profile_id), null)
  );

  return new;
end;
$function$;

-- notify_squad_post_matched: from its latest definition.
CREATE OR REPLACE FUNCTION public.notify_squad_post_matched()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_recipient uuid;
begin
  if new.status <> 'matched' or old.status is not distinct from new.status then
    return new;
  end if;

  if new.posted_by is not null then
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      new.posted_by,
      'squad_post',
      'Your post was matched',
      'Your "' || new.type || '" post found a match.',
      jsonb_build_object('postId', new.id, 'postType', new.type)
    );
  end if;

  for v_recipient in
    select profile_id from public.squad_post_joiners where post_id = new.id
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'squad_post',
      'Game confirmed',
      'A game you joined is now confirmed.',
      jsonb_build_object('postId', new.id, 'postType', new.type)
        || public.notice_ids(public.visible_profile_id(v_recipient, new.posted_by), null)
    );
  end loop;

  return new;
end;
$function$;
