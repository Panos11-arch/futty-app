-- A1 and A4 on the server: a player with no date of birth yet (needs_dob)
-- can't use the app (docs/specs/05-product.md, A1: "until they enter it they
-- can't use the app"), so he can't act through the API either, and nobody
-- can pair with him (A4) until it's set. He can still do what onboarding
-- needs: read his age status, check a username and save his date of birth.
begin;

-- Runs p_sql as p_user and returns the error it raised, or null.
create function tests.dob_as(p_user uuid, p_sql text)
returns text
language plpgsql
as $$
declare
  v_error text;
begin
  perform tests.act_as(p_user);
  v_error := tests.error_of(p_sql);
  perform tests.act_as_postgres();
  return v_error;
end;
$$;

-- Runs p_sql as p_user and returns its single text result.
create function tests.dob_value(p_user uuid, p_sql text)
returns text
language plpgsql
as $$
declare
  v_value text;
begin
  perform tests.act_as(p_user);
  execute p_sql into v_value;
  perform tests.act_as_postgres();
  return v_value;
end;
$$;

do $$
declare
  v_today date := public.cyprus_date(now());
  adult uuid := tests.create_user('dob-adult@futty.test', '{"date_of_birth":"1990-01-01","username":"dobadult"}');
  adult2 uuid := tests.create_user('dob-adult2@futty.test', '{"date_of_birth":"1991-02-02","username":"dobadult2"}');
  minor uuid := tests.create_user('dob-minor@futty.test',
    jsonb_build_object('date_of_birth', (v_today - interval '16 years')::date, 'username', 'dobminor'));
  minor2 uuid := tests.create_user('dob-minor2@futty.test',
    jsonb_build_object('date_of_birth', (v_today - interval '15 years')::date, 'username', 'dobminor2'));
  -- An explicit null: no date of birth yet.
  nodob uuid := tests.create_user('dob-none@futty.test', '{"date_of_birth":null,"username":"dobnone"}');
  locked uuid := tests.create_user('dob-locked@futty.test', '{"date_of_birth":"1992-03-03","username":"doblocked"}');
  plain uuid := tests.create_user('dob-default@futty.test');
  v_error text;
  v_code text;
  v_result jsonb;
begin
  -- The test helper: a player with no date_of_birth in his metadata is an
  -- adult born on 1 January 1990, so the other tests act as a usable player.
  assert (select date_of_birth from public.profiles where id = plain) = date '1990-01-01',
    'tests.create_user gives a default adult date of birth';
  assert public.age_status(nodob) = 'needs_dob', 'an explicit null stays needs_dob';

  -- ---- assert_age_ok: needs_dob is refused like too_young -------------------
  v_error := tests.dob_as(nodob, format('select public.send_friend_request(%L)', adult));
  assert v_error = 'needs_dob', format('no date of birth: friend request refused, got %s', v_error);
  v_error := tests.dob_as(nodob, 'select public.my_invite_link()');
  assert v_error = 'needs_dob', format('no date of birth: invite link refused, got %s', v_error);
  v_error := tests.dob_as(nodob, format('select public.open_friend_conversation(%L)', adult));
  assert v_error = 'needs_dob', format('no date of birth: chat refused, got %s', v_error);
  assert not exists (select 1 from public.friendships where requester_id = nodob), 'no request made';

  update public.profiles set date_of_birth = (v_today - interval '13 years')::date where id = locked;
  v_error := tests.dob_as(locked, format('select public.send_friend_request(%L)', adult));
  assert v_error = 'too_young', format('under 14 still too_young, got %s', v_error);

  v_error := tests.dob_as(adult, format('select public.send_friend_request(%L)', adult2));
  assert v_error is null, format('an adult with a date of birth still acts, got %s', v_error);

  -- The server's own jobs have no caller: nothing to check.
  perform public.assert_age_ok();

  -- ---- redeem_invite_link: needs_dob comes back as a result, not an error ----
  -- (S20A (c): the app keeps the code and opens the date of birth screen.)
  v_code := tests.dob_value(adult2, 'select public.my_invite_link()');
  v_result := tests.dob_value(nodob, format('select public.redeem_invite_link(%L)::text', v_code))::jsonb;
  assert v_result = '{"error": "needs_dob"}'::jsonb, format('redeem with no date of birth: %s', v_result);
  assert not exists (select 1 from public.friendships where requester_id = nodob), 'still no request';

  -- ---- A4: nobody pairs with a player who has no date of birth --------------
  assert public.age_pair_allowed(adult, adult2), 'two adults';
  assert public.age_pair_allowed(minor, minor2), 'two minors';
  assert not public.age_pair_allowed(adult, minor), 'an adult and a minor';
  assert not public.age_pair_allowed(adult, nodob), 'an adult and no date of birth';
  assert not public.age_pair_allowed(nodob, adult), 'no date of birth and an adult';
  assert not public.age_pair_allowed(minor, nodob), 'a minor and no date of birth';
  assert not public.age_pair_allowed(nodob, nodob), 'two with no date of birth';
  assert not public.age_pair_allowed(adult, null), 'no player';

  v_error := tests.dob_as(adult, format('select public.send_friend_request(%L)', nodob));
  assert v_error = 'age_pair_refused', format('an adult adds a player with no date of birth: %s', v_error);
  v_error := tests.dob_as(minor, format('select public.send_friend_request(%L)', nodob));
  assert v_error = 'age_pair_refused', format('a minor adds a player with no date of birth: %s', v_error);

  -- ---- Onboarding still works with no date of birth --------------------------
  assert tests.dob_value(nodob, 'select public.my_age_status()') = 'needs_dob', 'reads his age status';
  v_error := tests.dob_as(nodob, format('select public.is_username_available(%L)', 'dobfree'));
  assert v_error is null, format('checks a username, got %s', v_error);
  v_error := tests.dob_as(nodob, format('select public.date_of_birth_allowed(%L)', '1995-05-05'));
  assert v_error is null, format('checks a date, got %s', v_error);
  assert tests.dob_value(nodob, 'select public.set_date_of_birth(''1995-05-05'')') = 'ok', 'saves it';

  -- Then everything opens up: he acts, and an adult can pair with him.
  assert public.age_pair_allowed(adult, nodob), 'an adult, once the date is set';
  v_error := tests.dob_as(nodob, format('select public.send_friend_request(%L)', adult));
  assert v_error is null, format('after the date of birth: friend request sent, got %s', v_error);
  v_result := tests.dob_value(nodob, format('select public.redeem_invite_link(%L)::text', v_code))::jsonb;
  assert v_result ->> 'result' = 'request_sent', format('after the date of birth: link redeemed, got %s', v_result);
end;
$$;

rollback;
