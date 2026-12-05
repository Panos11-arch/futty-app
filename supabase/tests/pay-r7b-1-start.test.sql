-- R7b: adding credit (docs/specs/13-payments-bookings.md, "Credit pays the
-- service fee; adding credit", decided by Panos on 2 and 5 December).
-- Starting a purchase, what the app is told, and who can do what.
--   * app_rules: credit_purchase_enabled (false until the legal check),
--     credit_purchase_min_cents 1000, credit_purchase_max_cents 20000,
--     credit_purchase_presets {1000,2000,5000,10000}.
--   * start_credit_purchase (service role, for create-credit-purchase):
--     refused while disabled, below €10, above €200, at a demo venue, a venue
--     not live or that can't receive payouts, and for a player who owes
--     anything (player_in_debt, as booking). No fee, no Premium discount.
--   * credit_purchase_options / credit_purchase_venues / my_credit_purchase:
--     what the app shows, from the server.
begin;

-- A live venue that can receive payouts (test mode, as the tests' payout runs).
create function tests.r7b_venue(p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid := tests.create_venue(p_pitches => 1);
begin
  if p_name is not null then
    update public.venues set name = p_name where id = v;
  end if;
  perform tests.connect_venue(v);
  return v;
end;
$$;

-- The one demo venue (at most one exists): the seeded one, or a new one.
create function tests.r7b_demo()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid := (select id from public.venues where is_demo);
begin
  if v is null then
    v := tests.create_venue(p_pitches => 1);
    update public.venues set is_demo = true where id = v;
  end if;
  return v;
end;
$$;

-- A debt the player hasn't settled (to the venue, or to Futty).
create function tests.r7b_debt(p_profile uuid, p_venue uuid, p_owed_to text default 'venue')
returns uuid
language sql
security definer
set search_path = ''
as $$
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (p_profile, p_owed_to, case when p_owed_to = 'venue' then p_venue end, gen_random_uuid(), 645,
          case when p_owed_to = 'venue' then 600 else 0 end, case when p_owed_to = 'venue' then 45 else 645 end,
          case when p_owed_to = 'venue' then 'unpaid_share' else 'cancellation_fee' end)
  returning id;
$$;

create function tests.r7b_start(p_profile uuid, p_venue uuid, p_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.start_credit_purchase(p_profile, p_venue, p_amount, false);
end;
$$;

-- 1. The rules: off, €10 to €200, the four presets; history like every rule.
do $$
begin
  assert (select (credit_purchase_enabled, credit_purchase_min_cents, credit_purchase_max_cents, credit_purchase_presets)
          from public.app_rules) = (false, 1000, 20000, array[1000, 2000, 5000, 10000]),
    'off, €10 to €200, €10 €20 €50 €100';
  assert tests.error_of('update public.app_rules set credit_purchase_min_cents = 0') like '%check%', 'at least 1 cent';
  assert tests.error_of('update public.app_rules set credit_purchase_max_cents = 900') like '%check%', 'max not below min';
  assert tests.error_of('update public.app_rules set credit_purchase_presets = ''{500}''') like '%check%',
    'presets within the limits';
  assert tests.error_of('update public.app_rules set credit_purchase_presets = ''{}''') like '%check%', 'at least one preset';
  update public.app_rules set credit_purchase_enabled = true;
  assert (select new_rules ->> 'credit_purchase_enabled' from public.app_rules_history order by id desc limit 1) = 'true',
    'kept in the history';
  update public.app_rules set credit_purchase_enabled = false;
end $$;

-- 2. Refused while disabled, whatever else is right.
do $$
declare
  v_player uuid := tests.create_user('r7b-off@futty.test');
  v_venue uuid := tests.r7b_venue();
begin
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_venue)) = 'credit_purchase_disabled',
    'off: refused';
  assert not exists (select 1 from public.credit_purchases where profile_id = v_player), 'nothing started';
end $$;

update public.app_rules set credit_purchase_enabled = true;

-- 3. The amount: €10 to €200 in whole cents; each preset; anything else refused.
do $$
declare
  v_player uuid := tests.create_user('r7b-amounts@futty.test');
  v_venue uuid := tests.r7b_venue('Nuevo Campo');
  v_start jsonb;
  v_amount integer;
begin
  for v_amount in select unnest(array[999, 20001, 0, -1000]) loop
    assert tests.error_of(format('select tests.r7b_start(%L, %L, %s)', v_player, v_venue, v_amount)) = 'credit_amount_invalid',
      format('%s refused', v_amount);
  end loop;
  assert tests.error_of(format('select tests.r7b_start(%L, %L, null)', v_player, v_venue)) = 'credit_amount_invalid', 'null';

  for v_amount in select unnest(array[1000, 20000, 1000, 2000, 5000, 10000, 1234]) loop
    v_start := tests.r7b_start(v_player, v_venue, v_amount);
    assert (v_start ->> 'amount_cents')::integer = v_amount, format('%s allowed: %s', v_amount, v_start);
  end loop;

  v_start := tests.r7b_start(v_player, v_venue, 5000);
  assert v_start ->> 'venue_name' = 'Nuevo Campo' and (v_start ->> 'venue_id')::uuid = v_venue, 'the venue';
  assert (select (status, amount_cents, profile_id, venue_id, stripe_payment_intent_id, credit_id, livemode)
          from public.credit_purchases where id = (v_start ->> 'purchase_id')::uuid)
         is not distinct from ('started'::text, 5000, v_player, v_venue, null::text, null::uuid, false),
    'started: €50.00, no fee, no intent yet, no credit';

  -- A Premium player pays the same: no discount.
  perform tests.make_premium(v_player);
  assert (tests.r7b_start(v_player, v_venue, 5000) ->> 'amount_cents')::integer = 5000, 'no Premium discount';
end $$;

-- 4. The venue: live, not demo, able to receive payouts in this mode.
do $$
declare
  v_player uuid := tests.create_user('r7b-venues@futty.test');
  v_off uuid := tests.r7b_venue();
  v_no_account uuid := tests.create_venue(p_pitches => 1);
  v_disabled uuid := tests.create_venue(p_pitches => 1);
  v_demo uuid := tests.r7b_demo();
begin
  update public.venues set is_live = false where id = v_off;
  perform tests.connect_venue(v_disabled, false);
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, gen_random_uuid())) = 'venue_not_found',
    'no such venue';
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_off)) = 'venue_not_selling_credit',
    'not live';
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_no_account)) = 'venue_not_selling_credit',
    'no payouts account';
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_disabled)) = 'venue_not_selling_credit',
    'payouts not enabled';
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_demo)) = 'venue_not_selling_credit',
    'the demo venue';
  assert tests.error_of(format('select public.start_credit_purchase(%L, %L, 5000, true)', v_player, tests.r7b_venue()))
         = 'venue_not_selling_credit', 'a test-mode account on live keys';
