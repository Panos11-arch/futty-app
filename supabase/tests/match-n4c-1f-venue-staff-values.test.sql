-- N4c-1f: notifications for venue staff in each reader's language
-- (migration match_n4c_1f_notification_values). Each notice keeps today's
-- English in title and body and carries the exact values its words are built
-- from; the words guard (helpers.sql) rebuilds every one word for word from
-- lib/i18n/en.json. Staff read their own profiles.language (D1, Panos,
-- 9 December): the stored row is the same whatever it is.
--   0. venue_daily_summary_words is internal; venue_daily_summary_body is
--      its body.
--   1. venue_new_booking and venue_booking_cancelled (the owner reads Greek):
--      the values, once each however often the job runs.
--   2. venue_short_game with an accepted venue player: the title's clause.
--   3. venue_daily_summary from the job, and every clause of its body.
--   4. The venue player notices: offered, accepted, declined, removed,
--      withdrawn, requested (one and two players) and added.
--   5. venue_credit_refunded and venue_credit_dispute_lost: the same staff,
--      event key and data as credit_purchase_notify sent, plus the values;
--      a second call sends nothing.
--   6. venue_pitch_freed (7 v 7 -> 5 v 5).
-- venue_pitch_freed after a half-pitch switch is guarded in
-- pay-switching-7-half-pitch, and the credit notices' amounts in pay-c1-credit-refunds.
begin;
select tests.words_guard();

update public.app_rules set credit_purchase_enabled = true;

-- The pitches a booking holds, as venue_notice_pitches names them.
create function tests.n4c1f_pitches(p_booking uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(p.name, ' + ' order by p.sort_order, p.name)
  from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
  where bp.booking_id = p_booking;
$$;

create function tests.n4c1f_count(p_profile uuid, p_type text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.notifications where profile_id = p_profile and type = p_type;
$$;

-- p_user calls fn on an offer: answer (accept / decline), remove or withdraw.
create function tests.n4c1f_as(p_user uuid, p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  execute p_sql into v;
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- ---- 0. The new helper: internal -----------------------------------------------------------------

do $$
declare
  v_fn text := 'public.venue_daily_summary_words(jsonb)';
begin
  assert not has_function_privilege('anon', v_fn, 'execute'), 'not for anon';
  assert not has_function_privilege('authenticated', v_fn, 'execute'), 'not for players';
  assert has_function_privilege('service_role', v_fn, 'execute'), 'for the service role';
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('venue_daily_summary_words', 'venue_daily_summary_body')
            and p.prosecdef and p.proconfig @> array['search_path=""']) = 2,
    'one definition each, security definer with an empty search_path';
end $$;

-- ---- 1. venue_new_booking and venue_booking_cancelled --------------------------------------------

do $$
declare
  v_owner uuid := tests.create_user('n4c1f-new-owner@futty.test');
  v_booker uuid := tests.create_user('n4c1f-new-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2, p_open => '07:00', p_close => '24:00');
  v_day date := tests.cyprus_today() + 3;
  v_b public.venue_bookings;
  v_pitches text;
  n public.notifications;
begin
  update public.profiles set language = 'el' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_b := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, v_day, '19:00', '20:00', 'n4c1f-new');
  perform tests.pay_ago((tests.player(v_b.id, 0)).id, 'pi_n4c1f_new_0');
  v_pitches := tests.n4c1f_pitches(v_b.id);
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '1 day');
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '1 day');

  assert tests.n4c1f_count(v_owner, 'venue_new_booking') = 1, 'told once (dedupe unchanged)';
  n := tests.last_notification(v_owner, 'venue_new_booking');
  assert (n.title, n.body) = ('New booking'::text,
                              format('%s at 19:00, %s: 5-a-side, booked by %s.', to_char(v_day, 'FMDay FMDD FMMonth'),
                                     v_pitches, public.profile_display_name(v_booker))),
    format('English unchanged for a Greek reader, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'venueId', v_venue, 'words', 'values',
                                     'notice_longdate', to_char(v_day, 'YYYY-MM-DD'), 'time', '19:00',
                                     'pitch_list_clause', 'some', 'pitch_names', v_pitches, 'format', '5-a-side',
                                     'booker', public.profile_display_name(v_booker)),
    format('the exact values, got %s', n.data);

  perform tests.cancel(v_b.id, 'whole_team', v_booker);
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '1 day');
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '1 day');
  assert tests.n4c1f_count(v_owner, 'venue_booking_cancelled') = 1, 'told once (dedupe unchanged)';
  n := tests.last_notification(v_owner, 'venue_booking_cancelled');
  assert (n.title, n.body) = ('Booking cancelled'::text,
                              format('%s cancelled %s at 19:00 (5-a-side). The slot is free again.',
                                     public.profile_display_name(v_booker), to_char(v_day, 'FMDay FMDD FMMonth'))),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'venueId', v_venue, 'words', 'values',
                                     'name', public.profile_display_name(v_booker),
                                     'notice_longdate', to_char(v_day, 'YYYY-MM-DD'), 'time', '19:00',
                                     'format', '5-a-side'),
    format('the exact values, got %s', n.data);
