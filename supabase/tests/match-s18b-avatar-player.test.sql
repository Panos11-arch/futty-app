-- S18b: footballer avatars (20261129170554_match_s18b_avatar_player.sql). A
-- player builds a footballer: the face and the kit's second colour and
-- pattern in avatar_player, the shirt colour in avatar_kit_colour and the
-- number in avatar_number. Every value is checked against the lists in
-- lib/avatar-player.ts; the owner changes only their own; under-18s may use
-- it but never with facial hair; every function that returns the avatar
-- columns returns avatar_player too.
begin;

-- A player of this age (in whole years, on today's Cyprus date).
create function tests.s18b_user(p_email text, p_age integer, p_name text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object(
    'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '1 day')::date,
    'full_name', p_name));
$$;

-- Valid choices, with one key changed (or removed when p_value is null and p_remove).
create function tests.s18b_choices(p_key text default null, p_value jsonb default null, p_remove boolean default false)
returns jsonb
language sql
as $$
  select case
    when p_key is null then base
    when p_remove then base - p_key
    else base || jsonb_build_object(p_key, p_value)
  end
  from (select '{"skin":"tone3","hair":"shortFlat","hairColour":"black","facialHair":"none","secondary":"kitWhite","pattern":"stripes"}'::jsonb as base) b;
$$;

-- ---- The column: default, a valid footballer, every listed value ---------------
do $$
declare
  v_owner uuid := tests.s18b_user('s18b-owner@futty.test', 30, 'Pat Player');
  v_style text;
  v_player jsonb;
  v_colour text;
  v_number smallint;
  v_value text;
begin
  perform tests.act_as(v_owner);

  select avatar_style, avatar_player into v_style, v_player from public.profiles where id = v_owner;
  assert v_style = 'initials' and v_player is null, format('initials by default: %s %s', v_style, v_player);

  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices(), avatar_kit_colour = 'kitRed', avatar_number = 10,
      avatar_illustration = null
  where id = v_owner;
  select avatar_style, avatar_player, avatar_kit_colour, avatar_number into v_style, v_player, v_colour, v_number
  from public.profiles where id = v_owner;
  assert v_style = 'player' and v_player = tests.s18b_choices() and v_colour = 'kitRed' and v_number = 10,
    format('footballer saved: %s %s %s %s', v_style, v_player, v_colour, v_number);

  -- Every value on each list saves (the lists in lib/avatar-player.ts).
  foreach v_value in array array['tone1', 'tone2', 'tone3', 'tone4', 'tone5'] loop
    update public.profiles set avatar_player = tests.s18b_choices('skin', to_jsonb(v_value)) where id = v_owner;
  end loop;
  foreach v_value in array array['none', 'shortFlat', 'shortRound', 'shortWaved', 'shortCurly', 'theCaesar',
    'theCaesarAndSidePart', 'sides', 'shavedSides', 'frizzle', 'fro', 'froBand', 'dreads', 'dreads01', 'dreads02',
    'shaggy', 'shaggyMullet', 'curly', 'curvy', 'bob', 'bun', 'bigHair', 'frida', 'longButNotTooLong', 'miaWallace',
    'straight01', 'straight02', 'straightAndStrand'] loop
    update public.profiles set avatar_player = tests.s18b_choices('hair', to_jsonb(v_value)) where id = v_owner;
  end loop;
  foreach v_value in array array['black', 'brownDark', 'brown', 'auburn', 'blonde', 'blondeGolden', 'red', 'platinum',
    'silverGray', 'pastelPink'] loop
    update public.profiles set avatar_player = tests.s18b_choices('hairColour', to_jsonb(v_value)) where id = v_owner;
  end loop;
  foreach v_value in array array['none', 'beardLight', 'beardMedium', 'beardMajestic', 'moustacheFancy',
    'moustacheMagnum'] loop
    update public.profiles set avatar_player = tests.s18b_choices('facialHair', to_jsonb(v_value)) where id = v_owner;
  end loop;
  foreach v_value in array array['kitRed', 'kitBlue', 'kitSky', 'kitGreen', 'kitYellow', 'kitOrange', 'kitBlack',
    'kitWhite'] loop
    update public.profiles set avatar_player = tests.s18b_choices('secondary', to_jsonb(v_value)), avatar_kit_colour = v_value
    where id = v_owner;
  end loop;
  foreach v_value in array array['plain', 'stripes', 'hoops', 'halves', 'sash'] loop
    update public.profiles set avatar_player = tests.s18b_choices('pattern', to_jsonb(v_value)) where id = v_owner;
  end loop;
  update public.profiles set avatar_number = 1 where id = v_owner;
  update public.profiles set avatar_number = 99 where id = v_owner;

  select avatar_player into v_player from public.profiles where id = v_owner;
  assert v_player->>'pattern' = 'sash', format('last value saved: %s', v_player);

  -- Initials, kit and an existing illustration still save, clearing the footballer.
  update public.profiles set avatar_style = 'kit', avatar_player = null where id = v_owner;
  update public.profiles set avatar_style = 'illustration', avatar_kit_colour = null, avatar_number = null,
    avatar_illustration = 'avatar-07' where id = v_owner;
  update public.profiles set avatar_style = 'initials', avatar_illustration = null where id = v_owner;
  select avatar_style into v_style from public.profiles where id = v_owner;
  assert v_style = 'initials', format('initials again: %s', v_style);

  perform tests.act_as_postgres();
end $$;

-- ---- Refused: every bad value ----------------------------------------------------
do $$
declare
  v_owner uuid := tests.s18b_user('s18b-bad@futty.test', 30, 'Bad Values');
  v_case record;
  v_error text;
begin
  perform tests.act_as(v_owner);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices(), avatar_kit_colour = 'kitRed', avatar_number = 10
  where id = v_owner;

  for v_case in
    select * from (values
      ('an unknown skin tone', tests.s18b_choices('skin', '"tone6"')),
      ('a hat', tests.s18b_choices('hair', '"hat"')),
      ('a hijab', tests.s18b_choices('hair', '"hijab"')),
      ('a turban', tests.s18b_choices('hair', '"turban"')),
      ('an unknown hair colour', tests.s18b_choices('hairColour', '"green"')),
      ('an unknown facial hair', tests.s18b_choices('facialHair', '"goatee"')),
      ('an unknown second colour', tests.s18b_choices('secondary', '"#FF0000"')),
      ('an unknown pattern', tests.s18b_choices('pattern', '"checks"')),
      ('a skin tone as a number', tests.s18b_choices('skin', '3')),
      ('a hair style as a list', tests.s18b_choices('hair', '["shortFlat"]')),
      ('a JSON null', tests.s18b_choices('pattern', 'null')),
      ('a missing skin tone', tests.s18b_choices('skin', null, true)),
      ('a missing pattern', tests.s18b_choices('pattern', null, true)),
      ('a name on the shirt', tests.s18b_choices('name', '"Real Player"')),
      ('a crest', tests.s18b_choices('crest', '"https://example.com/crest.png"')),
      ('an image', tests.s18b_choices('image', '"data:image/png;base64,AAAA"')),
      ('a list', '["tone3"]'::jsonb),
      ('a string', '"player"'::jsonb),
      ('an empty object', '{}'::jsonb)
    ) as t(label, value)
  loop
    v_error := tests.error_of(format('update public.profiles set avatar_player = %L::jsonb where id = %L', v_case.value, v_owner));
    assert v_error like '%profiles_avatar_player_check%', format('%s refused: %s', v_case.label, v_error);
  end loop;

  -- The shirt colour and number keep their own checks.
  v_error := tests.error_of(format('update public.profiles set avatar_kit_colour = %L where id = %L', 'kitPurple', v_owner));
  assert v_error like '%profiles_avatar_kit_colour_check%', format('unknown shirt colour refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_number = 0 where id = %L', v_owner));
  assert v_error like '%profiles_avatar_number_check%', format('number 0 refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_number = 100 where id = %L', v_owner));
  assert v_error like '%profiles_avatar_number_check%', format('number 100 refused: %s', v_error);

  -- A footballer needs all its choices.
  v_error := tests.error_of(format('update public.profiles set avatar_player = null where id = %L', v_owner));
  assert v_error like '%profiles_avatar_player_required_check%', format('no choices refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_kit_colour = null where id = %L', v_owner));
  assert v_error like '%profiles_avatar_player_required_check%', format('no shirt colour refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_number = null where id = %L', v_owner));
  assert v_error like '%profiles_avatar_player_required_check%', format('no number refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_style = %L where id = %L', 'photo', v_owner));
  assert v_error like '%profiles_avatar_style_check%', format('a photo style is still refused: %s', v_error);

  perform tests.act_as_postgres();
