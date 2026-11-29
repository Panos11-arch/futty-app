-- S20C (2): who can be offered, and in what order
-- (20261129200000_match_s20c_opponent_matching.sql, opponent_candidates).
--   * Within ±1 of side A's level (±2 once widened), looking for games,
--     playing that format, free that day, time and place, not already
--     playing then, not in another open offer, never offered before for this
--     booking, no block between the rosters.
--   * Best first: closest level, then closest power ranking points for the
--     format, then the nearest home city to the venue (no city last).
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20c2 (k text primary key, v uuid) on commit drop;
grant all on s20c2 to authenticated, anon, service_role;
create function tests.s20c2(p_key text) returns uuid language sql stable as $$ select v from s20c2 where k = p_key $$;

create function tests.s20c2_names(p_booking uuid, p_band integer)
returns text[]
language sql
security definer
set search_path = ''
as $$
  select coalesce(array_agg(t.name order by x.ord), '{}')
  from public.opponent_candidates(p_booking, p_band) with ordinality x (candidate_team_id, candidate_level, level_gap,
                                                                       points_gap, distance_km, ord)
  join public.teams t on t.id = x.candidate_team_id;
$$;

-- Side A (level 6.0) books at a Limassol venue, 3 days ahead, 12:00-13:00.
do $$
declare
  cap_a uuid := tests.create_user('s20c2-a@futty.test');
  venue uuid := tests.s20c_venue('Limassol');
  a uuid := tests.s20c_team('S20c2 A', cap_a, array[6.0], 'Limassol');
  bk uuid;
begin
  bk := tests.s20c_booking(cap_a, a, venue);
  insert into s20c2 values ('cap_a', cap_a), ('venue', venue), ('a', a), ('bk', bk);
end $$;

-- 1. The level band: ±1 includes a gap of exactly 1.0, ±2 widens it.
do $$
declare
  bk uuid := tests.s20c2('bk');
begin
  perform tests.s20c_looking(tests.s20c_team('S20c2 Near', tests.create_user('s20c2-near@futty.test'), array[6.5], 'Limassol'));
  perform tests.s20c_looking(tests.s20c_team('S20c2 Edge', tests.create_user('s20c2-edge@futty.test'), array[5.0], 'Limassol'));
  perform tests.s20c_looking(tests.s20c_team('S20c2 Wide', tests.create_user('s20c2-wide@futty.test'), array[7.5], 'Limassol'));
  perform tests.s20c_looking(tests.s20c_team('S20c2 Far', tests.create_user('s20c2-far@futty.test'), array[8.5], 'Limassol'));
  assert tests.s20c2_names(bk, 1) = array['S20c2 Near', 'S20c2 Edge'],
    format('±1: 6.5 then 5.0, got %s', tests.s20c2_names(bk, 1));
  assert tests.s20c2_names(bk, 2) = array['S20c2 Near', 'S20c2 Edge', 'S20c2 Wide'],
    format('±2 adds 7.5, never 8.5, got %s', tests.s20c2_names(bk, 2));
  -- Side A's own team, and a team not looking, never.
  perform tests.s20c_looking(tests.s20c2('a'));
  perform tests.s20c_team('S20c2 Idle', tests.create_user('s20c2-idle@futty.test'), array[6.0], 'Limassol');
  assert not ('S20c2 A' = any (tests.s20c2_names(bk, 2))) and not ('S20c2 Idle' = any (tests.s20c2_names(bk, 2))),
    'not side A, not a team that isn''t looking';
  update public.team_looking_for_games set enabled = false;
end $$;

-- 2. Order: level gap, then power ranking points gap, then distance from the
-- team's home city to the venue; a team with no city last.
do $$
declare
  bk uuid := tests.s20c2('bk');
  a uuid := tests.s20c2('a');
  pts uuid := tests.s20c_team('S20c2 Points', tests.create_user('s20c2-pts@futty.test'), array[6.5], 'Paphos');
  home uuid := tests.s20c_team('S20c2 Home', tests.create_user('s20c2-home@futty.test'), array[6.5], 'Limassol');
  away uuid := tests.s20c_team('S20c2 Away', tests.create_user('s20c2-away@futty.test'), array[6.5], 'Paphos');
  nowhere uuid := tests.s20c_team('S20c2 Nowhere', tests.create_user('s20c2-nowhere@futty.test'), array[6.5]);
  close_level uuid := tests.s20c_team('S20c2 Same', tests.create_user('s20c2-same@futty.test'), array[6.0], 'Paphos');
  names text[];
