-- Notification ids (2): team notices name the team they're about
-- (20261201110754_pay_notification_ids.sql), so the inbox disc shows its badge.
--   * fixture_agreed: each captain's opponent; fixture_message: the team
--     that sent it; team_member_removed: the team.
--   * Opponent offers and opposition: the other team (opponent_matched,
--     opponent_pay_now, opposition_found, opposition_invite to a player,
--     opposition_left, opposition_lapsed, opponent_search_resumed, the
--     no_opponent a cancelled side causes) and Gipedo Pano (gipedo_opponent_left,
--     gipedo_pulled_out).
--   * Every other field is kept: each check lists the notice's exact keys.
--   * A side with no team adds no teamId key.
--   * N4c-1d: the keys now include each notice's values and the
--     "words": "values" marker; tests.nid2_words checks them against the
--     booking and the stored English. N4c-1e2: no_opponent too.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- Written before P1a: its bookings keep the old cancellation policy.
select tests.use_old_cancel_policy();

update public.booking_v2_settings set half_pitch_enabled = true;

create temporary table nid2 (k text primary key, v uuid) on commit drop;
grant all on nid2 to authenticated, anon, service_role;
create function tests.nid2(p_key text) returns uuid language sql stable as $$ select v from nid2 where k = p_key $$;

-- The latest notice of this type to p_profile.
create function tests.nid2_last(p_profile uuid, p_type text, p_where text default 'true')
returns public.notifications
language plpgsql
as $$
declare
  v public.notifications;
