-- T1: register a tournament team now, fill the squad before the deadline
-- (docs/specs/13-payments-bookings.md "Tournament entry (S10B)" and
-- match-record.md decision 1o item 3; decided by Panos, 6 December).
--
--   1. A captain registers with a squad of 1 up to the maximum (the format's
--      starters plus up to 2 subs), all members of the team, and adds players
--      until the deadline. A tournament without a deadline still needs the
--      full starters (Panos, 6 December), as does an admin's change after it.
--   2. The first picked are starters up to the format's number, then subs: a
--      sub only once the starters are full.
--   3. At the deadline a team is confirmed only when the format's number of
--      starters have all paid (a free tournament: are all there). A team with
--      fewer is released, and everyone in it who paid is refunded in full
--      (refund reason released), exactly as a team whose starters haven't all
--      paid. Its notification's reason is short_squad (my call: data only, no
--      words; nothing reads it yet).
--
-- Re-created from their latest definitions (20261129120000_pay_s10b_tournament_entry,
-- diffs in the PR): tournament_set_squad, tournament_deadline_tick. Same
-- signatures, so their grants (service_role only) stay.
-- register_team_for_tournament, set_tournament_squad and admin_set_squad go
-- through tournament_set_squad and are unchanged.

-- ---- Re-created: tournament_set_squad ----------------------------------------------------------