end $$;

-- ---- 2. venue_short_game, with an accepted venue player -------------------------------------------

do $$
declare
  v_owner uuid := tests.create_user('n4c1f-short-owner@futty.test');
  v_booker uuid := tests.create_user('n4c1f-short-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1, p_open => '00:00', p_close => '24:00');
  v_b public.venue_bookings;
  v_offer jsonb;
  v_pitches text;
  n public.notifications;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_b := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 7, tests.cyprus_today() + 2,
                                    '12:00', '13:00', 'n4c1f-short');
  for i in 0 .. 7 loop
    perform tests.pay_ago((tests.player(v_b.id, i)).id, 'pi_n4c1f_short_' || i);
  end loop;
  v_offer := tests.n4c1f_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Andreas'));
  perform tests.n4c1f_as(v_booker, format('select public.answer_venue_player(%L, true)', v_offer ->> 'id'));
  v_pitches := tests.n4c1f_pitches(v_b.id);

  perform tests.set_kickoff(v_b.id, now() + interval '5 hours');
  select * into v_b from public.venue_bookings where id = v_b.id;
  perform public.send_short_game_warnings();
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '5 hours');
  perform public.venue_notifications_tick(tests.kickoff_of(v_b.id) - interval '5 hours');

  assert tests.n4c1f_count(v_owner, 'venue_short_game') = 1, 'told once (dedupe unchanged)';
  n := tests.last_notification(v_owner, 'venue_short_game');
  assert (n.title, n.body) = ('Short game: 9 of 10 (1 venue player)'::text,
                              format('%s at %s, %s. You can offer a player.', to_char(v_b.booking_day, 'FMDay FMDD FMMonth'),
                                     to_char(v_b.start_time, 'HH24:MI'), v_pitches)),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'venueId', v_venue, 'joined', 9, 'venuePlayers', 1,
                                     'players', 10, 'words', 'values', 'venue_players_clause', 'some',
                                     'venue_players_count', 1,
                                     'notice_longdate', to_char(v_b.booking_day, 'YYYY-MM-DD'),
                                     'time', to_char(v_b.start_time, 'HH24:MI'),
                                     'pitch_list_clause', 'some', 'pitch_names', v_pitches),
    format('the exact values, got %s', n.data);
end $$;

-- ---- 3. venue_daily_summary -----------------------------------------------------------------------