end $$;

-- ---- Owner only --------------------------------------------------------------------
do $$
declare
  v_owner uuid := tests.s18b_user('s18b-own@futty.test', 30, 'Olly Owner');
  v_other uuid := tests.s18b_user('s18b-other@futty.test', 30, 'Otto Other');
  v_count int;
  v_style text;
  v_error text;
begin
  perform tests.act_as(v_other);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices(), avatar_kit_colour = 'kitRed', avatar_number = 10
  where id = v_owner;
  get diagnostics v_count = row_count;
  assert v_count = 0, format('another player updates no row: %s', v_count);

  perform tests.act_as_postgres();
  select avatar_style into v_style from public.profiles where id = v_owner;
  assert v_style = 'initials', format('unchanged: %s', v_style);

  perform tests.act_as_anon();
  v_error := tests.error_of(format('update public.profiles set avatar_player = %L::jsonb where id = %L',
    tests.s18b_choices(), v_owner));
  assert v_error like '%permission denied%', format('anon refused: %s', v_error);
  perform tests.act_as_postgres();
end $$;

-- ---- Under-18s: a footballer, never facial hair --------------------------------------
do $$
declare
  v_minor uuid := tests.s18b_user('s18b-minor@futty.test', 15, 'Mia Minor');
  v_seventeen uuid := tests.s18b_user('s18b-seventeen@futty.test', 17, 'Sam Seventeen');
  v_adult uuid := tests.s18b_user('s18b-adult@futty.test', 18, 'Ada Adult');
  v_no_dob uuid := tests.create_user('s18b-nodob@futty.test', '{"date_of_birth": null}');
  v_player jsonb;
  v_error text;
