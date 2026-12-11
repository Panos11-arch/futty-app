-- La Rouleta: one team per player and a public post per team (Panos,
-- 11 December; spec 13 "La Rouleta quick tournaments"). The test venue: two
-- 5-a-side pitches at €60.00 an hour, so €60.00 a team, €12.00 a place:
--   1. only a team's captain posts, for his own team, counting its missing
--      places (not the booking's 20); an ordinary post on a La Rouleta is
--      refused;
--   2. a Premium player joins through the post at €12.00 (no fee), plays for
--      the team, and is not added to the Futty team; a Basic player is
--      refused; without the post, refused;
--   3. a player already in team A can't join team B;
--   4. a sixth joiner from the post on a 5-a-side is refused; a member can
--      still join as a sub, up to the roster size;
--   5. joining or leaving a La Rouleta post the ordinary way is refused;
--   6. after confirmation the post costs the replaced player's share.
begin;

-- 1 to 5: team A (booked, 3 players in), team B (in, 5 players).
do $$
declare
  v_venue uuid := tests.rl_venue('rtp1');
  v_a uuid[] := tests.rl_team('rtp1-a', 6);
  v_b uuid[] := tests.rl_team('rtp1-b', 5);
  v_booking uuid;
  v_post public.squad_posts;
  v_premium uuid[] := array[tests.create_user('rtp1-p1@futty.test'), tests.create_user('rtp1-p2@futty.test'),
                            tests.create_user('rtp1-p3@futty.test')];
  v_basic uuid := tests.create_user('rtp1-basic@futty.test');
  v_detail jsonb;
  v_share public.booking_payment_shares;
  v_join text := 'select public.join_la_rouleta_player(%L, %L, %L)';
  r jsonb;
begin
  perform tests.make_premium(v_premium[1]);
  perform tests.make_premium(v_premium[2]);
  perform tests.make_premium(v_premium[3]);
  v_booking := tests.rl_book(v_a, v_venue);
  -- Team A: the captain and two players.
  perform tests.rl_join(v_booking, v_a[1:4]);
  perform tests.rl_join(v_booking, v_b);

  -- 1. Who posts, and what it counts.
  assert tests.error_as(v_a[3], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_a[1]))
         = 'not_team_captain', 'a player who isn''t the captain can''t post';
  assert tests.error_as(v_b[2], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_a[1]))
         = 'not_team_captain', 'another team''s captain can''t post for team A';
  assert tests.error_as(v_b[2], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_b[1]))
         = 'team_full', 'team B has its 5: nothing to post';
  assert tests.error_as(v_a[2], format(
           'select public.create_squad_post(%L, now(), ''5-a-side'', ''players'', p_players_needed => 17, p_venue_booking_id => %L)',
           v_venue, v_booking)) = 'la_rouleta_team_post_only', 'an ordinary post on a La Rouleta is refused';

  perform tests.act_as(v_a[2]);
  v_post := public.create_la_rouleta_team_post(v_booking, v_a[1]);
  assert (public.create_la_rouleta_team_post(v_booking, v_a[1])).id = v_post.id, 'his open post comes back';
  perform tests.act_as_postgres();
  assert v_post.players_needed = 2, format('team A misses 2 of 5 (not 17 of 20), got %s', v_post.players_needed);
  assert v_post.la_rouleta_team_id is not null and v_post.team_id = v_a[1] and v_post.type = 'players', 'a players post for team A';
  perform tests.act_as(v_premium[1]);
  assert (select share_cents from public.squad_post_price(v_post.id)) = 1200, 'the post costs €12.00, what is held';
  assert (select fee_cents from public.squad_post_price(v_post.id)) = 0, 'and no service fee';
  assert not exists (select 1 from public.booking_post_quotes(array[v_post.id])),
    'not a Booking v2 post: squad_post_price prices it';
  v_detail := public.la_rouleta_detail(v_booking);
  perform tests.act_as_postgres();
  assert (v_detail -> 'teams' -> 0 ->> 'missing')::integer = 2, 'the page says team A misses 2';
  assert (v_detail -> 'teams' -> 0 -> 'open_post' ->> 'id')::uuid = v_post.id, 'with its open post';
  assert (v_detail -> 'teams' -> 1 ->> 'missing')::integer = 0, 'team B misses none';
  assert v_detail -> 'teams' -> 0 ->> 'captain_name' is not distinct from
         (select nullif(trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') from public.profiles where id = v_a[2]),
    'the captain''s name';

  -- 2. A Premium player joins through the post; a Basic one is refused.
  assert tests.error_as(v_basic, format(v_join, v_booking, v_a[1], v_post.id)) = 'premium_required',
    'a Basic player is refused';
  assert tests.error_as(v_premium[1], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_a[1]))
         = 'not_team_member', 'without the post a non-member is refused';
  assert tests.error_as(v_premium[1], format(v_join, v_booking, v_b[1], v_post.id)) = 'not_team_member',
    'team A''s post doesn''t open team B';
  assert tests.error_as(v_premium[1], format(v_join, v_booking, v_a[1], v_post.id)) is null, 'a Premium player joins';
  v_share := tests.share_of(v_booking, v_premium[1]);
  assert v_share.amount_cents = 1200 and v_share.fee_cents = 0, format('he pays €12.00, no fee, got %s', v_share.amount_cents);
  assert v_share.rouleta_team_id = (select id from public.la_rouleta_teams where booking_id = v_booking and team_id = v_a[1]),
    'for team A';
  assert not exists (select 1 from public.team_members where team_id = v_a[1] and profile_id = v_premium[1]),
    'and is not added to the Futty team';
  assert exists (select 1 from public.squad_post_joiners where post_id = v_post.id and profile_id = v_premium[1]),
    'he is the post''s joiner';
  assert (select count(*) from public.booking_payment_shares where booking_id = v_booking and profile_id = v_premium[1]) = 1,
    'one share only (the post''s share trigger added none)';
  assert (select status from public.squad_posts where id = v_post.id) = 'open', 'one place left: still open';

  -- 3. One team per player.
  assert tests.error_as(v_b[3], format(v_join, v_booking, v_a[1], v_post.id)) = 'already_in_la_rouleta',
    'a player in team B can''t join team A';
  assert tests.error_as(v_premium[1], format(v_join, v_booking, v_a[1], v_post.id)) = 'already_in_la_rouleta',
    'nor join twice';

  -- 4. Up to the format size from the post; members beyond it as subs.
  perform tests.act_as(v_a[5]);
  r := public.join_la_rouleta_player(v_booking, v_a[1]);
  perform tests.act_as_postgres();
  assert (select count(*) from public.booking_payment_shares s join public.la_rouleta_teams t on t.id = s.rouleta_team_id
          where t.booking_id = v_booking and t.team_id = v_a[1] and s.status in ('pending', 'authorized', 'paid')) = 5,
    'team A has its 5';
  assert tests.error_as(v_premium[2], format(v_join, v_booking, v_a[1], v_post.id)) = 'team_full',
    'a sixth joiner from the post is refused';
  assert tests.error_as(v_a[6], format('select public.join_la_rouleta_player(%L, %L)', v_booking, v_a[1])) is null,
    'a member joins as a sixth, a sub';
  assert tests.error_as(v_a[2], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_a[1]))
         is null, 'his open post comes back while open';
  update public.squad_posts set status = 'cancelled' where id = v_post.id;
  assert tests.error_as(v_a[2], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_a[1]))
         = 'team_full', 'a full team can''t post again';

  -- 5. The ordinary ways in and out.
  update public.squad_posts set status = 'open' where id = v_post.id;
  assert tests.error_as(v_premium[3], format('select public.join_squad_post(%L)', v_post.id)) = 'use_la_rouleta_join',
    'join_squad_post is refused on a La Rouleta post';
  assert tests.error_as(v_premium[1], format('select public.leave_squad_post(%L)', v_post.id)) = 'use_cancel_spot',
    'leaving the post is cancelling the spot';
  assert tests.error_of(format('insert into public.squad_posts (type, venue_booking_id, la_rouleta_team_id, players_needed)
                                values (''players'', %L, (select id from public.la_rouleta_teams where team_id = %L limit 1), 1)',
                               gen_random_uuid(), v_a[1])) = 'la_rouleta_team_post_only',
    'a team''s post belongs to its own La Rouleta';
