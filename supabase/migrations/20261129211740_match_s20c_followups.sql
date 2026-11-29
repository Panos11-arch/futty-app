-- S20C server follow-up (decided by Panos, 29 November).
--
--   1. stop_looking (new): side A's captain (the same check as
--      set_my_side_a_team: the booker or side A's captain) stops the search
--      for an opponent. The open search (searching, offered or exhausted)
--      closes with closed_reason 'stopped'; an open offer (not yet agreed)
--      closes with 'stopped' and both teams' locks are freed. Refused once
--      an offer is agreed (side B is paying): offer_agreed; with no open
--      search: no_search. No notification: side B's card shows "This offer
--      has closed." when opened. Afterwards he can change Play as and start
--      a new search (request_opponent reopens a closed search).
--   2. invite_opposition: changing side A's team (Play as) is refused with
--      opponent_search_open only while an offer is out (the search is
--      'offered' or an offer is open), the same rule as set_my_side_a_team
--      (#287). Inviting teams or players without changing Play as always
--      works. It now checks the caller's age first (assert_age_ok, A1/A2;
--      decided by Anghelo, 29 November: a behaviour change).
--   3. opponent_offer_detail: your_share_all, side B's pay-for-everyone
--      figure, for side B's captain only (null for everyone else), from the
--      existing money functions with the caller's Premium, as
--      my_opposition_invites does: a normal half pitch is money_share's
--      pay_all card total, Losers pay is money_losers_pay_hold's pay_all
--      hold. Every other field is unchanged.
--
-- Locks (every S20C function): the booking, then the search, then the
-- offers, then the team locks.
--
-- Re-created from their latest definitions (diffs in the PR):
--   invite_opposition      20261129100000_pay_s20a_side_a_team.sql
--   opponent_offer_detail  20261129200000_match_s20c_opponent_matching.sql

-- ---- 1. stop_looking -----------------------------------------------------------------------

create function public.stop_looking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_req public.opponent_requests;
  v_offer public.opponent_offers;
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
  end loop;
  update public.opponent_requests set status = 'closed', closed_reason = 'stopped', updated_at = now()
  where id = v_req.id;
  return jsonb_build_object('status', 'closed', 'booking_id', p_booking_id, 'request_id', v_req.id,
                            'closed_reason', 'stopped');
end;
$$;

-- ---- 2. invite_opposition ------------------------------------------------------------------

-- As in 20261129100000_pay_s20a_side_a_team.sql, plus S20C: age checks
-- first, and Play as can't change while an offer is out.
create or replace function public.invite_opposition(
  p_booking_id uuid,
  p_profile_ids uuid[] default '{}',
  p_team_ids uuid[] default '{}',
  p_side_a_team_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
      'bookingId', p_booking_id, 'inviteId', v_invite.id));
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
$$;

-- ---- 3. opponent_offer_detail --------------------------------------------------------------