begin
  execute format('select * from public.notifications n where n.profile_id = %L and n.type = %L and %s
                  order by n.created_at desc, clock_timestamp() limit 1', p_profile, p_type, p_where) into v;
  return v;
end;
$$;

create function tests.nid2_keys(p_data jsonb)
returns text
language sql
immutable
as $$ select string_agg(k, ',' order by k) from jsonb_object_keys(p_data) k $$;

-- Checks the latest p_type notice to p_profile names p_team, with exactly p_keys.
create function tests.nid2_check(p_profile uuid, p_type text, p_team uuid, p_keys text, p_label text,
                                 p_where text default 'true')
returns public.notifications
language plpgsql
as $$
declare
  n public.notifications := tests.nid2_last(p_profile, p_type, p_where);
begin
  assert n.id is not null, format('%s: a %s notice', p_label, p_type);
  assert n.data ->> 'teamId' = p_team::text, format('%s: teamId %s, got %s', p_label, p_team, n.data);
  assert tests.nid2_keys(n.data) = p_keys, format('%s: keys %s, got %s', p_label, p_keys, tests.nid2_keys(n.data));
  return n;
end;
$$;

-- N4c-1d: the notice's marker and variant, and its booking label's values are
-- the booking's (its Cyprus day, start time and venue), shown in the stored
-- English as booking_label writes them.
create function tests.nid2_words(n public.notifications, p_variant text)
returns void
language plpgsql
as $$
declare
  b public.venue_bookings := (select v from public.venue_bookings v where v.id = (n.data ->> 'bookingId')::uuid);
begin
  assert n.data ->> 'words' = 'values', format('%s: the marker, got %s', n.type, n.data);
  assert n.data ->> 'variant' is not distinct from p_variant, format('%s: variant %s, got %s', n.type, p_variant, n.data);
  if n.data ? 'game_fullday' then
    assert n.data - array['words', 'variant'] @> public.booking_label_values(b),
      format('%s: the label values are the booking''s, got %s', n.type, n.data);
    assert position(public.booking_label(b) in n.body) > 0
       and position(concat(n.data ->> 'venue', ' on ', to_char((n.data ->> 'game_fullday')::date, 'FMDay DD Mon'), ' at ',
                           n.data ->> 'time') in n.body) > 0,
      format('%s: the English shows the label built from the values, got %s', n.type, n.body);
  end if;
end;
$$;

-- ---- 1. Fixtures and teams -----------------------------------------------------
do $$
declare
  home_cap uuid := tests.create_user('nid2-home@futty.test');
  away_cap uuid := tests.create_user('nid2-away@futty.test');
  player uuid := tests.create_user('nid2-player@futty.test');
  home uuid := tests.create_team('Nid Home');
  away uuid := tests.create_team('Nid Away');
  v_league uuid;
  v_fixture uuid;
  n public.notifications;
begin
  perform tests.join_team(home, home_cap, 'captain');
  perform tests.join_team(home, player, 'player');
  perform tests.join_team(away, away_cap, 'captain');
  insert into public.leagues (format, scope, name, capacity) values ('5-a-side', 'Island-wide', 'Nid2 league', 8)
  returning id into v_league;
  insert into public.league_teams (league_id, team_id) values (v_league, home), (v_league, away);
  insert into public.league_fixtures (league_id, home_team_id, away_team_id, status)
  values (v_league, home, away, 'proposed') returning id into v_fixture;

  update public.league_fixtures set status = 'agreed' where id = v_fixture;
  -- N4c-1c: plus the values the words are built from.
  n := tests.nid2_check(home_cap, 'fixture_agreed', away, 'away,fixtureId,home,teamId,words', 'home captain: the away team');
  assert n.data ->> 'fixtureId' = v_fixture::text and n.title = 'Fixture confirmed'
     and n.body = 'Nid Home vs Nid Away is locked in.', 'words unchanged';
  assert n.data ->> 'words' = 'values' and n.data ->> 'home' = 'Nid Home' and n.data ->> 'away' = 'Nid Away',
    format('N4c-1c values, got %s', n.data);
  perform tests.nid2_check(away_cap, 'fixture_agreed', home, 'away,fixtureId,home,teamId,words', 'away captain: the home team');
  assert not exists (select 1 from public.notifications where profile_id = player and type = 'fixture_agreed'),
    'still captains only';

  insert into public.fixture_messages (fixture_id, sender_team_id, sender_profile_id, message)
  values (v_fixture, away, away_cap, 'Saturday works');
  n := tests.nid2_check(home_cap, 'fixture_message', away, 'fixtureId,message,sender,teamId,words', 'the sending team');
  assert n.data ->> 'fixtureId' = v_fixture::text and n.title = 'Nid Away sent a message' and n.body = 'Saturday works',
    'words unchanged';
  assert n.data ->> 'words' = 'values' and n.data ->> 'sender' = 'Nid Away' and n.data ->> 'message' = 'Saturday works',
    format('N4c-1c values, the message as typed, got %s', n.data);

  -- Removed from a team: the team.
  perform tests.act_as(home_cap);
  perform public.remove_team_member(home, player);
  perform tests.act_as_postgres();
  -- N4c-1b: plus the values the words are built from.
  n := tests.nid2_check(player, 'team_member_removed', home, 'team,teamId,words', 'removed: the team');
  assert n.title = 'Removed from team' and n.body = 'You''re no longer in Nid Home.', 'words unchanged';
  assert n.data ->> 'words' = 'values' and n.data ->> 'team' = 'Nid Home', format('N4c-1b values, got %s', n.data);
end $$;

-- ---- 2. S20C offers, invites and lapses --------------------------------------------
-- Side A (6.0); B (6.2), D (6.3) and C (6.5) look for games.
do $$
declare
  cap_a uuid := tests.create_user('nid2-a@futty.test');
  cap_b uuid := tests.create_user('nid2-b@futty.test');
  cap_c uuid := tests.create_user('nid2-c@futty.test');
  cap_d uuid := tests.create_user('nid2-d@futty.test');
  solo uuid := tests.create_user('nid2-solo@futty.test');
  a uuid := tests.s20c_team('Nid2 A', cap_a, array[6.0], 'Limassol');
  b uuid := tests.s20c_team('Nid2 B', cap_b, array[6.2], 'Limassol');
  c uuid := tests.s20c_team('Nid2 C', cap_c, array[6.5], 'Limassol');
  d uuid := tests.s20c_team('Nid2 D', cap_d, array[6.3], 'Limassol');
begin
  perform tests.s20c_looking(b);
  perform tests.s20c_looking(c);
  perform tests.s20c_looking(d);
  insert into nid2 values ('cap_a', cap_a), ('cap_b', cap_b), ('cap_c', cap_c), ('cap_d', cap_d), ('solo', solo),
    ('a', a), ('b', b), ('c', c), ('d', d);
end $$;

create function tests.nid2_reset()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks;
  update public.opponent_offers set status = 'closed', closed_reason = 'test' where status in ('open', 'agreed');
$$;

create function tests.nid2_booking(p_start time)
returns uuid
language plpgsql
as $$
begin
  return tests.s20c_booking(tests.nid2('cap_a'), tests.nid2('a'), tests.s20c_venue('Limassol'), p_start => p_start);
end;
$$;

create function tests.nid2_request(p_booking uuid)
returns void
language plpgsql
as $$
begin
  perform tests.act_as(tests.nid2('cap_a'));
  perform public.request_opponent(p_booking);
  perform tests.act_as_postgres();
end;
$$;

-- Matched; a team invite wins; side B lapses; the search resumes.
do $$
declare
  bk uuid := tests.nid2_booking('10:00');
  o public.opponent_offers;
  v_invite uuid;
  n public.notifications;
begin
  perform tests.nid2_request(bk);
  o := tests.s20c_offer(bk);
  assert o.team_b_id = tests.nid2('b'), 'B is offered';
  n := tests.nid2_check(tests.nid2('cap_a'), 'opponent_matched', tests.nid2('b'), 'bookingId,game_fullday,offerId,team_a,team_b,teamId,time,venue,words',
                        'matched, side A: the other team');
  perform tests.nid2_words(n, null);
  assert n.body = format('%s v %s at %s.', n.data ->> 'team_a', n.data ->> 'team_b', public.booking_label(
                           (select v from public.venue_bookings v where v.id = bk)))
     and n.data ->> 'team_a' = (select name from public.teams where id = o.team_a_id)
     and n.data ->> 'team_b' = (select name from public.teams where id = o.team_b_id),
    format('matched: the team names, as the English, got %s', n.data);
  assert n.data ->> 'offerId' = o.id::text and n.data ->> 'bookingId' = bk::text and n.title = 'You''ve been matched',
    'the offer, unchanged';
  perform tests.nid2_check(tests.nid2('cap_b'), 'opponent_matched', tests.nid2('a'), 'bookingId,game_fullday,offerId,team_a,team_b,teamId,time,venue,words',
                           'matched, team B: side A''s team');

  -- Invites: a player hears about the inviting team; a team's own invite
  -- keeps the teamId it had (the invited team).
  perform tests.act_as(tests.nid2('cap_a'));
  perform public.invite_opposition(bk, array[tests.nid2('solo')], array[tests.nid2('c')], tests.nid2('a'));
  perform tests.act_as_postgres();
  n := tests.nid2_check(tests.nid2('solo'), 'opposition_invite', tests.nid2('a'), 'bookingId,game_fullday,inviteId,inviter,teamId,time,variant,venue,words',
                        'a player invited: the inviting team');
  assert n.title = 'Play against us?', 'words unchanged';
  perform tests.nid2_words(n, 'you');
  assert n.body = format('%s invited you to bring a team and play against them at %s.', n.data ->> 'inviter',
                         public.booking_label((select v from public.venue_bookings v where v.id = bk))),
    format('invite: the inviter, as the English, got %s', n.data);
  n := tests.nid2_check(tests.nid2('cap_c'), 'opposition_invite', tests.nid2('c'),
                        'bookingId,game_fullday,inviteId,inviter,teamId,time,variant,venue,words', 'a team invited: unchanged');
  perform tests.nid2_words(n, 'team');
  assert n.body like (n.data ->> 'inviter') || ' invited your team to play against them at %', 'team invite: the inviter';

  perform tests.act_as(tests.nid2('cap_c'));
  select invite_id into v_invite from public.my_opposition_invites() where booking_id = bk;
  perform public.accept_opposition(v_invite, 'pay_all');
  perform tests.act_as_postgres();
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_found', tests.nid2('c'), 'bookingId,game_fullday,name,teamId,time,variant,venue,words',
                        'accepted: the booker hears about side B''s team');
  assert n.title = 'Opposition found' and n.body like '% accepted your invite for %', 'words unchanged';
  perform tests.nid2_words(n, 'accepted');
  assert n.body like (n.data ->> 'name') || ' accepted your invite for %', 'accepted: the name';
  n := tests.nid2_check(tests.nid2('cap_b'), 'opposition_found', tests.nid2('a'),
                        'bookingId,game_fullday,offerId,teamId,time,variant,venue,words',
                        'offer closed: team B hears about the offering team');
  perform tests.nid2_words(n, 'other_way');
  assert n.body like '% found an opponent another way.', 'other way: words unchanged';

  -- Side B's 15 minutes are up.
  update public.booking_sides set accepted_at = now() - interval '16 minutes' where booking_id = bk and side = 'b';
  perform public.booking_side_b_lapse_due();
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_lapsed', tests.nid2('c'),
                        'bookingId,game_fullday,name,teamId,time,variant,venue,window_minutes,words',
                        'lapsed: the booker hears about side B''s team');
  perform tests.nid2_words(n, 'opponent_window');
  assert (n.data ->> 'window_minutes')::integer = public.rule_duration_minutes(public.rule_payment_window())
     and n.body like format('%s didn''t pay within %s for %%', n.data ->> 'name', public.rule_duration_words(public.rule_payment_window())),
    format('lapsed: the name and the window, got %s', n.data);
  n := tests.nid2_check(tests.nid2('cap_c'), 'opposition_lapsed', tests.nid2('a'),
                        'bookingId,game_fullday,teamId,time,variant,venue,window_minutes,words',
                        'lapsed: side B hears about side A''s team');
  perform tests.nid2_words(n, 'self_window');
  assert n.body like format('You didn''t pay within %s for %%', public.rule_duration_words(public.rule_payment_window())),
    'lapsed, side B: the window';
  n := tests.nid2_check(tests.nid2('cap_a'), 'opponent_search_resumed', tests.nid2('c'),
                        'bookingId,game_fullday,teamId,time,venue,words', 'search resumed: the team that dropped out');
  perform tests.nid2_words(n, null);
  assert n.body = format('Your opponent for %s dropped out. We''re looking for another team.',
                         public.booking_label((select v from public.venue_bookings v where v.id = bk))), 'resumed: words unchanged';
