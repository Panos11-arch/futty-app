-- A La Rouleta needs two separate pitches that each host the format; a
-- combination is one pitch for this and never counts (docs/specs/
-- 13-payments-bookings.md, "La Rouleta quick tournaments"; bug from a phone
-- test, 11 December: E2E Arena, two 5-a-side pitches and a 7x7 made of both).
--   1. two 5-a-side pitches and a 7-a-side combination of both, with a
--      7-a-side price: the quote says no for 7-a-side (invalid_format, no
--      pairs), book_la_rouleta refuses the two pitches at 7-a-side, and
--      5-a-side is still available;
--   2. one real 7-a-side pitch and a 7-a-side combination of two 5-a-sides:
--      still no 7-a-side La Rouleta (the combination isn't a second pitch).
begin;

-- 1. The E2E Arena case.
do $$
declare
  v_venue uuid := tests.rl_venue('rlnc1');
  v_team uuid[] := tests.rl_team('rlnc1', 5);
  v_day date := tests.cyprus_today() + 3;
  v_p uuid[] := array(select id from public.pitches where venue_id = v_venue order by sort_order, name);
  v_quote jsonb;
begin
  assert cardinality(v_p) = 2, 'two pitches';
  assert (select bool_and(formats = array['5-a-side']) from public.pitches where venue_id = v_venue),
    'both 5-a-side only';
  if not exists (select 1 from public.pitch_combinations where venue_id = v_venue and format = '7-a-side') then
    insert into public.pitch_combinations (venue_id, format, pitch_ids) values (v_venue, '7-a-side', v_p);
  end if;
  -- A 7-a-side price, so the price is never the reason.
  perform tests.set_price(v_venue, '7-a-side', 9000);

  perform tests.act_as(v_team[2]);
  v_quote := public.la_rouleta_quote(v_venue, v_day, '18:00', '7-a-side');
  assert (v_quote ->> 'available')::boolean = false, format('no 7-a-side La Rouleta, got %s', v_quote);
  assert v_quote ->> 'error' = 'invalid_format', format('invalid_format, got %s', v_quote ->> 'error');
  assert not v_quote ? 'pairs', 'no pairs offered';

  v_quote := public.la_rouleta_quote(v_venue, v_day, '18:00', '5-a-side');
  assert (v_quote ->> 'available')::boolean, format('5-a-side is available, got %s', v_quote);
  assert jsonb_array_length(v_quote -> 'pairs') = 1, 'the one pair of 5-a-side pitches';
  perform tests.act_as_postgres();

  assert not exists (select 1 from public.la_rouleta_free_pairs(v_venue, v_day, '18:00', '20:00', '7-a-side')),
    'no 7-a-side pair';
  assert tests.error_as(v_team[2], format('select public.book_la_rouleta(%L, %L, ''18:00'', ''7-a-side'', %L, %L)',
                                          v_venue, v_day, v_team[1], v_p)) = 'invalid_format',
    'book_la_rouleta refuses the 5-a-side pitches at 7-a-side';
  assert not exists (select 1 from public.venue_bookings where venue_id = v_venue),
    'nothing booked';
end $$;

-- 2. One real 7-a-side pitch and a combination: still not two pitches.
do $$
declare
  v_venue uuid := tests.rl_venue('rlnc2');
  v_team uuid[] := tests.rl_team('rlnc2', 7);
  v_day date := tests.cyprus_today() + 3;
  v_p uuid[] := array(select id from public.pitches where venue_id = v_venue order by sort_order, name);
  v_seven uuid := tests.create_pitch(v_venue, 'Big pitch', '7-a-side', null, 9);
  v_quote jsonb;
begin
  if not exists (select 1 from public.pitch_combinations where venue_id = v_venue and format = '7-a-side') then
    insert into public.pitch_combinations (venue_id, format, pitch_ids) values (v_venue, '7-a-side', v_p);
  end if;
  perform tests.set_price(v_venue, '7-a-side', 9000);

  perform tests.act_as(v_team[2]);
  v_quote := public.la_rouleta_quote(v_venue, v_day, '18:00', '7-a-side');
  assert (v_quote ->> 'available')::boolean = false, format('no 7-a-side La Rouleta, got %s', v_quote);
  assert v_quote ->> 'error' = 'invalid_format', format('invalid_format, got %s', v_quote ->> 'error');
  perform tests.act_as_postgres();

  assert tests.error_as(v_team[2], format('select public.book_la_rouleta(%L, %L, ''18:00'', ''7-a-side'', %L, %L)',
                                          v_venue, v_day, v_team[1], array[v_seven, v_p[1]])) = 'invalid_format',
    'the 7-a-side pitch and a 5-a-side: refused';
  assert not exists (select 1 from public.venue_bookings where venue_id = v_venue),
    'nothing booked';
end $$;

rollback;
