-- T1: register a tournament team now, fill the squad before the deadline
-- (spec 13 "Tournament entry (S10B)", decided by Panos 6 December).
--   1. A squad of 1 up to the maximum, all members of the team.
--   2. Until the deadline the captain adds players as they join.
--   3. The first picked are starters up to the format's number, then subs.
--   4. At the deadline a team is confirmed only when the format's number of
--      starters have all paid; a shorter team is released and its paid
--      players refunded in full. A free tournament releases a short team.
--   5. A short team takes its spot or waiting place in registration order.
--   A tournament without a deadline still needs the full starters (Panos,
--   6 December).
begin;

-- Registering short, filling up, and every refusal that stays.
do $$
declare
  v_admin uuid := tests.s10a_admin('t1-1-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_team uuid := tests.s10a_team('T1-1 Short', 8);
  v_m uuid[] := tests.s10a_members(v_team);
  v_cap uuid := v_m[1];
  v_stranger uuid := tests.create_user('t1-1-stranger@futty.test');
  v_other uuid := tests.s10a_team('T1-1 Other', 5);
  v_open uuid := tests.s10a_tournament(v_admin, true);
  v_error text;
begin
  -- Not the captain, a stranger in the squad, nobody at all, over the maximum.
  v_error := tests.error_as(v_m[2], format('select public.register_team_for_tournament(%L, %L, %L, %L)',
    v_t, v_team, 'kitRed', array[v_m[2]]));
  assert v_error = 'not_captain', 'a player cannot register, got ' || coalesce(v_error, 'no error');
  v_error := tests.s10a_register(v_t, v_team, array[v_cap, v_stranger]);
  assert v_error = 'not_team_member', 'a stranger refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.s10a_register(v_t, v_team, '{}'::uuid[]);
  assert v_error = 'squad_size', 'an empty squad refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.s10a_register(v_t, v_team, v_m[1:8]);
  assert v_error = 'squad_size', '8 refused, got ' || coalesce(v_error, 'no error');

  -- A sub while starters are missing is refused.
  v_error := tests.error_as(v_cap, format('select public.register_team_for_tournament(%L, %L, %L, %L, %L)',
    v_t, v_team, 'kitRed', v_m[1:3], array[v_m[3]]));
  assert v_error = 'starters_count', 'a sub with 2 starters refused, got ' || coalesce(v_error, 'no error');

  -- Decision 1: the captain alone registers.
  v_error := tests.s10a_register(v_t, v_team, array[v_cap]);
  assert v_error is null, 'registered with 1, got ' || coalesce(v_error, '');
  assert (select place from public.tournament_teams where tournament_id = v_t and team_id = v_team) = 'spot', 'holds a spot';
  assert (select role from public.tournament_squads where tournament_id = v_t and profile_id = v_cap) = 'starter', 'a starter';

  -- Decision 2: players added as they join, up to the maximum.
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:4]));
  assert v_error is null, '4, got ' || coalesce(v_error, '');
  assert (select count(*) from public.tournament_squads where tournament_id = v_t and team_id = v_team and role = 'starter') = 4,
    '4 starters, no subs';
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L, %L)',
    v_t, v_team, v_m[1:4], array[v_m[4]]));
  assert v_error = 'starters_count', 'a sub with 3 starters refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:6]));
  assert v_error is null, '6, got ' || coalesce(v_error, '');
  assert (select role from public.tournament_squads where tournament_id = v_t and profile_id = v_m[6]) = 'sub', 'the 6th is a sub';
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:7]));
  assert v_error is null, '7, got ' || coalesce(v_error, '');
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:8]));
  assert v_error = 'squad_size', 'over the maximum refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_m[2], format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:2]));
  assert v_error = 'not_captain', 'a player cannot change it, got ' || coalesce(v_error, 'no error');
  -- Back down to 2 before the deadline: allowed.
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:2]));
  assert v_error is null, 'back to 2, got ' || coalesce(v_error, '');

  -- One squad per player still.
  perform tests.join_team(v_other, v_m[2]);
  v_error := tests.s10a_register(v_t, v_other, array[tests.s10a_captain(v_other), v_m[2]]);
  assert v_error = 'player_in_other_squad', 'in two squads refused, got ' || coalesce(v_error, 'no error');

  -- After the deadline the captain can't; an admin's change keeps the full starters.
  update public.tournaments set registration_deadline = now() - interval '1 minute' where id = v_t;
  v_error := tests.error_as(v_cap, format('select public.set_tournament_squad(%L, %L, %L)', v_t, v_team, v_m[1:5]));
  assert v_error = 'deadline_passed', 'captain refused after the deadline, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_admin, format('select public.admin_set_squad(%L, %L, %L)', v_t, v_team, v_m[1:3]));
  assert v_error = 'squad_size', 'admin after the deadline needs 5, got ' || coalesce(v_error, 'no error');

  -- No deadline (a free tournament may have none): the full starters, as before (Panos, 6 December).
  assert (select registration_deadline is null from public.tournaments where id = v_open), 'no deadline';
  v_error := tests.s10a_register(v_open, v_other, array[tests.s10a_captain(v_other)]);
  assert v_error = 'squad_size', 'no deadline: 1 refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.s10a_register(v_open, v_other);
  assert v_error is null, 'no deadline: 5 registered, got ' || coalesce(v_error, '');