end $$;

-- Both accept, side A last: side B pays now; unpaid at the deadline it lapses.
do $$
declare
  bk uuid := tests.nid2_booking('16:00');
  o public.opponent_offers;
  n public.notifications;
begin
  perform tests.nid2_reset();
  perform tests.nid2_request(bk);
  o := tests.s20c_offer(bk);
  assert tests.s20c_answer(tests.nid2('cap_b'), o.id, true) is null and tests.s20c_answer(tests.nid2('cap_a'), o.id, true) is null,
    'both accept';
  n := tests.nid2_check(tests.nid2('cap_b'), 'opponent_pay_now', o.team_a_id,
                        'bookingId,game_fullday,offerId,pay_by_time,shareId,teamId,time,venue,words', 'pay now: side A''s team');
  perform tests.nid2_words(n, null);
  -- The pay-by time is Cyprus time, as the English (which says no day).
  -- (now() is the transaction's, so it's the pay-by accept_opposition_internal gave.)
  assert n.data ->> 'pay_by_time' = to_char(public.money_payment_window_ends_at(now()) at time zone 'Asia/Nicosia', 'HH24:MI')
     and n.body like format('Both captains accepted %% Pay by %s.', n.data ->> 'pay_by_time'),
    format('pay now: the Cyprus pay-by time, got %s / %s', n.data, n.body);
  assert n.data ->> 'shareId' = (tests.share_of(bk, tests.nid2('cap_b'))).id::text and n.title = 'Pay to play',
    'the share, unchanged';

  perform tests.set_kickoff(bk, now() + interval '23 hours 50 minutes');
  perform public.opponent_matching_tick();
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_lapsed', o.team_b_id,
                        'bookingId,game_fullday,name,teamId,time,variant,venue,words',
                        'deadline lapse: the booker hears about side B''s team',
                        format($w$ n.data ->> 'bookingId' = %L $w$, bk));
  perform tests.nid2_words(n, 'opponent_deadline');
  assert n.body like (n.data ->> 'name') || ' didn''t pay before the opposition deadline for %', 'deadline lapse: the name';
  n := tests.nid2_check(tests.nid2('cap_b'), 'opposition_lapsed', o.team_a_id,
                        'bookingId,game_fullday,teamId,time,variant,venue,words',
                        'deadline lapse: side B hears about side A''s team',
                        format($w$ n.data ->> 'bookingId' = %L $w$, bk));
  perform tests.nid2_words(n, 'self_deadline');