-- From the job: the summary's own data, the body and its values, the venue.
do $$
declare
  v_owner uuid := tests.create_user('n4c1f-sum-owner@futty.test');
  v_b1 uuid := tests.create_user('n4c1f-sum-b1@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2, p_open => '07:00', p_close => '24:00');
  v_day date := tests.cyprus_today() + 1;
  v_g public.venue_bookings;
  v_content jsonb;
  v_words jsonb;
  n public.notifications;
begin
  update public.venues set name = 'N4c Summary' where id = v_venue;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_g := tests.booking_with_players(v_b1, v_venue, 'each_pays_own_spot', 1, v_day, '19:00', '20:00', 'n4c1f-sum');
  perform tests.pay_ago((tests.player(v_g.id, 0)).id, 'pi_n4c1f_sum_0');
  perform tests.pay_ago((tests.player(v_g.id, 1)).id, 'pi_n4c1f_sum_1', '0', 'cash');
  insert into public.venue_blocks (venue_id, block_day, starts_at, ends_at, reason)
  values (v_venue, v_day, '08:00', '09:00', 'Academy');

  v_content := public.venue_daily_summary_content(v_venue, v_day);
  v_words := public.venue_daily_summary_words(v_content);
  perform public.venue_notifications_tick((tests.cyprus_today() + time '20:00') at time zone 'Asia/Nicosia');
  perform public.venue_notifications_tick((tests.cyprus_today() + time '20:05') at time zone 'Asia/Nicosia');
  assert tests.n4c1f_count(v_owner, 'venue_daily_summary') = 1, 'sent once (dedupe unchanged)';
  n := tests.last_notification(v_owner, 'venue_daily_summary');
  assert (n.title, n.body) = ('Tomorrow at N4c Summary'::text,
                              format('%s: 1 game, 2 of 10 players in. Cash expected: %s from app players, €0.00 at '
                                     || 'the counter. 1 block.', to_char(v_day, 'FMDay FMDD FMMonth'),
                                     public.money_format_euros((v_content ->> 'appCashCents')::integer))),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = v_content || jsonb_build_object('words', 'values', 'venue', 'N4c Summary') || (v_words -> 'values'),
    format('the summary''s data, the marker, the venue and the values, got %s', n.data);
  assert v_words -> 'values' = jsonb_build_object(
      'notice_longdate', to_char(v_day, 'YYYY-MM-DD'), 'game_clause', 'some', 'game_count', 1,
      'app_clause', 'in', 'app_joined', 2, 'app_players', 10, 'app_count', 0,
      'cash_clause', 'expected', 'app_cash_cents', (v_content ->> 'appCashCents')::integer, 'counter_unpaid_cents', 0,
      'block_clause', 'end', 'block_count', 1, 'flag_clause', null::text, 'flag_count', 0),
    format('the values, got %s', v_words -> 'values');
end $$;

-- Every clause: the body word for word as before, the words built from the
-- values the same, and venue_daily_summary_body the same body.
do $$
declare
  c record;
  v_words jsonb;
begin
  for c in
    select * from (values
      -- No games, a block alone.
      ('{"day": "2026-12-12", "gameCount": 0, "appGameCount": 0, "appCashCents": 0, "counterUnpaidCents": 0,
         "blockCount": 1, "flagCount": 0}'::jsonb,
       'Saturday 12 December: No games. 1 block.'),
      -- One game, full with one venue player, two flags.
      ('{"day": "2026-12-12", "gameCount": 1, "appGameCount": 1, "appJoined": 10, "appPlayers": 10,
         "appVenuePlayers": 1, "appCashCents": 0, "counterUnpaidCents": 0, "blockCount": 0, "flagCount": 2}'::jsonb,
       'Saturday 12 December: 1 game, 10 of 10 players in (1 venue player). 2 conditions flags.'),
      -- Everything: two venue players, both cash figures, blocks and a flag.
      ('{"day": "2026-12-12", "gameCount": 4, "appGameCount": 2, "appJoined": 6, "appPlayers": 20,
         "appVenuePlayers": 2, "appCashCents": 1200, "counterUnpaidCents": 6000, "blockCount": 2, "flagCount": 1}'::jsonb,
       'Saturday 12 December: 4 games, 6 of 20 players in (2 venue players). Cash expected: €12.00 from app players, '
       || '€60.00 at the counter. 2 blocks, 1 conditions flag.'),
      -- Counter games only, counter cash, a block and a flag.
      ('{"day": "2026-12-12", "gameCount": 2, "appGameCount": 0, "appCashCents": 0, "counterUnpaidCents": 4500,
         "blockCount": 1, "flagCount": 1}'::jsonb,
       'Saturday 12 December: 2 games. Cash expected: €0.00 from app players, €45.00 at the counter. 1 block, '
       || '1 conditions flag.'),
      -- Older content without appVenuePlayers (before P6e): none.
      ('{"day": "2026-12-12", "gameCount": 1, "appGameCount": 1, "appJoined": 1, "appPlayers": 10,
         "appCashCents": 0, "counterUnpaidCents": 0, "blockCount": 0, "flagCount": 0}'::jsonb,
       'Saturday 12 December: 1 game, 1 of 10 players in.')
    ) x(content, body)
  loop
    v_words := public.venue_daily_summary_words(c.content);
    assert v_words ->> 'body' = c.body, format('body word for word, got %s', v_words ->> 'body');
    assert public.venue_daily_summary_body(c.content) = c.body, 'the wrapper gives the same body';
    assert tests.words_en('venue_daily_summary', (v_words -> 'values') || '{"words": "values", "venue": "V"}') ->> 'body'
           = c.body,
      format('the words from the values, got %s',
             tests.words_en('venue_daily_summary', (v_words -> 'values') || '{"words": "values", "venue": "V"}'));
  end loop;
