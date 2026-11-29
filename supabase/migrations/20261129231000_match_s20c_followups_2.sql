-- S20C server follow-up 2 (decided by Panos, 29 November).
--
--   1. Age checks: accept_opposition, accept_opposition_post and
--      publish_booking call assert_age_ok right after the not_authenticated
--      check, as invite_opposition does (20261129211740): under 14 is
--      refused with too_young, no date of birth with needs_dob. Nothing else
--      changes in them.
--   2. stop_looking: when an open offer closes with 'stopped', side B's
--      captain(s) of that offer are told (new type opponent_search_stopped,
--      switchable): "Offer closed", "<side A team> stopped looking for an
--      opponent.", with offerId and bookingId (the app opens the offer's
--      card, which shows "This offer has closed."). Nobody is told when no
--      offer was out. This replaces 20261129211740's "No notification".
--
-- Re-created with create or replace from their latest definitions, same
-- signatures, so the grants stay as they are (diffs in the PR):
--   accept_opposition       20261124110000_pay_b1d_losers_pay.sql
--   accept_opposition_post  20261124110000_pay_b1d_losers_pay.sql
--   publish_booking         20261124120000_pay_b1d_losers_pay_rules.sql
--   stop_looking            20261129211740_match_s20c_followups.sql

insert into public.notification_types (type, always_sent) values ('opponent_search_stopped', false)
on conflict (type) do nothing;

-- ---- 1. Age checks -------------------------------------------------------------------------

-- As in 20261124110000_pay_b1d_losers_pay.sql, plus the age check.
create or replace function public.accept_opposition(p_invite_id uuid, p_mode text, p_losers_pay boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.booking_opposition_invites;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_invite from public.booking_opposition_invites where id = p_invite_id;
  if v_invite.id is null or v_invite.invited_profile_id is distinct from auth.uid() and v_invite.invited_team_id is null then
    raise exception 'not_invited';
  end if;
  if v_invite.invited_team_id is not null and not public.is_team_captain(v_invite.invited_team_id, auth.uid()) then
    if exists (select 1 from public.team_members tm where tm.team_id = v_invite.invited_team_id and tm.profile_id = auth.uid()) then
      raise exception 'not_captain';
    end if;
    raise exception 'not_invited';
  end if;

  return public.accept_opposition_internal(v_invite.booking_id, v_invite.invited_team_id, p_mode, p_losers_pay);
end;
$$;

-- As in 20261124110000_pay_b1d_losers_pay.sql, plus the age check.
create or replace function public.accept_opposition_post(p_post_id uuid, p_mode text, p_losers_pay boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.squad_posts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_post from public.squad_posts where id = p_post_id;
  if v_post.id is null or v_post.type <> 'opposition' or v_post.venue_booking_id is null then
    raise exception 'post_not_found';
  end if;
  if v_post.status = 'closed' then
    raise exception 'post_closed';
  end if;
  return public.accept_opposition_internal(v_post.venue_booking_id, null, p_mode, p_losers_pay);
end;
$$;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, plus the age check.
create or replace function public.publish_booking(p_booking_id uuid, p_kind text)
returns public.squad_posts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_error text;
  v_needed integer;
  v_post public.squad_posts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if p_kind is null or p_kind not in ('players', 'opposition') then
    raise exception 'invalid_kind';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.booking_kind is null then
    raise exception 'not_found';
  end if;
  if v_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = auth.uid() and left_at is null
    order by side limit 1;
    if v_side.booking_id is null or (p_kind = 'opposition' and v_side.side <> 'a') then
      raise exception 'not_your_booking';
    end if;
  elsif v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);

  if p_kind = 'opposition' then
    v_error := public.opposition_open_error(v_booking);
    if v_error is not null then
      raise exception '%', v_error;
    end if;
    if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
      raise exception 'opposition_found';
    end if;
    select * into v_post from public.squad_posts
    where venue_booking_id = p_booking_id and type = 'opposition' and status = 'open';
    if v_post.id is null then
      insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                      players_needed, total, filled, side)
      values ('opposition', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
              v_booking.format, 'open', auth.uid(), p_booking_id, v_booking.capacity / 2, v_booking.capacity / 2, 0, 'b')
      returning * into v_post;
    end if;
    return v_post;
  end if;

  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if v_side.side = 'b' and v_side.paid_at is null then
    raise exception 'side_not_paid';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  v_needed := coalesce(v_side.players, v_booking.capacity)
    - (select count(*) from public.booking_payment_shares s
       where s.booking_id = p_booking_id and (v_side.side is null or s.side = v_side.side)
         and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'));
  if v_needed <= 0 then
    raise exception 'booking_full';
  end if;

  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'players' and status = 'open' and side is not distinct from v_side.side;
  if v_post.id is not null then
    -- 24 November: the players who already joined it count too, or the next
    -- joiner would find it full (squad_full): joiners so far + open spots.
    v_needed := v_needed + (select count(*) from public.squad_post_joiners j
                            where j.post_id = v_post.id
                              and exists (select 1 from public.booking_payment_shares s
                                          where s.booking_id = p_booking_id and s.profile_id = j.profile_id
                                            and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')));
    update public.squad_posts set players_needed = v_needed, total = v_needed where id = v_post.id returning * into v_post;
    return v_post;
  end if;
  insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                  players_needed, total, filled, side)
  values ('players', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
          v_booking.format, 'open', auth.uid(), p_booking_id, v_needed, v_needed, 0, v_side.side)
  returning * into v_post;
  return v_post;
end;
$$;

-- ---- 2. stop_looking ----------------------------------------------------------------------

-- As in 20261129211740_match_s20c_followups.sql, plus side B's captains are told.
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
        'offerId', v_offer.id, 'bookingId', p_booking_id));
    end loop;
  end loop;
  update public.opponent_requests set status = 'closed', closed_reason = 'stopped', updated_at = now()
  where id = v_req.id;
  return jsonb_build_object('status', 'closed', 'booking_id', p_booking_id, 'request_id', v_req.id,
                            'closed_reason', 'stopped');
end;
$$;
