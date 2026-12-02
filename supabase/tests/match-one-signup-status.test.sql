-- One sign-up status (Panos, 1 December): every tournament header carries
-- signUp, the field Home's featured card and the tournament page both show.
-- not_open before sign-up opens; open in registration before the deadline;
-- closed once the deadline has passed or been handled; null after that.
-- The same from list_tournaments and get_tournament.
begin;

do $$
declare
  v_admin uuid := tests.s10a_admin('signup-status-admin@futty.test');
  v_user uuid := tests.create_user('signup-status-user@futty.test');
  v_soon uuid := tests.s10a_tournament(v_admin, false);
  v_open uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_nodeadline uuid := tests.s10a_tournament(v_admin, true);
  v_passed uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_handled uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_groups uuid := tests.s10a_tournament(v_admin, true);
  v jsonb;
  v_error text;
begin
  -- The deadline passed (as time moves on), and one already handled by the deadline job.
  update public.tournaments set registration_deadline = now() - interval '1 minute' where id = v_passed;
  update public.tournaments set deadline_done_at = now() where id = v_handled;
  update public.tournaments set status = 'groups' where id = v_groups;

  v := tests.s10_json(v_user, 'select public.list_tournaments()');
  assert (select r ->> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_soon::text) = 'not_open',
    'coming soon: not_open, got ' || v::text;
  assert (select r ->> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_open::text) = 'open',
    'registration before its deadline: open';
  assert (select r ->> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_nodeadline::text) = 'open',
    'registration with no deadline: open';
  assert (select r ->> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_passed::text) = 'closed',
    'registration after its deadline: closed';
  assert (select r ->> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_handled::text) = 'closed',
    'deadline handled by the job: closed';
  assert (select r -> 'signUp' from jsonb_array_elements(v) r where r ->> 'id' = v_groups::text) = 'null'::jsonb,
    'groups: null';

  -- The page reads the same field.
  v := tests.s10_json(v_user, format('select public.get_tournament(%L)', v_soon));
  assert v ->> 'signUp' = 'not_open', 'page, coming soon: ' || v::text;
  v := tests.s10_json(v_user, format('select public.get_tournament(%L)', v_open));
  assert v ->> 'signUp' = 'open', 'page, open: ' || v::text;
  v := tests.s10_json(v_user, format('select public.get_tournament(%L)', v_passed));
  assert v ->> 'signUp' = 'closed', 'page, closed: ' || v::text;

  -- Closed means what the server enforces: no new team after the deadline.
  -- (register_team's own refusals are covered in the S10A/S10B tests.)
  assert public.tournament_deadline_passed((select t from public.tournaments t where t.id = v_passed)),
    'closed matches the deadline test register_team uses';

  -- Still internal: the app can't call the header itself.
  v_error := tests.error_as(v_user, format('select public.tournament_header_json(t) from public.tournaments t where t.id = %L', v_open));
  assert v_error like 'permission denied%', 'header helper refused to players, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_anon();
  v_error := tests.error_of('select public.list_tournaments()');
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon refused, got ' || coalesce(v_error, 'no error');
end;
$$;

rollback;
