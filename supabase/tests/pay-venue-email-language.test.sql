-- N4c-2a: the Monday venue email in the venue's language (decision 4,
-- Panos, 8 December: next to the contact email, Greek by default).
--   venue_report_settings.email_language   'el' or 'en', default 'el'
--   set_venue_email_language(venue, lang)  that venue's staff only
--   venue_weekly_email_settings            returns it ('el' with no row)
--   venue_weekly_reports_due               returns it, for the job
begin;

-- A live venue owned by p_owner.
create function pg_temp.venue(p_owner uuid, p_name text)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_venue(p_owner => p_owner, p_pitches => 0);
begin
  update public.venues set name = p_name, is_live = true where id = v;
  return v;
end;
$$;

-- 1. The default is Greek: with no settings row, and for a row written
-- without a language (as every row before this migration).
do $$
declare
  v_owner uuid := tests.create_user('el-default-owner@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Default Arena');
begin
  perform tests.act_as(v_owner);
  assert public.venue_weekly_email_settings(v_venue) ->> 'email_language' = 'el', 'no row: Greek';
  perform public.set_venue_contact(v_venue, null, null, null, 'desk@default.example.com');
  assert public.venue_weekly_email_settings(v_venue) ->> 'email_language' = 'el', 'row without a language: Greek';
  perform tests.act_as_postgres();
  assert (select s.email_language from public.venue_report_settings s where s.venue_id = v_venue) = 'el';
  assert tests.error_of(format('update public.venue_report_settings set email_language = %L where venue_id = %L',
                               'fr', v_venue)) is not null, 'only el or en in the table';
end $$;

-- 2. The venue's staff set it, and it is kept with the other settings.
do $$
declare
  v_owner uuid := tests.create_user('el-set-owner@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Set Arena');
  r jsonb;
begin
  perform tests.act_as(v_owner);
  assert public.set_venue_email_language(v_venue, 'en') = 'en';
  assert public.venue_weekly_email_settings(v_venue) = '{"email": null, "weekly_report_on": true, "email_language": "en"}'::jsonb;
  -- The contact email and the switch don't change it.
  perform public.set_venue_contact(v_venue, null, null, null, 'desk@set.example.com');
  perform public.set_venue_weekly_report(v_venue, false);
  r := public.venue_weekly_email_settings(v_venue);
  assert r = '{"email": "desk@set.example.com", "weekly_report_on": false, "email_language": "en"}'::jsonb, r::text;
  -- And it doesn't change them.
  assert public.set_venue_email_language(v_venue, 'el') = 'el';
  r := public.venue_weekly_email_settings(v_venue);
  assert r = '{"email": "desk@set.example.com", "weekly_report_on": false, "email_language": "el"}'::jsonb, r::text;
  perform tests.act_as_postgres();
end $$;

-- 3. Refused for anyone but that venue's staff, and for anything but el or en.
do $$
declare
  v_owner uuid := tests.create_user('el-refuse-owner@futty.test');
  v_other_owner uuid := tests.create_user('el-refuse-other@futty.test');
  v_player uuid := tests.create_user('el-refuse-player@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Refuse Arena');
  v_other uuid := pg_temp.venue(v_other_owner, 'Other Arena');
begin
  perform tests.act_as(v_owner);
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_venue, 'fr')) = 'invalid_setting';
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_venue, 'EL')) = 'invalid_setting';
  assert tests.error_of(format('select public.set_venue_email_language(%L, null)', v_venue)) = 'invalid_setting';
  -- Their own staff role doesn't reach another venue.
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_other, 'en')) = 'not_venue_staff',
    'another venue';

  perform tests.act_as(v_other_owner);
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_venue, 'en')) = 'not_venue_staff',
    'other venue''s staff';
  perform tests.act_as(v_player);
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_venue, 'en')) = 'not_venue_staff',
    'a player';
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', gen_random_uuid(), 'en'))
         = 'not_venue_staff', 'no such venue';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.set_venue_email_language(%L, %L)', v_venue, 'en')) like 'permission denied%',
    'signed out';
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.venue_report_settings s where s.venue_id in (v_venue, v_other)),
    'nothing written';

  assert has_function_privilege('authenticated', 'public.set_venue_email_language(uuid,text)', 'execute');
  assert not has_function_privilege('anon', 'public.set_venue_email_language(uuid,text)', 'execute');
  assert (select p.prosecdef and p.proconfig @> array['search_path=""']
          from pg_proc p where p.oid = 'public.set_venue_email_language(uuid,text)'::regprocedure),
    'security definer, empty search_path';
end $$;

-- 4. The job reads each due venue's language; still the service role's only.
do $$
declare
  a_el uuid := pg_temp.venue(tests.create_user('el-due-a@futty.test'), 'Due Greek');
  b_en uuid := pg_temp.venue(tests.create_user('el-due-b@futty.test'), 'Due English');
begin
  insert into public.venue_report_settings (venue_id, contact_email) values (a_el, 'a@due.example.com');
  insert into public.venue_report_settings (venue_id, contact_email, email_language) values (b_en, 'b@due.example.com', 'en');

  perform tests.act_as_service_role();
  assert (select d.email_language from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = a_el) = 'el';
  assert (select d.email_language from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = b_en) = 'en';
  assert (select d.email from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = b_en) = 'b@due.example.com';
  perform tests.act_as_postgres();

  assert not has_function_privilege('authenticated', 'public.venue_weekly_reports_due(date)', 'execute');
  assert not has_function_privilege('anon', 'public.venue_weekly_reports_due(date)', 'execute');
  assert has_function_privilege('service_role', 'public.venue_weekly_reports_due(date)', 'execute');
end $$;

rollback;
