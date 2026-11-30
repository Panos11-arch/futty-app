-- A signed-out phone stops getting the last player's pushes (decided by
-- Panos, 30 November): sign-out takes this iPhone's push-to-start token off
-- the player who left, with unregister_live_activity_start_token.
begin;

do $$
declare
  v_me uuid := tests.create_user('signout-me@futty.test');
  v_other uuid := tests.create_user('signout-other@futty.test');
  v_mine text := repeat('a7', 32);
  v_my_other_phone text := repeat('a8', 32);
  v_theirs text := repeat('b7', 32);
  v_error text;
begin
  perform tests.act_as(v_me);
  perform public.register_live_activity_start_token(v_mine);
  perform public.register_live_activity_start_token(v_my_other_phone);
  perform tests.act_as(v_other);
  perform public.register_live_activity_start_token(v_theirs);
  perform tests.act_as_postgres();

  -- Removes the caller's own token, only that one.
  perform tests.act_as(v_me);
  perform public.unregister_live_activity_start_token(v_mine);
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.live_activity_start_tokens where token = v_mine), 'my token is gone';
  assert exists (select 1 from public.live_activity_start_tokens where token = v_my_other_phone and profile_id = v_me),
    'my other phone keeps its token';

  -- Another player's token is left alone, with no error.
  v_error := tests.error_as(v_me, format('select public.unregister_live_activity_start_token(%L)', v_theirs));
  assert v_error is null, 'no error for another player''s token, got ' || coalesce(v_error, '');
  assert exists (select 1 from public.live_activity_start_tokens where token = v_theirs and profile_id = v_other),
    'their token stays theirs';

  -- A token that isn't there (already gone, or never sent): no error.
  v_error := tests.error_as(v_me, format('select public.unregister_live_activity_start_token(%L)', v_mine));
  assert v_error is null, 'no error for a token that is gone, got ' || coalesce(v_error, '');
  v_error := tests.error_as(v_me, 'select public.unregister_live_activity_start_token(null)');
  assert v_error is null, 'no error for no token, got ' || coalesce(v_error, '');

  -- The phone signs in again: the token is registered again as today.
  perform tests.act_as(v_me);
  perform public.register_live_activity_start_token(v_mine);
  perform tests.act_as_postgres();
  assert exists (select 1 from public.live_activity_start_tokens where token = v_mine and profile_id = v_me),
    'registered again on sign-in';

  -- Refused when signed out (a request with no user).
  perform tests.set_claims('authenticated', null);
  v_error := tests.error_of(format('select public.unregister_live_activity_start_token(%L)', v_theirs));
  perform tests.act_as_postgres();
  assert v_error = 'not_signed_in', 'signed out refused, got ' || coalesce(v_error, 'no error');

  -- anon refused.
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.unregister_live_activity_start_token(%L)', v_theirs));
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon refused, got ' || coalesce(v_error, 'no error');
  assert exists (select 1 from public.live_activity_start_tokens where token = v_theirs), 'nothing removed by refused calls';

  -- The server's job may call it too; public may not.
  assert has_function_privilege('service_role', 'public.unregister_live_activity_start_token(text)', 'execute'),
    'service_role may call it';
  assert not has_function_privilege('public', 'public.unregister_live_activity_start_token(text)', 'execute'),
    'public may not';
  assert (select prosecdef and proconfig @> array['search_path=""']
          from pg_proc where oid = 'public.unregister_live_activity_start_token(text)'::regprocedure),
    'security definer, empty search_path';
end $$;

rollback;