begin
  -- A minor builds a footballer without facial hair.
  perform tests.act_as(v_minor);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices(), avatar_kit_colour = 'kitBlue', avatar_number = 7
  where id = v_minor;
  select avatar_player into v_player from public.profiles where id = v_minor;
  assert v_player = tests.s18b_choices(), format('minor footballer saved: %s', v_player);

  -- Every facial hair but none is refused for them, on update and on a fresh pick.
  v_error := tests.error_of(format('update public.profiles set avatar_player = %L::jsonb where id = %L',
    tests.s18b_choices('facialHair', '"beardLight"'), v_minor));
  assert v_error like '%avatar_facial_hair_adults_only%', format('minor beard refused: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set avatar_player = %L::jsonb where id = %L',
    tests.s18b_choices('facialHair', '"moustacheFancy"'), v_minor));
  assert v_error like '%avatar_facial_hair_adults_only%', format('minor moustache refused: %s', v_error);

  -- Seventeen is still under 18.
  perform tests.act_as(v_seventeen);
  v_error := tests.error_of(format(
    'update public.profiles set avatar_style = %L, avatar_player = %L::jsonb, avatar_kit_colour = %L, avatar_number = 9 where id = %L',
    'player', tests.s18b_choices('facialHair', '"beardMedium"'), 'kitRed', v_seventeen));
  assert v_error like '%avatar_facial_hair_adults_only%', format('17 beard refused: %s', v_error);

  -- Eighteen may.
  perform tests.act_as(v_adult);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices('facialHair', '"beardMajestic"'),
      avatar_kit_colour = 'kitBlack', avatar_number = 99
  where id = v_adult;
  select avatar_player into v_player from public.profiles where id = v_adult;
  assert v_player->>'facialHair' = 'beardMajestic', format('adult beard saved: %s', v_player);

  -- A beard picked before the date of birth is set goes when an under-18 date is set.
  perform tests.act_as(v_no_dob);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices('facialHair', '"beardLight"'),
      avatar_kit_colour = 'kitRed', avatar_number = 4
  where id = v_no_dob;
  perform public.set_date_of_birth((tests.cyprus_today() - interval '15 years' - interval '1 day')::date);
  perform tests.act_as_postgres();
  select avatar_player into v_player from public.profiles where id = v_no_dob;
  assert v_player = tests.s18b_choices(), format('beard removed with an under-18 date: %s', v_player);