end $$;

-- ---- 4. The venue player notices ----------------------------------------------------------------

do $$
declare
  v_owner uuid := tests.create_user('n4c1f-vp-owner@futty.test');
  v_booker uuid := tests.create_user('n4c1f-vp-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_b public.venue_bookings;
  v_when text;
  v_day text;
  v_time text;
  v_a jsonb;
  v_c jsonb;
  v_d jsonb;
  v_req uuid;
  v_name text := public.profile_display_name(v_booker);
  n public.notifications;
begin
  update public.venues set name = 'N4c Players', offers_venue_players = true where id = v_venue;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_b := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 5, tests.cyprus_today() + 3,
                                    '19:00', '20:00', 'n4c1f-vp');
  perform tests.pay_ago((tests.player(v_b.id, 0)).id, 'pi_n4c1f_vp_0');
  select * into v_b from public.venue_bookings where id = v_b.id;
  v_when := format('%s at %s', to_char(v_b.booking_day, 'FMDay FMDD FMMonth'), to_char(v_b.start_time, 'HH24:MI'));
  v_day := to_char(v_b.booking_day, 'YYYY-MM-DD');
  v_time := to_char(v_b.start_time, 'HH24:MI');

  -- Offered (to the booker), then accepted (to staff).
  v_a := tests.n4c1f_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Andreas'));
  n := tests.last_notification(v_booker, 'venue_player_offered');
  assert (n.title, n.body) = ('N4c Players offered a player'::text,
                              format('Andreas for %s. Andreas plays free; the team''s amounts don''t change.', v_when)),
    format('offered: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_a ->> 'id')::uuid, 'name', 'Andreas',
                                     'venueId', v_venue, 'actions', jsonb_build_array('accept', 'decline'),
                                     'words', 'values', 'venue', 'N4c Players', 'notice_longdate', v_day, 'time', v_time),
    format('offered: the exact values, got %s', n.data);

  perform tests.n4c1f_as(v_booker, format('select public.answer_venue_player(%L, true)', v_a ->> 'id'));
  n := tests.last_notification(v_owner, 'venue_player_accepted');
  assert (n.title, n.body) = ('Player accepted'::text,
                              format('%s accepted Andreas for %s. Andreas plays free; the team''s amounts don''t change.',
                                     v_name, v_when)),
    format('accepted: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_a ->> 'id')::uuid, 'name', 'Andreas',
                                     'venueId', v_venue, 'words', 'values', 'booker', v_name,
                                     'notice_longdate', v_day, 'time', v_time),
    format('accepted: the exact values, got %s', n.data);

  -- Declined.
  v_c := tests.n4c1f_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Bea'));
  perform tests.n4c1f_as(v_booker, format('select public.answer_venue_player(%L, false)', v_c ->> 'id'));
  n := tests.last_notification(v_owner, 'venue_player_declined');
  assert (n.title, n.body) = ('Player declined'::text, format('%s declined Bea for %s.', v_name, v_when)),
    format('declined: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_c ->> 'id')::uuid, 'name', 'Bea',
                                     'venueId', v_venue, 'words', 'values', 'booker', v_name,
                                     'notice_longdate', v_day, 'time', v_time),
    format('declined: the exact values, got %s', n.data);

  -- Removed by the booker.
  perform tests.n4c1f_as(v_booker, format('select public.remove_venue_player(%L)', v_a ->> 'id'));
  n := tests.last_notification(v_owner, 'venue_player_removed');
  assert (n.title, n.body) = ('Venue player removed'::text, format('%s removed Andreas from %s.', v_name, v_when)),
    format('removed: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_a ->> 'id')::uuid, 'name', 'Andreas',
                                     'venueId', v_venue, 'words', 'values', 'booker', v_name,
                                     'notice_longdate', v_day, 'time', v_time),
    format('removed: the exact values, got %s', n.data);

  -- Withdrawn by the staff (to the booker).
  v_c := tests.n4c1f_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Chris'));
  perform tests.n4c1f_as(v_owner, format('select public.withdraw_venue_player(%L)', v_c ->> 'id'));
  n := tests.last_notification(v_booker, 'venue_player_withdrawn');
  assert (n.title, n.body) = ('Venue player withdrawn'::text, format('N4c Players withdrew Chris from %s.', v_when)),
    format('withdrawn: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_c ->> 'id')::uuid, 'name', 'Chris',
                                     'venueId', v_venue, 'words', 'values', 'venue', 'N4c Players',
                                     'notice_longdate', v_day, 'time', v_time),
    format('withdrawn: the exact values, got %s', n.data);

  -- Requested: one player.
  perform tests.act_as(v_booker);
  v_req := (public.request_venue_player(v_b.id, 1) ->> 'id')::uuid;
  perform tests.act_as_postgres();
  n := tests.last_notification(v_owner, 'venue_player_requested');
  assert (n.title, n.body) = ('Player requested'::text, format('%s needs 1 player for %s', v_name, v_when)),
    format('requested: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'requestId', v_req, 'players', 1, 'venueId', v_venue,
                                     'words', 'values', 'who', v_name, 'notice_longdate', v_day, 'time', v_time),
    format('requested: the exact values, got %s', n.data);

  -- Added against the request (to everyone in the booking).
  v_d := tests.n4c1f_as(v_owner, format('select public.offer_venue_player(%L, %L)', v_b.id, 'Dimi'));
  n := tests.last_notification(v_booker, 'venue_player_added');
  assert (n.title, n.body) = ('Player added'::text, format('N4c Players added Dimi for %s', v_when)),
    format('added: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_b.id, 'offerId', (v_d ->> 'id')::uuid, 'requestId', v_req,
                                     'name', 'Dimi', 'venueId', v_venue, 'words', 'values', 'venue', 'N4c Players',
                                     'notice_longdate', v_day, 'time', v_time),
    format('added: the exact values, got %s', n.data);

  -- Requested: two players (the plural).
  perform tests.act_as(v_booker);
  v_req := (public.request_venue_player(v_b.id, 2) ->> 'id')::uuid;
  perform tests.act_as_postgres();
  -- (Written in the same transaction as the first: found by its request.)
  select * into n from public.notifications
  where profile_id = v_owner and type = 'venue_player_requested' and data ->> 'requestId' = v_req::text;
  assert n.body = format('%s needs 2 players for %s', v_name, v_when), format('two: English unchanged, got %s', n.body);
  assert n.data ->> 'players' = '2' and n.data ->> 'requestId' = v_req::text, format('two: the values, got %s', n.data);
