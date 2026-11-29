-- S20A follow-up (decided by Panos, 22 November): a Booking v2 game between
-- two registered teams counts for the power ranking. Side A's captain books a
-- half pitch for his team, invites team B as the opposition, team B's captain
-- accepts as the team; the game is played, its score confirmed and final.
-- Only Competitive games count (match-record decision 1m): a Friendly never
-- does, nor a game where either side isn't a registered team. A league
-- fixture between the same teams counts once, as the fixture.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

-- Team A's captain books a half pitch and pays; he invites the opposition
-- (team B, playing as team A, or with p_player_b a lone player) and side B's
-- captain accepts and pays. Returns the booking's match.
create function tests.s20t_game(p_player_b boolean default false,
                                out booking uuid, out match uuid, out team_a uuid, out team_b uuid,
                                out cap_a uuid, out cap_b uuid)
language plpgsql
as $$
declare
  v_venue uuid;
  v public.venue_bookings;
  v_invite uuid;
begin
  cap_a := tests.create_user('s20t-cap-a-' || gen_random_uuid() || '@futty.test');
  cap_b := tests.create_user('s20t-cap-b-' || gen_random_uuid() || '@futty.test');
  team_a := tests.create_team('S20t A ' || left(gen_random_uuid()::text, 6));
  team_b := tests.create_team('S20t B ' || left(gen_random_uuid()::text, 6));
  perform tests.join_team(team_a, cap_a, 'captain');
  perform tests.join_team(team_b, cap_b, 'captain');
  v_venue := tests.create_venue(p_pitches => 0);
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);

  perform tests.act_as(cap_a);
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                        p_team_id => team_a, p_kind => 'half');
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((select id from public.booking_payment_shares where booking_id = booking and profile_id = cap_a),
                           'pi_s20t_a_' || gen_random_uuid());

  perform tests.act_as(cap_a);
  if p_player_b then
    perform public.invite_opposition(booking, array[cap_b], '{}');
  else
    -- Panos, 28 November: he plays as team A ("Play as").
    perform public.invite_opposition(booking, '{}', array[team_b], team_a);
  end if;
  perform tests.act_as_postgres();
  select id into v_invite from public.booking_opposition_invites where booking_id = booking;
  perform tests.act_as(cap_b);
  perform public.accept_opposition(v_invite, 'pay_all');
  perform tests.act_as_postgres();
  perform tests.hold_share((select id from public.booking_payment_shares where booking_id = booking and profile_id = cap_b),
                           'pi_s20t_b_' || gen_random_uuid());

  select id into match from public.matches where matches.booking_id = s20t_game.booking;
end;
$$;

-- The game is played 10 days ago and its p_a–p_b score confirmed two hours
-- after kickoff, so it is final for the ranking (as tests.form_match).
create function tests.s20t_play(p_match uuid, p_a integer, p_b integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.matches
  set kickoff_at = now() - interval '10 days', ends_at = now() - interval '10 days' + interval '1 hour',
      status = 'confirmed', confirmed_via = 'agreed', side_a_score = p_a, side_b_score = p_b,
      confirmed_at = now() - interval '10 days' + interval '2 hours',
      result_deadline_at = now() - interval '10 days' + interval '25 hours'
  where id = p_match;
$$;

create function tests.s20t_sides(p_match uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(side || '=' || coalesce(team_id::text, 'null'), ', ' order by side)
  from public.match_sides where match_id = p_match;
$$;

-- 1. A Competitive game between two registered teams counts.
do $$
declare
  g record := tests.s20t_game();
begin
  assert g.match is not null, 'the booking has its match';
  assert (select is_competitive from public.matches where id = g.match), 'Competitive by default';
  assert tests.s20t_sides(g.match) = format('a=%s, b=%s', g.team_a, g.team_b),
    format('both sides carry their team: %s (team a %s, team b %s)', tests.s20t_sides(g.match), g.team_a, g.team_b);

  perform tests.s20t_play(g.match, 2, 1);
  perform tests.pr_tick();

  assert tests.pr_rows(g.match) = 2, format('the game counts (%s rows)', tests.pr_rows(g.match));
  assert (tests.pr_row(g.match, g.team_a)).source = 'match', 'as a match';
  assert tests.pr_points(g.team_a) > 1000 and tests.pr_points(g.team_b) < 1000,
    format('winner up, loser down: %s / %s', tests.pr_points(g.team_a), tests.pr_points(g.team_b));
end $$;

-- 2. The same game switched to Friendly before kickoff counts for nothing.
do $$
declare
  g record := tests.s20t_game();
begin
  perform tests.act_as(g.cap_a);
  perform public.set_match_competitive(g.match, false);
  perform tests.act_as_postgres();
  perform tests.s20t_play(g.match, 2, 1);
  perform tests.pr_tick();
  assert tests.pr_rows(g.match) = 0, 'a Friendly never ranks';
  assert tests.pr_points(g.team_a) = 1000 and tests.pr_points(g.team_b) = 1000, 'points untouched';
end $$;

-- 3. Side B is a lone player, not a team: never counts.
do $$
declare
  g record := tests.s20t_game(p_player_b => true);
begin
  assert (select team_id from public.match_sides where match_id = g.match and side = 'b') is null,
    'side b has no team';
  perform tests.s20t_play(g.match, 2, 1);
  perform tests.pr_tick();
  assert tests.pr_rows(g.match) = 0, 'a side of individual players never ranks';
  assert tests.pr_points(g.team_a) = 1000, 'team a untouched';
end $$;

-- 4. The same two teams' league fixture counts once, as the fixture, even
-- when the booked game is that fixture's match.
do $$
declare
  g record := tests.s20t_game();
  v_fixture uuid := tests.pr_fixture(tests.pr_league('5-a-side'), g.team_a, g.team_b, 2, 1, current_date - 10);
begin
  update public.matches set league_fixture_id = v_fixture where id = g.match;
  perform tests.s20t_play(g.match, 2, 1);
  perform tests.pr_tick();
  assert tests.pr_rows(v_fixture) = 2, 'the fixture counts';
  assert tests.pr_rows(g.match) = 0, 'its match row doesn''t count again';
  assert (select count(*) from public.power_ranking_history where team_id = g.team_a) = 1, 'team a: one game';
end $$;

rollback;