end $$;

-- The deadline: a short team is released and refunded; a full paid one confirmed.
do $$
declare
  v_admin uuid := tests.s10a_admin('t1-2-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_short uuid := tests.s10a_team('T1-2 Short', 1);
  v_four uuid := tests.s10a_team('T1-2 Four paid', 6);
  v_full uuid := tests.s10b_team(v_t, 'T1-2 Full', 2);
  v_s uuid[] := tests.s10a_members(v_short);
  v_f4 uuid[] := tests.s10a_members(v_four);
  v_f uuid[] := tests.s10a_members(v_full);
  m uuid;
begin
  assert tests.s10a_register(v_t, v_short, v_s) is null, 'short registered';
  -- 4 starters and a sub can't happen: a team of 4 starters only.
  assert tests.s10a_register(v_t, v_four, v_f4[1:4]) is null, 'four registered';
  -- Decision 4: the 1 paid starter is fewer than needed.
  perform tests.s10b_pay(v_s[1], v_t);
  foreach m in array v_f4[1:4] loop perform tests.s10b_pay(m, v_t); end loop;
  -- The full team: 5 starters pay, its 2 subs don't.
  foreach m in array v_f[1:5] loop perform tests.s10b_pay(m, v_t); end loop;

  perform tests.s10b_deadline(v_t);

  assert not exists (select 1 from public.tournament_teams where tournament_id = v_t and team_id = v_short),
    '1 paid starter: released, never confirmed';
  assert not exists (select 1 from public.tournament_teams where tournament_id = v_t and team_id = v_four),
    '4 paid starters: released';
  assert not exists (select 1 from public.tournament_squads where tournament_id = v_t and team_id in (v_short, v_four)),
    'their squads gone';
  assert (select status from public.tournament_entry_payments where tournament_id = v_t and profile_id = v_s[1]) = 'refund_due',
    'the short team''s payer refunded';
  assert (select refund_reason from public.tournament_entry_payments where tournament_id = v_t and profile_id = v_s[1]) = 'released',
    'as a released team';
  assert (select sum(amount_cents) from public.tournament_entry_payments
          where tournament_id = v_t and team_id = v_four and status = 'refund_due') = 4800, '4 × €12.00 back';
  assert exists (select 1 from public.notifications where type = 'tournament_team_released' and profile_id = v_s[1]
                 and (data ->> 'tournamentId')::uuid = v_t), 'told';

  -- Unchanged: the full team confirmed, its unpaid subs dropped.
  assert (select confirmed_at is not null and place = 'spot' from public.tournament_teams
          where tournament_id = v_t and team_id = v_full), 'full team confirmed';
  assert (select count(*) from public.tournament_squads where tournament_id = v_t and team_id = v_full) = 5, 'unpaid subs dropped';

  -- The refunds made, in full.
  assert tests.s10b_refund_all() = 5, '1 + 4 refunds';
  assert tests.s10b_refunded(v_t) = 1200 + 4800, 'refunded in full: €60.00, got ' || tests.s10b_refunded(v_t);
end $$;

-- A free tournament releases a short team and confirms a full one.
do $$
declare
  v_admin uuid := tests.s10a_admin('t1-3-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin, 0, now() + interval '1 day');
  v_short uuid := tests.s10a_team('T1-3 Free short', 3);
  v_full uuid := tests.s10b_team(v_t, 'T1-3 Free full');
begin
  assert tests.s10a_register(v_t, v_short, tests.s10a_members(v_short)) is null, 'short registered';
  perform tests.s10b_deadline(v_t);
  assert not exists (select 1 from public.tournament_teams where tournament_id = v_t and team_id = v_short), 'free short released';
  assert (select confirmed_at is not null from public.tournament_teams where tournament_id = v_t and team_id = v_full), 'free full confirmed';
  assert not exists (select 1 from public.tournament_entry_payments where tournament_id = v_t), 'nothing to refund';
end $$;

-- Waiting teams: a short team waits in registration order; at the deadline a
-- short waiting team is released and refunded, never given a freed spot.
do $$
declare
  v_admin uuid := tests.s10a_admin('t1-4-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_fill uuid[];
  v_unpaid uuid;
  v_short_w uuid := tests.s10a_team('T1-4 Short waiting', 2);
  v_full_w uuid;
  v_sw uuid[] := tests.s10a_members(v_short_w);
  v_team uuid;
  m uuid;
begin
  v_fill := tests.s10a_fill(v_t);
  -- 15 pay in full; the first team's starters don't, so its spot frees at the deadline.
  v_unpaid := v_fill[1];
  foreach v_team in array v_fill[2:16] loop
    foreach m in array tests.s10a_members(v_team) loop perform tests.s10b_pay(m, v_t); end loop;
  end loop;
  -- Decision 5: the short team waits first, then a full one.
  assert tests.s10a_register(v_t, v_short_w, v_sw) is null, 'short registered';
  v_full_w := tests.s10b_team(v_t, 'T1-4 Full waiting');
  assert (select place from public.tournament_teams where tournament_id = v_t and team_id = v_short_w) = 'waiting', 'short waits';
  assert (select count(*) from public.tournament_teams w join public.tournament_teams me
            on me.tournament_id = w.tournament_id and me.team_id = v_full_w
          where w.tournament_id = v_t and w.place = 'waiting' and w.registered_at <= me.registered_at) = 2,
    'the full one waits behind it';
  foreach m in array v_sw loop perform tests.s10b_pay(m, v_t); end loop;
  foreach m in array tests.s10a_members(v_full_w) loop perform tests.s10b_pay(m, v_t); end loop;

  perform tests.s10b_deadline(v_t);

  assert not exists (select 1 from public.tournament_teams where tournament_id = v_t and team_id = v_unpaid), 'unpaid released';
  assert not exists (select 1 from public.tournament_teams where tournament_id = v_t and team_id = v_short_w),
    'short waiting team released, though first in line';
  assert (select place = 'spot' and confirmed_at is not null from public.tournament_teams
          where tournament_id = v_t and team_id = v_full_w), 'the freed spot goes to the full waiting team';
  assert (select sum(amount_cents) from public.tournament_entry_payments
          where tournament_id = v_t and team_id = v_short_w and status = 'refund_due') = 2400, 'short waiting: 2 × €12.00 back';
  assert (select bool_and(refund_reason = 'released') from public.tournament_entry_payments
          where tournament_id = v_t and team_id = v_short_w), 'as a released team';
end $$;

rollback;