end $$;

-- 6. After confirmation: the replaced player's share. Team 1 has 4 players
-- (€15.00 each); one cancels, a Premium player fills his spot for €15.00.
do $$
declare
  v_booking uuid := tests.rl_full('rtp6', '{4,5,5,5}');
  v_team uuid[];
  v_post public.squad_posts;
  v_new uuid := tests.create_user('rtp6-new@futty.test');
  v_share public.booking_payment_shares;
  v_gone uuid;
begin
  perform tests.make_premium(v_new);
  v_team := tests.rl_team_of(v_booking, 1);
  perform tests.rl_kickoff_in(v_booking, interval '23 hours 59 minutes');
  assert public.la_rouleta_deadline_tick() = 1, 'confirmed';
  perform tests.rl_capture_all(v_booking);
  assert tests.error_as(v_team[2], format('select public.create_la_rouleta_team_post(%L, %L)', v_booking, v_team[1]))
         = 'team_full', 'no empty spot yet: nothing to post';

  -- His spot is left empty (as a cancel after the cutoff leaves it).
  select s.id into v_gone from public.booking_payment_shares s
  where s.booking_id = v_booking and s.profile_id = v_team[4];
  update public.booking_payment_shares set status = 'cancelled' where id = v_gone;

  perform tests.act_as(v_team[2]);
  v_post := public.create_la_rouleta_team_post(v_booking, v_team[1]);
  perform tests.act_as_postgres();
  assert v_post.players_needed = 1, format('one spot to fill, got %s', v_post.players_needed);
  perform tests.act_as(v_new);
  assert (select share_cents from public.squad_post_price(v_post.id)) = 1500,
    'the post costs the replaced player''s €15.00';
  perform public.join_la_rouleta_player(v_booking, v_team[1], v_post.id);
  perform tests.act_as_postgres();
  v_share := tests.share_of(v_booking, v_new);
  assert v_share.amount_cents = 1500 and v_share.replaces_share_id = v_gone,
    format('he pays €15.00 for that spot, got %s', v_share.amount_cents);
  assert (select status from public.squad_posts where id = v_post.id) = 'closed', 'the spot is filled: the post closes';
  assert (select share_cents from public.squad_post_price(v_post.id)) is null, 'and has no price any more';
end $$;

rollback;
