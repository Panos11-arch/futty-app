-- S20C: automatic opponent matching (decided by Panos, 22 November; scope
-- confirmed 29 November). It only fills side B of an existing half-pitch
-- Booking v2 booking whose side A team is set (S20A "Play as"). Spec 13's
-- opposition rules don't change: the booking's row lock, the 15 minutes to
-- pay or hold, Losers pay ("Accept Losers pay", the hold of twice the share),
-- invites closing 24 hours before kickoff, then the 24-hour choice.
--
--   1. Team level: the average personal level of the team's regulars (the
--      players who played most of its last 10 confirmed matches, as many as
--      the format has per side); fewer than 5 matches: the whole roster,
--      provisional. One decimal. A player with no level counts as 4.0 and
--      makes the level provisional (decided by Panos, 29 November).
--   2. "Looking for games": a captain switches it on with formats, cities or
--      venues, days and a time window (Cyprus time).
--   3. Find me an opponent (request_opponent): candidates within ±1 of side
--      A's level (±2 once widened), playing that format, free then and there,
--      not already playing, not in an open offer, never offered before for
--      this booking, no block between the rosters, youth only with youth
--      (anyone on the roster under 18 on today's Cyprus date) and adults
--      only with adults (decided by Panos, 29 November). Best first: closest level,
--      then closest power ranking points for the format, then the nearest
--      home city to the venue (a team with no city last). ONE offer at a time,
--      to both captains.
--   4. Both captains accept within 1 hour, never past the opposition deadline
--      (kickoff - 24 hours). The 30-minute window of the step text can never
--      apply (no offer is sent less than 24 hours before kickoff). Then side B
--      joins under Booking v2 (accept_opposition_internal, for side B's
--      captain) and pays or holds within 15 minutes, capped at the deadline.
--      A decline, an expiry or a lapse offers the next candidate.
--   5. One booking, one side B: whichever path completes first (offer, invite,
--      public post) takes it; a trigger on booking_sides closes the other open
--      offers with "Opposition found" and never raises. If side B then lapses
--      or cancels before the deadline, the search resumes.
--   6. Browse teams: teams looking for games, any level. A challenge is the
--      existing opposition invite (invite_opposition), nothing new.
--   7. opponent_matching_tick (in match_jobs_tick): expiries, completions, the
--      deadline lapse, and retrying searches (new teams that switched on
--      Looking for games are picked up). Idempotent. An error in it only
--      raises a warning; the other match jobs still run.
--   8. Locks, in every function and trigger here: the booking, then the
--      search, then the offer, then the team locks (as accept_opposition and
--      the lapses already take the booking before the booking_sides
--      triggers). The job skips a booking someone else holds.
--   9. The captain calls check the caller's age first (assert_age_ok, A1/A2).
--
-- Re-created from their latest definitions (diffs in the PR):
--   accept_opposition_internal  20261124110000_pay_b1d_losers_pay.sql
--                               (new p_captain: dropped and created, the
--                               signature changes)
--   match_jobs_tick             20261127130200_match_s10a_tournament_play.sql

-- ---- 1. Tables -----------------------------------------------------------------------------

create table public.team_looking_for_games (
  team_id uuid primary key references public.teams (id) on delete cascade,
  enabled boolean not null default false,
  formats text[] not null default '{}',
  cities text[] not null default '{}',
  venue_ids uuid[] not null default '{}',
  days smallint[] not null default '{}',
  time_from time not null default '00:00',
  time_to time not null default '24:00',
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint team_looking_for_games_window check (time_from < time_to)
);

comment on table public.team_looking_for_games is
  'S20C: a team''s "Looking for games" settings. Empty cities and venues mean anywhere. Days are ISO weekdays; the window is Cyprus local time.';

alter table public.team_looking_for_games enable row level security;
create policy "Team members read their team's looking for games" on public.team_looking_for_games
  for select to authenticated
  using (exists (select 1 from public.team_members tm
                 where tm.team_id = team_looking_for_games.team_id and tm.profile_id = (select auth.uid())));

-- The centre of each home city, for "nearest home city" (team city to venue).
create table public.city_centres (
  city text primary key,
  lat double precision not null,
  lng double precision not null
);

comment on table public.city_centres is
  'S20C: city centres for the "nearest home city" tie-break (a team''s home city to the venue).';

alter table public.city_centres enable row level security;
create policy "Everyone signed in reads city centres" on public.city_centres
  for select to authenticated using (true);

insert into public.city_centres (city, lat, lng) values
  ('Nicosia', 35.1856, 33.3823),
  ('Limassol', 34.6786, 33.0413),
  ('Larnaca', 34.9229, 33.6233),
  ('Paphos', 34.7720, 32.4297);

-- One search per booking. searching: looking for the next candidate;
-- offered: one offer is out; exhausted: none left (still retried by the job);
-- matched: an offer's side B joined; closed: opposition found another way,
-- the deadline passed, side A left.
create table public.opponent_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.venue_bookings (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  level_band smallint not null default 1 check (level_band in (1, 2)),
  status text not null default 'searching'
    check (status in ('searching', 'offered', 'exhausted', 'matched', 'closed')),
  closed_reason text,
  none_left_notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.opponent_requests enable row level security;
create policy "Side A's captain reads his search" on public.opponent_requests
  for select to authenticated
  using (exists (select 1 from public.booking_sides s
                 where s.booking_id = opponent_requests.booking_id and s.side = 'a'
                   and s.captain_id = (select auth.uid())));

create table public.opponent_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.opponent_requests (id) on delete cascade,
  booking_id uuid not null references public.venue_bookings (id) on delete cascade,
  team_a_id uuid not null references public.teams (id) on delete cascade,
  team_b_id uuid not null references public.teams (id) on delete cascade,
  captain_a_id uuid not null references public.profiles (id) on delete cascade,
  level_a numeric(3, 1),
  level_b numeric(3, 1),
  expires_at timestamptz not null,
  a_accepted_at timestamptz,
  b_accepted_at timestamptz,
  b_accepted_by uuid references public.profiles (id) on delete set null,
  b_mode text check (b_mode in ('pay_all', 'each_pays_responsible')),
  b_losers_pay boolean not null default false,
  status text not null default 'open'
    check (status in ('open', 'agreed', 'completed', 'declined', 'expired', 'lapsed', 'closed')),
  closed_reason text,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  -- A declined, expired or lapsed pair is never offered again for this booking.
  constraint opponent_offers_pair unique (booking_id, team_b_id)
);

create index opponent_offers_open_idx on public.opponent_offers (expires_at) where status = 'open';
create index opponent_offers_agreed_idx on public.opponent_offers (booking_id) where status = 'agreed';

alter table public.opponent_offers enable row level security;
create policy "Members of either team read the offer" on public.opponent_offers
  for select to authenticated
  using (exists (select 1 from public.team_members tm
                 where tm.team_id in (opponent_offers.team_a_id, opponent_offers.team_b_id)
                   and tm.profile_id = (select auth.uid())));

-- A team is in at most one open (or agreed, unpaid) offer at a time. The
-- primary key decides a race between two bookings offering the same team.
create table public.opponent_offer_locks (
  team_id uuid primary key references public.teams (id) on delete cascade,
  offer_id uuid not null references public.opponent_offers (id) on delete cascade
);

alter table public.opponent_offer_locks enable row level security;
-- No policies: service_role and the definer functions only.

insert into public.notification_types (type, always_sent) values
  ('opponent_matched', false),
  ('opponent_pay_now', true),
  ('opponent_none_left', false),
  ('opponent_search_resumed', false)
on conflict (type) do nothing;

-- ---- 2. accept_opposition_internal, for side B's captain -------------------------------------

-- As in 20261124110000_pay_b1d_losers_pay.sql, plus S20C: p_captain is side
-- B's captain (default: the caller), so the server accepts for him when side
-- A's captain is the second to accept an offer. Dropped and created: the
-- signature changes, and create or replace would leave the old one as an
-- overload.
drop function public.accept_opposition_internal(uuid, uuid, text, boolean);
create function public.accept_opposition_internal(p_booking_id uuid, p_team_id uuid, p_mode text,
                                                   p_losers_pay boolean default false,
                                                   p_captain uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_captain uuid := coalesce(p_captain, auth.uid());
  v_booking public.venue_bookings;
  v_error text;
  v_premium boolean;
  v_half integer;
  v_players integer;
  v_money record;
  v_share_id uuid;
  v_name text;
begin
  if p_mode = 'cash' then
    raise exception 'cash_whole_pitch_only';
  elsif p_mode = 'each_pays_own_spot' then
    raise exception 'just_my_spot_removed';
  elsif p_mode = 'gipedo_pano' then
    raise exception 'losers_pay_needs_way_to_pay';  -- B1d: side B keeps its own way to pay
  elsif p_mode is null or p_mode not in ('pay_all', 'each_pays_responsible') then
    raise exception 'invalid_payment_mode';
  end if;
  if v_captain is null then
    raise exception 'not_authenticated';
  end if;

  -- The booking's row lock: of two captains accepting at once, the second
  -- waits here and then finds side B taken.
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  -- B1d: side B sees Losers pay and accepts it; there's no way to accept without it.
  if v_booking.losers_pay and not coalesce(p_losers_pay, false) then
    raise exception 'accept_losers_pay';
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = v_booking.id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  if exists (select 1 from public.booking_payment_shares s
             where s.booking_id = v_booking.id and s.profile_id = v_captain
               and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
    raise exception 'already_in_booking';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);

  v_premium := exists (select 1 from public.profiles where id = v_captain and is_premium);
  v_half := v_booking.amount_cents / 2;   -- rounded down: Futty absorbs an odd cent
  v_players := v_booking.capacity / 2;
  insert into public.booking_sides (booking_id, side, captain_id, payment_mode, pitch_cents, players, accepted_at, team_id, paid_at)
  values (v_booking.id, 'b', v_captain, p_mode, v_half, v_players, now(), p_team_id,
          case when v_half = 0 then now() end);

  if v_half > 0 then
    if v_booking.losers_pay then
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_money
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, p_mode, true, v_premium) x;
    else
      select * into v_money from public.money_share(v_half, v_players, p_mode, true, v_premium, 'card');
    end if;
    -- A captain whose earlier acceptance lapsed has a cancelled share here:
    -- it starts again, keeping the intent it replaced (as offer_opposition).
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, side, gipedo_side)
    values
      (v_booking.id, v_captain, v_money.card_cents, v_money.pitch_cents, v_money.fee_cents, 0, false, 'pending', 'b',
       case when v_booking.losers_pay then 'b' end)
    on conflict (booking_id, profile_id) do update
      set amount_cents = excluded.amount_cents, pitch_cents = excluded.pitch_cents, fee_cents = excluded.fee_cents,
          cash_cents = 0, status = 'pending', side = 'b', gipedo_side = excluded.gipedo_side, created_at = now(),
          replaced_intent_ids = case
            when public.booking_payment_shares.stripe_payment_intent_id is null then public.booking_payment_shares.replaced_intent_ids
            else array_append(public.booking_payment_shares.replaced_intent_ids,
                              public.booking_payment_shares.stripe_payment_intent_id) end,
          stripe_payment_intent_id = null, stripe_setup_intent_id = null, payment_method = 'card',
          credit_cents = 0, held_at = null, capture_due_at = null
    returning id into v_share_id;

    -- Pay for myself: he covers his side's unpaid spots, his side's half
    -- (decided 23 November).
    if p_mode = 'each_pays_responsible' and v_booking.losers_pay then
      perform public.losers_pay_add_guarantee(v_booking.id, v_captain);
    elsif p_mode = 'each_pays_responsible' then
      insert into public.booking_guarantees (booking_id, profile_id, amount_cents, hold_due_at)
      values (v_booking.id, v_captain, v_half,
              public.money_guarantee_hold_due_at(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time)))
      on conflict (booking_id, profile_id) do update
        set amount_cents = excluded.amount_cents, hold_due_at = excluded.hold_due_at, status = 'awaiting_card',
            stripe_customer_id = null, stripe_payment_method_id = null, stripe_payment_intent_id = null,
            attempts = 0, next_attempt_at = null, last_error = null, failure_notified_at = null, held_at = null;
    end if;
  end if;

  -- B1e: a public opposition post for this booking is matched.
  update public.squad_posts set status = 'matched'
  where venue_booking_id = v_booking.id and type = 'opposition' and status = 'open';

  select coalesce(username, full_name, 'A captain') into v_name from public.profiles where id = v_captain;
  perform public.send_notification(v_booking.created_by, 'opposition_found', jsonb_build_object(
    'title', 'Opposition found',
    'body', format('%s accepted your invite for %s.', v_name, public.booking_label(v_booking)),
    'bookingId', v_booking.id));

  return jsonb_build_object(
    'booking_id', v_booking.id, 'side', 'b', 'share_id', v_share_id, 'payment_mode', p_mode,
    'amount_cents', coalesce(v_money.card_cents, 0),
    'pay_by', public.money_payment_window_ends_at(now()));