end $$;

-- An adult date of birth keeps the beard.
do $$
declare
  v_user uuid := tests.create_user('s18b-nodob-adult@futty.test', '{"date_of_birth": null}');
  v_player jsonb;
begin
  perform tests.act_as(v_user);
  update public.profiles
  set avatar_style = 'player', avatar_player = tests.s18b_choices('facialHair', '"beardLight"'),
      avatar_kit_colour = 'kitRed', avatar_number = 4
  where id = v_user;
  perform public.set_date_of_birth((tests.cyprus_today() - interval '25 years')::date);
  perform tests.act_as_postgres();
  select avatar_player into v_player from public.profiles where id = v_user;
  assert v_player->>'facialHair' = 'beardLight', format('adult keeps the beard: %s', v_player);
end $$;

-- The trigger function is internal.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.profiles_avatar_player_guard()', 'execute'),
    'guard: not for authenticated';
  assert not has_function_privilege('anon', 'public.profiles_avatar_player_guard()', 'execute'), 'guard: not for anon';
end $$;

-- ---- Every function that returns the avatar returns the choices ----------------------
do $$
declare
  v_fn text;
  v_result text;
begin
  foreach v_fn in array array[
    'public.community_feed(text,timestamp with time zone,uuid,integer)',
    'public.conversation_header(uuid)',
    'public.conversation_other_side(uuid,uuid)',
    'public.follow_suggestions(integer)',
    'public.get_public_profile(uuid)',
    'public.get_public_profiles(uuid[])',
    'public.get_team_roster(uuid)',
    'public.league_captain_contacts(uuid)',
    'public.list_my_conversations()',
    'public.list_players()',
    'public.my_friends()',
    'public.my_player_card()',
    'public.my_teammates(integer)',
    'public.player_profile_card(text,uuid)',
    'public.post_comments_page(uuid,timestamp with time zone,uuid,integer)',
    'public.post_likers(uuid)',
    'public.search_players(text,integer)'
  ] loop
    v_result := pg_get_function_result(v_fn::regprocedure);
    assert v_result like '%avatar_illustration text, avatar_player jsonb%', format('%s returns avatar_player: %s', v_fn, v_result);
    -- The same grants as before: no anon, and authenticated except the internal one.
    assert not has_function_privilege('anon', v_fn, 'execute'), format('%s: not for anon', v_fn);
    assert has_function_privilege('service_role', v_fn, 'execute'), format('%s: service_role', v_fn);
    assert has_function_privilege('authenticated', v_fn, 'execute') = (v_fn <> 'public.conversation_other_side(uuid,uuid)'),
      format('%s: authenticated grant unchanged', v_fn);
  end loop;

  foreach v_fn in array array[
    'public.competition_player_json(uuid)',
    'public.games_leaderboard_for(uuid,text,text,text,uuid,timestamp with time zone)',
    'public.post_json(uuid,public.posts)'
  ] loop
    assert (select prosrc from pg_proc where oid = v_fn::regprocedure) like '%''avatarPlayer'', %.avatar_player%',
      format('%s returns avatarPlayer', v_fn);
    assert not has_function_privilege('authenticated', v_fn, 'execute'), format('%s: still internal', v_fn);
    assert not has_function_privilege('anon', v_fn, 'execute'), format('%s: not for anon', v_fn);
  end loop;