begin
  perform tests.s20c_looking(pts);
  perform tests.s20c_looking(home);
  perform tests.s20c_looking(away);
  perform tests.s20c_looking(nowhere);
  perform tests.s20c_looking(close_level);
  -- Side A 1100 points; Points 1080 (gap 20); Home, Away, Nowhere 1000 (gap 100).
  perform tests.s20c_points(a, pts, 1100);
  perform tests.s20c_points(pts, a, 1080);
  names := tests.s20c2_names(bk, 1);
  assert names = array['S20c2 Same', 'S20c2 Points', 'S20c2 Home', 'S20c2 Away', 'S20c2 Nowhere'],
    format('level, then points, then distance, no city last; got %s', names);
  update public.team_looking_for_games set enabled = false;
end $$;

-- 3. Looking for games must fit the game: format, day, time window, place.
do $$
declare
  bk uuid := tests.s20c2('bk');
  b public.venue_bookings;
  v_dow smallint;
  other_day smallint;
  names text[];
begin
  select * into b from public.venue_bookings where id = bk;
  v_dow := extract(isodow from b.booking_day)::smallint;
  other_day := (v_dow % 7) + 1;
  perform tests.s20c_looking(tests.s20c_team('S20c2 Fits', tests.create_user('s20c2-fits@futty.test'), array[6.0]));
  perform tests.s20c_looking(tests.s20c_team('S20c2 Sevens', tests.create_user('s20c2-7s@futty.test'), array[6.0]),
                             p_formats => array['7-a-side']);
  perform tests.s20c_looking(tests.s20c_team('S20c2 Wrong day', tests.create_user('s20c2-day@futty.test'), array[6.0]),
                             p_days => array[other_day]);
  perform tests.s20c_looking(tests.s20c_team('S20c2 Evenings', tests.create_user('s20c2-eve@futty.test'), array[6.0]),
                             p_from => '18:00');
  perform tests.s20c_looking(tests.s20c_team('S20c2 Window', tests.create_user('s20c2-win@futty.test'), array[6.0]),
                             p_from => '12:00', p_to => '13:00');
  perform tests.s20c_looking(tests.s20c_team('S20c2 Paphos only', tests.create_user('s20c2-paphos@futty.test'), array[6.0]),
                             p_cities => array['Paphos']);
  perform tests.s20c_looking(tests.s20c_team('S20c2 Limassol', tests.create_user('s20c2-lim@futty.test'), array[6.0]),
                             p_cities => array['Limassol']);
  perform tests.s20c_looking(tests.s20c_team('S20c2 This venue', tests.create_user('s20c2-venue@futty.test'), array[6.0]),
                             p_cities => array['Paphos'], p_venues => array[tests.s20c2('venue')]);
  select array_agg(n order by n) into names from unnest(tests.s20c2_names(bk, 1)) n;
  assert names = array['S20c2 Fits', 'S20c2 Limassol', 'S20c2 This venue', 'S20c2 Window'],
    format('only the teams the game fits, got %s', names);
  update public.team_looking_for_games set enabled = false;
end $$;

