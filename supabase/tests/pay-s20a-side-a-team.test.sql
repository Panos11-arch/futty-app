-- S20A follow-up (Panos, 28 November): side A's team on a half pitch is the
-- team the booker captains that he picks ("Play as") when he invites a team
-- as the opposition (20261128210300_pay_s20a_side_a_team.sql).
--   * Only a team he captains, not deleted, and never one of the teams
--     invited to this booking.
--   * Locked once the opposition accepts; before that, inviting again with
--     another Play as team changes it.
--   * The default (my_play_as_teams): side A's current team, then the
--     booking's own team (Gipedo Pano), then his only team.
--   * The invited captain always sees side A's team as it is now.
--   * invite_opposition is for half pitches only.
begin;

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table s20s (k text primary key, v uuid) on commit drop;
grant all on s20s to authenticated, anon, service_role;
create function tests.s20s(p_key text) returns uuid language sql stable as $$ select v from s20s where k = p_key $$;

-- The booker (cap_a) captains teams A1 and A2 and is a plain member of A3;
-- cap_b captains B and C. A paid half-pitch booking by cap_a.
create function tests.s20s_booking(p_kind text default 'half')
returns uuid
language plpgsql
as $$
declare
  v_venue uuid;
  v public.venue_bookings;
begin
  v_venue := tests.create_venue(p_pitches => 0);
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(tests.s20s('cap_a'));
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                        p_kind => p_kind);
  perform tests.act_as_postgres();
  perform tests.hold_share((select id from public.booking_payment_shares where booking_id = v.id and profile_id = tests.s20s('cap_a')),
                           'pi_s20s_' || gen_random_uuid());
  return v.id;
end;
$$;

create function tests.s20s_side_a(p_booking uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select team_id from public.booking_sides where booking_id = p_booking and side = 'a' $$;

create function tests.s20s_default(p_booking uuid)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  perform tests.act_as(tests.s20s('cap_a'));
  select team_id into v from public.my_play_as_teams(p_booking) where is_default;
  perform tests.act_as_postgres();
  return v;
end;
$$;

do $$
declare
  cap_a uuid := tests.create_user('s20s-cap-a@futty.test');
  cap_b uuid := tests.create_user('s20s-cap-b@futty.test');
  loner uuid := tests.create_user('s20s-loner@futty.test');
  a1 uuid := tests.create_team('S20s A1');
  a2 uuid := tests.create_team('S20s A2');
  a3 uuid := tests.create_team('S20s A3');
  b uuid := tests.create_team('S20s B');
  c uuid := tests.create_team('S20s C');
begin
  perform tests.join_team(a1, cap_a, 'captain');
  perform tests.join_team(a2, cap_a, 'captain');
  perform tests.join_team(a3, cap_a, 'player');
  perform tests.join_team(b, cap_b, 'captain');
  perform tests.join_team(c, cap_b, 'captain');
  insert into s20s values ('cap_a', cap_a), ('cap_b', cap_b), ('loner', loner),
    ('a1', a1), ('a2', a2), ('a3', a3), ('b', b), ('c', c);
end $$;

-- 1. Only a team he captains, that isn't deleted.
do $$
declare
  bk uuid := tests.s20s_booking();
begin
  perform tests.act_as(tests.s20s('cap_a'));
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('a3')))
    = 'not_team_captain', 'a team he only plays for';
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('c')))
    = 'not_team_captain', 'someone else''s team';
  perform tests.act_as_postgres();
  update public.teams set deleted_at = now() where id = tests.s20s('a2');
  perform tests.act_as(tests.s20s('cap_a'));
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('a2')))
    = 'team_not_found', 'a deleted team';
  perform tests.act_as_postgres();
  update public.teams set deleted_at = null where id = tests.s20s('a2');
  assert not exists (select 1 from public.booking_opposition_invites where booking_id = bk), 'a refusal sends nothing';
  assert tests.s20s_side_a(bk) is null, 'side a untouched';
end $$;

-- 2. Never one of the invited teams: in the same call, from an earlier call,
-- or inviting side A's own team.
do $$
declare
  bk uuid := tests.s20s_booking();
begin
  perform tests.act_as(tests.s20s('cap_a'));
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L, %L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('a1'), tests.s20s('a1')))
    = 'team_invited', 'the team being invited';
  perform public.invite_opposition(bk, '{}', array[tests.s20s('a2')], tests.s20s('a1'));
  assert tests.s20s_side_a(bk) = tests.s20s('a1'), 'side a is A1';
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('a2')))
    = 'team_invited', 'a team invited earlier';
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('a1'), tests.s20s('a1')))
    = 'team_invited', 'inviting side A''s own team';
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) = tests.s20s('a1'), 'still A1';
end $$;

-- 3. Before anyone accepts, inviting again with another Play as team changes
-- it; the invited captain sees side A's team as it is now; who accepts
-- plays the current team. Then it's locked.
do $$
declare
  bk uuid := tests.s20s_booking();
  v_invite uuid;
  v_seen text;
  v_match uuid;