-- Change: 1 to the maximum before the deadline (when there is one); starters
-- = min(squad size, the format's starters), subs only once they are full.

create or replace function public.tournament_set_squad(p_tournament_id uuid, p_team_id uuid, p_squad uuid[], p_subs uuid[],
                                            p_by uuid, p_by_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments;
  v_squad uuid[];
  v_subs uuid[];
  v_min integer;
  v_after boolean;
  v_removed uuid[];
  v_starters integer;
  v_least integer;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  v_squad := array(select x from (select distinct on (x) x, n from unnest(coalesce(p_squad, '{}')) with ordinality u(x, n)
                                  where x is not null order by x, n) d order by n);
  v_min := public.tournament_starters(v_tournament.format);
  v_after := public.tournament_deadline_passed(v_tournament);
  -- T1 (Panos, 6 December): 1 to the maximum until the deadline; the full
  -- starters with no deadline (nothing would release a short team), or after
  -- it (an admin's change).
  v_least := case when v_after or v_tournament.registration_deadline is null then v_min else 1 end;
  if cardinality(v_squad) < v_least or cardinality(v_squad) > v_min + v_tournament.squad_subs then
    raise exception 'squad_size';
  end if;
  if exists (select 1 from unnest(v_squad) x
             where not exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.profile_id = x)) then
    raise exception 'not_team_member';
  end if;
  if exists (select 1 from public.tournament_squads s
             where s.tournament_id = p_tournament_id and s.team_id <> p_team_id and s.profile_id = any (v_squad)) then
    raise exception 'player_in_other_squad';
  end if;
  if p_subs is null then
    v_subs := v_squad[v_min + 1:];
  else
    v_subs := array(select distinct x from unnest(p_subs) x where x is not null);
    if exists (select 1 from unnest(v_subs) x where not (x = any (v_squad))) then
      raise exception 'sub_not_in_squad';
    end if;
  end if;
  -- T1 (Panos, 6 December): the first picked are starters up to the
  -- format's number, then subs; a sub only once the starters are full.
  v_starters := least(cardinality(v_squad), v_min);
  if cardinality(v_squad) - coalesce(cardinality(v_subs), 0) <> v_starters then
    raise exception 'starters_count';
  end if;

  with gone as (
    delete from public.tournament_squads s
    where s.tournament_id = p_tournament_id and s.team_id = p_team_id and not (s.profile_id = any (v_squad))
    returning s.profile_id
  ),
  logged as (
    insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
    select p_tournament_id, p_team_id, g.profile_id, 'removed', p_by, p_by_admin from gone g
    returning profile_id
  )
  select coalesce(array_agg(profile_id), '{}') into v_removed from logged;

  -- Before the deadline a removed player who paid gets it all back.
  if not v_after and cardinality(v_removed) > 0 then
    perform public.tournament_refund_paid(p_tournament_id, p_team_id, v_removed, 'removed');
  end if;

  with added as (
    insert into public.tournament_squads (tournament_id, team_id, profile_id, covered)
    select p_tournament_id, p_team_id, x, v_after from unnest(v_squad) x
    on conflict (tournament_id, profile_id) do nothing
    returning profile_id
  )
  insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
  select p_tournament_id, p_team_id, a.profile_id, 'added', p_by, p_by_admin from added a;

  update public.tournament_squads s
  set role = case when s.profile_id = any (coalesce(v_subs, '{}')) then 'sub' else 'starter' end
  where s.tournament_id = p_tournament_id and s.team_id = p_team_id;
end;
$$;

-- ---- Re-created: tournament_deadline_tick ------------------------------------------------------

-- Change: a team is confirmed only with the format's number of starters, all
-- paid; a short team, waiting or not, is released and refunded in full.

create or replace function public.tournament_deadline_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments;
  v_team record;
  v_free integer;
  v_unpaid uuid[];
  v_count integer := 0;
  v_dropped integer := 0;
  v_released integer := 0;
  v_moved integer := 0;
  v_paid boolean;
  v_short boolean;
begin
  for v_t in
    select * from public.tournaments t
    where t.status = 'registration' and t.deadline_done_at is null
      and t.registration_deadline is not null and t.registration_deadline <= now()
    for update skip locked
  loop
    v_count := v_count + 1;

    for v_team in
      select tt.team_id, tt.place from public.tournament_teams tt
      where tt.tournament_id = v_t.id
      order by (tt.place = 'waiting'), tt.registered_at, tt.team_id
    loop
      -- T1 (Panos, 6 December): the format's number of starters, all paid
      -- (a free tournament: all there); a team with fewer is released.
      v_short := (select count(*) from public.tournament_squads s
                  where s.tournament_id = v_t.id and s.team_id = v_team.team_id and s.role = 'starter')
                 < public.tournament_starters(v_t.format);
      v_paid := not v_short
                and (v_t.entry_fee_cents = 0 or public.tournament_starters_paid(v_t.id, v_team.team_id));
      v_free := v_t.max_teams - (select count(*) from public.tournament_teams tt
                                 where tt.tournament_id = v_t.id and tt.place = 'spot');
      if v_paid and (v_team.place = 'spot' or v_free > 0) then
        -- Confirmed; its unpaid subs dropped and told.
        if v_t.entry_fee_cents > 0 then
          select coalesce(array_agg(s.profile_id), '{}') into v_unpaid from public.tournament_squads s
          where s.tournament_id = v_t.id and s.team_id = v_team.team_id and s.role = 'sub' and not s.covered
            and not exists (select 1 from public.tournament_entry_payments p
                            where p.tournament_id = v_t.id and p.profile_id = s.profile_id and p.status = 'paid');
          if cardinality(v_unpaid) > 0 then
            delete from public.tournament_squads s
            where s.tournament_id = v_t.id and s.profile_id = any (v_unpaid);
            insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
            select v_t.id, v_team.team_id, x, 'removed', null, false from unnest(v_unpaid) x;
            perform public.tournament_notify(v_unpaid, 'tournament_sub_dropped', 'Dropped from the squad', v_t.name,
              jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id));
            v_dropped := v_dropped + cardinality(v_unpaid);
          end if;
        end if;
        update public.tournament_teams set place = 'spot', confirmed_at = now()
        where tournament_id = v_t.id and team_id = v_team.team_id;
        if v_team.place = 'waiting' then
          perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_moved_up',
            'You''re in', v_t.name, jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id));
          v_moved := v_moved + 1;
        end if;
      else
        -- Released (starters unpaid), or waiting with no spot left: everyone who paid gets it all back.
        perform public.tournament_refund_paid(v_t.id, v_team.team_id, null, case when v_paid then 'no_spot' else 'released' end);
        perform public.tournament_notify(public.tournament_squad_ids(v_t.id, v_team.team_id), 'tournament_team_released',
          'Not in the tournament', v_t.name,
          jsonb_build_object('tournamentId', v_t.id, 'teamId', v_team.team_id,
                             'reason', case when v_paid then 'no_spot' when v_short then 'short_squad' else 'not_paid' end));
        insert into public.tournament_squad_changes (tournament_id, team_id, profile_id, change, changed_by, by_admin)
        select v_t.id, v_team.team_id, s.profile_id, 'removed', null, false
        from public.tournament_squads s where s.tournament_id = v_t.id and s.team_id = v_team.team_id;
        delete from public.tournament_teams where tournament_id = v_t.id and team_id = v_team.team_id;
        v_released := v_released + 1;
      end if;
    end loop;

    update public.tournaments set deadline_done_at = now(), updated_at = now() where id = v_t.id;
  end loop;
  return jsonb_build_object('tournaments', v_count, 'dropped', v_dropped, 'released', v_released, 'moved_up', v_moved);
end;
$$;
