-- One demo venue (decided by Panos, 1 December; spec 13 "Demo venue"). It
-- replaces the 16 November decision "no hidden test venue": Apple's reviewer,
-- and for now every player, can go through a whole booking with no money
-- moving. Only the demo venue changes; every other venue is as before.
--
--   * venues.is_demo: at most one, set only by the service role
--     (scripts/release/demo-venue.mjs). It is live and has no owner, no staff,
--     no Stripe account and no payouts.
--   * app_rules.demo_venue_visibility: 'everyone' (the default), or 'review':
--     only profiles.app_review (the App Review account, service role only)
--     and app admins see and book it. For everyone else it is like a venue
--     that isn't live, and it is never "Coming soon".
--   * No money moves there, and the server enforces it: whole pitch, each
--     player pays their own share with Pay at venue (pay_demo_share): no
--     service fee, no card, no guarantee, no cash prompt, collection, debt,
--     refund, payout or ledger row, and no Stripe call. Half pitch, Losers
--     pay, Pay for everyone, venue credit, posts, opposition, Gipedo Pano and
--     the venue's offered players are refused ('demo_not_available', "Not
--     available at the demo venue."). Inviting friends or a team works.
--   * Games there don't count: no levels, stats, ratings, man of the match,
--     leaderboards or Team of the Week.
--   * release_check passes with a signed live venue or the demo venue;
--     release_unlive_unsigned never switches it off.

-- ---- The demo venue ---------------------------------------------------------

alter table public.venues add column is_demo boolean not null default false;

create unique index venues_one_demo on public.venues ((true)) where is_demo;

alter table public.venues add constraint venues_demo_shape
  check (not is_demo or (is_live and owner_profile_id is null and payouts_from is null));

-- Only the service role makes a venue the demo venue, and never one with a
-- Stripe account.
create function public.venues_is_demo_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.is_demo) or (tg_op = 'UPDATE' and new.is_demo is distinct from old.is_demo) then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'is_demo_service_role_only';
    end if;
  end if;
  if new.is_demo and exists (select 1 from public.venue_stripe_accounts a where a.venue_id = new.id) then
    raise exception 'demo_venue_has_stripe_account';
  end if;
  return new;
end;
$$;

create trigger venues_is_demo_guard
  before insert or update of is_demo on public.venues
  for each row execute function public.venues_is_demo_guard();

-- The demo venue never gets a Stripe account.
create function public.venue_stripe_accounts_demo_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.venues v where v.id = new.venue_id and v.is_demo) then
    raise exception 'demo_venue_has_stripe_account';
  end if;
  return new;
end;
$$;

create trigger venue_stripe_accounts_demo_guard
  before insert or update of venue_id on public.venue_stripe_accounts
  for each row execute function public.venue_stripe_accounts_demo_guard();

-- ---- The App Review account -------------------------------------------------

alter table public.profiles add column app_review boolean not null default false;

-- Players can't write it (it isn't in their column grants); this stops every
-- function a player calls from setting it too.
create function public.profiles_app_review_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (tg_op = 'INSERT' and new.app_review) or (tg_op = 'UPDATE' and new.app_review is distinct from old.app_review) then
    if coalesce(auth.role(), '') in ('authenticated', 'anon') then
      raise exception 'app_review_service_role_only';
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_app_review_guard
  before insert or update of app_review on public.profiles
  for each row execute function public.profiles_app_review_guard();

-- ---- Who sees it --------------------------------------------------------------

-- app_rules_record_change keeps each change, with what it was, in
-- app_rules_history. Before releasing to the public, a founder picks:
--   update public.app_rules set demo_venue_visibility = 'review';
alter table public.app_rules
  add column demo_venue_visibility text not null default 'everyone'
  check (demo_venue_visibility in ('everyone', 'review'));

-- Whether the demo venue is open to the caller.
create function public.demo_venue_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (public.app_rules_now()).demo_venue_visibility = 'everyone'
         or exists (select 1 from public.profiles p where p.id = auth.uid() and p.app_review)
         or public.is_app_admin();
$$;

-- Live for the caller: a live venue, and the demo venue only when it's open
-- to them. Every read and booking that asked is_live asks this instead.
create function public.venue_open(p_venue public.venues)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_venue.is_live, false) and (not coalesce(p_venue.is_demo, false) or public.demo_venue_open());
$$;

create function public.venue_is_demo(p_venue_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select v.is_demo from public.venues v where v.id = p_venue_id), false);
$$;

-- "Not available at the demo venue." (lib/booking-errors.ts)
create function public.assert_not_demo_venue(p_venue_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.venue_is_demo(p_venue_id) then
    raise exception 'demo_not_available';
  end if;
end;
$$;

revoke all on function public.demo_venue_open() from public, anon, authenticated;
grant execute on function public.demo_venue_open() to service_role;
revoke all on function public.venue_open(public.venues) from public, anon, authenticated;
grant execute on function public.venue_open(public.venues) to service_role;
revoke all on function public.venue_is_demo(uuid) from public, anon, authenticated;
grant execute on function public.venue_is_demo(uuid) to service_role;
revoke all on function public.assert_not_demo_venue(uuid) from public, anon, authenticated;
grant execute on function public.assert_not_demo_venue(uuid) to service_role;
revoke all on function public.venues_is_demo_guard() from public, anon, authenticated;
revoke all on function public.venue_stripe_accounts_demo_guard() from public, anon, authenticated;
revoke all on function public.profiles_app_review_guard() from public, anon, authenticated;

-- ---- Re-created from their latest definitions --------------------------------

-- venue_visible: 'review' hides the demo venue like a venue that isn't live. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.venue_visible(p_venue_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.venues v
    where v.id = p_venue_id
      and (
        public.venue_open(v)
        or v.owner_profile_id = (select auth.uid())
        or exists (select 1 from public.venue_bookings b
                   where b.venue_id = v.id
                     and (b.created_by = (select auth.uid())
                          or exists (select 1 from public.booking_payment_shares s
                                     where s.booking_id = b.id and s.profile_id = (select auth.uid()))))
        or exists (select 1 from public.venue_debts d where d.venue_id = v.id and d.profile_id = (select auth.uid()))
        or exists (select 1 from public.venue_credits c where c.venue_id = v.id and c.profile_id = (select auth.uid()))
      )
  );
$function$;

-- assert_venue_live: 'review' refuses the demo venue like a venue that isn't live. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.assert_venue_live(p_venue_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.venues v where v.id = p_venue_id and not public.venue_open(v)) then
    raise exception 'venue_not_live';
  end if;
end;
$function$;

-- coming_soon_venues: the demo venue is never "Coming soon". From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.coming_soon_venues()
 RETURNS TABLE(id uuid, name text, city text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  return query
    select v.id, v.name, v.city
    from public.venues v
    where not v.is_live and not v.is_demo
    order by v.name, v.id;
end;
$function$;

-- book_search: the Book list: the demo venue only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.book_search(p_days date[], p_from time without time zone, p_to time without time zone, p_minutes integer, p_format text, p_players_per_side integer DEFAULT 5, p_town text DEFAULT NULL::text, p_venue_id uuid DEFAULT NULL::uuid, p_types text[] DEFAULT NULL::text[], p_favourites_only boolean DEFAULT false, p_include_unavailable boolean DEFAULT false, p_amenities text[] DEFAULT NULL::text[])
 RETURNS TABLE(venue_id uuid, name text, town text, area text, photo_path text, amenities text[], is_favourite boolean, from_player_cents integer, slots jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_premium boolean;
  v_days date[];
  v_day date;
  v_six_on_five boolean := p_players_per_side = 6 and p_format = '5-a-side';
  v_types text[] := nullif(coalesce(p_types, '{}'), '{}');
  -- S5A: the Amenities filter (every amenity picked).
  v_amenities text[] := nullif(coalesce(p_amenities, '{}'), '{}');
  v_venue record;
  v_slot record;
  v_price record;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  v_days := array(select distinct d from unnest(coalesce(p_days, '{}')) d where d is not null order by d);
  if cardinality(v_days) = 0 or cardinality(v_days) > 3 or v_days[1] < v_today then
    raise exception 'invalid_days';
  end if;
  v_premium := coalesce((select p.is_premium from public.profiles p where p.id = v_uid), false);
  if v_days[cardinality(v_days)] - v_today > public.rule_window_days(v_premium) then
    raise exception 'beyond_booking_window';
  end if;
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'invalid_time_range';
  end if;
  if p_minutes is null or not (p_minutes = any (public.rule_game_lengths())) then
    raise exception 'invalid_game_length';
  end if;
  if p_format is null or p_format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side') then
    raise exception 'invalid_format';
  end if;
  if p_players_per_side is null or p_players_per_side not in (5, 6) then
    raise exception 'invalid_players_per_side';
  end if;
  if v_types is not null and not (v_types <@ array['indoor', 'outdoor']) then
    raise exception 'invalid_type';
  end if;
  if v_amenities is not null and not (v_amenities <@ array['parking', 'changing_rooms', 'showers', 'lockers', 'cafe_or_bar',
                                                          'floodlights', 'bibs', 'ball_hire', 'first_aid', 'wifi',
                                                          'restaurant', 'vending_machines', 'shop', 'other']) then
    raise exception 'invalid_amenity';
  end if;

  for v_venue in
    select v.id, v.name, v.city,
           exists (select 1 from public.favourite_venues f where f.profile_id = v_uid and f.venue_id = v.id) as fav
    from public.venues v
    where public.venue_open(v)
      and (p_venue_id is null or v.id = p_venue_id)
      and (p_town is null or public.venue_city_part(v.city) = p_town)
      and (not v_six_on_five or v.allows_6v6_on_5s)
      -- S5A: every amenity picked.
      and (v_amenities is null or not exists (
            select 1 from unnest(v_amenities) k
            where not exists (select 1 from public.venue_amenities a where a.venue_id = v.id and a.kind = k)))
      and (not p_favourites_only
           or exists (select 1 from public.favourite_venues f where f.profile_id = v_uid and f.venue_id = v.id))
      -- Type: an open pitch for the format (alone or in a combination) that is indoor or outdoor.
      and (v_types is null or exists (
            select 1 from public.pitches p
            where p.venue_id = v.id and p.is_open
              and (case when p.indoor then 'indoor' else 'outdoor' end) = any (v_types)
              and (p_format = any (p.formats)
                   or exists (select 1 from public.pitch_combinations c
                              where c.venue_id = v.id and c.format = p_format and p.id = any (c.pitch_ids)))))
    order by fav desc, v.name, v.id
  loop
    slots := '[]'::jsonb;
    from_player_cents := null;
    v_count := 0;
    foreach v_day in array v_days loop
      exit when v_count >= 8;
      for v_slot in
        select f.start_time, f.end_time
        from public.venue_free_slots(v_venue.id, v_day, p_format, p_minutes, p_players_per_side) f
        where f.start_time >= p_from and f.start_time < p_to
        order by f.start_time
      loop
        exit when v_count >= 8;
        select * into v_price
        from public.search_slot_price(v_venue.id, v_day, v_slot.start_time, v_slot.end_time, p_format,
                                      p_players_per_side, v_premium);
        continue when not found;
        slots := slots || jsonb_build_array(jsonb_build_object(
          'day', v_day, 'start', v_slot.start_time, 'end', v_slot.end_time, 'player_cents', v_price.player_cents));
        from_player_cents := least(from_player_cents, v_price.player_cents);
        v_count := v_count + 1;
      end loop;
    end loop;
    continue when v_count = 0 and not p_include_unavailable;

    venue_id := v_venue.id;
    name := v_venue.name;
    town := public.venue_city_part(v_venue.city);
    area := nullif(btrim(substring(v_venue.city from '\(([^)]*)\)')), '');
    photo_path := (select p.storage_path from public.venue_photos p where p.venue_id = v_venue.id
                   order by p.pitch_id nulls first, p.sort_order, p.storage_path limit 1);
    amenities := array(select a.kind from public.venue_amenities a where a.venue_id = v_venue.id order by a.kind);
    is_favourite := v_venue.fav;
    return next;
  end loop;
end;
$function$;

-- booking_search_options: 6 v 6 on a 5-a-side pitch counts only venues open to the caller. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.booking_search_options()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_premium boolean;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = auth.uid()), false);
  return jsonb_build_object(
    'today', (now() at time zone 'Asia/Nicosia')::date,
    'window_days', public.rule_window_days(v_premium),
    'is_premium', v_premium,
    'six_on_five_available', exists (
      select 1 from public.venues v
      where public.venue_open(v) and v.allows_6v6_on_5s
        and (exists (select 1 from public.pitches p where p.venue_id = v.id and p.is_open and '5-a-side' = any (p.formats))
             or exists (select 1 from public.pitch_combinations c where c.venue_id = v.id and c.format = '5-a-side'))),
    -- S4: the offered game lengths, 60 by default.
    'game_lengths', to_jsonb(public.rule_game_lengths()),
    'default_game_length', (public.rule_game_lengths())[1]
  );
end;
$function$;

-- booking_slot_checked: quotes: the demo venue only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.booking_slot_checked(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer, p_premium boolean)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue public.venues;
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_hours record;
  v_six_on_five boolean;