end $$;

-- 5. A player who owes anything, to any venue or to Futty, can't buy credit.
do $$
declare
  v_player uuid := tests.create_user('r7b-debtor@futty.test');
  v_futty uuid := tests.create_user('r7b-futty-debtor@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_other uuid := tests.r7b_venue();
  v_debt uuid := tests.r7b_debt(v_player, v_other);
begin
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_player, v_venue)) = 'player_in_debt',
    'a debt at another venue: refused, as booking';
  perform tests.r7b_debt(v_futty, null, 'futty');
  assert tests.error_of(format('select tests.r7b_start(%L, %L, 5000)', v_futty, v_venue)) = 'player_in_debt',
    'a debt to Futty: refused';
  update public.venue_debts set settled_at = now(), settled_by = 'venue' where id = v_debt;
  assert (tests.r7b_start(v_player, v_venue, 5000) ->> 'amount_cents')::integer = 5000, 'settled: allowed';
end $$;

-- 6. The intent is attached once, by the player who started it.
do $$
declare
  v_player uuid := tests.create_user('r7b-attach@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_id uuid := (tests.r7b_start(v_player, v_venue, 2000) ->> 'purchase_id')::uuid;
begin
  assert tests.error_of(format('select public.attach_credit_purchase_intent(%L, %L, ''pi_x'')', v_id, gen_random_uuid()))
         = 'purchase_not_found', 'not his';
  perform public.attach_credit_purchase_intent(v_id, v_player, 'pi_r7b_attach');
  perform public.attach_credit_purchase_intent(v_id, v_player, 'pi_r7b_attach');
  assert (select stripe_payment_intent_id from public.credit_purchases where id = v_id) = 'pi_r7b_attach', 'attached';
  assert tests.error_of(format('select public.attach_credit_purchase_intent(%L, %L, ''pi_other'')', v_id, v_player))
         = 'purchase_not_started', 'never a second intent';
end $$;

-- 7. What the app is told: on or off, the limits, the presets, the expiry
-- (Cyprus date), the debt, and the player's credit at the venue.
do $$
declare
  v_player uuid := tests.create_user('r7b-options@futty.test');
  v_venue uuid := tests.r7b_venue('E2E Arena');
  v_demo uuid := tests.r7b_demo();
  v_options jsonb;
begin
  perform tests.give_credit(v_player, v_venue, 1860);
  perform tests.act_as(v_player);
  v_options := public.credit_purchase_options(v_venue);
  assert v_options @> jsonb_build_object('enabled', true, 'min_cents', 1000, 'max_cents', 20000,
                                         'presets', jsonb_build_array(1000, 2000, 5000, 10000),
                                         'in_debt', false, 'owed_cents', 0),
    format('the rules, got %s', v_options);
  assert v_options ->> 'expires_on' = to_char(((now() + interval '12 months') at time zone 'Asia/Nicosia')::date, 'YYYY-MM-DD'),
    format('12 months from today in Cyprus, got %s', v_options ->> 'expires_on');
  assert v_options -> 'venue' @> jsonb_build_object('venue_id', v_venue, 'venue_name', 'E2E Arena', 'sells_credit', true,
                                                   'available_cents', 1860),
    format('the venue, got %s', v_options -> 'venue');
  assert public.credit_purchase_options(v_demo) -> 'venue' @> '{"is_demo": true, "sells_credit": false, "available_cents": 0}',
    'the demo venue sells none';
  assert public.credit_purchase_options(v_venue) -> 'venue' @> '{"is_demo": false}', 'not the demo venue';
  assert public.credit_purchase_options(null) -> 'venue' = 'null'::jsonb, 'no venue asked';
  perform tests.act_as_postgres();

  perform tests.r7b_debt(v_player, v_venue);
  perform tests.act_as(v_player);
  assert public.credit_purchase_options(v_venue) @> '{"in_debt": true, "owed_cents": 645}', 'the debt';
  perform tests.act_as_postgres();

  update public.app_rules set credit_purchase_enabled = false;
  perform tests.act_as(v_player);
  assert public.credit_purchase_options(v_venue) @> '{"enabled": false}', 'off';
  perform tests.act_as_postgres();
  update public.app_rules set credit_purchase_enabled = true;

  perform tests.act_as_anon();
  assert tests.error_of(format('select public.credit_purchase_options(%L)', v_venue)) like '%permission denied%', 'not anon';
  perform tests.act_as_postgres();
end $$;

-- 8. The venue picker: venues the player has credit at first, then the rest
-- (live, not demo, selling credit), searched by name.
do $$
declare
  v_player uuid := tests.create_user('r7b-picker@futty.test');
  v_has uuid := tests.r7b_venue('Zeta Picker Field');
  v_other uuid := tests.r7b_venue('Alpha Picker Field');
  v_closed uuid := tests.r7b_venue('Beta Picker Field');
  v_list jsonb;
begin
  update public.venues set is_live = false where id = v_closed;
  perform tests.give_credit(v_player, v_has, 500);
  perform tests.act_as(v_player);
  v_list := public.credit_purchase_venues('picker');
  assert (select array_agg(x ->> 'venue_name' order by o) from jsonb_array_elements(v_list) with ordinality t(x, o))
         = array['Zeta Picker Field', 'Alpha Picker Field'], format('credit first, then by name, got %s', v_list);
  assert v_list -> 0 @> jsonb_build_object('venue_id', v_has, 'available_cents', 500), 'with the credit';
  assert jsonb_array_length(public.credit_purchase_venues('zeta')) = 1, 'searched';
  perform tests.act_as_postgres();
end $$;

-- 9. A player reads only his own purchases, through my_credit_purchase or
-- the table; nobody writes to it directly.
do $$
declare
  v_player uuid := tests.create_user('r7b-rls@futty.test');
  v_other uuid := tests.create_user('r7b-rls-other@futty.test');
  v_venue uuid := tests.r7b_venue('RLS Arena');
  v_id uuid := (tests.r7b_start(v_player, v_venue, 2000) ->> 'purchase_id')::uuid;
begin
  perform tests.act_as(v_player);
  assert (select count(*) from public.credit_purchases) = 1, 'his own';
  assert public.my_credit_purchase(v_id) @> jsonb_build_object('purchase_id', v_id, 'status', 'started',
                                                               'amount_cents', 2000, 'venue_name', 'RLS Arena'),
    'my_credit_purchase';
  assert tests.error_of(format('update public.credit_purchases set status = ''paid'' where id = %L', v_id))
         like '%permission denied%', 'no updates';
  assert tests.error_of(format('insert into public.credit_purchases (profile_id, venue_id, amount_cents) values (%L, %L, 100)',
                               v_player, v_venue)) like '%permission denied%', 'no inserts';
  assert tests.error_of(format('delete from public.credit_purchases where id = %L', v_id)) like '%permission denied%',
    'no deletes';
  perform tests.act_as(v_other);
  assert (select count(*) from public.credit_purchases) = 0, 'not another player''s';
  assert tests.error_of(format('select public.my_credit_purchase(%L)', v_id)) = 'purchase_not_found', 'not his';
  perform tests.act_as_postgres();
end $$;

-- 10. Internal functions: the service role only.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.start_credit_purchase(uuid, uuid, integer, boolean)',
    'public.attach_credit_purchase_intent(uuid, uuid, text)',
    'public.credit_purchase_paid(text, integer, integer, uuid)',
    'public.credit_purchase_failed(text)',
    'public.credit_purchases_to_expire()',
    'public.credit_purchase_expired(uuid)',
    'public.credit_purchase_money_alert(text, text, jsonb)',
    'public.credit_purchase_balance(uuid)',
    'public.venue_sells_credit(uuid)'
  ] loop
    assert not has_function_privilege('authenticated', f, 'execute'), f || ': not authenticated';
    assert not has_function_privilege('anon', f, 'execute'), f || ': not anon';
    assert has_function_privilege('service_role', f, 'execute'), f || ': service_role';
  end loop;
  foreach f in array array[
    'public.credit_purchase_options(uuid)', 'public.credit_purchase_venues(text)', 'public.my_credit_purchase(uuid)'
  ] loop
    assert has_function_privilege('authenticated', f, 'execute'), f || ': authenticated';
    assert not has_function_privilege('anon', f, 'execute'), f || ': not anon';
  end loop;
end $$;

rollback;
