-- Premium to play in leagues and tournaments; EFEK stays free
-- (docs/specs/13-payments-bookings.md "Premium" and match-record.md
-- "Premium to play"; decided by Panos, 7 December).
--
--   1. Every squad player needs Premium (profiles.is_premium: Premium and
--      Premium Plus both count) to enter a city league (every team_members
--      row) or a tournament (every tournament_squads row, subs included).
--      EFEK (tournaments.efek) never needs it. Team Premium is dropped:
--      register_team_for_league no longer checks premium_9aside /
--      premium_11aside (the columns stay for a later clean-up).
--   2. A Basic player can't join a team that plays in a Premium competition
--      (accept_invite, the only way into team_members besides creating a
--      team; accept_invite_link goes through it).
--   3. 9-a-side and 11-a-side leagues stay "coming soon" until a founder
--      opens them (app_rules.league_9aside_open, league_11aside_open):
--        update public.app_rules set league_9aside_open = true;
--        update public.app_rules set league_11aside_open = true;
--   4. A lapse: profiles.premium_ended_at is set when is_premium goes from
--      true to false (cleared when it comes back). The player gets one
--      "Premium ended" notification naming every Premium competition he's in.
--      He plays for 7 more days (premium_eligible), then
--      competition_premium_tick leaves him off his team's scheduled
--      competition matches; he stays in the team and the squad, and is back at
--      the next sync when he renews. Nobody who never had Premium gets a grace
--      (premium_ended_at stays null; Panos, 7 December). No back-fill.
--   5. At kickoff, a side with fewer eligible players (squad and subs) than
--      the format's starters:
--        * league, one side short: a forfeit, reason not_premium, both
--          captains told;
--        * league, both sides short: decided as a double loss (Panos,
--          7 December) but not built: the standings and the stats can't hold
--          a forfeit on both sides yet (see the PR), so nothing happens;
--        * tournament (group or knockout), one or both sides short: the result
--          is left alone, both captains are told and an admin alert
--          (tournament_not_premium) asks a tournament admin to set it with
--          admin_set_result.
--      Only matches kicking off from app_rules.premium_competition_from (the
--      moment this migration ran) are checked, so older fixtures are never
--      forfeited or alerted (Anghelo's call: deploy guard).
--
-- DEPLOYMENT (Panos, by hand; this migration doesn't run it):
--   select cron.schedule('competition-premium', '*/15 * * * *', $$ select public.competition_premium_tick(now()) $$);
--
-- Re-created from their latest definitions (diffs in the PR):
--   register_team_for_league       20261127130000_match_drop_league_counters.sql
--   tournament_set_squad           20261206082359_pay_t1_register_then_fill.sql
--   accept_invite                  20261206204506_match_e1_efek_signup.sql
--   league_match_sync_players      20261126230100_match_s10_league_matches.sql
--   tournament_match_sync_players  20261127130200_match_s10a_tournament_play.sql
--   record_match_forfeit           20261110200003_match_record_result.sql
--   profiles_sync_premium_tier     20261124220000_pay_p1_premium_plus.sql
-- Same signatures, so their grants stay.

-- ---- 1. Columns, rules and types ---------------------------------------------------------------

alter table public.profiles add column premium_ended_at timestamptz;
comment on column public.profiles.premium_ended_at is
  'When is_premium last went from true to false; null while Premium, and for a player who never had it.';

alter table public.app_rules
  add column league_9aside_open boolean not null default false,
  add column league_11aside_open boolean not null default false,
  add column premium_competition_from timestamptz not null default now();
alter table public.app_rules alter column premium_competition_from drop default;
comment on column public.app_rules.league_9aside_open is
  '9-a-side city leagues take teams (Panos, 7 December: closed until a venue with those pitches is live).';
comment on column public.app_rules.league_11aside_open is
  '11-a-side city leagues take teams (Panos, 7 December: closed until a venue with those pitches is live).';
comment on column public.app_rules.premium_competition_from is
  'competition_premium_tick checks only matches kicking off from here (when Premium to play went live).';

alter table public.matches drop constraint matches_forfeit_reason_check;
alter table public.matches add constraint matches_forfeit_reason_check
  check (forfeit_reason in ('pulled_out', 'no_show', 'not_premium'));

alter table public.admin_alerts drop constraint admin_alerts_kind_check;
alter table public.admin_alerts add constraint admin_alerts_kind_check
  check (kind in ('capture_failing', 'cancellation_failing', 'hold_cancelled', 'collection_failing', 'match_sync_failed',
                  'payout_failing', 'payout_reversed', 'payout_missing', 'books_unbalanced', 'connect_deauthorized',
                  'minor_report', 'entry_refund_failing', 'entry_payment_orphan',
                  'credit_purchase_refunded', 'credit_purchase_disputed', 'credit_purchase_mismatch',
                  'tournament_not_premium'));

-- Always sent (Anghelo, 7 December): they say a player can't play.
insert into public.notification_types (type, always_sent) values
  ('premium_ended', true),
  ('competition_not_premium', true)
on conflict (type) do nothing;

-- ---- 2. Helpers ---------------------------------------------------------------------------------

-- A team plays in a Premium competition: a league (or its pool) that isn't
-- finished, or a tournament that isn't finished, cancelled (Anghelo,
-- 7 December) or EFEK. team_in_competition is left as it is.
create function public.team_in_premium_competition(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.league_teams lt join public.leagues l on l.id = lt.league_id
      where lt.team_id = p_team_id and coalesce(l.stage, 'signup') <> 'finished')
    or exists (
      select 1 from public.level_pool lp join public.leagues l on l.id = lp.league_id
      where lp.team_id = p_team_id and coalesce(l.stage, 'signup') <> 'finished')
    or exists (
      select 1 from public.tournament_teams tt join public.tournaments t on t.id = tt.tournament_id
      where tt.team_id = p_team_id and t.status not in ('finished', 'cancelled') and not t.efek);
$$;

-- p_profile_id may play a competition game at p_at: Premium, or Premium that
-- ended less than 7 days before (Panos, 7 December). Never-Premium: false.
create function public.premium_eligible(p_profile_id uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select p.is_premium or (p.premium_ended_at is not null and p.premium_ended_at > p_at - interval '7 days')
    from public.profiles p where p.id = p_profile_id), false);