begin
  select * into v_venue from public.venues where id = p_venue_id;
  if v_venue.id is null then
    raise exception 'venue_not_found';
  end if;
  if not public.venue_open(v_venue) then
    raise exception 'venue_not_live';
  end if;
  if p_day is null or p_start is null or p_end is null or p_end <= p_start then
    raise exception 'invalid_time_range';
  end if;
  if p_day < v_now::date or (p_day = v_now::date and p_start <= v_now::time) then
    raise exception 'slot_in_past';
  end if;
  if p_day - v_now::date > public.rule_window_days(p_premium) then
    raise exception 'beyond_booking_window';
  end if;
  if extract(minute from p_start) not in (0, 30) or extract(second from p_start) <> 0
     or extract(minute from p_end) not in (0, 30) or extract(second from p_end) <> 0 then
    raise exception 'slot_not_on_grid';
  end if;
  select * into v_hours from public.venue_hours_on(p_venue_id, p_day);
  if v_hours.closed then
    raise exception 'venue_closed';
  end if;
  if v_hours.opens is null or p_start < v_hours.opens or p_end > v_hours.closes then
    raise exception 'outside_opening_hours';
  end if;
  if p_format is null or p_format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
     or not (
       exists (select 1 from public.pitches where venue_id = p_venue_id and p_format = any (formats))
       or exists (select 1 from public.pitch_combinations where venue_id = p_venue_id and format = p_format)
     ) then
    raise exception 'invalid_format';
  end if;
  if p_players_per_side is null or p_players_per_side not in (5, 6) then
    raise exception 'invalid_players_per_side';
  end if;
  v_six_on_five := p_players_per_side = 6 and p_format = '5-a-side';
  if p_players_per_side = 6 and p_format <> '6-a-side' and (p_format <> '5-a-side' or not v_venue.allows_6v6_on_5s) then
    raise exception 'six_a_side_not_allowed';
  end if;
  return case when v_six_on_five then 12 else public.format_player_count(p_format) * 2 end;
end;
$function$;

-- find_matches: opposition search never shows the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.find_matches(p_format text DEFAULT NULL::text, p_town text DEFAULT NULL::text, p_venue_id uuid DEFAULT NULL::uuid, p_days date[] DEFAULT NULL::date[], p_from time without time zone DEFAULT NULL::time without time zone, p_to time without time zone DEFAULT NULL::time without time zone)
 RETURNS TABLE(post_id uuid, kind text, scheduled_at timestamp with time zone, format text, venue_id uuid, venue_name text, venue_city text, organiser_id uuid, organiser_name text, team_id uuid, team_name text, players_in integer, capacity integer, level_min numeric, level_max numeric, people jsonb, booking_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if cardinality(p_days) > 31 then
    raise exception 'too_many_days';
  end if;

  return query
    with posts as (
      select p.*, b.id as b_id, b.booking_kind as b_kind, b.capacity as b_capacity, sd.players as side_players,
             v.name as v_name, v.city as v_city
      from public.squad_posts p
      join public.venues v on v.id = p.venue_id and v.is_live and not v.is_demo
      left join public.venue_bookings b on b.id = p.venue_booking_id
      left join public.booking_sides sd
        on b.booking_kind = 'half' and sd.booking_id = b.id and sd.side = coalesce(p.side, 'a')
      where p.status = 'open'
        and p.scheduled_at > now()
        and (b.id is null or b.status <> 'cancelled')
        and (p_format is null or p.format = p_format)
        and (p_venue_id is null or p.venue_id = p_venue_id)
        and (p_town is null or lower(v.city) = lower(p_town))
        and (p_days is null or cardinality(p_days) = 0
             or (p.scheduled_at at time zone 'Asia/Nicosia')::date = any (p_days))
        and (p_from is null or (p.scheduled_at at time zone 'Asia/Nicosia')::time >= p_from)
        and (p_to is null or p_to = '24:00'::time or (p.scheduled_at at time zone 'Asia/Nicosia')::time < p_to)
        -- Booking v2: open as booking_post_quotes says.
        and (b.booking_kind is null
             or (p.type = 'players' and now() < public.booking_kickoff_at(b.booking_day, b.start_time))
             or (p.type = 'opposition' and public.opposition_open_error(b) is null
                 and not exists (select 1 from public.booking_sides s where s.booking_id = b.id and s.side = 'b')))
    ),
    -- Who is in each game, booker first: a Booking v2 game's live shares (on
    -- its side, or side A's for an opposition post); an older players post's
    -- joiners (house players by name); an older opposition post's team.
    members as (
      select x.id as m_post, s.profile_id as m_profile, null::text as m_name,
             row_number() over (partition by x.id order by s.is_booker desc, s.created_at, s.id) as m_rank
      from posts x
      join public.booking_payment_shares s on s.booking_id = x.b_id
      where x.b_kind is not null
        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')
        -- A players post: its side's players. An opposition post (side B
        -- wanted): side A's.
        and (x.b_kind = 'whole' or s.side = case when x.type = 'opposition' then 'a' else coalesce(x.side, 'a') end)
      union all
      select x.id, j.profile_id, case when j.is_house_player then j.display_name end,
             row_number() over (partition by x.id order by j.joined_at, j.id)
      from posts x
      join public.squad_post_joiners j on j.post_id = x.id
      where x.b_kind is null and x.type = 'players'
      union all
      select x.id, tm.profile_id, null::text,
             row_number() over (partition by x.id order by (tm.role = 'captain') desc, tm.joined_at, tm.id)
      from posts x
      join public.team_members tm on tm.team_id = x.team_id
      where x.b_kind is null and x.type = 'opposition' and tm.profile_id is not null
    ),
    named as (
      select m.m_post, m.m_profile, m.m_rank, pl.level,
             coalesce(m.m_name, nullif(pr.full_name, ''), pr.username, 'Player') as m_display
      from members m
      left join public.profiles pr on pr.id = m.m_profile
      left join public.player_levels pl on pl.profile_id = m.m_profile
    ),
    totals as (
      select n.m_post,
             count(*)::integer as n_in,
             min(n.level) as lv_min,
             max(n.level) as lv_max,
             round(avg(n.level), 1) as lv_avg,
             jsonb_agg(jsonb_build_object('id', n.m_profile, 'name', n.m_display) order by n.m_rank)
               filter (where n.m_rank <= 5) as n_people
      from named n
      group by n.m_post
    ),
    shaped as (
      select x.*,
             coalesce(t.n_in, 0) as players_now,
             case
               when x.b_kind is not null then coalesce(x.side_players, x.b_capacity)
               when x.type = 'players' then x.players_needed
             end as places,
             t.lv_min, t.lv_max, t.lv_avg, coalesce(t.n_people, '[]'::jsonb) as avatars
      from posts x
      left join totals t on t.m_post = x.id
    )
    select
      s.id,
      s.type,
      s.scheduled_at,
      s.format,
      s.venue_id,
      s.v_name,
      s.v_city,
      s.posted_by,
      coalesce(nullif(op.full_name, ''), op.username, 'Player'),
      tm.id,
      tm.name,
      case when s.type = 'players' or s.b_kind is not null then s.players_now end,
      s.places,
      case when s.type = 'players' then s.lv_min else s.lv_avg end,
      case when s.type = 'players' then s.lv_max else s.lv_avg end,
      s.avatars,
      -- Only my own post's booking; null for everyone else's.
      case when s.posted_by = auth.uid() then s.b_id end
    from shaped s
    left join public.profiles op on op.id = s.posted_by
    left join public.teams tm on tm.id = s.team_id
    -- Never a full game.
    where s.type = 'opposition' or s.places is null or s.players_now < s.places
    order by s.scheduled_at, s.id
    limit 200;
end;
$function$;

-- saved_search_places: saved searches' places: venues open to the caller. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.saved_search_places()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('city', c.city, 'areas', c.areas) order by c.city), '[]'::jsonb)
  from (
    select public.venue_city_part(v.city) as city,
           coalesce(jsonb_agg(distinct v.city) filter (where v.city <> public.venue_city_part(v.city)), '[]'::jsonb) as areas
    from public.venues v
    where public.venue_open(v) and public.venue_city_part(v.city) is not null
    group by 1
  ) c;
$function$;

-- saved_searches_check: a saved search's place: venues open to the caller. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.saved_searches_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_premium boolean;
begin
  -- One at a time per player, so two saves can't both pass the limit.
  select coalesce(p.is_premium, false) into v_premium from public.profiles p where p.id = new.profile_id for update;
  if (select count(*) from public.saved_searches s where s.profile_id = new.profile_id)
     >= (select r.saved_searches_max from public.app_rules r where r.id) then
    raise exception 'saved_search_limit';
  end if;
  if new.day is not null then
    if new.day < v_today then
      raise exception 'saved_search_in_past';
    end if;
    if new.day > v_today + public.rule_window_days(v_premium) then
      raise exception 'saved_search_too_far';
    end if;
  end if;
  if new.city is not null and not exists (
       select 1 from public.venues v where public.venue_open(v) and public.venue_city_part(v.city) = new.city) then
    raise exception 'saved_search_unknown_place';
  end if;
  if new.area is not null and not exists (
       select 1 from public.venues v where public.venue_open(v) and v.city = new.area) then
    raise exception 'saved_search_unknown_place';
  end if;
  return new;
end;
$function$;

-- venue_free_slots: free times: the demo venue only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.venue_free_slots(p_venue_id uuid, p_day date, p_format text, p_minutes integer DEFAULT 60, p_players_per_side integer DEFAULT 5)
 RETURNS TABLE(start_time time without time zone, end_time time without time zone, price_cents integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue public.venues;
  v_hours record;
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_six_on_five boolean := p_players_per_side = 6 and p_format = '5-a-side';
  v_at timestamp;
  v_end timestamp;
begin
  select * into v_venue from public.venues where id = p_venue_id;
  if v_venue.id is null or not public.venue_open(v_venue) or p_minutes is null or p_minutes < 30 or p_minutes % 30 <> 0 then
    return;
  end if;
  if v_six_on_five and not v_venue.allows_6v6_on_5s then
    return;
  end if;
  select * into v_hours from public.venue_hours_on(p_venue_id, p_day);
  if v_hours.closed or v_hours.opens is null then
    return;
  end if;

  v_at := p_day + v_hours.opens;
  while v_at + make_interval(mins => p_minutes) <= p_day + v_hours.closes loop
    v_end := v_at + make_interval(mins => p_minutes);
    start_time := v_at::time;
    end_time := case when v_end = p_day + 1 then time '24:00' else v_end::time end;
    if v_at > v_now
       and public.pick_pitches(p_venue_id, p_day, start_time, end_time, p_format, v_six_on_five) is not null then
      price_cents := public.slot_price_cents(p_venue_id, p_day, start_time, end_time, p_format);
      if price_cents is not null then
        return next;
      end if;
    end if;
    v_at := v_at + interval '30 minutes';
  end loop;
end;
$function$;

-- venue_page: the venue page: live and bookable as the caller may book it. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.venue_page(p_venue_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue public.venues;
begin
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  select * into v_venue from public.venues where id = p_venue_id;

  return jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id, 'name', v_venue.name, 'city', v_venue.city, 'address', v_venue.address,
      'google_maps_link', v_venue.google_maps_link, 'phone', v_venue.phone, 'website', v_venue.website,
      'instagram', v_venue.instagram, 'is_live', public.venue_open(v_venue), 'allows_6v6_on_5s', v_venue.allows_6v6_on_5s),
    'bookable', public.venue_open(v_venue) and exists (select 1 from public.price_rules r where r.venue_id = p_venue_id),
    'cancellation', public.cancellation_terms(),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('storage_path', p.storage_path, 'pitch_id', p.pitch_id)
                                         order by p.pitch_id nulls first, p.sort_order, p.storage_path)
                        from public.venue_photos p where p.venue_id = p_venue_id), '[]'::jsonb),
    'amenities', coalesce((select jsonb_agg(jsonb_build_object('kind', a.kind, 'note', a.note) order by a.kind)
                           from public.venue_amenities a where a.venue_id = p_venue_id), '[]'::jsonb),
    'pitches', coalesce((select jsonb_agg(jsonb_build_object(
                                  'id', p.id, 'name', p.name, 'size', p.size, 'formats', to_jsonb(p.formats),
                                  'surface', p.surface, 'indoor', p.indoor, 'description', p.description,
                                  'is_open', p.is_open) order by p.sort_order, p.name)
                         from public.pitches p where p.venue_id = p_venue_id), '[]'::jsonb),
    'prices', coalesce((select jsonb_agg(jsonb_build_object(
                                 'format', r.format, 'hour_cents', r.price_cents)
                               order by public.format_player_count(r.format))
                        from public.price_rules r where r.venue_id = p_venue_id), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', h.opens, 'closes', h.closes)
                                        order by h.weekday)
                       from public.opening_hours h where h.venue_id = p_venue_id), '[]'::jsonb),
    'offers', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', i.id, 'name', i.name, 'description', i.description, 'price_cents', i.price_cents,
                                 'offer_text', i.offer_text, 'offer_price_cents', i.offer_price_cents,
                                 'photo_path', i.photo_path, 'available_from', i.available_from,
                                 'available_to', i.available_to, 'available_weekdays', to_jsonb(i.available_weekdays))
                               order by i.name)
                        from public.venue_menu_items i
                        where i.venue_id = p_venue_id and i.active and i.is_post_match_offer), '[]'::jsonb),
    -- P6e: the whole menu.
    'menu', coalesce((select jsonb_agg(jsonb_build_object(
                               'id', i.id, 'name', i.name, 'category', i.category, 'description', i.description,
                               'price_cents', i.price_cents, 'offer_price_cents', i.offer_price_cents,
                               'is_post_match_offer', i.is_post_match_offer, 'offer_text', i.offer_text,
                               'photo_path', i.photo_path, 'dietary_tags', to_jsonb(i.dietary_tags))
                             order by i.category nulls last, i.sort_order, i.name)
                      from public.venue_menu_items i
                      where i.venue_id = p_venue_id and i.active), '[]'::jsonb)
  );
end;
$function$;

