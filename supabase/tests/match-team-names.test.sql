-- R4e (Panos, 4 December): a team name exists once in all of Futty. Case and
-- spacing don't make a new name; a deleted team frees its name. Seasons start
-- automatically, never by hand.
begin;

-- 1. The key folds case and spacing, Greek too.
do $$
begin
  assert public.team_name_key('Latsia FC') = public.team_name_key('latsia fc'), 'case folds';
  assert public.team_name_key('Latsia  FC') = public.team_name_key('latsia fc'), 'double space folds';
  assert public.team_name_key(E'  Latsia\tFC ') = 'latsia fc', 'trim and tabs fold';
  assert public.team_name_key('ΛΑΤΣΙΑ FC') = public.team_name_key('λατσια fc'), 'Greek capitals fold';
  -- Open question for Panos (final sigma, accents): shown, not asserted.
  raise notice 'R4e Greek: ΛΕΥΚΩΣΙΑΣ vs λευκωσιας same key: %',
    public.team_name_key('ΛΕΥΚΩΣΙΑΣ') = public.team_name_key('λευκωσιας');
  raise notice 'R4e Greek: Λατσιά vs Λατσια same key: %',
    public.team_name_key('Λατσιά') = public.team_name_key('Λατσια');
end $$;

-- 2. create_team and create_my_team refuse a name that differs only in case
-- and spacing; a deleted team's name can be used again.
do $$
declare
  v_ana uuid := tests.create_user('r4e-ana@futty.test');
  v_ben uuid := tests.create_user('r4e-ben@futty.test');
  v_first uuid;
  v_error text;
begin
  v_error := tests.error_as(v_ana, 'select public.create_team(''R4e Latsia FC'', ''Nicosia'', 5, 0)');
  assert v_error is null, 'the first team is created, got ' || coalesce(v_error, '');
  select id into v_first from public.teams where name = 'R4e Latsia FC';

  v_error := tests.error_as(v_ben, 'select public.create_team(''r4e latsia  fc'', ''Nicosia'', 5, 0)');
  assert v_error = 'team_name_taken', 'create_team refuses it, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_ben,
    'select public.create_my_team(''  R4E LATSIA FC '', ''Nicosia'', ''kitRed'', 5, 0, ''{}'')');
  assert v_error = 'team_name_taken', 'create_my_team refuses it, got ' || coalesce(v_error, 'no error');
  -- Even the captain can't make a second team with the name.
  v_error := tests.error_as(v_ana, 'select public.create_team(''R4e Latsia FC'', ''Nicosia'', 5, 0)');
  assert v_error = 'team_name_taken', 'the same captain is refused too, got ' || coalesce(v_error, 'no error');
  assert (select count(*) from public.teams where public.team_name_key(name) = 'r4e latsia fc') = 1, 'one team only';

  -- The two-argument create_team can't be called on its own (the four-argument
  -- one has defaults, so a two-argument call is "not unique"); its body has
  -- the same check.
  assert pg_get_functiondef('public.create_team(text, text)'::regprocedure)
    like '%perform public.assert_team_name_free(p_name);%', 'create_team(text, text) checks the name';
  assert pg_get_functiondef('public.create_team(text, text, integer, integer)'::regprocedure)
    like '%perform public.assert_team_name_free(p_name);%', 'create_team(4) checks the name';

  -- Deleted: the name is free again.
  update public.teams set deleted_at = now() where id = v_first;
  v_error := tests.error_as(v_ben,
    'select public.create_my_team(''r4e latsia fc'', ''Nicosia'', ''kitRed'', 5, 0, ''{}'')');
  assert v_error is null, 'a deleted team''s name can be used again, got ' || coalesce(v_error, '');
end $$;

-- 3. check_team_name: taken or not; my_team_id only for the caller's own team.
do $$
declare
  v_ana uuid := tests.create_user('r4e-check-ana@futty.test');
  v_ben uuid := tests.create_user('r4e-check-ben@futty.test');
  v_team uuid := tests.create_team('R4e Check FC');
  v_result jsonb;
  v_error text;
