-- Step A (speed): a realistic amount of local data for scripts/perf/measure.ts.
-- About 300 players, 40 teams, 200 bookings and 150 matches with goals,
-- assists, check-ins, man-of-the-match votes and ratings, plus friendships,
-- blocks, a few hidden minors and a deleted team.
--
-- Local database only. Needs supabase/tests/helpers.sql loaded first, and
-- runs inside measure.ts's transaction, which is rolled back at the end, so
-- nothing stays behind for the SQL tests. Deterministic (setseed), so the
-- before and after runs time the same rows.
--
-- The viewer the timings run as is perf.viewer(): team 1's captain, who
-- plays in most of team 1's matches and has bookings and friends.

select setseed(0.42);

create schema perf;

create table perf.users (n integer primary key, id uuid not null);
create table perf.teams (n integer primary key, id uuid not null, city text not null);
create table perf.matches (n integer primary key, id uuid not null);
create table perf.bookings (n integer primary key, id uuid not null);

-- 300 players. Every 50th is a minor (name hidden from strangers).
insert into perf.users (n, id)
select i, tests.create_user(format('perf-%s@futty.test', i),
                            jsonb_build_object('full_name', format('Perf Player %s', i),
                                               'username', format('perf_%s', i),
                                               'date_of_birth', case when i % 50 = 0 then '2012-05-01' else '1994-03-01' end))
from generate_series(1, 300) i;

update public.profiles p
set city = (array['Nicosia', 'Limassol', 'Larnaca', 'Paphos'])[1 + u.n % 4],
    avatar_style = 'kit', avatar_kit_colour = 'kitRed', avatar_number = 1 + u.n % 99
from perf.users u where p.id = u.id;

select tests.set_level(u.id, 3 + (u.n % 60) / 10.0, u.n % 12) from perf.users u;

-- 40 teams of 7 (players 1..280): the first of each is the captain. Team 40
-- is deleted.
insert into perf.teams (n, id, city)
select i, tests.create_team(format('Perf Team %s', lpad(i::text, 2, '0'))),
       (array['Nicosia', 'Limassol', 'Larnaca', 'Paphos'])[1 + i % 4]
from generate_series(1, 40) i;
update public.teams t set city = pt.city, kit_colour = 'kitBlue' from perf.teams pt where t.id = pt.id;

select tests.join_team(t.id, u.id, case when (u.n - 1) % 7 = 0 then 'captain' else 'player' end)
from perf.teams t join perf.users u on (u.n - 1) / 7 + 1 = t.n;
-- The viewer also plays for two more teams, as a player.
select tests.join_team(t.id, (select id from perf.users where n = 1), 'player') from perf.teams t where t.n in (5, 9);

-- Looking for games: 30 teams, 5-a-side (some 7-a-side too).
select tests.s20c_looking(t.id,
                          case when t.n % 3 = 0 then array['5-a-side', '7-a-side'] else array['5-a-side'] end,
                          array[1, 2, 3, 4, 5, 6, 7]::smallint[], '18:00', '23:00',
                          array[t.city])
from perf.teams t where t.n between 2 and 31;

update public.teams set deleted_at = now() - interval '3 days' where id = (select id from perf.teams where n = 40);

-- Friendships: each player with the next five (accepted), a few pending.
insert into public.friendships (requester_id, addressee_id, status, accepted_at)
select a.id, b.id, case when (a.n + k) % 9 = 0 then 'pending' else 'accepted' end,
       case when (a.n + k) % 9 = 0 then null else now() - interval '10 days' end
from perf.users a
cross join generate_series(1, 5) k
join perf.users b on b.n = a.n + k;

-- Blocks: a handful, including one against a player in the viewer's team.
insert into public.blocked_users (blocker_id, blocked_id)
select a.id, b.id
from perf.users a join perf.users b on b.n = a.n + 37
where a.n % 40 = 0;
insert into public.blocked_users (blocker_id, blocked_id)
values ((select id from perf.users where n = 290), (select id from perf.users where n = 3));