-- venues_free_at: free venues: the demo venue only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.venues_free_at(p_day date, p_start time without time zone, p_minutes integer, p_format text, p_players_per_side integer DEFAULT 5)
 RETURNS TABLE(venue_id uuid, name text, city text, address text, photo_path text, pitch_cents integer, player_cents integer, next_starts time without time zone[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_premium boolean;
  v_end_at timestamp;
  v_end time;
  v_six_on_five boolean := p_players_per_side = 6 and p_format = '5-a-side';
  v_venue record;
  v_price record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_minutes is null or p_minutes < 30 or p_minutes % 30 <> 0 or p_day is null or p_start is null then
    raise exception 'invalid_time_range';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = auth.uid()), false);
  if p_day - v_now::date > public.rule_window_days(v_premium) then
    raise exception 'beyond_booking_window';
  end if;
  v_end_at := p_day + p_start + make_interval(mins => p_minutes);
  if v_end_at > p_day + 1 then
    return;
  end if;
  v_end := case when v_end_at = p_day + 1 then time '24:00' else v_end_at::time end;

  for v_venue in
    select v.id, v.name, v.city, v.address from public.venues v
    where public.venue_open(v) and (not v_six_on_five or v.allows_6v6_on_5s)
    order by v.name, v.id
  loop
    -- S4: the checks and the price, as before, now in search_slot_price.
    select * into v_price
    from public.search_slot_price(v_venue.id, p_day, p_start, v_end, p_format, p_players_per_side, v_premium);
    if not found then
      continue;
    end if;
    venue_id := v_venue.id;
    name := v_venue.name;
    city := v_venue.city;
    address := v_venue.address;
    photo_path := (select p.storage_path from public.venue_photos p where p.venue_id = v_venue.id
                   order by p.pitch_id nulls first, p.sort_order, p.storage_path limit 1);
    pitch_cents := v_price.pitch_cents;
    player_cents := v_price.player_cents;
    next_starts := array(select f.start_time
                         from public.venue_free_slots(v_venue.id, p_day, p_format, p_minutes, p_players_per_side) f
                         where f.start_time > p_start order by f.start_time limit 3);
    return next;
  end loop;
end;
$function$;

-- redeem_invite_link: an invite link to a demo venue game: only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.redeem_invite_link(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_link public.invite_links;
  v_owner uuid;
  v_refusal text;
  v_booking public.venue_bookings;
  v_game public.venue_bookings;
  v_row public.friendships;
  v_request uuid;
  v_result text;
begin
  -- No date of birth yet (A1): nothing happens and nobody is named; the app
  -- keeps the code and asks for it first. Checked before assert_age_ok, which
  -- now raises needs_dob, so the app still gets this as a result.
  if public.age_status(v_me) = 'needs_dob' then
    return jsonb_build_object('error', 'needs_dob');
  end if;
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_link from public.invite_links where code = p_code and revoked_at is null;
  if v_link.id is null or public.profile_is_deleted(v_link.owner_id) then
    return jsonb_build_object('error', 'link_not_found');
  end if;
  v_owner := v_link.owner_id;
  if v_owner = v_me then
    return jsonb_build_object('error', 'own_link');
  end if;
  v_refusal := public.friend_refusal(v_me, v_owner);
  if v_refusal is not null then
    return jsonb_build_object('error', v_refusal);
  end if;

  -- The game it carries: only while the owner can still invite players to it
  -- and the venue is live (assert_venue_live's check, without raising).
  if v_link.booking_id is not null then
    select * into v_booking from public.venue_bookings where id = v_link.booking_id;
    if public.booking_invite_refusal(v_booking, v_owner) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not public.venue_open(v)) then
      v_game := v_booking;
    end if;
  end if;

  -- The same lock as send_friend_request, so the pair is read and written once.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'friendship:' || least(v_me, v_owner)::text || greatest(v_me, v_owner)::text, 0));

  select * into v_row from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(v_me, v_owner)
    and greatest(f.requester_id, f.addressee_id) = greatest(v_me, v_owner);

  if v_row.id is null then
    -- The same checks and push as Add friend.
    v_request := public.send_friend_request(v_owner);
    if v_game.id is not null then
      insert into public.friend_request_games (friendship_id, booking_id) values (v_request, v_game.id);
    end if;
    v_result := 'request_sent';
  elsif v_row.status = 'accepted' then
    if v_game.id is null then
      v_result := 'already_friends';
    else
      v_result := public.booking_invitee_refusal(v_game.id, v_owner, v_me);
      if v_result is null then
        begin
          perform public.booking_invite_send(v_game, v_owner, v_me);
          v_result := 'game_invite_sent';
        exception when unique_violation then
          -- Invited at the same moment by another path (invites_one_pending_booking).
          v_result := 'already_invited';
        end;
      end if;
    end if;
  elsif v_row.requester_id = v_me then
    if v_game.id is not null then
      insert into public.friend_request_games (friendship_id, booking_id) values (v_row.id, v_game.id)
      on conflict (friendship_id) do update set booking_id = excluded.booking_id, created_at = now();
    end if;
    v_result := 'already_requested';
  else
    v_result := 'request_incoming';
  end if;

  return jsonb_build_object(
    'result', v_result,
    'ownerId', v_owner,
    'ownerUsername', (select p.username from public.profiles p where p.id = v_owner));
end;
$function$;

