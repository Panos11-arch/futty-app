-- Bug hunt 1a, bug 7 (Panos, 12 December): a Basic player is told to go
-- Premium (premium_required, with the slot's pairs) only for a slot a
-- Premium player could book. A slot in the past, or inside the 24 hours
-- before kickoff when sign-ups are closed, gets the slot's own refusal, with
-- no pairs, for Basic and Premium alike.
begin;

do $$
declare
  v_venue uuid := tests.rl_venue('rlpl');
  v_basic uuid[] := tests.rl_team('rlpl-basic', 1, '{1}');
  v_premium uuid[] := tests.rl_team('rlpl-premium', 1);
  v_soon record := tests.slot_starting_in(interval '12 hours');
  v_user uuid;
  q jsonb;
begin
  foreach v_user in array array[v_basic[2], v_premium[2]] loop
    perform tests.act_as(v_user);
    -- Inside the 24 hours: sign-ups are closed.
    q := public.la_rouleta_quote(v_venue, v_soon.day, v_soon.start_time, '5-a-side');
    assert q ->> 'error' = 'signups_closed' and not q ? 'pairs',
      format('12 hours ahead: sign-ups closed, no pairs, got %s', q);
    -- Yesterday: in the past.
    q := public.la_rouleta_quote(v_venue, tests.cyprus_today() - 1, '18:00', '5-a-side');
    assert q ->> 'error' = 'slot_in_past' and not q ? 'pairs', format('yesterday: in the past, got %s', q);
    perform tests.act_as_postgres();
  end loop;

  -- Three days ahead a Premium player could book, so Basic is told to go Premium.
  perform tests.act_as(v_basic[2]);
  q := public.la_rouleta_quote(v_venue, tests.cyprus_today() + 3, '18:00', '5-a-side');
  perform tests.act_as_postgres();
  assert q ->> 'error' = 'premium_required' and jsonb_array_length(q -> 'pairs') = 1 and not (q ->> 'available')::boolean,
    format('Basic, 3 days ahead: go Premium, with the pair, got %s', q);
  perform tests.act_as(v_premium[2]);
  q := public.la_rouleta_quote(v_venue, tests.cyprus_today() + 3, '18:00', '5-a-side');
  perform tests.act_as_postgres();
  assert (q ->> 'available')::boolean and q -> 'error' = 'null'::jsonb, format('Premium, 3 days ahead: available, got %s', q);
end $$;

rollback;