-- As in 20261129200000_match_s20c_opponent_matching.sql, plus your_share_all
-- (side B's captain's pay-for-everyone amount; null for everyone else).
create or replace function public.opponent_offer_detail(p_offer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_me text;
  v_other uuid;
  v_teams jsonb;
  v_amount integer;
  v_kind text;
  v_premium boolean;
  v_share_all jsonb;
  v_all_amount integer;
  v_all_kind text;
  v_premium_me boolean;
begin
  select * into v_offer from public.opponent_offers where id = p_offer_id;
  if auth.uid() is null or v_offer.id is null
     or not exists (select 1 from public.team_members tm
                    where tm.team_id in (v_offer.team_a_id, v_offer.team_b_id) and tm.profile_id = auth.uid()) then
    raise exception 'offer_not_found';
  end if;
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id;
  select * into v_side_a from public.booking_sides where booking_id = v_booking.id and side = 'a';
  v_me := case when exists (select 1 from public.team_members tm
                            where tm.team_id = v_offer.team_a_id and tm.profile_id = auth.uid()) then 'a' else 'b' end;
  v_other := case when v_me = 'a' then v_offer.team_b_id else v_offer.team_a_id end;

  -- Your share, from the money functions. Side B hasn't chosen how it pays:
  -- each player's pay-for-myself share (Losers pay: the hold). Side A: as
  -- side A pays.
  if v_me = 'b' or v_side_a.payment_mode = 'each_pays_responsible' then
    if v_booking.losers_pay then
      select x.card_cents into v_amount
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'each_pays_responsible', false, false) x;
      v_kind := 'losers_pay_hold';
    else
      select x.card_cents into v_amount
      from public.money_share(v_booking.amount_cents / 2, v_booking.capacity / 2, 'each_pays_responsible', false, false, 'card') x;
      v_kind := 'per_player';
    end if;
  else
    v_premium := exists (select 1 from public.profiles where id = v_side_a.captain_id and is_premium);
    if v_booking.losers_pay then
      select x.card_cents into v_amount
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'pay_all', true, v_premium) x;
      v_kind := 'losers_pay_hold';
    else
      select x.card_cents into v_amount
      from public.money_share(v_booking.amount_cents / 2, v_booking.capacity / 2, 'pay_all', true, v_premium, 'card') x;
      v_kind := 'captain_total';
    end if;
  end if;

  -- S20C follow-up: side B's captain also sees what paying for everyone
  -- costs him (his Premium, as my_opposition_invites' pay_all amounts).
  if v_me = 'b' and public.is_team_captain(v_offer.team_b_id, auth.uid()) then
    v_premium_me := exists (select 1 from public.profiles where id = auth.uid() and is_premium);
    if v_booking.losers_pay then
      select x.card_cents into v_all_amount
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'pay_all', true, v_premium_me) x;
      v_all_kind := 'losers_pay_hold';
    else
      select x.card_cents into v_all_amount
      from public.money_share(v_booking.amount_cents / 2, v_booking.capacity / 2, 'pay_all', true, v_premium_me, 'card') x;
      v_all_kind := 'captain_total';
    end if;
    v_share_all := jsonb_build_object('kind', v_all_kind, 'amount_cents', v_all_amount);
  end if;

  select jsonb_object_agg(x.side, x.team) into v_teams
  from (
    select s.side, jsonb_build_object(
             'id', t.id, 'name', t.name, 'kit_colour', t.kit_colour, 'city', t.city,
             'level', l.level, 'provisional', l.provisional,
             'rank', (select r.rank from public.power_ranking_standing(v_booking.format, now()) r where r.team_id = t.id)) as team
    from (values ('a', v_offer.team_a_id), ('b', v_offer.team_b_id)) s (side, team_id)
    join public.teams t on t.id = s.team_id
    cross join lateral public.team_level(t.id, v_booking.format) l
  ) x;

  return jsonb_build_object(
    'id', v_offer.id, 'status', v_offer.status, 'expires_at', v_offer.expires_at, 'my_side', v_me,
    'booking_id', v_booking.id,
    'kickoff_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
    'format', v_booking.format, 'losers_pay', v_booking.losers_pay,
    'venue_name', (select v.name from public.venues v where v.id = v_booking.venue_id),
    'pitch_names', coalesce((select jsonb_agg(p.name order by p.sort_order, p.name)
                             from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
                             where bp.booking_id = v_booking.id), '[]'::jsonb),
    'team_a', v_teams -> 'a', 'team_b', v_teams -> 'b',
    'other_form', coalesce((select jsonb_agg(f.result order by f.position)
                            from public.team_form f where f.team_id = v_other), '[]'::jsonb),
    'other_members', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', p.id,
                                 'name', case when public.name_hidden(p.id, p.date_of_birth)
                                              then public.minor_first_name(p.first_name, p.full_name)
                                              else coalesce(nullif(p.full_name, ''), p.username, 'Player') end)
                                 order by (tm.role = 'captain') desc, tm.joined_at, tm.id)
                               from public.team_members tm join public.profiles p on p.id = tm.profile_id
                               where tm.team_id = v_other), '[]'::jsonb),
    'your_share', jsonb_build_object('kind', v_kind, 'amount_cents', v_amount),
    'your_share_all', v_share_all,
    'a_accepted', v_offer.a_accepted_at is not null, 'b_accepted', v_offer.b_accepted_at is not null,
    'can_answer', v_offer.status = 'open' and now() < v_offer.expires_at
                  and ((v_me = 'a' and v_offer.captain_a_id = auth.uid() and v_offer.a_accepted_at is null)
                       or (v_me = 'b' and public.is_team_captain(v_offer.team_b_id, auth.uid()) and v_offer.b_accepted_at is null)));
end;
$$;

revoke all on function public.stop_looking(uuid) from public, anon;
grant execute on function public.stop_looking(uuid) to authenticated, service_role;