begin
  perform tests.join_team(v_team, v_ana, 'captain');
  perform tests.join_team(v_team, v_ben, 'player');

  perform tests.act_as(v_ana);
  v_result := public.check_team_name('r4e  CHECK fc');
  perform tests.act_as_postgres();
  assert v_result = jsonb_build_object('taken', true, 'my_team_id', v_team), 'the captain gets their team: ' || v_result;

  perform tests.act_as(v_ben);
  v_result := public.check_team_name('R4e Check FC');
  perform tests.act_as_postgres();
  assert v_result = jsonb_build_object('taken', true, 'my_team_id', null), 'a player (not captain) gets no id: ' || v_result;

  perform tests.act_as(v_ana);
  v_result := public.check_team_name('R4e Free Name FC');
  perform tests.act_as_postgres();
  assert v_result = jsonb_build_object('taken', false, 'my_team_id', null), 'a free name: ' || v_result;

  -- A deleted team doesn't hold its name.
  update public.teams set deleted_at = now() where id = v_team;
  perform tests.act_as(v_ana);
  v_result := public.check_team_name('R4e Check FC');
  perform tests.act_as_postgres();
  assert (v_result ->> 'taken')::boolean = false, 'a deleted team''s name is free: ' || v_result;

  v_error := tests.error_as(v_ana, 'select public.check_team_name(''   '')');
  assert v_error = 'name_required', 'a blank name, got ' || coalesce(v_error, 'no error');

  perform tests.act_as_anon();
  v_error := tests.error_of('select public.check_team_name(''R4e Check FC'')');
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon is refused, got ' || coalesce(v_error, 'no error');
end $$;

-- 4. assert_team_name_free is internal.
do $$
declare
  v_ana uuid := tests.create_user('r4e-internal@futty.test');
  v_error text;
begin
  v_error := tests.error_as(v_ana, 'select public.assert_team_name_free(''Anything'')');
  assert v_error like 'permission denied%', 'authenticated can''t call it, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_anon();
  v_error := tests.error_of('select public.assert_team_name_free(''Anything'')');
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon can''t call it, got ' || coalesce(v_error, 'no error');
end $$;

-- 5. No season starts by hand: a captain is refused, service_role can; a full
-- sign-up still starts the season (register_team_for_league).
do $$
declare
  caps uuid[] := array[tests.create_user('r4e-s1@futty.test'), tests.create_user('r4e-s2@futty.test')];
  teams uuid[] := '{}';
  v_hub uuid := tests.s10_league('5-a-side', 2);
  v_manual uuid := tests.s10_league('7-a-side', 8);
  v_error text;
  i integer;
begin
  for i in 1 .. 2 loop
    teams := teams || tests.s10_team('R4e Season Team ' || i, caps[i]);
  end loop;

  -- A captain in sign-up can no longer start it.
  insert into public.league_teams (league_id, team_id) values (v_manual, teams[1]), (v_manual, teams[2]);
  v_error := tests.error_as(caps[1], format('select public.start_league_season(%L)', v_manual));
  assert v_error like 'permission denied%', 'a captain is refused, got ' || coalesce(v_error, 'no error');
  assert not exists (select 1 from public.leagues where parent_league_id = v_manual and kind = 'season'), 'no season';
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.start_league_season(%L)', v_manual));
  perform tests.act_as_postgres();
  assert v_error is null, 'service_role starts it, got ' || coalesce(v_error, '');
  assert exists (select 1 from public.leagues where parent_league_id = v_manual and kind = 'season'), 'Season 1 exists';

  -- Sign-up fills: the season starts by itself, from a captain's registration.
  for i in 1 .. 2 loop
    v_error := tests.error_as(caps[i], format('select public.register_team_for_league(%L, %L)', v_hub, teams[i]));
    assert v_error is null, 'sign-up ' || i || ': ' || coalesce(v_error, '');
  end loop;
  assert exists (select 1 from public.leagues where parent_league_id = v_hub and kind = 'season'),
    'the full sign-up starts the season';
end $$;

rollback;