-- accept_friend_request: a friend's game at the demo venue: only for those it's open to. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.accept_friend_request(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_me uuid := auth.uid();
  v_row public.friendships;
  v_refusal text;
  v_conv uuid;
  v_game_id uuid;
  v_booking public.venue_bookings;
begin
  perform public.assert_age_ok();
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_row from public.friendships
  where id = p_request_id and addressee_id = v_me and status = 'pending'
  for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  -- Blocks and A4 again: either may have changed since the request.
  v_refusal := case
    when public.profile_is_deleted(v_row.requester_id) then 'player_not_found'
    when public.blocked_between(v_me, v_row.requester_id) then 'blocked'
    when not public.age_pair_allowed(v_me, v_row.requester_id) then 'age_pair_refused'
  end;
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  update public.friendships set status = 'accepted', accepted_at = now() where id = v_row.id;

  insert into public.conversations (kind, profile_a_id, profile_b_id)
  values ('friends', least(v_me, v_row.requester_id), greatest(v_me, v_row.requester_id))
  on conflict do nothing;
  select c.id into v_conv from public.conversations c
  where c.kind = 'friends'
    and c.profile_a_id = least(v_me, v_row.requester_id)
    and c.profile_b_id = greatest(v_me, v_row.requester_id);

  update public.notifications n set read_at = now()
  where n.profile_id = v_me and n.type = 'friend_request' and n.read_at is null
    and n.data ->> 'requestId' = v_row.id::text;

  perform public.send_notification(v_row.requester_id, 'friend_accepted', jsonb_build_object(
    'title', 'New friend',
    'body', public.friend_display_name(v_me) || ' accepted your request',
    'profileId', v_me,
    'conversationId', v_conv));

  -- S20A (c): the game the link carried. The accepter (the link's owner)
  -- invites the requester when the invite checks pass: invites still open,
  -- he isn't in, invited or gone from the game, and the venue is live
  -- (assert_venue_live's check, without raising). The row goes either way.
  select g.booking_id into v_game_id from public.friend_request_games g where g.friendship_id = v_row.id;
  if v_game_id is not null then
    select * into v_booking from public.venue_bookings where id = v_game_id;
    if public.booking_invite_refusal(v_booking, v_me) is null
       and public.booking_invitee_refusal(v_booking.id, v_me, v_row.requester_id) is null
       and not exists (select 1 from public.venues v where v.id = v_booking.venue_id and not public.venue_open(v)) then
      begin
        perform public.booking_invite_send(v_booking, v_me, v_row.requester_id);
      exception when unique_violation then
        null;  -- invited at the same moment by another path
      end;
    end if;
    delete from public.friend_request_games where friendship_id = v_row.id;
  end if;

  return v_conv;
end;
$function$;

-- book_slot: demo venue: whole pitch, each pays their own share at the venue; no fee, no guarantee. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.book_slot(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_pitches integer, p_format text, p_players_per_side integer DEFAULT 5, p_mode text DEFAULT NULL::text, p_team_id uuid DEFAULT NULL::uuid, p_pitch_ids uuid[] DEFAULT NULL::uuid[], p_kind text DEFAULT NULL::text, p_losers_pay boolean DEFAULT false)
 RETURNS venue_bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue public.venues;
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_window_days integer;
  v_hours record;
  v_six_on_five boolean;
  v_capacity integer;
  v_pitch_ids uuid[];
  v_amount_cents integer;
  v_status text;
  v_booking public.venue_bookings;
  v_share record;
  v_premium boolean;
  v_gipedo boolean := p_mode = 'gipedo_pano';
  v_error text;
  v_label text;  -- B1a: the chosen pitch's name, for "pitch_not_free"
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_venue from public.venues where id = p_venue_id for update;
  if v_venue.id is null then
    raise exception 'venue_not_found';
  end if;
  if not public.venue_open(v_venue) then
    raise exception 'venue_not_live';
  end if;
  -- Demo venue (spec 13 "Demo venue"): a whole pitch, each player paying
  -- their own share at the venue. Nothing else is offered there.
  if v_venue.is_demo and (p_kind is distinct from 'whole' or coalesce(p_losers_pay, false)
                          or p_mode is distinct from 'each_pays_responsible') then
    raise exception 'demo_not_available';
  end if;

  if p_day < v_now::date or (p_day = v_now::date and p_start <= v_now::time) then
    raise exception 'slot_in_past';
  end if;

  v_premium := exists (select 1 from public.profiles where id = auth.uid() and is_premium);
  v_window_days := public.rule_window_days(v_premium);
  if p_day - v_now::date > v_window_days then
    raise exception 'beyond_booking_window';
  end if;

  if p_pitches is null or p_pitches < 1
     or p_pitches > (select count(*) from public.pitches where venue_id = p_venue_id) then
    raise exception 'invalid_pitches';
  end if;

  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'invalid_time_range';
  end if;

  if extract(minute from p_start) not in (0, 30) or extract(second from p_start) <> 0
     or extract(minute from p_end) not in (0, 30) or extract(second from p_end) <> 0 then
    raise exception 'slot_not_on_grid';
  end if;

  select * into v_hours from public.venue_hours_on(p_venue_id, p_day);
  if v_hours.closed then
    raise exception 'venue_closed';
  end if;
  if v_hours.opens is null or p_start < v_hours.opens or p_end > v_hours.closes then
    raise exception 'outside_opening_hours';
  end if;

  if p_format is null or p_format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
     or not (
       exists (select 1 from public.pitches where venue_id = p_venue_id and p_format = any (formats))
       or exists (select 1 from public.pitch_combinations where venue_id = p_venue_id and format = p_format)
     ) then
    raise exception 'invalid_format';
  end if;

  if p_players_per_side is null or p_players_per_side not in (5, 6) then
    raise exception 'invalid_players_per_side';
  end if;
  v_six_on_five := p_players_per_side = 6 and p_format = '5-a-side';
  if p_players_per_side = 6 and p_format <> '6-a-side' and (p_format <> '5-a-side' or not v_venue.allows_6v6_on_5s) then
    raise exception 'six_a_side_not_allowed';
  end if;
  v_capacity := case when v_six_on_five then 12 else public.format_player_count(p_format) * 2 end;

  if p_mode is null then
    raise exception 'mode_required';
  end if;
  if p_mode not in ('pay_all', 'each_pays_responsible', 'each_pays_own_spot', 'gipedo_pano') then
    raise exception 'invalid_payment_mode';
  end if;

  -- B1a, Booking v2 (spec 13 "Booking modes"): a call that names its kind
  -- is a Booking v2 booking. "Just my spot" is removed for those, and Losers
  -- pay is half pitch only. Half pitches arrive in B1b. A call without
  -- p_kind is an older app build and books exactly as before.
  if p_kind is not null then
    if p_kind not in ('whole', 'half') then
      raise exception 'invalid_booking_kind';
    end if;
    if p_kind = 'half' then
      -- B1b: half pitches stay off until Booking v2 is ready to go live.
      if not public.half_pitch_enabled() then
        raise exception 'half_pitch_not_available';
      end if;
      if p_mode = 'gipedo_pano' then
        raise exception 'losers_pay_needs_way_to_pay';  -- B1d: p_losers_pay, with the side's way to pay
      end if;
    end if;
    if p_mode = 'each_pays_own_spot' then
      raise exception 'just_my_spot_removed';
    end if;
    if p_mode = 'gipedo_pano' and p_kind = 'whole' then
      raise exception 'losers_pay_half_pitch_only';
    end if;
  end if;

  -- B1d: Losers pay is a half pitch only, each side with its own way to pay,
  -- up to 5 days ahead (holds expire).
  if coalesce(p_losers_pay, false) then
    if p_kind is distinct from 'half' then
      raise exception 'losers_pay_half_pitch_only';
    end if;
    if p_mode not in ('pay_all', 'each_pays_responsible') then
      raise exception 'invalid_payment_mode';
    end if;
    if public.booking_kickoff_at(p_day, p_start) > now() + public.rule_gipedo_max_ahead() then
      raise exception 'losers_pay_too_far_ahead';
    end if;
    -- 24 November: and at least 24 hours ahead, as today's Gipedo Pano.
    if public.booking_kickoff_at(p_day, p_start) < now() + public.rule_gipedo_opponent_lead() then
      raise exception 'losers_pay_too_soon';
    end if;
  end if;

  -- Gipedo Pano: a captain, for their team, 24 to 144 hours ahead.
  if v_gipedo then
    if p_team_id is null then
      raise exception 'team_required';
    end if;
    if not public.is_team_captain(p_team_id, auth.uid()) then
      raise exception 'not_captain';
    end if;
    v_error := public.gipedo_window_error(public.booking_kickoff_at(p_day, p_start), now());
    if v_error is not null then
      raise exception '%', v_error;
    end if;
  end if;

  v_amount_cents := public.slot_price_cents(p_venue_id, p_day, p_start, p_end, p_format);
  if v_amount_cents is null then
    raise exception 'price_not_set';
  end if;

  if p_pitch_ids is not null then
    -- B1a: the player's chosen pitch or combination: the venue's own, fit
    -- for the format, open, not blocked and free. booking_pitches'
    -- exclusion constraint below stays the final guard.
    v_pitch_ids := public.validated_pitch_choice(p_venue_id, p_pitch_ids, p_format, v_six_on_five);
    v_label := public.pitch_choice_label(v_pitch_ids);
    if public.slot_is_blocked(p_venue_id, v_pitch_ids, p_day, p_start, p_end) then
      raise exception 'slot_blocked';
    end if;
    if exists (select 1 from public.booking_pitches bp
               where bp.pitch_id = any (v_pitch_ids)
                 and bp.slot && public.booking_slot_range(p_day, p_start, p_end)) then
      raise exception 'pitch_not_free' using detail = v_label;
    end if;
  else
    v_pitch_ids := public.pick_pitches(p_venue_id, p_day, p_start, p_end, p_format, v_six_on_five);
    if v_pitch_ids is null then
      if public.pick_pitches(p_venue_id, p_day, p_start, p_end, p_format, v_six_on_five, p_ignore_blocks => true) is not null then
        raise exception 'slot_blocked';
      end if;
      raise exception 'slot_full';
    end if;
  end if;

  v_status := case when v_amount_cents = 0 then 'confirmed' else 'pending_payment' end;

  begin
    insert into public.venue_bookings
      (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status, created_by,
       amount_cents, service_fee_cents_per_player, payment_mode, team_id, booking_kind, losers_pay)
    values
      (p_venue_id, p_day, p_start, p_end, cardinality(v_pitch_ids), v_capacity, p_format, v_status, auth.uid(),
       v_amount_cents, case when v_venue.is_demo then 0 when v_amount_cents > 0 then public.money_fee_per_player_cents(p_mode) end, p_mode,
       case when v_gipedo then p_team_id end, p_kind, coalesce(p_losers_pay, false))
    returning * into v_booking;
  exception when unique_violation then
    raise exception 'duplicate_booking';
  end;

  begin
    insert into public.booking_pitches (booking_id, pitch_id, slot)
    select v_booking.id, unnest(v_pitch_ids), public.booking_slot_range(p_day, p_start, p_end);
  exception when exclusion_violation then
    if p_pitch_ids is not null then
      raise exception 'pitch_not_free' using detail = v_label;
    end if;
    raise exception 'slot_full';
  end;

  -- B1b: a half pitch's side A, its captain the booker: half the pitch,
  -- rounded down, for half the players (Futty absorbs an odd cent).
  if p_kind = 'half' then
    insert into public.booking_sides (booking_id, side, captain_id, payment_mode, pitch_cents, players, accepted_at)
    values (v_booking.id, 'a', auth.uid(), p_mode, v_amount_cents / 2, v_capacity / 2, now());
  end if;

  if v_amount_cents > 0 then
    if v_venue.is_demo then
      -- Demo venue: the pitch part at the venue, nothing by card.
      select x.pitch_cents, 0 as fee_cents, 0 as card_cents, x.cash_cents into v_share
      from public.money_share(v_amount_cents, v_capacity, p_mode, true, false, 'cash') x;
    elsif coalesce(p_losers_pay, false) then
      -- B1d: the captain's Losers pay hold.
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_share
      from public.money_losers_pay_hold(v_amount_cents, v_capacity, p_mode, true, v_premium) x;
    elsif p_kind = 'half' then
      select * into v_share from public.money_share(v_amount_cents / 2, v_capacity / 2, p_mode, true, v_premium, 'card');
    else
      select * into v_share from public.money_share(v_amount_cents, v_capacity, p_mode, true, v_premium, 'card');
    end if;
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, gipedo_side, side)
    values
      (v_booking.id, auth.uid(), v_share.card_cents, v_share.pitch_cents, v_share.fee_cents, v_share.cash_cents, true,
       'pending', case when v_gipedo or coalesce(p_losers_pay, false) then 'a' end, case when p_kind = 'half' then 'a' end);

    if p_mode = 'each_pays_responsible' and coalesce(p_losers_pay, false) then
      perform public.losers_pay_add_guarantee(v_booking.id, auth.uid());
    elsif p_mode = 'each_pays_responsible' and not v_venue.is_demo then
      insert into public.booking_guarantees (booking_id, profile_id, amount_cents, hold_due_at)
      values (v_booking.id, auth.uid(), case when p_kind = 'half' then v_amount_cents / 2 else v_amount_cents end,
              public.money_guarantee_hold_due_at(v_booking.created_at, public.booking_kickoff_at(p_day, p_start)));
    end if;
  end if;

  return v_booking;
end;
$function$;

-- share_payment_plan: demo venue: no Stripe payment of any kind (Pay at venue is pay_demo_share). From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.share_payment_plan(p_share booking_payment_shares, p_profile_id uuid, p_method text, p_accept_non_refundable boolean, p_use_credit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_amounts record;
  v_paid record;
  v_available integer;
  v_credit integer := 0;
  v_fee integer;
  v_card integer;
  v_non_refundable boolean := false;
  v_needs_card boolean := false;
  v_customer text;
  v_hold boolean := p_share.gipedo_side is not null;
  v_side public.booking_sides;  -- B1b
  v_mode text;                  -- B1b: the share's way to pay (its side's, on a half pitch)
begin
  if p_share.id is null then
    raise exception 'share_not_found';
  end if;
  if p_share.profile_id is distinct from p_profile_id then
    raise exception 'not_your_share';
  end if;
  if p_share.status <> 'pending' then
    raise exception 'share_not_pending';
  end if;
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  select stripe_customer_id into v_customer from public.profiles where id = p_profile_id;

  if v_booking.payment_mode is null then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed_legacy';
    end if;
    return jsonb_build_object(
      'share_id', p_share.id, 'booking_id', p_share.booking_id, 'is_booker', p_share.is_booker,
      'payment_mode', null, 'status', p_share.status, 'payment_method', p_share.payment_method,
      'amount_cents', p_share.amount_cents, 'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
      'stripe_customer_id', v_customer, 'needs_saved_card', false, 'credit_cents', 0);
  end if;

  if public.collection_is_due(v_booking)
     or exists (select 1 from public.booking_collections c where c.booking_id = v_booking.id) then
    raise exception 'collection_started';
  end if;
  if p_method = 'cash' and public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;

  if p_share.is_booker and v_booking.status = 'pending_payment'
     and now() > public.booking_payment_window_ends_at(v_booking) then
    raise exception 'payment_window_closed';
  end if;

  if v_hold then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed';
    end if;
    -- Side B's captain's payment window (a Losers pay side B's other players have none).
    if p_share.gipedo_side = 'b' and now() > public.money_payment_window_ends_at(p_share.created_at)
       and (not v_booking.losers_pay
            or p_share.profile_id = (select s.captain_id from public.booking_sides s
                                     where s.booking_id = v_booking.id and s.side = 'b')) then
      raise exception 'payment_window_closed';
    end if;
  end if;

  -- B1b: on a half pitch a share comes from its side: the side's half, its
  -- players, its way to pay and its captain. Cash is whole pitch only.
  v_mode := v_booking.payment_mode;
  if v_booking.booking_kind = 'half' then
    if p_method = 'cash' then
      raise exception 'cash_whole_pitch_only';
    end if;
    select * into v_side from public.booking_sides where booking_id = v_booking.id and side = p_share.side;
    if v_side.booking_id is null then
      raise exception 'side_not_found';
    end if;
    v_mode := v_side.payment_mode;
    if v_booking.losers_pay and v_hold then
      -- B1d: a Losers pay hold.
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_amounts
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, v_side.payment_mode,
        p_share.profile_id = v_side.captain_id, exists (select 1 from public.profiles where id = p_profile_id and is_premium)) x;
    else
      select * into v_amounts from public.money_share(
        v_side.pitch_cents, v_side.players, v_side.payment_mode, p_share.profile_id = v_side.captain_id,
        exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
    end if;
  else
    select * into v_amounts from public.money_share(
      v_booking.amount_cents, v_booking.capacity,
      case when v_hold then 'gipedo_pano' else v_booking.payment_mode end,
      p_share.is_booker or v_hold,
      exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
  end if;
  v_fee := v_amounts.fee_cents;
  v_card := v_amounts.card_cents;

  if coalesce(p_use_credit, false) then
    if p_method <> 'card' then
      raise exception 'credit_needs_card';
    end if;
    v_available := public.venue_credit_available_cents(p_profile_id, v_booking.venue_id)
      + coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                  join public.venue_credits c on c.id = sp.credit_id
                  where sp.share_id = p_share.id and sp.status = 'reserved' and c.expires_at > now()), 0);
    if v_available <= 0 then
      raise exception 'no_credit_at_venue';
    end if;
    select * into v_paid from public.money_credit_payment(v_amounts.pitch_cents, v_amounts.fee_cents, v_available);
    v_credit := v_paid.credit_cents;
    v_fee := v_paid.fee_cents;
    v_card := v_paid.card_cents;
  end if;

  v_non_refundable := public.money_is_non_refundable(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time));
  if v_non_refundable and not coalesce(p_accept_non_refundable, false) then
    raise exception 'non_refundable_not_accepted';
  end if;

  if v_card = 0 then
    if not (v_mode in ('each_pays_responsible', 'each_pays_own_spot') or v_credit > 0) then
      raise exception 'saved_card_required';
    end if;
    v_needs_card := true;
  end if;

  return jsonb_build_object(
    'share_id', p_share.id,
    'booking_id', p_share.booking_id,
    'is_booker', p_share.is_booker,
    'payment_mode', v_mode,
    'status', p_share.status,
    'payment_method', p_method,
    'amount_cents', v_card,
    'pitch_cents', v_amounts.pitch_cents,
    'fee_cents', v_fee,
    'cash_cents', v_amounts.cash_cents,
    'credit_cents', v_credit,
    'capture_method', case when v_non_refundable and not v_hold then 'immediate' else 'manual' end,
    'non_refundable', v_non_refundable,
    'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
    'stripe_customer_id', v_customer,
    'needs_saved_card', v_needs_card
  );
end;
$function$;

-- booking_quote_v2: demo venue: Pay at venue only, no fee, card, guarantee, half pitch or Losers pay. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.booking_quote_v2(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_premium boolean;
  v_players integer;
  v_price integer;
  v_half integer;
  v_kickoff timestamptz;
  v_in_debt boolean;
  w_all record; w_mine record; w_each record; w_cash record;
  h_all record; h_mine record; h_each record;
  l_all record; l_mine record; l_spot record;  -- B1d
  v_quote jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = v_uid), false);
  v_players := public.booking_slot_checked(p_venue_id, p_day, p_start, p_end, p_format, p_players_per_side, v_premium);
  v_price := public.slot_price_cents(p_venue_id, p_day, p_start, p_end, p_format);
  if v_price is null then
    raise exception 'price_not_set';
  end if;
  v_half := v_price / 2;

  select * into w_all from public.money_share(v_price, v_players, 'pay_all', true, v_premium, 'card');
  select * into w_mine from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'card');
  select * into w_each from public.money_share(v_price, v_players, 'each_pays_responsible', false, false, 'card');
  select * into w_cash from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'cash');
  select * into h_all from public.money_share(v_half, v_players / 2, 'pay_all', true, v_premium, 'card');
  select * into h_mine from public.money_share(v_half, v_players / 2, 'each_pays_responsible', true, v_premium, 'card');
  select * into h_each from public.money_share(v_half, v_players / 2, 'each_pays_responsible', false, false, 'card');

  -- B1d: Losers pay holds (the whole pitch's price and players).
  select * into l_all from public.money_losers_pay_hold(v_price, v_players, 'pay_all', true, v_premium);
  select * into l_mine from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', true, v_premium);
  select * into l_spot from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', false, false);

  v_in_debt := public.profile_has_debt(v_uid);
  v_kickoff := public.booking_kickoff_at(p_day, p_start);

  v_quote := jsonb_build_object(
    'venue_id', p_venue_id, 'day', p_day, 'start_time', p_start, 'end_time', p_end, 'format', p_format,
    'players_per_side', p_players_per_side, 'players', v_players, 'pitch_cents', v_price, 'is_premium', v_premium,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - public.rule_refund_cutoff(),
    'non_refundable', public.money_is_non_refundable(now(), v_kickoff),
    'whole', jsonb_build_object(
      'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', w_all.fee_cents,
                                    'card_cents', w_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', w_mine.card_cents, 'pitch_cents', w_mine.pitch_cents,
                                           'fee_cents', w_mine.fee_cents, 'player_cents', w_each.card_cents,
                                           'guarantee_cents', v_price),
      'cash', jsonb_build_object('card_cents', w_cash.card_cents, 'cash_cents', w_cash.cash_cents,
                                 'guarantee_cents', v_price)),
    'half', jsonb_build_object(
      'available', public.half_pitch_enabled(),
      'side_pitch_cents', v_half,
      'pay_all', jsonb_build_object('pitch_cents', h_all.pitch_cents, 'fee_cents', h_all.fee_cents,
                                    'card_cents', h_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', h_mine.card_cents, 'pitch_cents', h_mine.pitch_cents,
                                           'fee_cents', h_mine.fee_cents, 'player_cents', h_each.card_cents,
                                           'guarantee_cents', v_half),
      'losers_pay', jsonb_build_object(
        'available', public.half_pitch_enabled() and v_kickoff <= now() + public.rule_gipedo_max_ahead()
                     and v_kickoff >= now() + public.rule_gipedo_opponent_lead(),  -- 24 November: 24 hours to 5 days ahead
        'pay_all', jsonb_build_object('pitch_cents', l_all.pitch_cents, 'fee_cents', l_all.fee_cents,
                                      'card_cents', l_all.card_cents),
        'pay_for_myself', jsonb_build_object('card_cents', l_mine.card_cents, 'pitch_cents', l_mine.pitch_cents,
                                             'fee_cents', l_mine.fee_cents, 'spot_cents', l_spot.card_cents))),
    'in_debt', v_in_debt,
    'cash_allowed', not v_in_debt,
    'cancellation', public.cancellation_terms()
  );
  -- Demo venue (spec 13 "Demo venue"): each player's pitch part at the
  -- venue; nothing by card, no fee, no guarantee, never non-refundable.
  if public.venue_is_demo(p_venue_id) then
    v_quote := v_quote
      || jsonb_build_object('demo', true, 'non_refundable', false)
      || jsonb_build_object('whole', jsonb_build_object(
           'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', 0, 'card_cents', 0),
           'pay_for_myself', jsonb_build_object('card_cents', 0, 'pitch_cents', w_cash.cash_cents, 'fee_cents', 0,
                                                'player_cents', 0, 'guarantee_cents', 0),
           'cash', jsonb_build_object('card_cents', 0, 'cash_cents', w_cash.cash_cents, 'guarantee_cents', 0)))
      || jsonb_build_object('half', jsonb_set(jsonb_set(v_quote -> 'half', '{available}', 'false'),
                                              '{losers_pay,available}', 'false'));
  else
    v_quote := v_quote || jsonb_build_object('demo', false);
  end if;
  return v_quote;
