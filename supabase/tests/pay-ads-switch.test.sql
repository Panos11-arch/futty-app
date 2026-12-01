-- One switch for ads (decided by Panos, 1 December): app_rules.ads_live,
-- off until AdMob approves Futty.
--   * ads_live is false by default; the founder's switch is recorded in
--     app_rules_history like every other rule change.
--   * my_ad_settings() returns ads_live; while it's off, ads_allowed is false
--     for everyone (Basic, Premium, minors, no date of birth). Switched on,
--     every answer is as before (pay-g4a-ad-settings.test.sql).
--   * Signed out is still refused.
begin;

-- 1. Off by default, readable like every rule, written only by service_role.
do $$
begin
  assert (select ads_live from public.app_rules) = false, 'off by default';
  assert (select column_default from information_schema.columns
          where table_schema = 'public' and table_name = 'app_rules' and column_name = 'ads_live') = 'false',
    'the column default is false';
  assert (select is_nullable from information_schema.columns
          where table_schema = 'public' and table_name = 'app_rules' and column_name = 'ads_live') = 'NO', 'never null';
  perform tests.act_as_anon();
  assert (select ads_live from public.app_rules) = false, 'anon reads it, like every rule';
  perform tests.act_as_postgres();
  assert not has_table_privilege('authenticated', 'public.app_rules', 'update'), 'a player can''t switch it';
  assert not has_table_privilege('anon', 'public.app_rules', 'update'), 'nor anon';
end $$;

-- 2. Off: no ads for anyone, whatever the tier or age.
do $$
declare
  v_basic uuid := tests.create_user('ads-switch-basic@futty.test');
  v_premium uuid := tests.create_user('ads-switch-premium@futty.test');
  v_plus uuid := tests.create_user('ads-switch-plus@futty.test');
  v_minor uuid := tests.create_user('ads-switch-minor@futty.test');
  v_new uuid := tests.create_user('ads-switch-no-dob@futty.test', '{"date_of_birth": null}');
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  update public.profiles set date_of_birth = '1990-01-01' where id in (v_basic, v_premium, v_plus);
  update public.profiles set premium_tier = 'premium' where id = v_premium;
  update public.profiles set premium_tier = 'premium_plus' where id = v_plus;
  update public.profiles set date_of_birth = (v_today - interval '15 years')::date where id = v_minor;

  perform tests.act_as(v_basic);
  assert public.my_ad_settings() = '{"ads_live": false, "ads_allowed": false, "under_age": false}'::jsonb,
    format('Basic: no ads while off, got %s', public.my_ad_settings());
  perform tests.act_as(v_premium);
  assert public.my_ad_settings() = '{"ads_live": false, "ads_allowed": false, "under_age": false}'::jsonb, 'Premium: none';
  perform tests.act_as(v_plus);
  assert public.my_ad_settings() = '{"ads_live": false, "ads_allowed": false, "under_age": false}'::jsonb, 'Premium Plus: none';
  perform tests.act_as(v_minor);
  assert public.my_ad_settings() = '{"ads_live": false, "ads_allowed": false, "under_age": true}'::jsonb,
    'a minor: none, still under age';
  perform tests.act_as(v_new);
  assert public.my_ad_settings() = '{"ads_live": false, "ads_allowed": false, "under_age": true}'::jsonb,
    'no date of birth: none, still under age';
  perform tests.act_as_postgres();

  -- 3. The founder switches it on: as before for each player, and the change is in the history.
  update public.app_rules set ads_live = true;
  assert (select (old_rules ->> 'ads_live')::boolean = false and (new_rules ->> 'ads_live')::boolean = true
          from public.app_rules_history order by id desc limit 1), 'the switch is recorded with what it was before';

  perform tests.act_as(v_basic);
  assert public.my_ad_settings() = '{"ads_live": true, "ads_allowed": true, "under_age": false}'::jsonb, 'on: Basic sees ads';
  perform tests.act_as(v_premium);
  assert public.my_ad_settings() = '{"ads_live": true, "ads_allowed": true, "under_age": false}'::jsonb, 'on: Premium too';
  perform tests.act_as(v_plus);
  assert public.my_ad_settings() = '{"ads_live": true, "ads_allowed": false, "under_age": false}'::jsonb,
    'on: Premium Plus still none';
  perform tests.act_as(v_minor);
  assert public.my_ad_settings() = '{"ads_live": true, "ads_allowed": true, "under_age": true}'::jsonb,
    'on: a minor, with the under-age setting';
  perform tests.act_as_postgres();

  -- And off again.
  update public.app_rules set ads_live = false;
  perform tests.act_as(v_basic);
  assert public.my_ad_settings() ->> 'ads_allowed' = 'false', 'off again: none';
  perform tests.act_as_postgres();
end $$;

-- 4. Refused: signed out, whether ads are on or off.
do $$
begin
  perform tests.act_as_anon();
  assert tests.error_of('select public.my_ad_settings()') is not null, 'off: signed out refused';
  perform tests.act_as_postgres();
  update public.app_rules set ads_live = true;
  perform tests.act_as_anon();
  assert tests.error_of('select public.my_ad_settings()') is not null, 'on: signed out refused';
  perform tests.act_as_postgres();
  assert not has_function_privilege('anon', 'public.my_ad_settings()', 'execute'), 'anon has no execute';
  assert (select prosecdef and proconfig @> array['search_path=""']
            from pg_proc where oid = 'public.my_ad_settings()'::regprocedure),
    'security definer with an empty search_path';
end $$;

rollback;