begin
  perform tests.act_as(tests.s20s('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20s('b')], tests.s20s('a1'));
  perform tests.act_as(tests.s20s('cap_b'));
  select side_a_team_name into v_seen from public.my_opposition_invites() where booking_id = bk;
  assert v_seen = 'S20s A1', format('the invite shows A1, got %s', v_seen);

  perform tests.act_as(tests.s20s('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20s('c')], tests.s20s('a2'));
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) = tests.s20s('a2'), 'side a is now A2';
  perform tests.act_as(tests.s20s('cap_b'));
  select side_a_team_id, side_a_team_name into v_invite, v_seen from public.my_opposition_invites()
  where booking_id = bk and team_id = tests.s20s('b');
  assert v_invite = tests.s20s('a2') and v_seen = 'S20s A2', 'the earlier invite shows A2 now, not a copy';

  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk and team_id = tests.s20s('b');
  perform public.accept_opposition(v_invite, 'pay_all');
  perform tests.act_as_postgres();
  select id into v_match from public.matches where booking_id = bk;
  assert (select team_id from public.match_sides where match_id = v_match and side = 'a') = tests.s20s('a2'),
    'he plays the current team';
  assert (select team_id from public.match_sides where match_id = v_match and side = 'b') = tests.s20s('b'), 'side b is B';

  -- Locked: the opposition accepted.
  perform tests.act_as(tests.s20s('cap_a'));
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('c'), tests.s20s('a1')))
    = 'opposition_found', 'no more invites';
  perform tests.act_as_service_role();
  assert tests.error_of(format('select public.set_booking_side_a_team(%L, %L, %L)', bk, tests.s20s('cap_a'), tests.s20s('a1')))
    = 'side_a_team_locked', 'the helper refuses too';
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) = tests.s20s('a2'), 'still A2';
end $$;

-- 4. "No team", and an invite to players only.
do $$
declare
  bk uuid := tests.s20s_booking();
begin
  perform tests.act_as(tests.s20s('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20s('b')], tests.s20s('a1'));
  perform public.invite_opposition(bk, array[tests.s20s('loner')], '{}', null);
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) = tests.s20s('a1'), 'players only: side a untouched';
  perform tests.act_as(tests.s20s('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20s('c')], null);
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) is null, 'No team clears it';
end $$;

-- 5. The options and their default.
do $$
declare
  bk uuid := tests.s20s_booking();
  v_teams uuid[];
begin
  -- Two captained teams, nothing set: both listed (not A3, only a member), no default.
  perform tests.act_as(tests.s20s('cap_a'));
  select array_agg(team_id order by name) into v_teams from public.my_play_as_teams(bk);
  perform tests.act_as_postgres();
  assert v_teams = array[tests.s20s('a1'), tests.s20s('a2')], 'his two captained teams';
  assert tests.s20s_default(bk) is null, 'two teams: no default';

  -- The booking's own team (Gipedo Pano) is the default.
  update public.venue_bookings set team_id = tests.s20s('a2') where id = bk;
  assert tests.s20s_default(bk) = tests.s20s('a2'), 'Gipedo Pano''s team is the default';

  -- Side A's current team comes first; an invited team drops out.
  perform tests.act_as(tests.s20s('cap_a'));
  perform public.invite_opposition(bk, '{}', array[tests.s20s('a2')], tests.s20s('a1'));
  select array_agg(team_id) into v_teams from public.my_play_as_teams(bk);
  perform tests.act_as_postgres();
  assert v_teams = array[tests.s20s('a1')], 'the invited A2 isn''t offered';
  assert tests.s20s_default(bk) = tests.s20s('a1'), 'side a''s team is the default';

  -- Not side A's captain: refused.
  perform tests.act_as(tests.s20s('cap_b'));
  assert tests.error_of(format('select * from public.my_play_as_teams(%L)', bk)) = 'not_your_booking', 'only side A''s captain';
  perform tests.act_as_postgres();
end $$;

-- 6. One captained team: prefilled. No captained team: nothing offered, and
-- inviting a team leaves side A empty.
do $$
declare
  bk uuid;
begin
  update public.teams set deleted_at = now() where id = tests.s20s('a2');
  bk := tests.s20s_booking();
  assert tests.s20s_default(bk) = tests.s20s('a1'), 'his only team is prefilled';

  update public.teams set deleted_at = now() where id = tests.s20s('a1');
  bk := tests.s20s_booking();
  perform tests.act_as(tests.s20s('cap_a'));
  assert not exists (select 1 from public.my_play_as_teams(bk)), 'no team: nothing to pick';
  perform public.invite_opposition(bk, '{}', array[tests.s20s('b')]);
  perform tests.act_as_postgres();
  assert tests.s20s_side_a(bk) is null, 'side a stays empty';
  update public.teams set deleted_at = null where id in (tests.s20s('a1'), tests.s20s('a2'));
end $$;

-- 7. Half pitches only, and the helper is the server's.
do $$
declare
  bk uuid := tests.s20s_booking('whole');
begin
  perform tests.act_as(tests.s20s('cap_a'));
  assert tests.error_of(format('select public.invite_opposition(%L, ''{}'', array[%L]::uuid[], %L)', bk, tests.s20s('b'), tests.s20s('a1')))
    = 'not_half_pitch', 'a whole pitch has no opposition invite';
  assert tests.error_of(format('select public.set_booking_side_a_team(%L, %L, %L)', bk, tests.s20s('cap_a'), tests.s20s('a1')))
    like 'permission denied%', 'players can''t call the helper';
  perform tests.act_as_postgres();
end $$;

rollback;