end;
$function$;

-- collection_is_due: never at the demo venue (no collection, no debts). From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.collection_is_due(p_booking venue_bookings)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(p_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot'), false)
     and p_booking.status = 'confirmed'
     and p_booking.booking_type = 'user_booking'
     and not public.venue_is_demo(p_booking.venue_id)
     and now() >= public.booking_ends_at(p_booking.booking_day, p_booking.end_time)
                  + case when p_booking.collection_requested_at is null then public.rule_collection_delay() else interval '0' end;
$function$;

-- send_cash_prompts: never at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.send_cash_prompts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row record;
  v_amount integer;
  v_count integer := 0;
begin
  for v_row in
    select s.id as share_id, s.profile_id, b.id as booking_id, b.venue_id, b.payment_mode, b.created_by,
           v.name as venue_name
    from public.booking_payment_shares s
    join public.venue_bookings b on b.id = s.booking_id
    join public.venues v on v.id = b.venue_id
    where s.payment_method = 'cash'
      and not v.is_demo
      and s.status in ('authorized', 'paid')
      and s.cash_received_at is null
      and s.cash_prompted_at is null
      and b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
      and b.status = 'confirmed'
      and b.booking_day <= (now() at time zone 'Asia/Nicosia')::date
      and now() >= public.booking_ends_at(b.booking_day, b.end_time)
      and not exists (select 1 from public.booking_collections c where c.booking_id = b.id)
    for update of s skip locked
  loop
    select a.due_pitch_cents into v_amount from public.collection_amounts(v_row.booking_id) a
    where a.share_id = v_row.share_id;
    update public.booking_payment_shares set cash_prompted_at = now() where id = v_row.share_id;
    if coalesce(v_amount, 0) <= 0 then
      continue;
    end if;
    perform public.send_notification(v_row.profile_id, 'cash_unpaid_prompt', jsonb_build_object(
      'title', 'Pay for your game',
      'body', case when v_row.payment_mode = 'each_pays_responsible'
                   then format('Pay %s by card now, or %s will be charged for your spot.',
                               public.money_format_euros(v_amount), public.profile_display_name(v_row.created_by))
                   else format('Pay %s by card now, or remain in debt to %s.',
                               public.money_format_euros(v_amount), v_row.venue_name) end,
      'bookingId', v_row.booking_id,
      'shareId', v_row.share_id,
      'venueId', v_row.venue_id,
      'amountCents', v_amount
    ));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- send_short_game_warnings: never at the demo venue (no top-ups). From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.send_short_game_warnings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_joined integer;
  v_extra integer;
  v_profile uuid;
  v_count integer := 0;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    where b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
      and b.status = 'confirmed'
      and b.booking_type = 'user_booking'
      and not public.venue_is_demo(b.venue_id)
      and b.short_game_warned_at is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
      and now() < public.booking_kickoff_at(b.booking_day, b.start_time)
    for update skip locked
  loop
    update public.venue_bookings set short_game_warned_at = now() where id = v_booking.id;
    select count(*), coalesce(min(a.due_pitch_cents - a.normal_pitch_cents) filter (where not a.is_booker),
                              max(a.due_pitch_cents - a.normal_pitch_cents))
    into v_joined, v_extra
    from public.collection_amounts(v_booking.id) a;
    if v_joined = 0 or v_joined >= v_booking.capacity or v_extra <= 0 then
      continue;
    end if;
    for v_profile in select a.profile_id from public.collection_amounts(v_booking.id) a loop
      perform public.send_notification(v_profile, 'short_game_warning', jsonb_build_object(
        'title', format('You''re %s of %s', v_joined, v_booking.capacity),
        'body', format('If nobody else joins, each player pays %s extra after the match.',
                       public.money_format_euros(v_extra)),
        'bookingId', v_booking.id,
        'joined', v_joined,
        'players', v_booking.capacity,
        'extraCents', v_extra,
        'actions', jsonb_build_array('request_venue_player', 'post_public_request')
      ));
    end loop;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- plan_cash_payment: Pay at venue at the demo venue is never paid by card afterwards. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.plan_cash_payment(p_share_id uuid, p_profile_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_amount integer;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id;
  if v_share.id is null then
    raise exception 'share_not_found';
  end if;
  if v_share.profile_id is distinct from p_profile_id then
    raise exception 'not_your_share';
  end if;
  if public.venue_is_demo((select b.venue_id from public.venue_bookings b where b.id = v_share.booking_id)) then
    raise exception 'demo_not_available';
  end if;
  if v_share.payment_method <> 'cash' then
    raise exception 'not_cash';
  end if;
  if v_share.status not in ('authorized', 'paid') then
    raise exception 'share_not_paid';
  end if;
  if v_share.cash_received_at is not null then
    raise exception 'cash_already_paid';
  end if;
  select * into v_booking from public.venue_bookings where id = v_share.booking_id;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if public.collection_is_due(v_booking)
     or exists (select 1 from public.booking_collections c where c.booking_id = v_booking.id) then
    raise exception 'collection_started';
  end if;
  if now() < public.booking_ends_at(v_booking.booking_day, v_booking.end_time) then
    raise exception 'match_not_over';
  end if;
  select a.due_pitch_cents into v_amount from public.collection_amounts(v_booking.id) a where a.share_id = p_share_id;
  return jsonb_build_object(
    'kind', 'cash',
    'share_id', v_share.id,
    'booking_id', v_booking.id,
    'venue_id', v_booking.venue_id,
    'amount_cents', v_amount,
    'stripe_payment_intent_id', v_share.cash_intent_id,
    'stripe_customer_id', (select stripe_customer_id from public.profiles where id = p_profile_id)
  );
end;
$function$;

-- switch_players_per_side: not at the demo venue (switching moves money: top-ups and credit). From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.switch_players_per_side(p_booking_id uuid, p_players_per_side integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_old_capacity integer;
  v_refusal text;
  v_share public.booking_payment_shares;
  v_part integer;
  v_price record;
  v_credit integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  -- Every share too, so no payment lands half-way through.
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  v_refusal := public.switch_refusal(v_booking, v_uid, p_players_per_side);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  v_old_capacity := v_booking.capacity;
  update public.venue_bookings
  set capacity = p_players_per_side * 2, booked_capacity = coalesce(booked_capacity, capacity),
      switched_at = now(), switched_by = v_uid
  where id = p_booking_id
  returning * into v_booking;

  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid')
      order by is_booker desc, created_at, id
    loop
      if v_share.payment_method = 'cash' and v_share.cash_received_at is null then
        -- Cash not yet paid: they owe the new pitch part at the venue.
        v_part := public.switch_pitch_part(v_booking, v_share, v_booking.capacity);
        update public.booking_payment_shares set pitch_cents = v_part, cash_cents = v_part where id = v_share.id;
      elsif v_share.status = 'pending' and v_share.payment_method = 'card'
            and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new price (paying prices it again).
        select * into v_price from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          v_share.is_booker, exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') or v_share.payment_method = 'cash' then
        -- Paid (or held, or cash received): credit if the pitch part went down.
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' or v_share.payment_method = 'cash' then
          v_credit := v_credit + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  end if;

  -- Every player is told, with what it means for them.
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid', 'covered')
    order by is_booker desc, created_at, id
  loop
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', v_booking.capacity / 2, v_booking.capacity / 2),
      'body', public.switch_notice_body(v_booking, v_share, v_old_capacity),
      'bookingId', v_booking.id,
      'playersPerSide', v_booking.capacity / 2,
      'creditCents', v_share.switch_credit_cents));
  end loop;

  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', v_booking.capacity / 2,
                            'capacity', v_booking.capacity, 'credit_cents', v_credit);
end;
$function$;

-- create_squad_post: posts: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.create_squad_post(p_venue_id uuid, p_scheduled_at timestamp with time zone, p_format text, p_post_type text, p_level text DEFAULT NULL::text, p_team_id uuid DEFAULT NULL::uuid, p_players_needed integer DEFAULT NULL::integer, p_venue_booking_id uuid DEFAULT NULL::uuid, p_position_needed text DEFAULT NULL::text, p_level_needed text DEFAULT NULL::text, p_payment_mode text DEFAULT 'split'::text)
 RETURNS squad_posts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_scheduled_at timestamptz := p_scheduled_at;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_payment_mode not in ('split', 'gipedo_pano') then
    raise exception 'invalid_payment_mode';
  end if;

  if p_post_type = 'opposition' then
    if p_team_id is null then
      raise exception 'team_required';
    end if;
    if not exists (
      select 1 from public.team_members
      where team_id = p_team_id and profile_id = auth.uid() and role = 'captain'
    ) then
      raise exception 'not_captain';
    end if;
  elsif p_post_type = 'players' then
    if p_players_needed is null or p_players_needed < 1 then
      raise exception 'players_needed_required';
    end if;
    -- Gipedo Pano only makes sense once there are two full rosters with a
    -- winner and a loser; a "need players" post never gets there.
    if p_payment_mode <> 'split' then
      raise exception 'invalid_payment_mode';
    end if;
  else
    raise exception 'invalid_post_type';
  end if;

  if p_venue_booking_id is not null then
    -- Locked, as publish_booking does, so two posts for one booking can't race.
    select * into v_booking from public.venue_bookings where id = p_venue_booking_id for update;
    if v_booking.id is null or v_booking.created_by is distinct from auth.uid() then
      raise exception 'not_your_booking';
    end if;
    -- A walk-in or phone booking is never an app booking.
    if v_booking.booking_type = 'counter' then
      raise exception 'counter_booking';
    end if;
    if v_booking.status = 'cancelled' then
      raise exception 'booking_cancelled';
    end if;
    if v_booking.venue_id is distinct from p_venue_id or v_booking.format is distinct from p_format then
      raise exception 'booking_mismatch';
    end if;
    v_scheduled_at := (v_booking.booking_day + v_booking.start_time) at time zone 'Asia/Nicosia';
  end if;

  perform public.assert_venue_live(p_venue_id);
  perform public.assert_not_demo_venue(p_venue_id);

  -- One open players post per booking (30 November): the booker's open one,
  -- however it was made (here or publish_booking), comes back. A post with
  -- no side is side A's, as booking_post_quotes reads it.
  if p_post_type = 'players' and p_venue_booking_id is not null then
    select * into v_post from public.squad_posts
    where venue_booking_id = p_venue_booking_id and type = 'players' and status = 'open' and coalesce(side, 'a') = 'a'
    order by created_at desc, id desc
    limit 1;
    if v_post.id is not null then
      return v_post;
    end if;
  end if;

  insert into public.squad_posts
    (venue_id, scheduled_at, format, type, level, team_id, players_needed, posted_by, status,
     venue_booking_id, position_needed, level_needed, payment_mode)
  values
    (p_venue_id, v_scheduled_at, p_format, p_post_type, p_level, p_team_id, p_players_needed, auth.uid(), 'open',
     p_venue_booking_id, p_position_needed, p_level_needed, p_payment_mode)
  returning * into v_post;

  return v_post;
end;
$function$;