end $$;

-- Side B cancels its side: more than 24 hours ahead, then inside 24 hours,
-- then under 6 hours. Each time the booker hears about the team that left.
create function tests.nid2_side_b(p_booking uuid)
returns void
language plpgsql
as $$
declare
  v_post public.squad_posts;
begin
  perform tests.nid2_reset();
  perform tests.act_as(tests.nid2('cap_a'));
  v_post := public.publish_booking(p_booking, 'opposition');
  perform tests.act_as(tests.nid2('cap_d'));
  perform public.accept_opposition_post(v_post.id, 'pay_all');
  perform tests.act_as_postgres();
  update public.booking_sides set team_id = tests.nid2('d') where booking_id = p_booking and side = 'b';
end;
$$;

do $$
declare
  bk uuid;
  n public.notifications;
  v_where text;
begin
  bk := tests.nid2_booking('07:00');
  perform tests.nid2_side_b(bk);
  perform public.booking_side_left(bk, tests.nid2('cap_d'));
  v_where := format($w$ n.data ->> 'bookingId' = %L $w$, bk);
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_left', tests.nid2('d'), 'bookingId,game_fullday,name,teamId,time,variant,venue,words', 'left early', v_where);
  assert n.title = 'Your opponent cancelled', 'words unchanged';
  perform tests.nid2_words(n, 'invite_open');
  assert n.body like (n.data ->> 'name') || ' cancelled their side of %', 'left early: the name';

  bk := tests.nid2_booking('08:00');
  perform tests.nid2_side_b(bk);
  perform tests.set_kickoff(bk, now() + interval '12 hours');
  perform public.booking_side_left(bk, tests.nid2('cap_d'));
  v_where := format($w$ n.data ->> 'bookingId' = %L $w$, bk);
  -- N4c-1e2: no_opponent now carries its values too.
  n := tests.nid2_check(tests.nid2('cap_a'), 'no_opponent', tests.nid2('d'),
                        'amount_cents,bookingId,cutoff_minutes,game_fullday,name,play_clause,teamId,time,variant,venue,words',
                        'inside 24 hours', v_where);
  assert n.title = 'No opponent any more', 'words unchanged';
  perform tests.nid2_words(n, 'any_more');
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_left', tests.nid2('d'),
                        'bookingId,game_fullday,name,teamId,time,variant,venue,words', 'inside 24 hours, also left', v_where);
  perform tests.nid2_words(n, 'invite_open');

  bk := tests.nid2_booking('09:00');
  perform tests.nid2_side_b(bk);
  perform tests.set_kickoff(bk, now() + interval '5 hours');
  perform public.booking_side_left(bk, tests.nid2('cap_d'));
  v_where := format($w$ n.data ->> 'bookingId' = %L $w$, bk);
  n := tests.nid2_check(tests.nid2('cap_a'), 'opposition_left', tests.nid2('d'),
                        'bookingId,cutoff_minutes,game_fullday,name,teamId,time,variant,venue,words', 'under 6 hours', v_where);
  assert n.title = 'The other side cancelled', 'words unchanged';
  perform tests.nid2_words(n, 'late');
  assert n.body like format('%% less than %s before kickoff. Your game goes ahead.',
                            public.rule_duration_words(make_interval(mins => (n.data ->> 'cutoff_minutes')::integer))),
    format('under 6 hours: the cutoff, got %s / %s', n.data, n.body);

  -- A side B with no team: no teamId key at all.
  bk := tests.nid2_booking('11:00');
  perform tests.nid2_side_b(bk);
  update public.booking_sides set team_id = null where booking_id = bk and side = 'b';
  perform public.booking_side_left(bk, tests.nid2('cap_d'));
  n := tests.nid2_last(tests.nid2('cap_a'), 'opposition_left', format($w$ n.data ->> 'bookingId' = %L $w$, bk));
  assert n.id is not null and tests.nid2_keys(n.data) = 'bookingId,game_fullday,name,time,variant,venue,words',
    format('no team: no teamId key, got %s', n.data);