$$;

-- A league format takes teams (9-a-side and 11-a-side behind app_rules).
create function public.league_format_open(p_format text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_format
           when '9-a-side' then r.league_9aside_open
           when '11-a-side' then r.league_11aside_open
           else true
         end
  from public.app_rules_now() r;
$$;

-- The names of the Premium competitions p_profile_id plays in, by name,
-- separated by ', ' (no "and": the same in every language). A league reads as
-- its hub (not "Season 2"); a tournament counts when he is in its squad.
create function public.premium_competition_names(p_profile_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select string_agg(n.name, ', ' order by n.name)
  from (
    select distinct h.name
    from public.team_members tm
    join (select lt.team_id, lt.league_id from public.league_teams lt
          union all
          select lp.team_id, lp.league_id from public.level_pool lp) e on e.team_id = tm.team_id
    join public.leagues l on l.id = e.league_id and coalesce(l.stage, 'signup') <> 'finished'
    join public.leagues h on h.id = public.league_hub(l.id)
    where tm.profile_id = p_profile_id
    union
    select t.name
    from public.tournament_squads s
    join public.tournaments t on t.id = s.tournament_id
    where s.profile_id = p_profile_id and t.status not in ('finished', 'cancelled') and not t.efek
  ) n;
$$;

-- Players a captain needs to see before entering: his team's members (or,
-- with a tournament, its squad there) without Premium. The team's captain or
-- an app admin only.
create function public.competition_squad_not_premium(p_team_id uuid, p_tournament_id uuid default null)
returns table (profile_id uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_app_admin() and not exists (
    select 1 from public.team_members tm
    where tm.team_id = p_team_id and tm.profile_id = v_uid and tm.role = 'captain'
  ) then
    raise exception 'not_captain';
  end if;
  return query
    select p.id, public.efek_person_name(v_uid, p.id)
    from public.profiles p
    where not p.is_premium
      and case when p_tournament_id is null
               then exists (select 1 from public.team_members tm where tm.team_id = p_team_id and tm.profile_id = p.id)
               else exists (select 1 from public.tournament_squads s
                            where s.tournament_id = p_tournament_id and s.team_id = p_team_id and s.profile_id = p.id)
          end
    order by 2, 1;
end;
$$;

-- ---- 3. A lapse ---------------------------------------------------------------------------------

-- Re-created: only the premium_ended_at lines are new.
create or replace function public.profiles_sync_premium_tier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.premium_tier is distinct from old.premium_tier then
    new.is_premium := new.premium_tier <> 'basic';
  elsif coalesce(new.is_premium, false) then
    if new.premium_tier = 'basic' then
      new.premium_tier := 'premium';
    end if;
  else
    new.premium_tier := 'basic';
    new.is_premium := false;
  end if;
  -- Premium to play: when Premium ended, for the 7 days' grace.
  if new.is_premium then
    new.premium_ended_at := null;
  elsif tg_op = 'UPDATE' and old.is_premium then
    new.premium_ended_at := now();
  end if;
  return new;
end;
$$;

-- One notification per lapse, naming every Premium competition he's in
-- (Panos, 7 December); none when he's in none. English for now: nothing reads
-- profiles.language yet.
create function public.profiles_premium_ended_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_names text := public.premium_competition_names(new.id);
begin
  if v_names is not null then
    perform public.tournament_notify(array[new.id], 'premium_ended', 'Premium ended',
      format('Renew within 7 days to keep playing in %s', v_names), '{}'::jsonb);
  end if;
  return null;
end;
$$;

-- premium_tier is in the list because apply_premium_subscription only sets
-- the tier (is_premium follows in the before trigger).
create trigger profiles_premium_ended_notify
  after update of is_premium, premium_tier on public.profiles
  for each row
  when (old.is_premium and not new.is_premium)
  execute function public.profiles_premium_ended_notify();

-- ---- 4. Entering a league ------------------------------------------------------------------------

-- Re-created. Change: the Team Premium check is gone; a closed format is
-- refused (league_format_closed), and so is a team with a member without
-- Premium (squad_not_premium).
create or replace function public.register_team_for_league(p_league_id uuid, p_team_id uuid)
returns public.league_teams
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_league public.leagues;
  v_count integer;
  v_row public.league_teams;
begin
  if not exists (
    select 1 from public.team_members
    where team_id = p_team_id and profile_id = auth.uid() and role = 'captain'
  ) then
    raise exception 'not_captain';
  end if;

  -- Enforced here too, not just in the app's registration UI — a team must
  -- have its full main roster (roster_size, captain included) before it can
  -- take a league slot, so a match always has enough players to actually
  -- play. Substitutes aren't counted toward this — they're optional.
  if (
    select count(*) from public.team_members
    where team_id = p_team_id and role in ('captain', 'player')
  ) < (select roster_size from public.teams where id = p_team_id) then
    raise exception 'roster_incomplete';
  end if;

  -- A captain can't register a second team of theirs into a league they
  -- already have a team in — one captain, one team per league.
  if exists (
    select 1
    from public.league_teams lt
    join public.team_members tm on tm.team_id = lt.team_id
    where lt.league_id = p_league_id
      and tm.profile_id = auth.uid()
      and tm.role = 'captain'
      and lt.team_id <> p_team_id
  ) then
    raise exception 'already_have_team_in_league';
  end if;

  select * into v_league from public.leagues where id = p_league_id for update;
  if v_league.id is null then
    raise exception 'league_not_found';
  end if;
  -- S10: seasons and divisions are filled by the hub, never directly.
  if v_league.kind <> 'league' then
    raise exception 'league_not_open';
  end if;

  -- Premium to play (Panos, 7 December): 9-a-side and 11-a-side open by
  -- app_rules, and every member (captain, players, subs) has Premium. This
  -- replaces Team Premium.
  if not public.league_format_open(v_league.format) then
    raise exception 'league_format_closed';
  end if;
  if exists (
    select 1 from public.team_members tm join public.profiles p on p.id = tm.profile_id
    where tm.team_id = p_team_id and not p.is_premium
  ) then
    raise exception 'squad_not_premium';
  end if;

  if v_league.stage = 'signup' then
    select count(*) into v_count from public.league_teams where league_id = p_league_id;
    if v_count >= v_league.capacity then
      raise exception 'league_full';
    end if;
  elsif v_league.stage = 'season' then
    -- Once an Open League's season has started, signup is closed — new teams
    -- join via the post-split pool instead. Standard leagues (capacity = 0)
    -- have no such cutoff and stay open indefinitely.
    if v_league.capacity > 0 then
      raise exception 'season_in_progress';
    end if;
  elsif v_league.stage <> 'divisions' then
    raise exception 'league_not_open';
  end if;
  -- stage = 'divisions': joining registers the team in the waiting pool
  -- (a league_teams row directly against this hub league), no capacity limit.

  begin
    insert into public.league_teams (league_id, team_id, pts_adjustment)
    values (p_league_id, p_team_id, 0)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'already_joined';
  end;

  -- A full open league starts its season (S10: as a child row, once no
  -- season is unfinished). Standard leagues (capacity = 0) are excluded —
  -- they have no fixed roster of teams to close signup on.
  if v_league.stage = 'signup' and v_league.capacity > 0 then
    select count(*) into v_count from public.league_teams where league_id = p_league_id;
    if v_count >= v_league.capacity and public.league_current_season(p_league_id) is null then
      perform public.league_start_season(p_league_id);
    end if;
    return v_row;
  end if;

  -- A standard league or the pool: fills in this team's pairings (the pool
  -- has none until a division forms).
  perform public.sync_league_fixtures(p_league_id);

  return v_row;
end;
$$;

-- ---- 5. A tournament squad ---------------------------------------------------------------------

-- Re-created. Change: outside EFEK every player, starter or sub, has Premium
-- (squad_not_premium); register_team_for_tournament, set_tournament_squad and
-- admin_set_squad all go through here.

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
  -- Premium to play (Panos, 7 December); EFEK stays free.
  if not v_tournament.efek and exists (
    select 1 from public.profiles p
    where p.id = any (v_squad || coalesce(p_subs, '{}')) and not p.is_premium
  ) then
    raise exception 'squad_not_premium';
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

-- ---- 6. Joining a team ---------------------------------------------------------------------------

-- Re-created. Change: a player without Premium can't join a team that plays
-- in a Premium competition (premium_required_to_join_team); the invite can
-- still be sent.
CREATE OR REPLACE FUNCTION public.accept_invite(p_invite_id uuid, p_method text DEFAULT NULL)
 RETURNS public.invites
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_invite public.invites;
  v_booking public.venue_bookings;
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_team public.teams;
  v_side text;
  v_share public.booking_payment_shares;
  v_cash record;
  v_efek public.tournaments;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  -- S20A (b): a booking invite locks its booking first, so two players
  -- accepting the last spot at once queue on the booking.
  select * into v_invite from public.invites where id = p_invite_id;
  if v_invite.kind = 'booking' then
    perform 1 from public.venue_bookings where id = v_invite.booking_id for update;
  end if;
  select * into v_invite from public.invites where id = p_invite_id for update;
  if v_invite.id is null or v_invite.invited_profile_id <> auth.uid() then
    raise exception 'not_your_invite';
  end if;
  -- S20A (b): an invite that expired at kickoff.
  if v_invite.status = 'expired' then
    raise exception 'invite_expired';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_pending';
  end if;

  if v_invite.kind = 'team' then
    -- Lock the team so two acceptances can't both take its last place.
    select * into v_team from public.teams where id = v_invite.team_id for update;
    -- S20A: a deleted team, a block or an adult-minor pair (A4).
    if v_team.deleted_at is not null then
      raise exception 'team_deleted';
    end if;
    if public.blocked_between(auth.uid(), v_invite.invited_by) then
      raise exception 'blocked';
    end if;
    if not public.age_pair_allowed(auth.uid(), v_invite.invited_by) then
      raise exception 'age_pair_refused';
    end if;
    -- E1 decision 5: one EFEK team per player in a tournament.
    v_efek := public.efek_team_tournament(v_invite.team_id);
    if v_efek.id is not null and public.efek_in_squad(v_efek.id, auth.uid()) then
      raise exception 'already_in_efek_team';
    end if;
    -- Premium to play (Panos, 7 December).
    if not exists (select 1 from public.profiles where id = auth.uid() and is_premium)
       and public.team_in_premium_competition(v_invite.team_id) then
      raise exception 'premium_required_to_join_team';
    end if;
    if not public.team_has_room(v_invite.team_id, v_invite.team_role, v_invite.id) then
      raise exception 'team_full';
    end if;
    insert into public.team_members (team_id, profile_id, role)
    values (v_invite.team_id, auth.uid(), v_invite.team_role)
    on conflict (team_id, profile_id) do nothing;
    -- E1 decisions 5 and 9: in the EFEK squad at once, and the captain is told.
    if v_efek.id is not null then
      perform public.efek_squad_add(v_efek.id, v_invite.team_id, auth.uid(), auth.uid());
      perform public.efek_tell_captain(v_invite.team_id, auth.uid(), 'team_invite_accepted');
    end if;
  else
    if p_method is not null and p_method not in ('card', 'cash') then
      raise exception 'invalid_method';
    end if;
    select * into v_booking from public.venue_bookings where id = v_invite.booking_id for update;
    -- A walk-in or phone booking is never an app booking.
    if v_booking.booking_type = 'counter' then
      raise exception 'counter_booking';
    end if;
    if v_booking.status = 'cancelled' then
      raise exception 'booking_cancelled';
    end if;
    -- S20A (b): player invites close at kickoff.
    -- (booking_invites_expire_due marks it expired; here the caller is told.)
    if v_booking.booking_kind is not null and now() >= public.booking_invite_closes_at(v_booking) then
      raise exception 'invite_expired';
    end if;
    if v_booking.booking_day < v_now::date
       or (v_booking.booking_day = v_now::date and v_booking.start_time <= v_now::time) then
      raise exception 'slot_in_past';
    end if;
    perform public.assert_venue_live(v_booking.venue_id);

    -- B1c: on a half pitch a player joins the side of the captain who
    -- invited him (a captain of both sides fills side A first).
    v_side := public.booking_invite_side_of(v_booking, v_invite.invited_by);
    -- S20A (b): the spot is taken now, or "This game is full" and the
    -- invite stays pending (nothing here is saved).
    if v_booking.booking_kind is not null and public.booking_side_room(v_booking.id, v_side) <= 0 then
      raise exception 'booking_full';
    end if;
    -- A lapsed player invited again: his old share comes back (section 5).
    if not public.booking_invite_revive_share(v_booking.id, auth.uid(), v_side) then
      if v_booking.booking_kind = 'half' then
        perform public.add_booking_side_share_internal(v_invite.booking_id, auth.uid(), v_side);
      else
        perform public.add_booking_share_internal(v_invite.booking_id, auth.uid());
      end if;
    end if;

    select * into v_share from public.booking_payment_shares
    where booking_id = v_booking.id and profile_id = auth.uid() for update;
    if v_booking.booking_kind is not null
       and (v_share.id is null or v_share.status in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
      raise exception 'booking_full';
    end if;

    if v_booking.booking_kind is not null and v_share.status = 'pending' then
      if p_method = 'cash' then
        -- Section 1 (Panos, 27 November): cash on a whole pitch in Pay for
        -- myself, with the same 15 minutes for his €0.80 step.
        if not public.booking_cash_allowed(v_booking) then
          raise exception 'cash_whole_pitch_only';
        end if;
        if public.profile_has_debt(auth.uid()) then
          raise exception 'player_in_debt';
        end if;
        select * into v_cash from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          false, exists (select 1 from public.profiles where id = auth.uid() and is_premium), 'cash');
        update public.booking_payment_shares
        set payment_method = 'cash', amount_cents = v_cash.card_cents, pitch_cents = v_cash.pitch_cents,
            fee_cents = v_cash.fee_cents, cash_cents = v_cash.cash_cents
        where id = v_share.id;
      end if;
      -- Card or cash: 15 minutes, or kickoff if that comes first.
      update public.booking_payment_shares set pay_by = public.booking_player_pay_by(v_booking, now())
      where id = v_share.id;
    end if;
  end if;

  update public.invites set status = 'accepted', responded_at = now()
  where id = p_invite_id
  returning * into v_invite;
  return v_invite;
end;
$function$;

-- ---- 7. Who plays: the syncs --------------------------------------------------------------------

-- Re-created. Change: only members who may play (premium_eligible now) are on
-- the match; the others are left off but stay in the team.
create or replace function public.league_match_sync_players(p_match_id uuid, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_team_a uuid;
  v_team_b uuid;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found or v_match.league_fixture_id is null
     or (not p_force and (v_match.status <> 'scheduled' or now() >= v_match.kickoff_at)) then
    return;
  end if;
  select team_id into v_team_a from public.match_sides where match_id = p_match_id and side = 'a';
  select team_id into v_team_b from public.match_sides where match_id = p_match_id and side = 'b';

  update public.match_sides ms
  set captain_profile_id = (select tm.profile_id from public.team_members tm
                            where tm.team_id = ms.team_id and tm.role = 'captain'
                            order by tm.joined_at, tm.id limit 1),
      label = coalesce((select t.name from public.teams t where t.id = ms.team_id), ms.label)
  where ms.match_id = p_match_id;

  insert into public.match_players (match_id, profile_id, side)
  select p_match_id, x.profile_id, x.side
  from (
    select distinct on (tm.profile_id) tm.profile_id,
           case when tm.team_id = v_team_a then 'a' else 'b' end as side
    from public.team_members tm
    where tm.team_id in (v_team_a, v_team_b) and tm.profile_id is not null
      and public.premium_eligible(tm.profile_id, now())
    order by tm.profile_id, (tm.team_id = v_team_a) desc
  ) x
  on conflict (match_id, profile_id) where profile_id is not null
  do update set side = excluded.side, left_at = null;

  update public.match_players mp
  set left_at = now()
  where mp.match_id = p_match_id
    and mp.profile_id is not null
    and mp.left_at is null
    and not exists (select 1 from public.team_members tm
                    where tm.team_id in (v_team_a, v_team_b) and tm.profile_id = mp.profile_id
                      and public.premium_eligible(tm.profile_id, now()));
end;
$$;

-- Re-created. Change: outside EFEK, only squad players who may play
-- (premium_eligible now) are on the match; the others stay in the squad.
create or replace function public.tournament_match_sync_players(p_match_id uuid, p_force boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
  v_tournament uuid;
  v_efek boolean;
  v_team_a uuid;
  v_team_b uuid;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found or v_match.tournament_fixture_id is null
     or (not p_force and (v_match.status <> 'scheduled' or now() >= v_match.kickoff_at)) then
    return;
  end if;
  select f.tournament_id, t.efek into v_tournament, v_efek
  from public.tournament_fixtures f join public.tournaments t on t.id = f.tournament_id
  where f.id = v_match.tournament_fixture_id;
  select team_id into v_team_a from public.match_sides where match_id = p_match_id and side = 'a';
  select team_id into v_team_b from public.match_sides where match_id = p_match_id and side = 'b';

  update public.match_sides ms
  set captain_profile_id = public.tournament_team_captain(ms.team_id),
      label = coalesce((select t.name from public.teams t where t.id = ms.team_id), ms.label)
  where ms.match_id = p_match_id;

  insert into public.match_players (match_id, profile_id, side)
  select p_match_id, s.profile_id, case when s.team_id = v_team_a then 'a' else 'b' end
  from public.tournament_squads s
  where s.tournament_id = v_tournament and s.team_id in (v_team_a, v_team_b)
    and (v_efek or public.premium_eligible(s.profile_id, now()))
  on conflict (match_id, profile_id) where profile_id is not null
  do update set side = excluded.side, left_at = null;

  update public.match_players mp
  set left_at = now()
  where mp.match_id = p_match_id
    and mp.profile_id is not null
    and mp.left_at is null
    and not exists (select 1 from public.tournament_squads s
                    where s.tournament_id = v_tournament and s.team_id in (v_team_a, v_team_b)
                      and s.profile_id = mp.profile_id
                      and (v_efek or public.premium_eligible(s.profile_id, now())));
end;
$$;

-- ---- 8. Forfeit reason ----------------------------------------------------------------------------

-- Re-created. Change: not_premium is a reason too.
create or replace function public.record_match_forfeit(p_match_id uuid, p_side text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
begin
  if p_side is null or p_side not in ('a', 'b') then
    raise exception 'invalid_side';
  end if;
  if p_reason is null or p_reason not in ('pulled_out', 'no_show', 'not_premium') then
    raise exception 'invalid_reason';
  end if;
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  if v_match.status in ('confirmed', 'no_result', 'void') then
    raise exception 'match_closed';
  end if;

  update public.matches
  set status = 'confirmed', forfeit_side = p_side, forfeit_reason = p_reason,
      side_a_score = null, side_b_score = null,
      confirmed_via = 'forfeit', confirmed_at = now()
  where id = p_match_id;
end;
$$;

-- ---- 9. The tick ----------------------------------------------------------------------------------

-- The competition matches the tick looks at: league matches, and tournament
-- matches outside EFEK, with what decides who may play for each side.
create function public.competition_premium_matches()
returns table (match_id uuid, kickoff_at timestamptz, status text, is_league boolean, tournament_id uuid,
               fixture_id uuid, stage text, format text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.kickoff_at, m.status, true, null::uuid, m.league_fixture_id, null::text, l.format
  from public.matches m
  join public.league_fixtures lf on lf.id = m.league_fixture_id
  join public.leagues l on l.id = lf.league_id
  union all
  select m.id, m.kickoff_at, m.status, false, t.id, f.id, f.stage, t.format
  from public.matches m
  join public.tournament_fixtures f on f.id = m.tournament_fixture_id
  join public.tournaments t on t.id = f.tournament_id
  where not t.efek;
$$;

-- The players a side can field: its team's members (league) or its squad
-- (tournament), subs included.
create function public.competition_side_players(p_match_id uuid, p_side text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.profile_id
  from public.matches m
  join public.match_sides ms on ms.match_id = m.id and ms.side = p_side
  join public.team_members tm on tm.team_id = ms.team_id
  where m.id = p_match_id and m.league_fixture_id is not null and tm.profile_id is not null
  union
  select s.profile_id
  from public.matches m
  join public.match_sides ms on ms.match_id = m.id and ms.side = p_side
  join public.tournament_fixtures f on f.id = m.tournament_fixture_id
  join public.tournament_squads s on s.tournament_id = f.tournament_id and s.team_id = ms.team_id
  where m.id = p_match_id;
$$;

-- Every 15 minutes (cron, see the top). Returns what it did.
--   1. Before kickoff: re-syncs a match where someone's right to play changed
--      (his grace ran out, or he renewed).
--   2. From kickoff: a side with fewer players who may play (at kickoff) than
--      the format's starters. Only matches kicking off from
--      app_rules.premium_competition_from.
create function public.competition_premium_tick(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := (public.app_rules_now()).premium_competition_from;
  r record;
  v_need integer;
  v_short_a boolean;
  v_short_b boolean;
  v_label_a text;
  v_label_b text;
  v_captains uuid[];
  v_data jsonb;
  v_resynced integer := 0;
  v_forfeited integer := 0;
  v_alerted integer := 0;
begin
  -- 1. Re-sync.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at > p_now
      and exists (
        select 1 from public.match_sides ms, public.competition_side_players(c.match_id, ms.side) x(profile_id)
        where ms.match_id = c.match_id
          and public.premium_eligible(x.profile_id, p_now) <> exists (
            select 1 from public.match_players mp
            where mp.match_id = c.match_id and mp.profile_id = x.profile_id and mp.left_at is null))
  loop
    if r.is_league then
      perform public.league_match_sync_players(r.match_id);
    else
      perform public.tournament_match_sync_players(r.match_id);
    end if;
    v_resynced := v_resynced + 1;
  end loop;

  -- 2. Kickoff.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at <= p_now and c.kickoff_at >= v_from
      and (c.is_league or not exists (
        select 1 from public.admin_alerts a
        where a.kind = 'tournament_not_premium' and a.details ->> 'match_id' = c.match_id::text))
  loop
    v_need := public.tournament_starters(r.format);
    v_short_a := (select count(*) from public.competition_side_players(r.match_id, 'a') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    v_short_b := (select count(*) from public.competition_side_players(r.match_id, 'b') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    continue when not (v_short_a or v_short_b);
    -- League, both short: a double loss, not built yet (see the top).
    continue when r.is_league and v_short_a and v_short_b;

    select ms.label into v_label_a from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'a';
    select ms.label into v_label_b from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'b';
    select array_agg(ms.captain_profile_id) into v_captains from public.match_sides ms where ms.match_id = r.match_id;
    v_data := jsonb_build_object('matchId', r.match_id);

    if r.is_league then
      perform public.record_match_forfeit(r.match_id, case when v_short_a then 'a' else 'b' end, 'not_premium');
      perform public.tournament_notify(v_captains, 'competition_not_premium', 'Forfeit: not enough Premium players',
        format('%s didn''t have %s players with Premium at kickoff, so %s win by forfeit.',
               case when v_short_a then v_label_a else v_label_b end, v_need,
               case when v_short_a then v_label_b else v_label_a end),
        v_data);
      v_forfeited := v_forfeited + 1;
    else
      insert into public.admin_alerts (kind, details)
      values ('tournament_not_premium', jsonb_build_object(
        'match_id', r.match_id, 'fixture_id', r.fixture_id, 'tournament_id', r.tournament_id, 'stage', r.stage,
        'short_sides', to_jsonb(array_remove(array[case when v_short_a then 'a' end, case when v_short_b then 'b' end], null))));
      perform public.tournament_notify(v_captains, 'competition_not_premium', 'Not enough Premium players',
        case when v_short_a and v_short_b
             then 'Neither team had enough players with Premium at kickoff. The organiser will set the result.'
             else format('%s didn''t have %s players with Premium at kickoff. The organiser will set the result.',
                         case when v_short_a then v_label_a else v_label_b end, v_need)
        end,
        v_data || jsonb_build_object('tournamentId', r.tournament_id));
      v_alerted := v_alerted + 1;
    end if;
  end loop;

  return jsonb_build_object('resynced', v_resynced, 'forfeited', v_forfeited, 'alerted', v_alerted);
end;
$$;

-- ---- 10. Grants ------------------------------------------------------------------------------------

revoke all on function public.team_in_premium_competition(uuid) from public, anon, authenticated;
revoke all on function public.premium_eligible(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.league_format_open(text) from public, anon, authenticated;
revoke all on function public.premium_competition_names(uuid) from public, anon, authenticated;
revoke all on function public.profiles_premium_ended_notify() from public, anon, authenticated;
revoke all on function public.competition_premium_matches() from public, anon, authenticated;
revoke all on function public.competition_side_players(uuid, text) from public, anon, authenticated;
revoke all on function public.competition_premium_tick(timestamptz) from public, anon, authenticated;
grant execute on function public.team_in_premium_competition(uuid) to service_role;
grant execute on function public.premium_eligible(uuid, timestamptz) to service_role;
grant execute on function public.league_format_open(text) to service_role;
grant execute on function public.premium_competition_names(uuid) to service_role;
grant execute on function public.competition_premium_matches() to service_role;
grant execute on function public.competition_side_players(uuid, text) to service_role;
grant execute on function public.competition_premium_tick(timestamptz) to service_role;

revoke all on function public.competition_squad_not_premium(uuid, uuid) from public, anon;
grant execute on function public.competition_squad_not_premium(uuid, uuid) to authenticated, service_role;