end $$;

-- What other players see, through the functions, keeps every other rule.
do $$
declare
  v_owner uuid := tests.s18b_user('s18b-pub-owner@futty.test', 30, 'Fay Footballer');
  v_viewer uuid := tests.s18b_user('s18b-pub-viewer@futty.test', 28, 'Vic Viewer');
  v_minor uuid := tests.s18b_user('s18b-pub-minor@futty.test', 15, 'Mia Minor');
  v_team uuid := tests.create_team('Footballer FC');
  v_choices jsonb := tests.s18b_choices('facialHair', '"beardLight"');
  v_row jsonb;
  v_post public.posts;
begin
  update public.profiles
  set username = 's18b_owner', avatar_style = 'player', avatar_player = v_choices,
      avatar_kit_colour = 'kitGreen', avatar_number = 8
  where id = v_owner;
  update public.profiles set username = 's18b_viewer' where id = v_viewer;
  update public.profiles
  set username = 's18b_minor', avatar_style = 'player', avatar_player = tests.s18b_choices(),
      avatar_kit_colour = 'kitSky', avatar_number = 3
  where id = v_minor;
  perform tests.join_team(v_team, v_owner);
  perform tests.join_team(v_team, v_minor);

  perform tests.act_as(v_viewer);

  select to_jsonb(p) into v_row from public.get_public_profile(v_owner) p;
  assert v_row->>'avatar_style' = 'player' and v_row->'avatar_player' = v_choices
    and v_row->>'avatar_kit_colour' = 'kitGreen' and (v_row->>'avatar_number')::int = 8
    and v_row->>'full_name' = 'Fay Footballer' and v_row->>'avatar_illustration' is null,
    format('get_public_profile: %s', v_row);

  select to_jsonb(p) into v_row from public.get_public_profiles(array[v_owner]) p;
  assert v_row->'avatar_player' = v_choices and v_row->>'username' = 's18b_owner', format('get_public_profiles: %s', v_row);

  select to_jsonb(r) into v_row from public.get_team_roster(v_team) r where r.profile_id = v_owner;
  assert v_row->'avatar_player' = v_choices and v_row->>'role' is not null, format('get_team_roster: %s', v_row);

  select to_jsonb(p) into v_row from public.list_players() p where p.id = v_owner;
  assert v_row->'avatar_player' = v_choices, format('list_players: %s', v_row);

  -- Minor rules hold: first name only, with the footballer.
  assert not exists (select 1 from public.list_players() p where p.id = v_minor), 'adults do not list minors';
  select to_jsonb(p) into v_row from public.get_public_profiles(array[v_minor]) p;
  assert v_row->'username' = 'null'::jsonb and v_row->>'full_name' = 'Mia'
    and v_row->'avatar_player' = tests.s18b_choices(), format('minor: first name, footballer: %s', v_row);

  -- Initials read as no footballer.
  select to_jsonb(p) into v_row from public.get_public_profiles(array[v_viewer]) p;
  assert v_row->>'avatar_style' = 'initials' and v_row->'avatar_player' = 'null'::jsonb, format('initials: %s', v_row);

  -- My own card.
  perform tests.act_as(v_owner);
  select to_jsonb(c) into v_row from public.my_player_card() c;
  assert v_row->'avatar_player' = v_choices and v_row->>'avatar_style' = 'player', format('my_player_card: %s', v_row);

  -- The internal JSON builders.
  perform tests.act_as_postgres();
  v_row := public.competition_player_json(v_owner);
  assert v_row->'avatarPlayer' = v_choices and v_row->>'avatarStyle' = 'player', format('competition_player_json: %s', v_row);

  insert into public.posts (author_id, body, audience, community) values (v_owner, 'Good game', 'everyone', 'adult') returning * into v_post;
  v_row := public.post_json(v_viewer, v_post);
  assert v_row->'avatarPlayer' = v_choices and v_row->>'authorName' is not null, format('post_json: %s', v_row);
end $$;

rollback;