end $$;

-- ---- 3. Losers pay: a side pulls out under 6 hours --------------------------------
do $$
declare
  booker uuid := tests.create_user('nid2-lp-a@futty.test');
  b_cap uuid := tests.create_user('nid2-lp-b@futty.test');
  team uuid := tests.create_team('Nid2 LP');
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v public.venue_bookings;
  v_post public.squad_posts;
  r jsonb;
  n public.notifications;
begin
  perform tests.join_team(team, booker, 'captain');
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                        p_kind => 'half', p_losers_pay => true);
  perform tests.act_as_postgres();
  perform tests.hold_share((tests.share_of(v.id, booker)).id, 'pi_nid2_lp_a');
  perform public.set_booking_side_a_team(v.id, booker, team);
  perform tests.act_as(booker);
  v_post := public.publish_booking(v.id, 'opposition');
  perform tests.act_as(b_cap);
  r := public.accept_opposition_post(v_post.id, 'pay_all', p_losers_pay => true);
  perform tests.act_as_postgres();
  perform tests.hold_share((r ->> 'share_id')::uuid, 'pi_nid2_lp_b');

  perform tests.set_kickoff(v.id, now() + interval '5 hours');
  perform tests.act_as(booker);
  r := public.losers_pay_pull_out(v.id);
  perform tests.act_as_postgres();
  assert r ->> 'result' = 'lost', format('pulled out as the losing side, got %s', r);
  n := tests.nid2_check(b_cap, 'opposition_left', team, 'bookingId,teamId,variant,words', 'pulled out: the team that left');
  assert n.title = 'The other side pulled out', 'words unchanged';
  perform tests.nid2_words(n, 'pulled_out');