-- 4. Not already playing then, not locked in another offer, never offered
-- before for this booking, no block between the rosters, a captain who isn't
-- in the booking.
do $$
declare
  bk uuid := tests.s20c2('bk');
  cap_busy uuid := tests.create_user('s20c2-busy@futty.test');
  busy uuid := tests.s20c_team('S20c2 Busy', cap_busy, array[6.0]);
  locked uuid := tests.s20c_team('S20c2 Locked', tests.create_user('s20c2-locked@futty.test'), array[6.0]);
  before uuid := tests.s20c_team('S20c2 Before', tests.create_user('s20c2-before@futty.test'), array[6.0]);
  cap_blocked uuid := tests.create_user('s20c2-blocked@futty.test');
  blocked uuid := tests.s20c_team('S20c2 Blocked', cap_blocked, array[6.0]);
  roster_block uuid := tests.s20c_team('S20c2 Roster block', tests.create_user('s20c2-rb@futty.test'), array[6.0, 6.0]);
  free uuid := tests.s20c_team('S20c2 Free', tests.create_user('s20c2-free@futty.test'), array[6.0]);
  a_player uuid := tests.create_user('s20c2-a-player@futty.test');
  other_venue uuid := tests.s20c_venue('Nicosia');
  other_bk uuid;
  b public.venue_bookings;
  v_req uuid;
  v_offer uuid;
  names text[];
begin
  perform tests.s20c_looking(busy);
  perform tests.s20c_looking(locked);
  perform tests.s20c_looking(before);
  perform tests.s20c_looking(blocked);
  perform tests.s20c_looking(roster_block);
  perform tests.s20c_looking(free);
  select * into b from public.venue_bookings where id = bk;

  -- Busy plays elsewhere at the same time (side A of another booking).
  other_bk := tests.s20c_booking(cap_busy, busy, other_venue, (b.booking_day - tests.cyprus_today()), b.start_time);
  -- Locked is in another booking's open offer.
  insert into public.opponent_requests (booking_id, requested_by, status) values (other_bk, cap_busy, 'offered')
  returning id into v_req;
  insert into public.opponent_offers (request_id, booking_id, team_a_id, team_b_id, captain_a_id, expires_at)
  values (v_req, other_bk, busy, locked, cap_busy, now() + interval '1 hour') returning id into v_offer;
  insert into public.opponent_offer_locks values (locked, v_offer);
  -- Before was offered for this booking already (and declined).
  insert into public.opponent_requests (booking_id, requested_by) values (bk, tests.s20c2('cap_a')) returning id into v_req;
  insert into public.opponent_offers (request_id, booking_id, team_a_id, team_b_id, captain_a_id, expires_at, status)
  values (v_req, bk, tests.s20c2('a'), before, tests.s20c2('cap_a'), now(), 'declined');
  -- Blocked's captain blocked side A's captain; a player of Roster block and
  -- a player of side A's team blocked each other.
  insert into public.blocked_users (blocker_id, blocked_id) values (cap_blocked, tests.s20c2('cap_a'));
  perform tests.join_team(tests.s20c2('a'), a_player, 'player');
  insert into public.blocked_users (blocker_id, blocked_id)
  select a_player, tm.profile_id from public.team_members tm where tm.team_id = roster_block and tm.role = 'player';

  names := tests.s20c2_names(bk, 1);
  assert names = array['S20c2 Free'], format('only Free, got %s', names);

  -- A team whose only captain is already in the booking can't answer.
  perform tests.join_booking(bk, (select profile_id from public.team_members where team_id = free and role = 'captain'));
  assert tests.s20c2_names(bk, 1) = '{}', 'its captain is in the booking';
end $$;

-- 5. Side A with no level counts as 4.0 (decided by Panos, 29 November);
-- side A with no team: nobody.
do $$
declare
  bk uuid := tests.s20c2('bk');
begin
  perform tests.s20c_looking(tests.s20c_team('S20c2 Any', tests.create_user('s20c2-any@futty.test'), array[6.0]));
  delete from public.player_levels where profile_id = tests.s20c2('cap_a');
  assert not ('S20c2 Any' = any (tests.s20c2_names(bk, 1))) and 'S20c2 Any' = any (tests.s20c2_names(bk, 2)),
    format('side A with no level is 4.0: 6.0 only at ±2, got %s', tests.s20c2_names(bk, 2));
  perform tests.set_level(tests.s20c2('cap_a'), 6.0);
  update public.booking_sides set team_id = null where booking_id = bk and side = 'a';
  assert tests.s20c2_names(bk, 2) = '{}', 'side A has no team';
end $$;

rollback;