-- publish_booking: publishing a game (a post): not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.publish_booking(p_booking_id uuid, p_kind text)
 RETURNS squad_posts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_error text;
  v_needed integer;
  v_post public.squad_posts;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  if p_kind is null or p_kind not in ('players', 'opposition') then
    raise exception 'invalid_kind';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.booking_kind is null then
    raise exception 'not_found';
  end if;
  if v_booking.booking_kind = 'half' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = auth.uid() and left_at is null
    order by side limit 1;
    if v_side.booking_id is null or (p_kind = 'opposition' and v_side.side <> 'a') then
      raise exception 'not_your_booking';
    end if;
  elsif v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  perform public.assert_not_demo_venue(v_booking.venue_id);

  if p_kind = 'opposition' then
    v_error := public.opposition_open_error(v_booking);
    if v_error is not null then
      raise exception '%', v_error;
    end if;
    if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
      raise exception 'opposition_found';
    end if;
    select * into v_post from public.squad_posts
    where venue_booking_id = p_booking_id and type = 'opposition' and status = 'open';
    if v_post.id is null then
      insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                      players_needed, total, filled, side)
      values ('opposition', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
              v_booking.format, 'open', auth.uid(), p_booking_id, v_booking.capacity / 2, v_booking.capacity / 2, 0, 'b')
      returning * into v_post;
    end if;
    return v_post;
  end if;

  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if v_side.side = 'b' and v_side.paid_at is null then
    raise exception 'side_not_paid';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  v_needed := coalesce(v_side.players, v_booking.capacity)
    - (select count(*) from public.booking_payment_shares s
       where s.booking_id = p_booking_id and (v_side.side is null or s.side = v_side.side)
         and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'));
  if v_needed <= 0 then
    raise exception 'booking_full';
  end if;

  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'players' and status = 'open'
    and coalesce(side, 'a') = coalesce(v_side.side, 'a');
  if v_post.id is not null then
    -- 24 November: the players who already joined it count too, or the next
    -- joiner would find it full (squad_full): joiners so far + open spots.
    v_needed := v_needed + (select count(*) from public.squad_post_joiners j
                            where j.post_id = v_post.id
                              and exists (select 1 from public.booking_payment_shares s
                                          where s.booking_id = p_booking_id and s.profile_id = j.profile_id
                                            and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')));
    update public.squad_posts set players_needed = v_needed, total = v_needed where id = v_post.id returning * into v_post;
    return v_post;
  end if;
  insert into public.squad_posts (type, venue_id, scheduled_at, format, status, posted_by, venue_booking_id,
                                  players_needed, total, filled, side)
  values ('players', v_booking.venue_id, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time),
          v_booking.format, 'open', auth.uid(), p_booking_id, v_needed, v_needed, 0, v_side.side)
  returning * into v_post;
  return v_post;
end;
$function$;

-- offer_opposition: opposition: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.offer_opposition(p_post_id uuid, p_team_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_hold record;
begin
  if not exists (select 1 from public.team_members
    where team_id = p_team_id and profile_id = auth.uid() and role = 'captain') then
    raise exception 'not_captain';
  end if;
  select * into v_post from public.squad_posts where id = p_post_id for update;
  if v_post.id is null then raise exception 'post_not_found'; end if;
  if v_post.type <> 'opposition' then raise exception 'not_an_opposition_post'; end if;
  if v_post.status <> 'open' then raise exception 'post_closed'; end if;
  if v_post.team_id = p_team_id then raise exception 'cannot_offer_own_post'; end if;
  perform public.assert_venue_live(public.squad_post_venue_id(v_post));
  perform public.assert_not_demo_venue(public.squad_post_venue_id(v_post));

  if v_post.venue_booking_id is not null then
    select * into v_booking from public.venue_bookings where id = v_post.venue_booking_id for update;
  end if;

  if v_booking.payment_mode = 'gipedo_pano' then
    if v_booking.status <> 'confirmed'
       or now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_gipedo_opponent_lead() then
      raise exception 'post_closed';
    end if;
    if exists (select 1 from public.booking_payment_shares s
               where s.booking_id = v_booking.id and s.profile_id = auth.uid()
                 and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due')) then
      raise exception 'already_in_booking';
    end if;
    -- A captain who pulled out can't come back (one spot per player per
    -- booking, as for a player who cancels).
    if exists (select 1 from public.booking_payment_shares s
               where s.booking_id = v_booking.id and s.profile_id = auth.uid() and s.gipedo_side is not null
                 and s.status <> 'cancelled') then
      raise exception 'cannot_rejoin';
    end if;
    select * into v_hold from public.money_share(v_booking.amount_cents, v_booking.capacity, 'gipedo_pano', true,
      exists (select 1 from public.profiles where id = auth.uid() and is_premium), 'card');
    insert into public.booking_payment_shares
      (booking_id, profile_id, amount_cents, pitch_cents, fee_cents, cash_cents, is_booker, status, gipedo_side,
       offer_attempt)
    values
      (v_booking.id, auth.uid(), v_hold.card_cents, v_hold.pitch_cents, v_hold.fee_cents, 0, false, 'pending', 'b', 1)
    on conflict (booking_id, profile_id) do update
      set amount_cents = excluded.amount_cents, pitch_cents = excluded.pitch_cents, fee_cents = excluded.fee_cents,
          cash_cents = 0, status = 'pending', gipedo_side = 'b', created_at = now(),
          offer_attempt = coalesce(public.booking_payment_shares.offer_attempt, 1) + 1,
          replaced_intent_ids = case
            when public.booking_payment_shares.stripe_payment_intent_id is null then public.booking_payment_shares.replaced_intent_ids
            else array_append(public.booking_payment_shares.replaced_intent_ids,
                              public.booking_payment_shares.stripe_payment_intent_id) end,
          stripe_payment_intent_id = null, stripe_setup_intent_id = null, payment_method = 'card',
          credit_cents = 0, held_at = null, capture_due_at = null;
  end if;

  update public.squad_posts set status = 'matched', matched_team_id = p_team_id where id = p_post_id;
  insert into public.friendly_matches (squad_post_id, home_team_id, away_team_id, status, score_attempts)
  values (p_post_id, v_post.team_id, p_team_id, 'pending_score', 0);
end;
$function$;

-- invite_opposition: opposition: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.invite_opposition(p_booking_id uuid, p_profile_ids uuid[] DEFAULT '{}'::uuid[], p_team_ids uuid[] DEFAULT '{}'::uuid[], p_side_a_team_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_error text;
  v_inviter text;
  v_invite public.booking_opposition_invites;
  v_captain uuid;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  perform public.assert_age_ok();
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.created_by is distinct from auth.uid()
     and not exists (select 1 from public.booking_sides s
                     where s.booking_id = p_booking_id and s.side = 'a' and s.captain_id = auth.uid()) then
    raise exception 'not_your_booking';
  end if;
  v_error := public.opposition_open_error(v_booking);
  if v_error is not null then
    raise exception '%', v_error;
  end if;
  if exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b') then
    raise exception 'opposition_found';
  end if;
  -- S20C: inviting a team with another Play as team (or none) changes side
  -- A's team, which an offer out names: refused only then, as
  -- set_my_side_a_team. Searching or none left, the next offer uses it.
  if cardinality(coalesce(p_team_ids, '{}')) > 0
     and p_side_a_team_id is distinct from (select s.team_id from public.booking_sides s
                                            where s.booking_id = p_booking_id and s.side = 'a')
     and (exists (select 1 from public.opponent_requests r where r.booking_id = p_booking_id and r.status = 'offered')
          or exists (select 1 from public.opponent_offers o where o.booking_id = p_booking_id and o.status = 'open')) then
    raise exception 'opponent_search_open';
  end if;
  perform public.assert_venue_live(v_booking.venue_id);
  perform public.assert_not_demo_venue(v_booking.venue_id);
  select coalesce(username, full_name, 'A player') into v_inviter from public.profiles where id = auth.uid();

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_profile_id, invited_by)
    select p_booking_id, p.id, auth.uid()
    from (select distinct unnest(coalesce(p_profile_ids, '{}')) as id) x
    join public.profiles p on p.id = x.id
    where p.id <> auth.uid()
      and not exists (select 1 from public.booking_payment_shares s
                      where s.booking_id = p_booking_id and s.profile_id = p.id
                        and s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due'))
    on conflict (booking_id, invited_profile_id) where invited_profile_id is not null do nothing
    returning *
  loop
    perform public.send_notification(v_invite.invited_profile_id, 'opposition_invite', jsonb_build_object(
      'title', 'Play against us?',
      'body', format('%s invited you to bring a team and play against them at %s.', v_inviter, public.booking_label(v_booking)),
      'bookingId', p_booking_id, 'inviteId', v_invite.id)
      || public.notice_ids(null, case when cardinality(coalesce(p_team_ids, '{}')) > 0 then p_side_a_team_id
                                 else (select s.team_id from public.booking_sides s
                                       where s.booking_id = p_booking_id and s.side = 'a') end));
    v_count := v_count + 1;
  end loop;

  for v_invite in
    insert into public.booking_opposition_invites (booking_id, invited_team_id, invited_by)
    select p_booking_id, t.id, auth.uid()
    from (select distinct unnest(coalesce(p_team_ids, '{}')) as id) x
    join public.teams t on t.id = x.id
    on conflict (booking_id, invited_team_id) where invited_team_id is not null do nothing
    returning *
  loop
    for v_captain in
      select tm.profile_id from public.team_members tm
      where tm.team_id = v_invite.invited_team_id and tm.role = 'captain' and tm.profile_id <> auth.uid()
    loop
      perform public.send_notification(v_captain, 'opposition_invite', jsonb_build_object(
        'title', 'Play against us?',
        'body', format('%s invited your team to play against them at %s.', v_inviter, public.booking_label(v_booking)),
        'bookingId', p_booking_id, 'inviteId', v_invite.id, 'teamId', v_invite.invited_team_id));
    end loop;
    v_count := v_count + 1;
  end loop;

  -- S20A: inviting a team sets the team he plays as. After the invites, so
  -- it can't be one of them; a refusal undoes the invites.
  if cardinality(coalesce(p_team_ids, '{}')) > 0 then
    perform public.set_booking_side_a_team(p_booking_id, auth.uid(), p_side_a_team_id);
  end if;
  return v_count;
end;
$function$;

-- join_squad_post: posts: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.join_squad_post(p_post_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_joined_count integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_post from public.squad_posts where id = p_post_id for update;
  if v_post.id is null then
    raise exception 'post_not_found';
  end if;
  if v_post.type <> 'players' then
    raise exception 'not_a_players_post';
  end if;
  if v_post.status <> 'open' then
    raise exception 'post_closed';
  end if;
  perform public.assert_venue_live(public.squad_post_venue_id(v_post));
  perform public.assert_not_demo_venue(public.squad_post_venue_id(v_post));

  select count(*) into v_joined_count from public.squad_post_joiners where post_id = p_post_id;
  if v_joined_count >= v_post.players_needed then
    raise exception 'squad_full';
  end if;

  begin
    insert into public.squad_post_joiners (post_id, profile_id) values (p_post_id, auth.uid());
  exception when unique_violation then
    raise exception 'already_joined';
  end;
end;
$function$;

-- accept_opposition_internal: opposition: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.accept_opposition_internal(p_booking_id uuid, p_team_id uuid, p_mode text, p_losers_pay boolean DEFAULT false, p_captain uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform public.assert_not_demo_venue(v_booking.venue_id);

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
    'bookingId', v_booking.id)
    || public.notice_ids(null, p_team_id));

  return jsonb_build_object(
    'booking_id', v_booking.id, 'side', 'b', 'share_id', v_share_id, 'payment_mode', p_mode,
    'amount_cents', coalesce(v_money.card_cents, 0),
    'pay_by', public.money_payment_window_ends_at(now()));
end;
$function$;

-- offer_venue_player: the venue's offered players: not at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.offer_venue_player(p_booking_id uuid, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_name text := btrim(coalesce(p_name, ''));
  v_offer public.booking_venue_players;
  v_open integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- Lock order: check staff with a plain select first, so a non-staff caller
  -- never takes the booking lock.
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'booking_not_found';
  end if;
  perform public.assert_not_demo_venue(v_booking.venue_id);
  if not public.is_venue_staff(v_booking.venue_id) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.booking_type <> 'user_booking' then
    raise exception 'not_an_app_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_booking.status <> 'confirmed' then
    raise exception 'booking_not_confirmed';
  end if;
  if v_booking.payment_mode is null or v_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then
    raise exception 'not_each_pays';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    raise exception 'booking_started';
  end if;
  if v_name = '' then
    raise exception 'name_required';
  end if;
  if char_length(v_name) > 40 then
    raise exception 'name_too_long';
  end if;
  select count(*) into v_open from public.booking_venue_players
  where booking_id = p_booking_id and status = 'offered';
  if public.booking_spots_taken(p_booking_id) + v_open >= public.booking_total_shares_needed(p_booking_id) then
    raise exception 'no_empty_spot';
  end if;

  insert into public.booking_venue_players (booking_id, venue_id, name, offered_by)
  values (p_booking_id, v_booking.venue_id, v_name, v_uid)
  returning * into v_offer;

  perform public.send_notification(v_booking.created_by, 'venue_player_offered', jsonb_build_object(
    'title', coalesce((select v.name from public.venues v where v.id = v_booking.venue_id), 'The venue')
             || ' offered a player',
    'body', format('%s for %s. %s plays free; the team''s amounts don''t change.',
                   v_name, public.venue_player_when(v_booking), v_name),
    'bookingId', p_booking_id,
    'offerId', v_offer.id,
    'name', v_name,
    'venueId', v_booking.venue_id,
    'actions', jsonb_build_array('accept', 'decline')));

  return jsonb_build_object('id', v_offer.id, 'name', v_offer.name, 'state', v_offer.status);
end;
$function$;

-- apply_match_levels: games at the demo venue move no level. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.apply_match_levels(p_match_id uuid, p_now timestamp with time zone DEFAULT now())
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_match public.matches;
  r public.app_rules := public.app_rules_now();
  v_avg_a numeric;
  v_avg_b numeric;
  v_p record;
  v_level public.player_levels;
  v_s numeric;
  v_e numeric;
  v_k numeric;
  v_after numeric;
  v_final numeric;
  v_rating numeric;
  v_profiles uuid[];
  v_players uuid[];
  v_sides text[];
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  if public.venue_is_demo(v_match.venue_id) then
    return 'skipped_demo_venue';
  end if;
  if v_match.levels_applied_at is not null then
    return 'already';
  end if;
  if v_match.status in ('scheduled', 'played')
     or (v_match.status = 'confirmed'
         and p_now < greatest(v_match.confirmed_at + interval '24 hours', v_match.result_deadline_at)) then
    return 'not_yet';
  end if;
  -- A lone captain's score waits for the players' check: 24 hours without
  -- an answer count as accepted.
  if v_match.score_check = 'pending' then
    if p_now < v_match.score_check_since + interval '24 hours' then
      return 'not_yet';
    end if;
    update public.matches set score_check = 'accepted', score_check_at = v_match.score_check_since + interval '24 hours'
    where id = p_match_id;
  end if;

  update public.matches set levels_applied_at = p_now where id = p_match_id;

  -- Still rejected when the booker's correction window has closed: no level
  -- moves (the ratings and stats stay).
  if v_match.status <> 'confirmed' or v_match.forfeit_side is not null or not v_match.is_competitive
     or v_match.score_check is not distinct from 'rejected'
     or v_match.side_a_score is null or v_match.side_b_score is null then
    return 'skipped';
  end if;

  -- The ratings are final once voting has closed (Man of the Match).
  if v_match.ratings_final_at is null then
    perform public.match_compute_ratings(p_match_id, p_now);
    update public.matches set ratings_final_at = p_now where id = p_match_id;
  end if;

  -- Who counts: checked in, a profile, a side, not left (1b.2). Both sides
  -- need one (a Futty player who played), or no level moves.
  select array_agg(mp.profile_id order by mp.profile_id), array_agg(mp.id order by mp.profile_id),
         array_agg(mp.side order by mp.profile_id)
  into v_profiles, v_players, v_sides
  from public.match_players mp
  join public.match_attendance a on a.match_id = mp.match_id and a.profile_id = mp.profile_id
  where mp.match_id = p_match_id and mp.left_at is null and mp.profile_id is not null and mp.side in ('a', 'b');

  if v_sides is null or not 'a' = any (v_sides) or not 'b' = any (v_sides) then
    return 'skipped';
  end if;

  insert into public.player_levels (profile_id, level, provisional, reliability_pct, competitive_matches, source)
  select u.profile_id, r.level_default, true, 0, 0, 'default' from unnest(v_profiles) u(profile_id)
  on conflict (profile_id) do nothing;
  perform 1 from public.player_levels where profile_id = any (v_profiles) order by profile_id for update;

  select avg(pl.level) filter (where u.side = 'a'), avg(pl.level) filter (where u.side = 'b')
  into v_avg_a, v_avg_b
  from unnest(v_profiles, v_sides) u(profile_id, side)
  join public.player_levels pl on pl.profile_id = u.profile_id;

  for v_p in select * from unnest(v_profiles, v_players, v_sides) u(profile_id, player_id, side) loop
    select * into v_level from public.player_levels where profile_id = v_p.profile_id;
    v_s := case sign(v_match.side_a_score - v_match.side_b_score) * (case v_p.side when 'a' then 1 else -1 end)
             when 1 then 1 when 0 then 0.5 else 0 end;
    v_e := 1 / (1 + power(10::numeric, (case v_p.side when 'a' then v_avg_b - v_avg_a else v_avg_a - v_avg_b end)
                                       / r.level_elo_divisor));
    v_k := case when v_level.competitive_matches < r.level_k_new_matches then r.level_k_new else r.level_k end;
    v_after := round(least(r.level_max, greatest(r.level_min,
                 v_level.level + v_k * (v_s - v_e) * (1 - v_level.reliability_pct / 200.0))), 2);
    insert into public.player_level_history (profile_id, match_id, reason, level_before, level_after)
    values (v_p.profile_id, p_match_id, 'result', v_level.level, v_after);

    v_final := v_after;
    select mr.rating into v_rating from public.match_player_ratings mr
    where mr.match_id = p_match_id and mr.player_id = v_p.player_id;
    if v_rating is not null then
      v_final := round(least(r.level_max, greatest(r.level_min, v_after
                 + least(r.level_nudge_max, greatest(-r.level_nudge_max,
                     r.level_nudge_max * (v_rating - r.level_nudge_centre) / r.level_nudge_span)))), 2);
      insert into public.player_level_history (profile_id, match_id, reason, level_before, level_after)
      values (v_p.profile_id, p_match_id, 'ratings', v_after, v_final);
    end if;

    update public.player_levels
    set level = v_final,
        competitive_matches = competitive_matches + 1,
        reliability_pct = least(100, 5 * (competitive_matches + 1)),
        provisional = competitive_matches + 1 < 5,
        updated_at = p_now
    where profile_id = v_p.profile_id;
  end loop;
  return 'applied';
end;
$function$;

-- rate_match_player: no ratings at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.rate_match_player(p_match_id uuid, p_player_id uuid, p_score integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_player public.match_players;
  v_rated integer;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then
    raise exception 'match_not_found';
  end if;
  perform public.assert_not_demo_venue(v_match.venue_id);
  if not public.match_played(p_match_id, v_uid) then
    raise exception 'not_checked_in';
  end if;
  if v_match.status <> 'confirmed' or v_match.forfeit_side is not null then
    raise exception 'match_not_confirmed';
  end if;
  if now() >= v_match.confirmed_at + interval '24 hours' then
    raise exception 'rating_closed';
  end if;

  select * into v_player from public.match_players where id = p_player_id and match_id = p_match_id;
  if v_player.profile_id = v_uid then
    raise exception 'cannot_rate_self';
  end if;
  if v_player.id is null or v_player.profile_id is null or not public.match_played(p_match_id, v_player.profile_id) then
    raise exception 'player_not_eligible';
  end if;
  if p_score is null or p_score not between 1 and 10 then
    raise exception 'invalid_score';
  end if;

  insert into public.match_ratings (match_id, rater_profile_id, rated_player_id, score)
  values (p_match_id, v_uid, p_player_id, p_score)
  on conflict do nothing;
  get diagnostics v_rated = row_count;
  if v_rated = 0 then
    raise exception 'already_rated';
  end if;
end;
$function$;

-- cast_motm_vote: no man of the match at the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.cast_motm_vote(p_match_id uuid, p_nominee_player_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_nominee public.match_players;
  v_voted integer;
begin
  select * into v_match from public.matches where id = p_match_id;
  if not found then
    raise exception 'match_not_found';
  end if;
  perform public.assert_not_demo_venue(v_match.venue_id);
  if not public.match_played(p_match_id, v_uid) then
    raise exception 'not_checked_in';
  end if;
  if v_match.status <> 'confirmed' or v_match.forfeit_side is not null then
    raise exception 'match_not_confirmed';
  end if;
  if now() >= v_match.confirmed_at + interval '24 hours' then
    raise exception 'voting_closed';
  end if;

  select * into v_nominee from public.match_players where id = p_nominee_player_id and match_id = p_match_id;
  if v_nominee.profile_id = v_uid then
    raise exception 'cannot_vote_for_self';
  end if;
  if v_nominee.id is null or v_nominee.profile_id is null or not public.match_played(p_match_id, v_nominee.profile_id) then
    raise exception 'nominee_not_eligible';
  end if;

  insert into public.motm_votes (match_id, voter_profile_id, nominee_player_id)
  values (p_match_id, v_uid, p_nominee_player_id)
  on conflict do nothing;
  get diagnostics v_voted = row_count;
  if v_voted = 0 then
    raise exception 'already_voted';
  end if;
end;
$function$;

-- log_booking_result: the older result log: the result is kept, the player's counters don't move. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.log_booking_result(p_booking_id uuid, p_goals_for integer, p_goals_against integer)
 RETURNS venue_bookings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_result text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_goals_for < 0 or p_goals_against < 0 then
    raise exception 'invalid_score';
  end if;

  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;

  if v_booking.created_by is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;

  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;

  if v_booking.result is not null then
    raise exception 'already_logged';
  end if;

  -- booking_day/end_time are plain date/time (Cyprus wall-clock, no zone
  -- attached) — same reasoning as book_slot's slot_in_past check and
  -- submit_fixture_score's too_early check: compare in Cyprus local time
  -- explicitly rather than relying on the database session's timezone.
  if now() < (v_booking.booking_day + v_booking.end_time) at time zone 'Asia/Nicosia' then
    raise exception 'too_early';
  end if;

  v_result := case
    when p_goals_for > p_goals_against then 'won'
    when p_goals_for < p_goals_against then 'lost'
    else 'drawn'
  end;

  update public.venue_bookings
  set result = v_result,
      result_goals_for = p_goals_for,
      result_goals_against = p_goals_against,
      result_logged_at = now()
  where id = p_booking_id
  returning * into v_booking;

  if public.venue_is_demo(v_booking.venue_id) then
    return v_booking;
  end if;

  update public.profiles
  set played = played + 1,
      won = won + case when v_result = 'won' then 1 else 0 end,
      drawn = drawn + case when v_result = 'drawn' then 1 else 0 end,
      lost = lost + case when v_result = 'lost' then 1 else 0 end,
      goals = goals + p_goals_for
  where id = auth.uid();

  return v_booking;
end;
$function$;

-- release_unlive_unsigned: never switches off the demo venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.release_unlive_unsigned()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
begin
  update public.venues set is_live = false where is_live and signed_at is null and not is_demo;
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

-- release_check: passes with a signed live venue or the demo venue; checks the demo account reaches Pay at venue. From its latest definition; the diff is in the PR.
CREATE OR REPLACE FUNCTION public.release_check(p_demo_email text DEFAULT 'review@futty.app'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_problems jsonb := '[]'::jsonb;
  v_demo uuid;
  v_venue record;
  v_format text;
  v_day date;
  v_slot record;
  v_quote jsonb;
  v_claims text := current_setting('request.jwt.claims', true);
  v_demo_venue uuid := (select v.id from public.venues v where v.is_demo and v.is_live);
  v_demo_check jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('problem', 'unsigned_venue_live', 'venue_id', v.id, 'name', v.name)
                            order by v.name), '[]'::jsonb)
    into v_problems
  from public.venues v where v.is_live and v.signed_at is null and not v.is_demo;

  if not exists (select 1 from public.venues v where v.is_live and v.signed_at is not null) and v_demo_venue is null then
    v_problems := v_problems || jsonb_build_array(jsonb_build_object('problem', 'no_signed_venue'));
  end if;

  select u.id into v_demo from auth.users u where lower(u.email) = lower(p_demo_email);
  if v_demo is null or not exists (select 1 from public.profiles p where p.id = v_demo) then
    v_problems := v_problems || jsonb_build_array(jsonb_build_object('problem', 'demo_account_missing', 'email', p_demo_email));
  else
    -- Ask as the demo account, as the app does.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_demo, 'role', 'authenticated')::text, true);
    <<venues>>
    for v_venue in select v.id from public.venues v where v.is_live and v.signed_at is not null order by v.signed_at, v.id loop
      for v_format in select distinct p.size from public.pitches p where p.venue_id = v_venue.id order by 1 loop
        for v_day in select (now() at time zone 'Asia/Nicosia')::date + d from generate_series(0, 6) d loop
          for v_slot in select * from public.venue_free_slots(v_venue.id, v_day, v_format) loop
            begin
              v_quote := public.booking_quote(v_venue.id, v_day, v_slot.start_time, v_slot.end_time, v_format, 5);
            exception when others then
              v_quote := null;
            end;
            exit venues when v_quote is not null;
          end loop;
        end loop;
      end loop;
    end loop;
    if v_demo_venue is not null then
      v_demo_check := public.release_demo_venue_check(v_demo_venue);
    end if;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
    if v_demo_check is not null then
      if v_demo_check ? 'problem' then
        v_problems := v_problems || jsonb_build_array(v_demo_check || jsonb_build_object('email', p_demo_email));
      elsif v_quote is null then
        v_quote := v_demo_check -> 'quote';
      end if;
    end if;
    if v_quote is null and not v_problems @> '[{"problem": "demo_cannot_see_demo_venue"}]' then
      v_problems := v_problems || jsonb_build_array(jsonb_build_object('problem', 'demo_cannot_quote', 'email', p_demo_email));
    end if;
  end if;

  return jsonb_build_object('ok', jsonb_array_length(v_problems) = 0, 'problems', v_problems, 'quote', v_quote,
                            'demo', v_demo_check - 'quote');
end;
$function$;

-- match_stat_players: games at the demo venue count for no stats, man of the
-- match, leaderboards, season stats or Team of the Week (all read this view).
-- From its latest definition; the only change is the WHERE.
create or replace view public.match_stat_players as
 SELECT p.profile_id,
    p.match_id,
    mp.id AS player_id,
    p.kickoff_at,
    EXTRACT(year FROM (p.kickoff_at AT TIME ZONE 'Asia/Nicosia'::text))::integer AS season_year,
    lf.league_id,
    p.venue_id,
    NULLIF(lower(btrim(v.city)), ''::text) AS city_key,
    p.side,
    p.team_id,
    p.result,
    p.forfeit_side IS NOT NULL AS is_forfeit,
    stats_side_goals(p.goals_for, p.forfeit_side, p.side, true) AS team_goals_for,
    stats_side_goals(p.goals_against, p.forfeit_side, p.side, false) AS team_goals_against,
        CASE
            WHEN mp."position" = 'gk'::text THEN 'gk'::text
            WHEN mp."position" ~~ 'd%'::text THEN 'def'::text
            WHEN mp."position" ~~ 'm%'::text THEN 'mid'::text
            WHEN mp."position" ~~ 'f%'::text THEN 'fwd'::text
            ELSE 'outfield'::text
        END AS position_group,
    (( SELECT count(*) AS count
           FROM match_goals g
          WHERE g.match_id = p.match_id AND g.scorer_player_id = mp.id))::integer AS goals,
    ((( SELECT count(*) AS count
           FROM match_goals g
          WHERE g.match_id = p.match_id AND g.assist_player_id = mp.id)) + COALESCE(( SELECT x.assists
           FROM match_assists x
          WHERE x.match_id = p.match_id AND x.player_id = mp.id), 0))::integer AS assists,
    m.forfeit_side IS NULL AND now() >= (m.confirmed_at + '24:00:00'::interval) AND (EXISTS ( WITH tally AS (
                 SELECT x.nominee_player_id,
                    count(*) AS votes
                   FROM motm_votes x
                  WHERE x.match_id = p.match_id
                  GROUP BY x.nominee_player_id
                )
         SELECT 1
           FROM tally t
          WHERE t.nominee_player_id = mp.id AND t.votes = (( SELECT max(tally.votes) AS max
                   FROM tally)))) AS motm,
    match_rating_shown(p.match_id, mp.id) AS rating,
    m.competitive
   FROM match_form_players p
     JOIN matches m ON m.id = p.match_id
     JOIN match_players mp ON mp.match_id = p.match_id AND mp.profile_id = p.profile_id
     LEFT JOIN venues v ON v.id = p.venue_id
     LEFT JOIN league_fixtures lf ON lf.id = m.league_fixture_id
  WHERE NOT COALESCE(v.is_demo, false);

-- founder_kpi_bookings: the founder KPIs leave out every booking at the demo venue (bookings, bookers, shares, guarantee cash). From its latest definition (20261129235000_pay_founder_kpis.sql); the diff is in the PR.
CREATE OR REPLACE FUNCTION public.founder_kpi_bookings()
 RETURNS TABLE(id uuid, created_by uuid, created_at timestamp with time zone, booking_day date, status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select b.id, b.created_by, b.created_at, b.booking_day, b.status
  from public.venue_bookings b
  join public.venues v on v.id = b.venue_id
  where b.booking_type = 'user_booking'
    and b.booking_kind is not null
    and v.is_live and not v.is_demo
    and not exists (select 1 from public.app_admins a where a.profile_id = b.created_by);
$function$;

-- founder_kpis: the demo venue is not a live venue, and its hours are not counted (sections 4 and 5). From its latest definition (20261129235000_pay_founder_kpis.sql); the diff is in the PR.
CREATE OR REPLACE FUNCTION public.founder_kpis(p_week_start date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ws date := p_week_start;
  -- Cyprus midnight at each edge, for timestamptz columns.
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_before timestamptz;
  v_four_weeks timestamptz;
  v_week tsrange;
  v_bookings jsonb;
  v_bookers jsonb;
  v_shares jsonb;
  v_live integer;
  v_venues jsonb;
begin
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'not_a_monday';
  end if;
  v_t0 := v_ws::timestamp at time zone 'Asia/Nicosia';
  v_t1 := (v_ws + 7)::timestamp at time zone 'Asia/Nicosia';
  v_before := (v_ws - 28)::timestamp at time zone 'Asia/Nicosia';
  v_four_weeks := (v_ws - 21)::timestamp at time zone 'Asia/Nicosia';
  -- Booking days and pitch slots are Cyprus wall-clock time already.
  v_week := tsrange(v_ws::timestamp, (v_ws + 7)::timestamp, '[)');

  -- 1
  select jsonb_build_object(
    'made', count(*) filter (where b.created_at >= v_t0 and b.created_at < v_t1),
    'played', count(*) filter (where b.booking_day >= v_ws and b.booking_day < v_ws + 7
                                 and b.status is distinct from 'cancelled'),
    'cancelled_by_people', count(*) filter (
      where exists (select 1 from public.booking_cancellations c
                    where c.booking_id = b.id and c.ends_booking and c.cancelled_at >= v_t0 and c.cancelled_at < v_t1)),
    'cancelled_due', count(*) filter (where b.status = 'cancelled' and b.booking_day >= v_ws and b.booking_day < v_ws + 7),
    'cancelled_due_automatic', count(*) filter (
      where b.status = 'cancelled' and b.booking_day >= v_ws and b.booking_day < v_ws + 7
        and not exists (select 1 from public.booking_cancellations c where c.booking_id = b.id and c.ends_booking))
  )
  into v_bookings
  from public.founder_kpi_bookings() b;

  -- 2
  select jsonb_build_object(
    'recurring', (
      select count(distinct b.created_by)
      from public.founder_kpi_bookings() b
      where b.created_at >= v_t0 and b.created_at < v_t1
        and exists (select 1 from public.founder_kpi_bookings() e
                    where e.created_by = b.created_by and e.created_at >= v_before and e.created_at < v_t0)),
    'frequent', (
      select count(*)
      from (select b.created_by
            from public.founder_kpi_bookings() b
            where b.created_by is not null and b.created_at >= v_four_weeks and b.created_at < v_t1
            group by b.created_by
            having count(*) >= 2) as f)
  )
  into v_bookers;

  -- 3
  with played as (
    select b.id from public.founder_kpi_bookings() b
    where b.booking_day >= v_ws and b.booking_day < v_ws + 7 and b.status is distinct from 'cancelled'
  ),
  shares as (
    select
      count(*) filter (where (s.payment_method = 'card' and s.status in ('paid', 'covered'))
                          or (s.payment_method = 'cash' and s.status not in ('refunded', 'cancelled')
                              and s.cash_received_at is not null and s.cash_received_by is null)) as app,
      count(*) filter (where s.payment_method = 'cash' and s.status not in ('refunded', 'cancelled')
                         and s.cash_received_by is not null) as cash
    from public.booking_payment_shares s
    join played p on p.id = s.booking_id
    where not exists (select 1 from public.app_admins a where a.profile_id = s.profile_id)
  )
  select jsonb_build_object(
    'app', s.app,
    'cash', s.cash,
    'guarantee_cash', (
      select count(*)
      from public.booking_collection_items i
      join played p on p.id = i.booking_id
      where i.kind = 'unpaid_cash' and i.status = 'covered'
        and not exists (select 1 from public.app_admins a where a.profile_id = i.profile_id)),
    'app_pct', case when s.app + s.cash > 0 then round(100.0 * s.app / (s.app + s.cash))::integer end
  )
  into v_shares
  from shares s;

  -- 4 and 5
  with live as (
    select v.id, v.name
    from public.venues v
    where v.is_live and not v.is_demo
      and exists (select 1 from public.pitches p where p.venue_id = v.id)
      and not exists (
        select 1
        from (select unnest(p.formats) as format from public.pitches p where p.venue_id = v.id
              union
              select c.format from public.pitch_combinations c where c.venue_id = v.id) as offered
        where not exists (select 1 from public.price_rules r where r.venue_id = v.id and r.format = offered.format))
  ),
  pitch_days as (
    select l.id as venue_id, p.id as pitch_id, g.day::date as day,
           tsmultirange(tsrange(g.day::date + h.opens, g.day::date + h.closes, '[)')) as opening
    from live l
    join public.pitches p on p.venue_id = l.id and p.is_open
    cross join generate_series(v_ws::timestamp, (v_ws + 6)::timestamp, interval '1 day') as g (day)
    cross join lateral public.venue_hours_on(l.id, g.day::date) as h
    where not h.closed and h.opens is not null
  ),
  free as (
    select d.venue_id, d.pitch_id, d.day,
           d.opening - coalesce((
             select range_agg(case when vb.starts_at is null
                                   then tsrange(d.day::timestamp, (d.day + 1)::timestamp, '[)')
                                   else tsrange(d.day + vb.starts_at, d.day + vb.ends_at, '[)') end)
             from public.venue_blocks vb
             where vb.venue_id = d.venue_id and vb.block_day = d.day
               and (vb.pitch_id is null or vb.pitch_id = d.pitch_id)), '{}'::tsmultirange) as unblocked
    from pitch_days d
  ),
  open_time as (
    select f.venue_id,
           sum(public.founder_kpi_hours(f.unblocked - t.training)) as open_h,
           sum(public.founder_kpi_hours(f.unblocked) - public.founder_kpi_hours(f.unblocked - t.training)) as training_h
    from free f
    cross join lateral (
      select coalesce(range_agg(bp.slot), '{}'::tsmultirange) as training
      from public.booking_pitches bp
      join public.venue_bookings b on b.id = bp.booking_id
      where bp.pitch_id = f.pitch_id and b.booking_type = 'owner_block' and b.status is distinct from 'cancelled'
        and bp.slot && tsrange(f.day::timestamp, (f.day + 1)::timestamp, '[)')
    ) as t
    group by f.venue_id
  ),
  booked as (
    select b.venue_id,
           sum(extract(epoch from upper(bp.slot * v_week) - lower(bp.slot * v_week)))
             filter (where b.booking_type = 'user_booking') / 3600 as app_h,
           sum(extract(epoch from upper(bp.slot * v_week) - lower(bp.slot * v_week)))
             filter (where b.booking_type = 'counter') / 3600 as counter_h
    from public.booking_pitches bp
    join public.venue_bookings b on b.id = bp.booking_id
    where b.venue_id in (select id from live)
      and bp.slot && v_week
      and b.status is distinct from 'cancelled'
      and (b.booking_type = 'user_booking'
           or (b.booking_type = 'counter'
               and exists (select 1 from public.venue_counter_bookings c
                           where c.booking_id = b.id and c.cancelled_at is null)))
      and not exists (select 1 from public.app_admins a where a.profile_id = b.created_by)
    group by b.venue_id
  ),
  per_venue as (
    select l.name,
           round(coalesce(o.open_h, 0), 1) as open_h,
           round(coalesce(k.app_h, 0), 1) as app_h,
           round(coalesce(k.counter_h, 0), 1) as counter_h,
           round(coalesce(o.training_h, 0), 1) as training_h,
           case when coalesce(o.open_h, 0) > 0 then round(100.0 * coalesce(k.app_h, 0) / o.open_h)::integer end as app_pct
    from live l
    left join open_time o on o.venue_id = l.id
    left join booked k on k.venue_id = l.id
  )
  select (select count(*) from live),
         coalesce((select jsonb_agg(jsonb_build_object('name', v.name, 'open_h', v.open_h, 'app_h', v.app_h,
                                                       'counter_h', v.counter_h, 'training_h', v.training_h,
                                                       'app_pct', v.app_pct)
                                    order by v.name)
                   from per_venue v), '[]'::jsonb)
  into v_live, v_venues;

  return jsonb_build_object(
    'week_start', v_ws,
    'bookings', v_bookings,
    'bookers', v_bookers,
    'shares', v_shares,
    'venues_live', v_live,
    'venues', v_venues
  );
end;
$function$;

-- ---- Pay at venue ---------------------------------------------------------------

-- The only way to pay at the demo venue, for the booker and every player who
-- joins: their own pitch part at the venue. No service fee, no card, no
-- guarantee and no Stripe call. The booker's Pay at venue confirms the
-- booking. The caller pays only their own share.
create function public.pay_demo_share(p_share_id uuid)
returns public.booking_payment_shares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_venue public.venues;
  v_part record;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings
  where id = (select s.booking_id from public.booking_payment_shares s where s.id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null then
    raise exception 'share_not_found';
  end if;
  if v_share.profile_id is distinct from v_me then
    raise exception 'not_your_share';
  end if;
  select * into v_venue from public.venues where id = v_booking.venue_id;
  if not coalesce(v_venue.is_demo, false) then
    raise exception 'demo_not_available';
  end if;
  if not public.venue_open(v_venue) then
    raise exception 'venue_not_live';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  if v_share.status <> 'pending' then
    raise exception 'share_not_pending';
  end if;
  if public.profile_has_debt(v_me) then
    raise exception 'player_in_debt';
  end if;
  if v_share.is_booker and v_booking.status = 'pending_payment'
     and now() > public.booking_payment_window_ends_at(v_booking) then
    raise exception 'payment_window_closed';
  end if;

  select x.pitch_cents, x.cash_cents into v_part
  from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, v_share.is_booker, false, 'cash') x;

  update public.booking_payment_shares
  set status = 'paid', paid_at = now(), payment_method = 'cash', amount_cents = 0, fee_cents = 0, credit_cents = 0,
      pitch_cents = v_part.pitch_cents, cash_cents = v_part.cash_cents
  where id = v_share.id
  returning * into v_share;

  if v_share.is_booker then
    update public.venue_bookings set status = 'confirmed' where id = v_booking.id and status = 'pending_payment';
  end if;
  return v_share;
end;
$$;

revoke all on function public.pay_demo_share(uuid) from public, anon;
grant execute on function public.pay_demo_share(uuid) to authenticated, service_role;

-- ---- release_check's demo venue check --------------------------------------------

-- Asked as the demo account (release_check sets its claims): it sees the demo
-- venue, and a free time there quotes with Pay at venue as the only way to
-- pay. A problem, or the venue, its ways to pay and the quote.
create function public.release_demo_venue_check(p_venue_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_format text;
  v_day date;
  v_slot record;
  v_quote jsonb;
begin
  if not public.venue_visible(p_venue_id) then
    return jsonb_build_object('problem', 'demo_cannot_see_demo_venue', 'venue_id', p_venue_id);
  end if;
  <<slots>>
  for v_format in select distinct p.size from public.pitches p where p.venue_id = p_venue_id order by 1 loop
    for v_day in select (now() at time zone 'Asia/Nicosia')::date + d from generate_series(0, 6) d loop
      for v_slot in select * from public.venue_free_slots(p_venue_id, v_day, v_format) loop
        begin
          v_quote := public.booking_quote_v2(p_venue_id, v_day, v_slot.start_time, v_slot.end_time, v_format, 5);
        exception when others then
          v_quote := null;
        end;
        exit slots when v_quote is not null;
      end loop;
    end loop;
  end loop;
  if v_quote is null then
    return jsonb_build_object('problem', 'demo_cannot_quote_demo_venue', 'venue_id', p_venue_id);
  end if;
  if not coalesce((v_quote ->> 'demo')::boolean, false) or not coalesce((v_quote ->> 'cash_allowed')::boolean, false)
     or (v_quote -> 'whole' -> 'cash' ->> 'card_cents')::integer <> 0
     or coalesce((v_quote -> 'half' ->> 'available')::boolean, false) then
    return jsonb_build_object('problem', 'demo_venue_not_pay_at_venue', 'venue_id', p_venue_id);
  end if;
  return jsonb_build_object('venue_id', p_venue_id, 'ways', jsonb_build_array('pay_at_venue'), 'quote', v_quote);
end;
$$;

revoke all on function public.release_demo_venue_check(uuid) from public, anon, authenticated;
grant execute on function public.release_demo_venue_check(uuid) to service_role;