end $$;

-- ---- 5. The credit notices to staff ---------------------------------------------------------------

create function tests.n4c1f_bought(p_profile uuid, p_venue uuid, p_amount integer, p_fee integer, p_intent text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := (public.start_credit_purchase(p_profile, p_venue, p_amount, false) ->> 'purchase_id')::uuid;
  perform public.attach_credit_purchase_intent(v_id, p_profile, p_intent);
  perform public.credit_purchase_paid(p_intent, p_amount, p_fee, v_id);
  return v_id;
end;
$$;

do $$
declare
  v_owner uuid := tests.create_user('n4c1f-cr-owner@futty.test');
  v_player uuid := tests.create_user('n4c1f-cr@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_id uuid;
  v_lost uuid;
  n public.notifications;
begin
  update public.venues set name = 'N4c Credit' where id = v_venue;
  perform tests.connect_venue(v_venue);
  v_id := tests.n4c1f_bought(v_player, v_venue, 5000, 100, 'pi_n4c1f_cr');

  -- Refunded: €30.00 of €50.00.
  assert public.credit_purchase_refunded('pi_n4c1f_cr', 'ch_n4c1f_cr', 3000) ->> 'taken_back_cents' = '3000', 'taken back';
  assert tests.n4c1f_count(v_owner, 'venue_credit_refunded') = 1, 'the staff told once';
  n := tests.last_notification(v_owner, 'venue_credit_refunded');
  assert (n.title, n.body) = ('Credit refunded'::text,
                              'A €30.00 credit purchase was refunded. It comes off your next payout.'::text),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('venueId', v_venue, 'creditPurchaseId', v_id, 'amountCents', 3000,
                                     'words', 'values', 'amount_cents', 3000),
    format('the same data as before plus the values, got %s', n.data);
  assert (select count(*) from public.venue_staff_notification_log
          where profile_id = v_owner and type = 'venue_credit_refunded' and event_key = 'ch_n4c1f_cr:refunded:3000') = 1,
    'the same event key';
  -- A second call sends nothing.
  assert public.credit_purchase_refunded('pi_n4c1f_cr', 'ch_n4c1f_cr', 3000) ->> 'result' = 'duplicate', 'duplicate';
  assert not public.venue_staff_notify_once(v_venue, v_owner, 'venue_credit_refunded', 'ch_n4c1f_cr:refunded:3000', '{}'),
    'the event key is logged';
  assert tests.n4c1f_count(v_owner, 'venue_credit_refunded') = 1, 'still once';

  -- Dispute lost: €50.00 disputed, €50.00 taken back, Stripe's €20.00 fee.
  v_lost := tests.n4c1f_bought(v_player, v_venue, 5000, 100, 'pi_n4c1f_dl');
  perform public.credit_purchase_dispute_opened('pi_n4c1f_dl', 'dp_n4c1f_dl', 5000);
  assert public.credit_purchase_dispute_closed('pi_n4c1f_dl', 'dp_n4c1f_dl', 'lost', 5000, 2000) ->> 'taken_back_cents'
         = '5000', 'taken back';
  assert tests.n4c1f_count(v_owner, 'venue_credit_dispute_lost') = 1, 'the staff told once';
  n := tests.last_notification(v_owner, 'venue_credit_dispute_lost');
  assert (n.title, n.body) = ('Dispute lost'::text,
                              'A €50.00 credit purchase was lost in a card dispute. €50.00 and Stripe''s €20.00 fee come '
                              || 'off your next payout.'),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('venueId', v_venue, 'creditPurchaseId', v_lost, 'amountCents', 5000,
                                     'words', 'values', 'dispute_cents', 5000, 'taken_cents', 5000, 'fee_cents', 2000),
    format('the same data as before plus the values, got %s', n.data);
  assert exists (select 1 from public.venue_staff_notification_log
                 where profile_id = v_owner and type = 'venue_credit_dispute_lost' and event_key = 'dp_n4c1f_dl:closed'),
    'the same event key';
  -- A second call sends nothing.
  assert public.credit_purchase_dispute_closed('pi_n4c1f_dl', 'dp_n4c1f_dl', 'lost', 5000, 2000) ->> 'result' = 'duplicate',
    'duplicate';
  assert not public.venue_staff_notify_once(v_venue, v_owner, 'venue_credit_dispute_lost', 'dp_n4c1f_dl:closed', '{}'),
    'the event key is logged';
  assert tests.n4c1f_count(v_owner, 'venue_credit_dispute_lost') = 1, 'still once';
  assert tests.n4c1f_count(v_player, 'venue_credit_dispute_lost') + tests.n4c1f_count(v_player, 'venue_credit_refunded') = 0,
    'the player gets no staff notice';
end $$;

-- ---- 6. venue_pitch_freed -------------------------------------------------------------------------

do $$
declare
  v_owner uuid := tests.create_user('n4c1f-freed-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booker uuid := tests.create_user('n4c1f-freed-booker@futty.test');
  v_booking public.venue_bookings;
  v_player uuid;
  n public.notifications;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '7-a-side', 10000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  for i in 1 .. 9 loop
    v_player := tests.create_user(format('n4c1f-freed-%s@futty.test', i));
    perform public.add_booking_share_internal(v_booking.id, v_player);
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => i)
    where booking_id = v_booking.id and profile_id = v_player;
  end loop;
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_n4c1f_freed_' || i, interval '2 hours');
  end loop;
  perform tests.act_as(v_booker);
  perform public.switch_players_per_side(v_booking.id, 5, null);
  perform tests.act_as_postgres();
  select * into v_booking from public.venue_bookings where id = v_booking.id;

  assert tests.n4c1f_count(v_owner, 'venue_pitch_freed') = 1, 'told once';
  n := tests.last_notification(v_owner, 'venue_pitch_freed');
  assert (n.title, n.body) = ('Pitch 2 is free'::text,
                              format('%s switched %s at 12:00 to 5 v 5 on Pitch 1, so Pitch 2 is free to book.',
                                     public.profile_display_name(v_booker),
                                     to_char(v_booking.booking_day, 'FMDay FMDD FMMonth'))),
    format('English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_booking.id, 'pitchId', n.data ->> 'pitchId', 'venueId', v_venue,
                                     'words', 'values', 'name', public.profile_display_name(v_booker),
                                     'notice_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', '12:00',
                                     'kept_pitch', 'Pitch 1', 'freed_pitch', 'Pitch 2'),
    format('the exact values, got %s', n.data);
end $$;

rollback;