end $$;

-- ---- 4. Gipedo Pano: withdrawn offers and pull-outs -----------------------------------
create function tests.nid2_gp(p_label text, out booking uuid, out home uuid, out away uuid,
                              out home_team uuid, out away_team uuid)
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v public.venue_bookings;
begin
  home := tests.create_user(format('nid2-gp-%s-home@futty.test', p_label));
  away := tests.create_user(format('nid2-gp-%s-away@futty.test', p_label));
  home_team := tests.create_team(p_label || ' Home');
  away_team := tests.create_team(p_label || ' Away');
  perform tests.join_team(home_team, home, 'captain');
  perform tests.join_team(away_team, away, 'captain');
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(home);
  v := public.book_slot(v_venue, tests.cyprus_today() + 2, '12:00', '13:00', 1, '5-a-side', 5, 'gipedo_pano', home_team);
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((tests.share_of(booking, home)).id, 'pi_nid2_home_' || p_label);
  perform tests.act_as(away);
  perform public.offer_opposition((select id from public.squad_posts where venue_booking_id = booking), away_team);
  perform tests.act_as_postgres();
end;
$$;

do $$
declare
  g record;
  n public.notifications;
begin
  -- Withdrawn before the hold.
  select * into g from tests.nid2_gp('Nid2 withdraw');
  perform tests.act_as(g.away);
  perform public.cancel_opposition_offer((select id from public.squad_posts where venue_booking_id = g.booking));
  perform tests.act_as_postgres();
  n := tests.nid2_check(g.home, 'gipedo_opponent_left', g.away_team,
                        'bookingId,game_fullday,lead_minutes,reason,team,teamId,time,variant,venue,window_minutes,words',
                        'withdrawn: the offering team');
  assert n.data ->> 'reason' = 'withdrawn' and n.title = 'Your opponent withdrew', 'reason and words unchanged';
  perform tests.nid2_words(n, 'withdrawn_reopened');
  assert n.data ->> 'team' = 'Nid2 withdraw Away'
     and n.body like 'Nid2 withdraw Away withdrew their offer for your Gipedo Pano game at %, so your post is open again.',
    format('withdrawn: the team, got %s', n.data);

  -- The opponent pulls out at 7 hours (a fee) and at 5 hours (a forfeit).
  select * into g from tests.nid2_gp('Nid2 fee');
  perform tests.hold_share((tests.share_of(g.booking, g.away)).id, 'pi_nid2_away_fee');
  perform tests.set_kickoff(g.booking, now() + interval '7 hours');
  perform tests.act_as(g.away);
  perform public.gipedo_pull_out(g.booking);
  perform tests.act_as_postgres();
  n := tests.nid2_check(g.home, 'gipedo_pulled_out', g.away_team,
                        'bookingId,game_fullday,team,teamId,time,variant,venue,words', 'fee: the team that pulled out');
  assert n.title = 'Your opponent pulled out', 'words unchanged';
  perform tests.nid2_words(n, 'reopened');
  assert n.body like (n.data ->> 'team') || ' pulled out of your Gipedo Pano game at %. Your hold stays and your post is open again.',
    'fee: the team';

  select * into g from tests.nid2_gp('Nid2 forfeit');
  perform tests.hold_share((tests.share_of(g.booking, g.away)).id, 'pi_nid2_away_forfeit');
  perform tests.set_kickoff(g.booking, now() + interval '5 hours');
  perform tests.act_as(g.away);
  perform public.gipedo_pull_out(g.booking);
  perform tests.act_as_postgres();
  n := tests.nid2_check(g.home, 'gipedo_pulled_out', g.away_team,
                        'bookingId,cutoff_minutes,game_fullday,team,teamId,time,variant,venue,words', 'forfeit: the team that pulled out');
  perform tests.nid2_words(n, 'forfeit');
  assert n.body like format('%s pulled out of your Gipedo Pano game at %% less than %s before kickoff, so they pay the pitch and your hold is released.',
                            n.data ->> 'team', public.rule_duration_words(make_interval(mins => (n.data ->> 'cutoff_minutes')::integer))),
    format('forfeit: the team and the cutoff, got %s / %s', n.data, n.body);

  -- The booking team forfeits: the opponent hears about the booking team.
  select * into g from tests.nid2_gp('Nid2 home');
  perform tests.hold_share((tests.share_of(g.booking, g.away)).id, 'pi_nid2_away_home');
  perform tests.set_kickoff(g.booking, now() + interval '5 hours');
  perform tests.act_as(g.home);
  perform public.gipedo_pull_out(g.booking);
  perform tests.act_as_postgres();
  n := tests.nid2_check(g.away, 'gipedo_pulled_out', g.home_team,
                        'bookingId,cutoff_minutes,game_fullday,team,teamId,time,variant,venue,words', 'home forfeit: the booking team');
  perform tests.nid2_words(n, 'forfeit');
  assert n.data ->> 'team' = 'Nid2 home Home', 'home forfeit: the booking team''s name';
end $$;

rollback;