end;
$$;

-- ---- 3. Helpers (internal) -------------------------------------------------------------------

-- How long both captains have to answer an offer (S20C: 1 hour), before the
-- opposition deadline caps it.
create function public.opponent_offer_window()
returns interval language sql immutable set search_path = '' as $$ select interval '1 hour' $$;

-- The opposition deadline: invites (and offers) close 24 hours before kickoff.
create function public.opponent_deadline(p_booking public.venue_bookings)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - public.rule_gipedo_opponent_lead();
$$;

-- Great-circle distance in km.
create function public.opponent_distance_km(p_lat1 double precision, p_lng1 double precision,
                                            p_lat2 double precision, p_lng2 double precision)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select 6371 * 2 * asin(sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lng2 - p_lng1) / 2), 2)));
$$;

-- Players per side for a format ('5-a-side' -> 5).
create function public.opponent_format_players(p_format text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_format ~ '^[0-9]+-a-side$' then split_part(p_format, '-', 1)::integer end;
$$;

-- A team's captains (who answer for it).
create function public.opponent_team_captains(p_team_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.profile_id from public.team_members tm
  where tm.team_id = p_team_id and tm.role = 'captain' and tm.profile_id is not null;
$$;

-- A team's level for a format: the average personal level of its regulars,
-- one decimal. Regulars: the players who played most of its last 10
-- confirmed matches (the players form counts), as many as the format has
-- per side; fewer than 5 matches: everyone on the roster, provisional.
-- A player with no level yet counts as 4.0 (app_rules.level_default; spec
-- 05, "A player with no answers starts at 4.0") and makes the team level
-- provisional (decided by Panos, 29 November). Null for an empty roster.
create function public.team_level(p_team_id uuid, p_format text)
returns table (level numeric, provisional boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n integer := public.opponent_format_players(p_format);
  v_matches integer;
  v_default numeric := (public.app_rules_now()).level_default;
begin
  if v_n is null then
    raise exception 'invalid_format';
  end if;
  select count(*) into v_matches from public.match_form_sides s where s.team_id = p_team_id;
  if v_matches < 5 then
    return query
      select round(avg(coalesce(pl.level, v_default)), 1), true
      from public.team_members tm
      left join public.player_levels pl on pl.profile_id = tm.profile_id
      where tm.team_id = p_team_id and tm.profile_id is not null;
  else
    return query
      with last10 as (
        select s.match_id from public.match_form_sides s
        where s.team_id = p_team_id
        order by s.kickoff_at desc, s.match_id
        limit 10
      ), regulars as (
        select fp.profile_id from public.match_form_players fp
        where fp.team_id = p_team_id and fp.match_id in (select l.match_id from last10 l)
        group by fp.profile_id
        order by count(*) desc, max(fp.kickoff_at) desc, fp.profile_id
        limit v_n
      )
      select round(avg(coalesce(pl.level, v_default)), 1), coalesce(bool_or(pl.profile_id is null), false)
      from regulars r
      left join public.player_levels pl on pl.profile_id = r.profile_id;
  end if;
end;
$$;

-- Whether a team is youth: anyone on its roster is under 18 on today's
-- Cyprus date (is_minor, A3). The roster is team_members, as everywhere in
-- S20A and S20C: accepted members only; pending team invites live in
-- public.invites and don't count. A roster member with no date of birth
-- makes the team youth, as ads already treat no date of birth as under age
-- (my_ad_settings' under_age). A deleted account on the roster doesn't count,
-- so one deleted player can't make a team youth for ever. Automatic matching
-- keeps youth and adult teams apart (decided by Panos, 29 November; no date
-- of birth decided by Dimitris, 29 November, Panos to confirm).
create function public.team_is_youth(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.team_members tm
                 join public.profiles p on p.id = tm.profile_id
                 where tm.team_id = p_team_id
                   and not public.profile_is_deleted(tm.profile_id)
                   and (p.date_of_birth is null or public.is_minor_dob(p.date_of_birth)));
$$;

-- Frees the team locks an offer holds.
create function public.opponent_free_locks(p_offer_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.opponent_offer_locks where offer_id = p_offer_id;
$$;

-- The teams that could be offered for a request, best first.
create function public.opponent_candidates(p_booking_id uuid, p_band integer)
returns table (candidate_team_id uuid, candidate_level numeric, level_gap numeric, points_gap numeric,
               distance_km double precision)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_level numeric;
  v_points numeric;
  v_kickoff timestamptz;
  v_end timestamptz;
  v_city text;
  v_lat double precision;
  v_lng double precision;
  v_dow integer;
  v_youth boolean;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_side_a from public.booking_sides where booking_id = p_booking_id and side = 'a';
  if v_booking.id is null or v_side_a.team_id is null then
    return;
  end if;
  select l.level into v_level from public.team_level(v_side_a.team_id, v_booking.format) l;
  if v_level is null then
    return;
  end if;
  v_youth := public.team_is_youth(v_side_a.team_id);
  v_points := public.power_ranking_points(v_side_a.team_id, v_booking.format);
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_end := (v_booking.booking_day + v_booking.end_time) at time zone 'Asia/Nicosia';
  v_dow := extract(isodow from v_booking.booking_day)::integer;
  select v.city, coalesce(v.latitude, c.lat), coalesce(v.longitude, c.lng) into v_city, v_lat, v_lng
  from public.venues v left join public.city_centres c on c.city = v.city
  where v.id = v_booking.venue_id;

  return query
    with cand as (
      select t.id, t.city
      from public.team_looking_for_games g
      join public.teams t on t.id = g.team_id and t.deleted_at is null
      where g.enabled
        and t.id <> v_side_a.team_id
        and v_booking.format = any (g.formats)
        and v_dow = any (g.days)
        and v_booking.start_time >= g.time_from and v_booking.end_time <= g.time_to
        and ((cardinality(g.cities) = 0 and cardinality(g.venue_ids) = 0)
             or v_booking.venue_id = any (g.venue_ids) or v_city = any (g.cities))
        -- Youth plays youth, adults play adults.
        and public.team_is_youth(t.id) = v_youth
        -- In no other open offer, never offered before for this booking.
        and not exists (select 1 from public.opponent_offer_locks k where k.team_id = t.id)
        and not exists (select 1 from public.opponent_offers o where o.booking_id = p_booking_id and o.team_b_id = t.id)
        -- A captain who can answer and isn't in the booking already.
        and exists (select 1 from public.team_members tm
                    where tm.team_id = t.id and tm.role = 'captain' and tm.profile_id is not null
                      and not exists (select 1 from public.booking_payment_shares s
                                      where s.booking_id = p_booking_id and s.profile_id = tm.profile_id
                                        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')))
        -- Not already playing then.
        and not exists (select 1 from public.booking_sides bs
                        join public.venue_bookings vb on vb.id = bs.booking_id
                        where bs.team_id = t.id and bs.left_at is null and vb.id <> p_booking_id
                          and vb.status <> 'cancelled'
                          and public.booking_kickoff_at(vb.booking_day, vb.start_time) < v_end
                          and ((vb.booking_day + vb.end_time) at time zone 'Asia/Nicosia') > v_kickoff)
        and not exists (select 1 from public.matches m
                        join public.match_sides ms on ms.match_id = m.id
                        where ms.team_id = t.id and m.status = 'scheduled'
                          and m.booking_id is distinct from p_booking_id
                          and m.kickoff_at < v_end and m.ends_at > v_kickoff)
        -- Blocked players' teams are never matched.
        and not exists (select 1 from public.team_members y
                        where y.team_id = t.id and y.profile_id is not null
                          and (public.blocked_between(v_side_a.captain_id, y.profile_id)
                               or exists (select 1 from public.team_members x
                                          where x.team_id = v_side_a.team_id and x.profile_id is not null
                                            and public.blocked_between(x.profile_id, y.profile_id))))
    ), scored as (
      select c.id, l.level as lvl,
             abs(l.level - v_level) as lgap,
             abs(public.power_ranking_points(c.id, v_booking.format) - v_points) as pgap,
             case when cc.city is null or v_lat is null then null
                  else public.opponent_distance_km(cc.lat, cc.lng, v_lat, v_lng) end as km
      from cand c
      cross join lateral public.team_level(c.id, v_booking.format) l
      left join public.city_centres cc on cc.city = c.city
    )
    select s.id, s.lvl, s.lgap, s.pgap, s.km
    from scored s
    where s.lvl is not null and s.lgap <= p_band
    order by s.lgap, s.pgap, s.km nulls last, s.id;
end;
$$;

-- Offers the next candidate for a search, if it's searching and nothing is
-- out. Returns the new offer, or null (none left, waiting, or closed). One
-- "none left" notice per search.
create function public.opponent_offer_next(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.opponent_requests;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_error text;
  v_cand record;
  v_offer public.opponent_offers;
  v_name_a text;
  v_name_b text;
  v_captain uuid;
  v_booking_id uuid;
begin
  -- Lock order (every S20C function): the booking, the search, the offer,
  -- the team locks, as accept_opposition and the lapses take the booking
  -- before the booking_sides triggers touch the search.
  select booking_id into v_booking_id from public.opponent_requests where id = p_request_id;
  if v_booking_id is null then
    return null;
  end if;
  select * into v_booking from public.venue_bookings where id = v_booking_id for update;
  select * into v_req from public.opponent_requests where id = p_request_id for update;
  if v_req.id is null or v_req.status not in ('searching', 'exhausted') then
    return null;
  end if;
  select * into v_side_a from public.booking_sides where booking_id = v_req.booking_id and side = 'a';
  v_error := public.opposition_open_error(v_booking);
  if v_error is null and exists (select 1 from public.booking_sides s where s.booking_id = v_booking.id and s.side = 'b') then
    v_error := 'opposition_found';
  end if;
  if v_error is null and v_side_a.team_id is null then
    v_error := 'no_side_a_team';
  end if;
  if v_error is not null then
    update public.opponent_requests set status = 'closed', closed_reason = v_error, updated_at = now()
    where id = v_req.id;
    return null;
  end if;
  -- Side A's team is in another open offer: wait for it (the job retries).
  if exists (select 1 from public.opponent_offer_locks k where k.team_id = v_side_a.team_id) then
    return null;
  end if;

  for v_cand in select * from public.opponent_candidates(v_booking.id, v_req.level_band) loop
    begin
      insert into public.opponent_offers (request_id, booking_id, team_a_id, team_b_id, captain_a_id, level_a, level_b,
                                          expires_at)
      values (v_req.id, v_booking.id, v_side_a.team_id, v_cand.candidate_team_id, v_side_a.captain_id,
              (select l.level from public.team_level(v_side_a.team_id, v_booking.format) l), v_cand.candidate_level,
              least(now() + public.opponent_offer_window(), public.opponent_deadline(v_booking)))
      returning * into v_offer;
      insert into public.opponent_offer_locks (team_id, offer_id)
      values (v_side_a.team_id, v_offer.id), (v_cand.candidate_team_id, v_offer.id);
      exit;
    exception when unique_violation then
      -- Another booking locked one of the teams first: try the next one.
      v_offer := null;
    end;
  end loop;

  if v_offer.id is null then
    update public.opponent_requests set status = 'exhausted', updated_at = now(),
                                        none_left_notified_at = coalesce(none_left_notified_at, now())
    where id = v_req.id;
    if v_req.none_left_notified_at is null then
      perform public.send_notification(v_side_a.captain_id, 'opponent_none_left', jsonb_build_object(
        'title', 'No opponent yet',
        'body', 'No team at your level is free yet. We''re still looking.',
        'bookingId', v_booking.id));
    end if;
    return null;
  end if;

  update public.opponent_requests set status = 'offered', updated_at = now() where id = v_req.id;
  select name into v_name_a from public.teams where id = v_offer.team_a_id;
  select name into v_name_b from public.teams where id = v_offer.team_b_id;
  for v_captain in
    select v_offer.captain_a_id
    union
    select c from public.opponent_team_captains(v_offer.team_b_id) c
  loop
    perform public.send_notification(v_captain, 'opponent_matched', jsonb_build_object(
      'title', 'You''ve been matched',
      'body', format('%s v %s at %s.', v_name_a, v_name_b, public.booking_label(v_booking)),
      'bookingId', v_booking.id, 'offerId', v_offer.id));
  end loop;
  return v_offer.id;
end;
$$;

-- Lapses an offer's side B that hasn't paid or held by the opposition
-- deadline, as booking_side_b_lapse_due does after 15 minutes
-- (20261123220000_pay_b1e_publish.sql). Returns whether it lapsed.
create function public.opponent_lapse_side_b(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_share public.booking_payment_shares;
  v_name text;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_side from public.booking_sides where booking_id = p_booking_id and side = 'b' for update;
  if v_side.booking_id is null or v_side.paid_at is not null then
    return false;
  end if;

  select * into v_share from public.booking_payment_shares
  where booking_id = v_booking.id and profile_id = v_side.captain_id and side = 'b' and status = 'pending' for update;
  if v_share.id is not null then
    update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
    if v_share.stripe_payment_intent_id is not null then
      insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
      values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'side_b_lapsed')
      on conflict (stripe_intent_id) where status = 'pending' do nothing;
    end if;
  end if;
  update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
  where booking_id = v_booking.id and profile_id = v_side.captain_id and status in ('awaiting_card', 'scheduled', 'failed');
  delete from public.booking_sides where booking_id = v_booking.id and side = 'b';
  perform public.reopen_opposition_post(v_booking.id);

  select coalesce(username, full_name, 'Your opponent') into v_name from public.profiles where id = v_side.captain_id;
  perform public.send_notification(v_booking.created_by, 'opposition_lapsed', jsonb_build_object(
    'title', 'Your opponent didn''t pay',
    'body', format('%s didn''t pay before the opposition deadline for %s.', v_name, public.booking_label(v_booking)),
    'bookingId', v_booking.id));
  perform public.send_notification(v_side.captain_id, 'opposition_lapsed', jsonb_build_object(
    'title', 'Your place was released',
    'body', format('You didn''t pay before the opposition deadline for %s, so the place was released.',
                   public.booking_label(v_booking)),
    'bookingId', v_booking.id));
  return true;
end;
$$;

-- ---- 4. Triggers on booking_sides (never raise) ---------------------------------------------

-- Side B joined, by any path: every other open offer for the booking closes
-- with "Opposition found"; the search is matched (its own offer) or closed.
create function public.opponent_on_side_b_joined()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_own boolean;
  v_captain uuid;
begin
  begin
    v_own := exists (select 1 from public.opponent_offers o
                     where o.booking_id = new.booking_id and o.status = 'agreed'
                       and o.team_b_id is not distinct from new.team_id);
    update public.opponent_requests
    set status = case when v_own then 'matched' else 'closed' end,
        closed_reason = case when v_own then null else 'opposition_found' end,
        updated_at = now()
    where booking_id = new.booking_id and status in ('searching', 'offered', 'exhausted');

    select * into v_booking from public.venue_bookings where id = new.booking_id;
    for v_offer in
      update public.opponent_offers set status = 'closed', closed_reason = 'opposition_found', answered_at = now()
      where booking_id = new.booking_id and status = 'open'
      returning *
    loop
      perform public.opponent_free_locks(v_offer.id);
      for v_captain in select c from public.opponent_team_captains(v_offer.team_b_id) c loop
        perform public.send_notification(v_captain, 'opposition_found', jsonb_build_object(
          'title', 'Opposition found',
          'body', format('%s found an opponent another way.', public.booking_label(v_booking)),
          'bookingId', v_booking.id, 'offerId', v_offer.id));
      end loop;
    end loop;
  exception when others then
    -- Closing offers must never make an opposition accept fail.
    raise warning 'opponent_on_side_b_joined: %', sqlerrm;
  end;
  return null;
end;
$$;

-- A side left the booking (deleted row). Side B (a lapse, a cancel): an
-- agreed offer lapses (as a decline) and, before the deadline, the search
-- resumes and side A's captain is told. Side A: the search closes.
create function public.opponent_on_side_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_req public.opponent_requests;
begin
  begin
    -- The caller holds the booking; the search before the offers.
    perform 1 from public.opponent_requests where booking_id = old.booking_id for update;
    if old.side = 'b' then
      for v_offer in
        update public.opponent_offers set status = 'lapsed', closed_reason = 'side_b_removed', answered_at = now()
        where booking_id = old.booking_id and status = 'agreed'
        returning *
      loop
        perform public.opponent_free_locks(v_offer.id);
      end loop;

      select * into v_booking from public.venue_bookings where id = old.booking_id;
      select * into v_side_a from public.booking_sides where booking_id = old.booking_id and side = 'a';
      if v_booking.id is not null and v_side_a.team_id is not null
         and public.opposition_open_error(v_booking) is null then
        update public.opponent_requests
        set status = 'searching', closed_reason = null, updated_at = now()
        where booking_id = old.booking_id
          and (status = 'matched' or (status = 'closed' and closed_reason = 'opposition_found'))
        returning * into v_req;
        if v_req.id is not null then
          perform public.send_notification(v_side_a.captain_id, 'opponent_search_resumed', jsonb_build_object(
            'title', 'Looking again',
            'body', format('Your opponent for %s dropped out. We''re looking for another team.',
                           public.booking_label(v_booking)),
            'bookingId', v_booking.id));
          perform public.opponent_offer_next(v_req.id);
        end if;
      end if;
      -- Not reopened (past the deadline, booking cancelled): the search ends.
      update public.opponent_requests
      set status = 'closed', closed_reason = coalesce(public.opposition_open_error(v_booking), 'side_b_removed'),
          updated_at = now()
      where booking_id = old.booking_id and status = 'matched';
    elsif old.side = 'a' then
      for v_offer in
        update public.opponent_offers set status = 'closed', closed_reason = 'side_a_left', answered_at = now()
        where booking_id = old.booking_id and status in ('open', 'agreed')
        returning *
      loop
        perform public.opponent_free_locks(v_offer.id);
      end loop;
      update public.opponent_requests set status = 'closed', closed_reason = 'side_a_left', updated_at = now()
      where booking_id = old.booking_id and status <> 'closed';
    end if;
  exception when others then
    raise warning 'opponent_on_side_removed: %', sqlerrm;
  end;
  return null;
end;
$$;

create trigger booking_sides_opponent_joined
  after insert on public.booking_sides
  for each row when (new.side = 'b')
  execute function public.opponent_on_side_b_joined();

create trigger booking_sides_opponent_removed
  after delete on public.booking_sides
  for each row
  execute function public.opponent_on_side_removed();

-- ---- 5. Captain calls (signed in; each checks the caller) ------------------------------------

-- A captain's "Looking for games" settings.
create function public.set_looking_for_games(
  p_team_id uuid,
  p_enabled boolean,
  p_formats text[] default '{}',
  p_cities text[] default '{}',
  p_venue_ids uuid[] default '{}',
  p_days integer[] default '{}',
  p_time_from time default '00:00',
  p_time_to time default '24:00'
)
returns public.team_looking_for_games
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.team_looking_for_games;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if not exists (select 1 from public.teams t where t.id = p_team_id and t.deleted_at is null) then
    raise exception 'team_not_found';
  end if;
  if not public.is_team_captain(p_team_id, auth.uid()) then
    raise exception 'not_captain';
  end if;
  p_enabled := coalesce(p_enabled, false);
  p_formats := coalesce(p_formats, '{}');
  p_cities := coalesce(p_cities, '{}');
  p_venue_ids := coalesce(p_venue_ids, '{}');
  p_days := coalesce(p_days, '{}');
  if exists (select 1 from unnest(p_formats) f where public.opponent_format_players(f) is null
                                                  or f not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')) then
    raise exception 'invalid_format';
  end if;
  if exists (select 1 from unnest(p_days) d where d not between 1 and 7) then
    raise exception 'invalid_days';
  end if;
  if exists (select 1 from unnest(p_cities) c where not exists (select 1 from public.city_centres cc where cc.city = c)) then
    raise exception 'invalid_city';
  end if;
  if exists (select 1 from unnest(p_venue_ids) v where not exists (select 1 from public.venues x where x.id = v)) then
    raise exception 'invalid_venue';
  end if;
  if p_time_from is null or p_time_to is null or p_time_from >= p_time_to then
    raise exception 'invalid_time_window';
  end if;
  if p_enabled and (cardinality(p_formats) = 0 or cardinality(p_days) = 0) then
    raise exception 'looking_for_games_incomplete';
  end if;

  insert into public.team_looking_for_games (team_id, enabled, formats, cities, venue_ids, days, time_from, time_to,
                                             updated_by, updated_at)
  values (p_team_id, p_enabled, p_formats, p_cities, p_venue_ids, p_days::smallint[], p_time_from, p_time_to,
          auth.uid(), now())
  on conflict (team_id) do update
    set enabled = excluded.enabled, formats = excluded.formats, cities = excluded.cities,
        venue_ids = excluded.venue_ids, days = excluded.days, time_from = excluded.time_from,
        time_to = excluded.time_to, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_row;
  return v_row;
end;
$$;

-- Where a booking's search is, for side A's captain.
create function public.opponent_request_status(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.opponent_requests;
  v_offer public.opponent_offers;
begin
  if auth.uid() is null
     or not exists (select 1 from public.booking_sides s
                    where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  select * into v_req from public.opponent_requests where booking_id = p_booking_id;
  if v_req.id is null then
    return jsonb_build_object('status', 'none', 'booking_id', p_booking_id);
  end if;
  select * into v_offer from public.opponent_offers
  where request_id = v_req.id and status in ('open', 'agreed') order by created_at desc limit 1;
  return jsonb_build_object(
    'status', v_req.status, 'booking_id', p_booking_id, 'request_id', v_req.id, 'level_band', v_req.level_band,
    'closed_reason', v_req.closed_reason,
    'offer_id', v_offer.id, 'offer_status', v_offer.status, 'expires_at', v_offer.expires_at);
end;
$$;

-- Find me an opponent: side A's captain starts (or restarts) the search for
-- his half-pitch booking and the first offer goes out at once.
create function public.request_opponent(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_error text;
  v_req public.opponent_requests;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  select * into v_side_a from public.booking_sides where booking_id = p_booking_id and side = 'a';
  if v_side_a.captain_id is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  if v_side_a.team_id is null then
    raise exception 'no_side_a_team';
  end if;
  if not public.is_team_captain(v_side_a.team_id, auth.uid()) then
    raise exception 'not_team_captain';
  end if;

  insert into public.opponent_requests (booking_id, requested_by)
  values (p_booking_id, auth.uid())
  on conflict (booking_id) do update
    set status = case when public.opponent_requests.status = 'closed' then 'searching'
                      else public.opponent_requests.status end,
        closed_reason = case when public.opponent_requests.status = 'closed' then null
                             else public.opponent_requests.closed_reason end,
        none_left_notified_at = case when public.opponent_requests.status = 'closed' then null
                                     else public.opponent_requests.none_left_notified_at end,
        requested_by = excluded.requested_by, updated_at = now()
  returning * into v_req;
  perform public.opponent_offer_next(v_req.id);
  return public.opponent_request_status(p_booking_id);
end;
$$;

-- "Widen to ±2" after none was left at ±1.
create function public.widen_opponent_search(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.opponent_requests;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if not exists (select 1 from public.booking_sides s
                 where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  -- The booking, then the search.
  perform 1 from public.venue_bookings where id = p_booking_id for update;
  update public.opponent_requests set level_band = 2, updated_at = now()
  where booking_id = p_booking_id and status in ('searching', 'offered', 'exhausted')
  returning * into v_req;
  if v_req.id is null then
    raise exception 'no_search';
  end if;
  perform public.opponent_offer_next(v_req.id);
  return public.opponent_request_status(p_booking_id);
end;
$$;

-- A captain accepts or declines an offer. Side B's captain also gives side
-- B's way to pay (and accepts Losers pay). Once both have accepted, side B
-- joins under Booking v2 for side B's captain; he pays or holds within 15
-- minutes, never past the opposition deadline.
create function public.answer_opponent_offer(p_offer_id uuid, p_accept boolean, p_mode text default null,
                                             p_losers_pay boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_is_a boolean;
  v_is_b boolean;
  v_error text;
  v_result jsonb;
  v_deadline timestamptz;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_offer from public.opponent_offers where id = p_offer_id;
  if v_offer.id is null then
    raise exception 'offer_not_found';
  end if;
  -- The lock order of every S20C function: the booking, the search, the offer.
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id for update;
  perform 1 from public.opponent_requests where id = v_offer.request_id for update;
  select * into v_offer from public.opponent_offers where id = p_offer_id for update;

  v_is_a := v_offer.captain_a_id = auth.uid() and public.is_team_captain(v_offer.team_a_id, auth.uid());
  v_is_b := public.is_team_captain(v_offer.team_b_id, auth.uid());
  if not v_is_a and not v_is_b then
    if exists (select 1 from public.team_members tm
               where tm.team_id in (v_offer.team_a_id, v_offer.team_b_id) and tm.profile_id = auth.uid()) then
      raise exception 'not_captain';
    end if;
    raise exception 'offer_not_found';
  end if;
  if v_offer.status = 'closed' and v_offer.closed_reason = 'opposition_found' then
    raise exception 'opposition_found';
  end if;
  if v_offer.status <> 'open' then
    raise exception 'offer_closed';
  end if;
  if now() >= v_offer.expires_at then
    raise exception 'offer_expired';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  v_deadline := public.opponent_deadline(v_booking);

  if not coalesce(p_accept, false) then
    update public.opponent_offers
    set status = 'declined', answered_at = now(), closed_reason = case when v_is_b then 'declined_b' else 'declined_a' end
    where id = v_offer.id;
    perform public.opponent_free_locks(v_offer.id);
    update public.opponent_requests set status = 'searching', updated_at = now() where id = v_offer.request_id;
    perform public.opponent_offer_next(v_offer.request_id);
    return jsonb_build_object('status', 'declined', 'offer_id', v_offer.id);
  end if;

  if v_is_b and v_offer.b_accepted_at is null then
    if p_mode = 'cash' then
      raise exception 'cash_whole_pitch_only';
    elsif p_mode is null or p_mode not in ('pay_all', 'each_pays_responsible') then
      raise exception 'invalid_payment_mode';
    end if;
    if v_booking.losers_pay and not coalesce(p_losers_pay, false) then
      raise exception 'accept_losers_pay';
    end if;
    if exists (select 1 from public.booking_payment_shares s
               where s.booking_id = v_booking.id and s.profile_id = auth.uid()
                 and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
      raise exception 'already_in_booking';
    end if;
    update public.opponent_offers
    set b_accepted_at = now(), b_accepted_by = auth.uid(), b_mode = p_mode, b_losers_pay = coalesce(p_losers_pay, false)
    where id = v_offer.id
    returning * into v_offer;
  elsif v_is_a and v_offer.a_accepted_at is null then
    update public.opponent_offers set a_accepted_at = now() where id = v_offer.id returning * into v_offer;
  end if;

  if v_offer.a_accepted_at is null or v_offer.b_accepted_at is null then
    return jsonb_build_object('status', 'waiting', 'offer_id', v_offer.id);
  end if;

  -- Both accepted: agreed first, so the side B trigger keeps this offer.
  update public.opponent_offers set status = 'agreed', answered_at = now() where id = v_offer.id;
  v_result := public.accept_opposition_internal(v_booking.id, v_offer.team_b_id, v_offer.b_mode, v_offer.b_losers_pay,
                                                v_offer.b_accepted_by);
  v_result := v_result || jsonb_build_object(
    'pay_by', least((v_result ->> 'pay_by')::timestamptz, v_deadline));
  if auth.uid() = v_offer.b_accepted_by then
    return jsonb_build_object('status', 'agreed', 'offer_id', v_offer.id) || v_result;
  end if;
  -- Side A's captain accepted last: side B's captain pays now.
  perform public.send_notification(v_offer.b_accepted_by, 'opponent_pay_now', jsonb_build_object(
    'title', 'Pay to play',
    'body', format('Both captains accepted %s. Pay by %s.', public.booking_label(v_booking),
                   to_char((v_result ->> 'pay_by')::timestamptz at time zone 'Asia/Nicosia', 'HH24:MI')),
    'bookingId', v_booking.id, 'offerId', v_offer.id, 'shareId', v_result ->> 'share_id'));
  return jsonb_build_object('status', 'agreed', 'offer_id', v_offer.id, 'booking_id', v_booking.id);
end;
$$;

-- An offer as either captain (or a member of either team) sees it: both
-- teams, levels and ranks, the other team's last 5 and members (A5: a
-- minor's first name only), the game, each side's amount from the server,
-- and the answer-by time.
create function public.opponent_offer_detail(p_offer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_booking public.venue_bookings;
  v_side_a public.booking_sides;
  v_me text;
  v_other uuid;
  v_teams jsonb;
  v_amount integer;
  v_kind text;
  v_premium boolean;
begin
  select * into v_offer from public.opponent_offers where id = p_offer_id;
  if auth.uid() is null or v_offer.id is null
     or not exists (select 1 from public.team_members tm
                    where tm.team_id in (v_offer.team_a_id, v_offer.team_b_id) and tm.profile_id = auth.uid()) then
    raise exception 'offer_not_found';
  end if;
  select * into v_booking from public.venue_bookings where id = v_offer.booking_id;
  select * into v_side_a from public.booking_sides where booking_id = v_booking.id and side = 'a';
  v_me := case when exists (select 1 from public.team_members tm
                            where tm.team_id = v_offer.team_a_id and tm.profile_id = auth.uid()) then 'a' else 'b' end;
  v_other := case when v_me = 'a' then v_offer.team_b_id else v_offer.team_a_id end;

  -- Your share, from the money functions. Side B hasn't chosen how it pays:
  -- each player's pay-for-myself share (Losers pay: the hold). Side A: as
  -- side A pays.
  if v_me = 'b' or v_side_a.payment_mode = 'each_pays_responsible' then
    if v_booking.losers_pay then
      select x.card_cents into v_amount
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'each_pays_responsible', false, false) x;
      v_kind := 'losers_pay_hold';
    else
      select x.card_cents into v_amount
      from public.money_share(v_booking.amount_cents / 2, v_booking.capacity / 2, 'each_pays_responsible', false, false, 'card') x;
      v_kind := 'per_player';
    end if;
  else
    v_premium := exists (select 1 from public.profiles where id = v_side_a.captain_id and is_premium);
    if v_booking.losers_pay then
      select x.card_cents into v_amount
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'pay_all', true, v_premium) x;
      v_kind := 'losers_pay_hold';
    else
      select x.card_cents into v_amount
      from public.money_share(v_booking.amount_cents / 2, v_booking.capacity / 2, 'pay_all', true, v_premium, 'card') x;
      v_kind := 'captain_total';
    end if;
  end if;

  select jsonb_object_agg(x.side, x.team) into v_teams
  from (
    select s.side, jsonb_build_object(
             'id', t.id, 'name', t.name, 'kit_colour', t.kit_colour, 'city', t.city,
             'level', l.level, 'provisional', l.provisional,
             'rank', (select r.rank from public.power_ranking_standing(v_booking.format, now()) r where r.team_id = t.id)) as team
    from (values ('a', v_offer.team_a_id), ('b', v_offer.team_b_id)) s (side, team_id)
    join public.teams t on t.id = s.team_id
    cross join lateral public.team_level(t.id, v_booking.format) l
  ) x;

  return jsonb_build_object(
    'id', v_offer.id, 'status', v_offer.status, 'expires_at', v_offer.expires_at, 'my_side', v_me,
    'booking_id', v_booking.id,
    'kickoff_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
    'format', v_booking.format, 'losers_pay', v_booking.losers_pay,
    'venue_name', (select v.name from public.venues v where v.id = v_booking.venue_id),
    'pitch_names', coalesce((select jsonb_agg(p.name order by p.sort_order, p.name)
                             from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
                             where bp.booking_id = v_booking.id), '[]'::jsonb),
    'team_a', v_teams -> 'a', 'team_b', v_teams -> 'b',
    'other_form', coalesce((select jsonb_agg(f.result order by f.position)
                            from public.team_form f where f.team_id = v_other), '[]'::jsonb),
    'other_members', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', p.id,
                                 'name', case when public.name_hidden(p.id, p.date_of_birth)
                                              then public.minor_first_name(p.first_name, p.full_name)
                                              else coalesce(nullif(p.full_name, ''), p.username, 'Player') end)
                                 order by (tm.role = 'captain') desc, tm.joined_at, tm.id)
                               from public.team_members tm join public.profiles p on p.id = tm.profile_id
                               where tm.team_id = v_other), '[]'::jsonb),
    'your_share', jsonb_build_object('kind', v_kind, 'amount_cents', v_amount),
    'a_accepted', v_offer.a_accepted_at is not null, 'b_accepted', v_offer.b_accepted_at is not null,
    'can_answer', v_offer.status = 'open' and now() < v_offer.expires_at
                  and ((v_me = 'a' and v_offer.captain_a_id = auth.uid() and v_offer.a_accepted_at is null)
                       or (v_me = 'b' and public.is_team_captain(v_offer.team_b_id, auth.uid()) and v_offer.b_accepted_at is null)));
end;
$$;

-- The offers the caller should answer (or pay for), for the in-app pop-up.
create function public.my_open_opponent_offers()
returns table (offer_id uuid, booking_id uuid, expires_at timestamptz, my_side text, status text, answered boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.booking_id, o.expires_at,
         case when o.captain_a_id = auth.uid() then 'a' else 'b' end,
         o.status,
         case when o.captain_a_id = auth.uid() then o.a_accepted_at is not null else o.b_accepted_at is not null end
  from public.opponent_offers o
  where auth.uid() is not null
    and ((o.status = 'open' and o.expires_at > now()
          and (o.captain_a_id = auth.uid() or public.is_team_captain(o.team_b_id, auth.uid())))
         or (o.status = 'agreed' and o.b_accepted_by = auth.uid()
             and exists (select 1 from public.booking_sides s
                         where s.booking_id = o.booking_id and s.side = 'b' and s.paid_at is null)))
  order by o.expires_at;
$$;

-- Browse teams: teams looking for games, any level, with optional filters.
-- Not the caller's own teams, never a team with a player he's blocked (or
-- who blocked him).
create function public.browse_looking_teams(
  p_format text default null,
  p_city text default null,
  p_day integer default null,
  p_level_min numeric default null,
  p_level_max numeric default null
)
returns table (team_id uuid, name text, city text, kit_colour text, level numeric, provisional boolean,
               rank integer, formats text[], days smallint[], time_from time, time_to time)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_format is not null and public.opponent_format_players(p_format) is null then
    raise exception 'invalid_format';
  end if;
  return query
    select t.id, t.name, t.city, t.kit_colour, l.level, l.provisional,
           (select r.rank from public.power_ranking_standing(coalesce(p_format, g.formats[1]), now()) r where r.team_id = t.id),
           g.formats, g.days, g.time_from, g.time_to
    from public.team_looking_for_games g
    join public.teams t on t.id = g.team_id and t.deleted_at is null
    cross join lateral public.team_level(t.id, coalesce(p_format, g.formats[1])) l
    where g.enabled
      and cardinality(g.formats) > 0
      and not exists (select 1 from public.team_members me where me.team_id = t.id and me.profile_id = auth.uid())
      and not exists (select 1 from public.team_members y
                      where y.team_id = t.id and y.profile_id is not null and public.blocked_between(auth.uid(), y.profile_id))
      and (p_format is null or p_format = any (g.formats))
      and (p_city is null or t.city = p_city or p_city = any (g.cities))
      and (p_day is null or p_day = any (g.days))
      and (p_level_min is null or l.level >= p_level_min)
      and (p_level_max is null or l.level <= p_level_max)
    order by t.name, t.id
    limit 200;
end;
$$;

-- ---- 6. The job ------------------------------------------------------------------------------

-- Expiries, completions, the deadline lapse and retries. Idempotent: run
-- twice, the second run changes nothing. Each step locks the booking first
-- (the lock order of every S20C function) and skips a booking someone else
-- holds: the next run picks it up, so the job never waits on a booking.
create function public.opponent_matching_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_offer public.opponent_offers;
  v_req public.opponent_requests;
  v_booking public.venue_bookings;
  v_expired integer := 0;
  v_completed integer := 0;
  v_lapsed integer := 0;
  v_offered integer := 0;
begin
  -- 1. Offers nobody (or only one captain) accepted in time, or still open at
  -- the opposition deadline (a moved kickoff): the next one.
  for v_offer in
    select o.* from public.opponent_offers o
    join public.venue_bookings b on b.id = o.booking_id
    where o.status = 'open' and (o.expires_at <= now() or now() >= public.opponent_deadline(b))
    order by o.expires_at
  loop
    perform 1 from public.venue_bookings where id = v_offer.booking_id for update skip locked;
    if not found then
      continue;
    end if;
    perform 1 from public.opponent_requests where id = v_offer.request_id for update;
    update public.opponent_offers set status = 'expired', closed_reason = 'expired', answered_at = now()
    where id = v_offer.id and status = 'open';
    if found then
      perform public.opponent_free_locks(v_offer.id);
      update public.opponent_requests set status = 'searching', updated_at = now()
      where id = v_offer.request_id and status = 'offered';
      v_expired := v_expired + 1;
    end if;
  end loop;

  -- 2. Side B paid or held: the match counts; the teams are free again.
  for v_offer in
    select o.* from public.opponent_offers o
    join public.booking_sides s on s.booking_id = o.booking_id and s.side = 'b' and s.team_id = o.team_b_id
    where o.status = 'agreed' and s.paid_at is not null
  loop
    perform 1 from public.venue_bookings where id = v_offer.booking_id for update skip locked;
    if not found then
      continue;
    end if;
    update public.opponent_offers set status = 'completed' where id = v_offer.id and status = 'agreed';
    perform public.opponent_free_locks(v_offer.id);
    v_completed := v_completed + 1;
  end loop;

  -- 3. Side B unpaid at the opposition deadline: it lapses (the 15 minutes
  -- never run past the deadline).
  for v_offer in
    select o.* from public.opponent_offers o
    join public.venue_bookings b on b.id = o.booking_id
    where o.status = 'agreed' and now() >= public.opponent_deadline(b)
  loop
    perform 1 from public.venue_bookings where id = v_offer.booking_id for update skip locked;
    if not found then
      continue;
    end if;
    if public.opponent_lapse_side_b(v_offer.booking_id) then
      v_lapsed := v_lapsed + 1;
    end if;
  end loop;

  -- 4. Searches waiting for a candidate (new Looking for games teams, teams
  -- freed from other offers); past the deadline they close.
  for v_req in
    select * from public.opponent_requests where status in ('searching', 'exhausted') order by created_at
  loop
    perform 1 from public.venue_bookings where id = v_req.booking_id for update skip locked;
    if not found then
      continue;
    end if;
    if public.opponent_offer_next(v_req.id) is not null then
      v_offered := v_offered + 1;
    end if;
  end loop;

  return jsonb_build_object('expired', v_expired, 'completed', v_completed, 'lapsed', v_lapsed, 'offered', v_offered);
end;
$$;

-- As in 20261127130200_match_s10a_tournament_play.sql, plus S20C: the
-- opponent matching job. An error in it only raises a warning; the other
-- match jobs still run (Panos's review of #281).
create or replace function public.match_jobs_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voided integer;
  v_played integer;
  v_confirmed integer := 0;
  v_disputed integer := 0;
  v_no_result integer;
  v_row record;
  v_opponent jsonb;
begin
  update public.matches m
  set status = 'void'
  from public.venue_bookings b
  where b.id = m.booking_id
    and b.status = 'cancelled'
    and m.status in ('scheduled', 'played')
    and coalesce((select min(c.cancelled_at) from public.booking_cancellations c
                  where c.booking_id = b.id and c.scope <> 'my_spot'), now()) < m.ends_at;
  get diagnostics v_voided = row_count;

  update public.matches set status = 'played' where status = 'scheduled' and ends_at <= now();
  get diagnostics v_played = row_count;

  for v_row in
    select m.id, m.result_deadline_at,
           (select count(*) from public.match_score_entries e where e.match_id = m.id) as entries,
           (select count(distinct (e.side_a_score, e.side_b_score, e.side_a_pens, e.side_b_pens))
            from public.match_score_entries e
            where e.match_id = m.id) as scores
    from public.matches m
    where m.status in ('scheduled', 'played') and m.result_deadline_at <= now()
      and exists (select 1 from public.match_score_entries e where e.match_id = m.id)
    order by m.result_deadline_at, m.id
    for update of m
  loop
    if v_row.scores > 1 then
      perform public.match_dispute_result(v_row.id, v_row.result_deadline_at);
      v_disputed := v_disputed + 1;
    else
      perform public.match_confirm_result(v_row.id, e.side_a_score, e.side_b_score, 'deadline', v_row.result_deadline_at, null)
      from public.match_score_entries e where e.match_id = v_row.id
      order by e.entered_at limit 1;
      v_confirmed := v_confirmed + 1;
    end if;
  end loop;

  update public.matches m
  set status = 'no_result'
  where m.status in ('scheduled', 'played') and m.result_deadline_at <= now()
    and not exists (select 1 from public.match_score_entries e where e.match_id = m.id);
  get diagnostics v_no_result = row_count;

  begin
    v_opponent := public.opponent_matching_tick();
  exception when others then
    raise warning 'opponent_matching_tick: %', sqlerrm;
    v_opponent := jsonb_build_object('error', sqlerrm);
  end;

  return jsonb_build_object('played', v_played, 'confirmed', v_confirmed, 'disputed', v_disputed,
                            'no_result', v_no_result, 'voided', v_voided)
         || public.match_reminders_tick(now())
         || jsonb_build_object('ratings', public.match_ratings_tick(now()))
         || jsonb_build_object('levels', public.match_levels_tick(now()))
         || jsonb_build_object('power_ranking', public.power_ranking_tick(now()))
         || jsonb_build_object('team_of_the_week', public.team_of_the_week_tick(now()))
         || jsonb_build_object('streak_badges', public.streak_badges_tick(now()))
         || jsonb_build_object('opponent_matching', v_opponent);
end;
$$;

-- ---- 7. Grants -------------------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.accept_opposition_internal(uuid, uuid, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.accept_opposition_internal(uuid, uuid, text, boolean, uuid) to service_role;
revoke all on function public.opponent_offer_window() from public, anon, authenticated;
revoke all on function public.opponent_deadline(public.venue_bookings) from public, anon, authenticated;
revoke all on function public.opponent_distance_km(double precision, double precision, double precision, double precision)
  from public, anon, authenticated;
revoke all on function public.opponent_format_players(text) from public, anon, authenticated;
revoke all on function public.opponent_team_captains(uuid) from public, anon, authenticated;
revoke all on function public.team_is_youth(uuid) from public, anon, authenticated;
revoke all on function public.opponent_free_locks(uuid) from public, anon, authenticated;
revoke all on function public.opponent_candidates(uuid, integer) from public, anon, authenticated;
revoke all on function public.opponent_offer_next(uuid) from public, anon, authenticated;
revoke all on function public.opponent_lapse_side_b(uuid) from public, anon, authenticated;
revoke all on function public.opponent_on_side_b_joined() from public, anon, authenticated;
revoke all on function public.opponent_on_side_removed() from public, anon, authenticated;
revoke all on function public.opponent_matching_tick() from public, anon, authenticated;
grant execute on function public.opponent_offer_window() to service_role;
grant execute on function public.opponent_deadline(public.venue_bookings) to service_role;
grant execute on function public.opponent_distance_km(double precision, double precision, double precision, double precision)
  to service_role;
grant execute on function public.opponent_format_players(text) to service_role;
grant execute on function public.opponent_team_captains(uuid) to service_role;
grant execute on function public.team_is_youth(uuid) to service_role;
grant execute on function public.opponent_free_locks(uuid) to service_role;
grant execute on function public.opponent_candidates(uuid, integer) to service_role;
grant execute on function public.opponent_offer_next(uuid) to service_role;
grant execute on function public.opponent_lapse_side_b(uuid) to service_role;
grant execute on function public.opponent_matching_tick() to service_role;

-- Signed in: each checks the caller.
revoke all on function public.team_level(uuid, text) from public, anon;
revoke all on function public.set_looking_for_games(uuid, boolean, text[], text[], uuid[], integer[], time, time) from public, anon;
revoke all on function public.opponent_request_status(uuid) from public, anon;
revoke all on function public.request_opponent(uuid) from public, anon;
revoke all on function public.widen_opponent_search(uuid) from public, anon;
revoke all on function public.answer_opponent_offer(uuid, boolean, text, boolean) from public, anon;
revoke all on function public.opponent_offer_detail(uuid) from public, anon;
revoke all on function public.my_open_opponent_offers() from public, anon;
revoke all on function public.browse_looking_teams(text, text, integer, numeric, numeric) from public, anon;
grant execute on function public.team_level(uuid, text) to authenticated, service_role;
grant execute on function public.set_looking_for_games(uuid, boolean, text[], text[], uuid[], integer[], time, time)
  to authenticated, service_role;
grant execute on function public.opponent_request_status(uuid) to authenticated, service_role;
grant execute on function public.request_opponent(uuid) to authenticated, service_role;
grant execute on function public.widen_opponent_search(uuid) to authenticated, service_role;
grant execute on function public.answer_opponent_offer(uuid, boolean, text, boolean) to authenticated, service_role;
grant execute on function public.opponent_offer_detail(uuid) to authenticated, service_role;
grant execute on function public.my_open_opponent_offers() to authenticated, service_role;
grant execute on function public.browse_looking_teams(text, text, integer, numeric, numeric) to authenticated, service_role;

-- Re-created: the same grants as before.
revoke all on function public.match_jobs_tick() from public, anon, authenticated;
grant execute on function public.match_jobs_tick() to service_role;

-- New tables: reads through the policies above; writes only through the
-- functions.
revoke insert, update, delete, truncate on public.team_looking_for_games, public.city_centres,
  public.opponent_requests, public.opponent_offers, public.opponent_offer_locks from anon, authenticated;
revoke all on public.opponent_offer_locks from anon, authenticated;
revoke all on public.team_looking_for_games, public.city_centres, public.opponent_requests, public.opponent_offers
  from anon;