-- 150 confirmed matches over the last 150 days between teams 1..39, each
-- team's first five on each side, with goals, assists, check-ins, votes and
-- ratings. Team 1 plays in every 4th one. Plus 10 to come and one that ended
-- an hour ago (the viewer's, waiting for his score).
insert into perf.matches (n, id)
select i, tests.pr_match(ta.id, tb.id, i % 5, (i * 7) % 4, now() - make_interval(days => 151 - i, hours => 3))
from generate_series(1, 150) i
join perf.teams ta on ta.n = case when i % 4 = 0 then 1 else 1 + (i * 13) % 39 end
join perf.teams tb on tb.n = case when i % 4 = 0 then 2 + (i * 7) % 38 else 1 + ((i * 13) % 39 + 1 + i % 37) % 39 end
where ta.n <> tb.n;

insert into perf.matches (n, id)
select 150 + i, tests.form_match(now() + make_interval(days => i), 'scheduled', null, null, ta.id, tb.id)
from generate_series(1, 10) i
join perf.teams ta on ta.n = case when i % 2 = 0 then 1 else 10 + i end
join perf.teams tb on tb.n = 20 + i;

insert into perf.matches (n, id)
select 161, tests.form_match(now() - interval '2 hours', 'scheduled', null, null,
                             (select id from perf.teams where n = 1), (select id from perf.teams where n = 3));

update public.match_sides s set captain_profile_id = tm.profile_id
from perf.matches m, public.team_members tm
where s.match_id = m.id and tm.team_id = s.team_id and tm.role = 'captain';

-- Five players a side (the team's own first five; the viewer only for team
-- 1) and one guest.
insert into public.match_players (match_id, profile_id, side, created_at)
select m.id, tm.profile_id, s.side, m2.kickoff_at - interval '2 days' + make_interval(secs => tm.rn)
from perf.matches m
join public.matches m2 on m2.id = m.id
join public.match_sides s on s.match_id = m.id
join perf.teams pt on pt.id = s.team_id
join lateral (select x.profile_id, row_number() over (order by u.n) rn
              from public.team_members x join perf.users u on u.id = x.profile_id
              where x.team_id = s.team_id and u.n between (pt.n - 1) * 7 + 1 and pt.n * 7) tm on tm.rn <= 5;
insert into public.match_players (match_id, guest_name, side)
select m.id, 'Guest ' || m.n, 'b' from perf.matches m;

insert into public.match_attendance (match_id, profile_id, checked_in_at, method, checked_in_by)
select mp.match_id, mp.profile_id, m.kickoff_at, 'qr', mp.profile_id
from public.match_players mp join public.matches m on m.id = mp.match_id
join perf.matches pm on pm.id = mp.match_id
where mp.profile_id is not null and m.kickoff_at < now();

-- Goals as the score says, scored by the side's players in turn.
insert into public.match_goals (match_id, side, sort, scorer_player_id, assist_player_id, entered_by)
select m.id, g.side, g.k,
       (select mp.id from public.match_players mp
        where mp.match_id = m.id and mp.side = g.side and mp.profile_id is not null
        order by mp.created_at offset (g.k % 5) limit 1),
       (select mp.id from public.match_players mp
        where mp.match_id = m.id and mp.side = g.side and mp.profile_id is not null
        order by mp.created_at offset ((g.k + 1) % 5) limit 1),
       s.captain_profile_id
from perf.matches pm
join public.matches m on m.id = pm.id and m.status = 'confirmed'
cross join lateral (select 'a'::text side, k from generate_series(1, m.side_a_score) k
                    union all select 'b', k from generate_series(1, m.side_b_score) k) g
join public.match_sides s on s.match_id = m.id and s.side = g.side;

insert into public.match_assists (match_id, side, player_id, assists, entered_by)
select g.match_id, g.side, g.assist_player_id, count(*), min(g.entered_by::text)::uuid
from public.match_goals g join perf.matches pm on pm.id = g.match_id
where g.assist_player_id is not null
group by g.match_id, g.side, g.assist_player_id;

-- Everyone votes for the first player of side a; everyone rates everyone.
insert into public.motm_votes (match_id, voter_profile_id, nominee_player_id)
select mp.match_id, mp.profile_id,
       (select x.id from public.match_players x where x.match_id = mp.match_id and x.side = 'a' and x.profile_id is not null
        and x.profile_id <> mp.profile_id order by x.created_at limit 1)
from public.match_players mp
join perf.matches pm on pm.id = mp.match_id
join public.matches m on m.id = mp.match_id and m.status = 'confirmed'
where mp.profile_id is not null;

insert into public.match_ratings (match_id, rater_profile_id, rated_player_id, score)
select a.match_id, a.profile_id, b.id, 5 + (abs(hashtext(a.id::text || b.id::text)) % 5)
from public.match_players a
join perf.matches pm on pm.id = a.match_id
join public.matches m on m.id = a.match_id and m.status = 'confirmed'
join public.match_players b on b.match_id = a.match_id and b.id <> a.id and b.profile_id is not null
where a.profile_id is not null;

-- Four venues, one per city, one 5-a-side pitch each, open all day.
create table perf.venues (n integer primary key, id uuid not null);
insert into perf.venues (n, id)
select i, tests.s20c_venue((array['Nicosia', 'Limassol', 'Larnaca', 'Paphos'])[i]) from generate_series(1, 4) i;
update public.venues set is_live = true where id in (select id from perf.venues);
update public.matches set venue_id = (select id from perf.venues where n = 1 + abs(hashtext(matches.id::text)) % 4)
where id in (select id from perf.matches);

update public.booking_v2_settings set half_pitch_enabled = true;

-- 200 bookings over the next 7 days: every 3rd a half pitch by a team
-- captain playing as his team (the viewer's among them), the rest whole
-- pitches by a player with three others joined.
do $$
declare
  i integer;
  v_venue uuid;
  v_day integer;
  v_start time;
  v_captain uuid;
  v_team uuid;
  v_booking public.venue_bookings;
  v_id uuid;
begin
  for i in 1 .. 200 loop
    v_venue := (select id from perf.venues where n = 1 + (i - 1) % 4);
    v_day := 1 + ((i - 1) / 4) % 7;
    v_start := make_time(8 + ((i - 1) / 28), 0, 0);
    if i % 3 = 0 then
      select t.id, tm.profile_id into v_team, v_captain
      from perf.teams t join public.team_members tm on tm.team_id = t.id and tm.role = 'captain'
      where t.n = case when i % 9 = 0 then 1 else 1 + (i % 39) end;
      v_id := tests.s20c_booking(v_captain, v_team, v_venue, v_day, v_start);
    else
      v_captain := (select id from perf.users where n = 1 + (i * 11) % 300 and n % 50 <> 0);
      if v_captain is null then
        v_captain := (select id from perf.users where n = 1);
      end if;
      perform tests.act_as(v_captain);
      v_booking := public.book_slot(v_venue, tests.cyprus_today() + v_day, v_start, v_start + interval '1 hour', 1,
                                    '5-a-side', 5, 'each_pays_own_spot');
      perform tests.act_as_postgres();
      v_id := v_booking.id;
      perform public.add_booking_share_internal(v_id, u.id)
      from perf.users u where u.n in (1 + (i * 7) % 299, 1 + (i * 7 + 1) % 299, 1 + (i * 7 + 2) % 299)
        and u.id <> v_captain and u.n % 50 <> 0;
    end if;
    insert into perf.bookings (n, id) values (i, v_id);
  end loop;
end $$;

-- The power ranking, as the job builds it.
select tests.pr_tick();

set local client_min_messages = error;
analyze;
reset client_min_messages;

create or replace function perf.viewer() returns uuid language sql stable as $$ select id from perf.users where n = 1 $$;
create or replace function perf.user_n(p integer) returns uuid language sql stable as $$ select id from perf.users where n = p $$;
create or replace function perf.match_n(p integer) returns uuid language sql stable as $$ select id from perf.matches where n = p $$;
create or replace function perf.team_n(p integer) returns uuid language sql stable as $$ select id from perf.teams where n = p $$;
create or replace function perf.viewer_booking() returns uuid language sql stable as $$
  select b.id from perf.bookings b join public.booking_sides s on s.booking_id = b.id and s.captain_id = perf.viewer() order by b.n limit 1
$$;
grant usage on schema perf to authenticated;
grant select on all tables in schema perf to authenticated;
grant execute on all functions in schema perf to authenticated;
