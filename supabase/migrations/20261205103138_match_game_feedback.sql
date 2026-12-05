-- N3: "How was the game?" (docs/specs/05-product.md section 17, decided by
-- Panos on 4 December), plus the venue's Google review link (Anghelo's call,
-- 5 December; needs Panos's review).
--
-- After a game, the players who played it rate it: 1 to 5 stars and an
-- optional comment, once per player per game, or "Not now". The stars make
-- the venue's rating, shown on the venue page once it has enough of them.
-- Comments are saved but not shown anywhere yet: the public reviews (first
-- name, text filter, reports, founders hiding, venue replies) are N3b. N3b
-- publishes only comments written from app_rules.game_feedback_from, when
-- the card already told the player a comment may show on the venue page.
--
-- Who is asked (game_feedback_eligible, Anghelo's answers of 5 December):
-- a Futty player on the match who hasn't left it and who played it
-- (match_played: checked in or ticked by their captain, the same set as
-- man of the match voting). A game with nothing to log (no opponent) is
-- never logged, so there every Futty player on it who didn't leave counts.
-- Not venue staff, guests or venue-offered players (guests have no
-- profile). If the tick is later taken away, the answer is kept but stops
-- counting until the tick comes back.
--
-- New:
--   app_rules.game_feedback_hours        how long Home's card shows (48)
--   app_rules.venue_rating_min_count     ratings before the venue page shows one (5)
--   app_rules.game_feedback_comment_max  longest comment (200; N3's rule, needs Panos's review)
--   app_rules.game_feedback_from         when this went live: no notification for older games
--   venues.google_review_url             set by the venue's staff in Venue > Contact
--   game_feedback                        one row per player per game
--   game_feedback_eligible(match, profile)  internal
--   venue_rating(venue)                  internal: {average, count} or null
--   get_my_game_feedback_due()           Home's cards: games due, ended within game_feedback_hours
--   get_game_feedback_status(match)      one game, no time limit (after-game sheet, notification)
--   submit_game_feedback(match, stars, comment)
--   dismiss_game_feedback(match)         "Not now"
--   notification type game_feedback      a game with nothing to log gets one push
--
-- Re-created from their latest definitions (the diffs are in the PR):
--   match_reminders_tick  20261202221000_match_no_score_without_opponent.sql:
--                         a game_feedback loop and tick key.
--   venue_page            20261201170000_pay_demo_venue.sql: google_review_url
--                         and rating.
--   set_venue_contact     20261124200000_pay_venue_contact.sql: dropped and
--                         re-created with p_google_review_url.

-- ---- Rules ----------------------------------------------------------------------

alter table public.app_rules
  add column game_feedback_hours integer not null default 48
    constraint app_rules_game_feedback_hours check (game_feedback_hours between 1 and 720),
  add column venue_rating_min_count integer not null default 5
    constraint app_rules_venue_rating_min_count check (venue_rating_min_count >= 1),
  add column game_feedback_comment_max integer not null default 200
    constraint app_rules_game_feedback_comment_max check (game_feedback_comment_max between 1 and 2000),
  add column game_feedback_from timestamptz not null default now();
alter table public.app_rules alter column game_feedback_from drop default;

comment on column public.app_rules.game_feedback_hours is
  'N3 (05 section 17): Home shows "How was the game?" for this many hours after the game ends.';
comment on column public.app_rules.venue_rating_min_count is
  'N3 (05 section 17): the venue page shows a rating once the venue has at least this many.';
comment on column public.app_rules.game_feedback_comment_max is
  'N3: the longest comment on "How was the game?", in characters.';
comment on column public.app_rules.game_feedback_from is
  'N3: when "How was the game?" went live. Older games get no notification; N3b publishes only comments from then.';

-- ---- The venue's Google review link -------------------------------------------------

alter table public.venues add column google_review_url text;

-- ---- Answers --------------------------------------------------------------------

create table public.game_feedback (
  match_id uuid not null references public.matches (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  stars smallint check (stars between 1 and 5),
  comment text check (comment is null or (comment = btrim(comment) and comment <> '')),
  dismissed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (match_id, profile_id),
  -- Either an answer (stars, maybe a comment) or "Not now".
  check ((stars is null) = (dismissed_at is not null)),
  check (stars is not null or comment is null)
);
create index game_feedback_venue_idx on public.game_feedback (venue_id);

alter table public.game_feedback enable row level security;

-- Read your own; writes only through submit_game_feedback and dismiss_game_feedback.
create policy "Players read their own game feedback" on public.game_feedback
  for select to authenticated using (profile_id = auth.uid());

revoke all on table public.game_feedback from anon;
revoke insert, update, delete on table public.game_feedback from authenticated;

-- ---- Notification type -------------------------------------------------------------

insert into public.notification_types (type, always_sent, default_enabled) values
  ('game_feedback', false, true)
on conflict (type) do nothing;

-- ---- Internal helpers ----------------------------------------------------------------

-- Whether p_profile_id is asked about this game, and whether their answer
-- counts: a Futty player on a venue's game that isn't void, who hasn't left,
-- isn't the venue's staff, and played it (or the game had no opponent).
create function public.game_feedback_eligible(p_match_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    where m.id = p_match_id
      and m.venue_id is not null and m.status <> 'void'
      and mp.profile_id = p_profile_id and mp.left_at is null
      and not public.is_venue_staff(m.venue_id, p_profile_id)
      and (public.match_played(m.id, p_profile_id) or not coalesce(public.match_has_opponent(m.id), true))
  );
$$;
revoke all on function public.game_feedback_eligible(uuid, uuid) from public, anon, authenticated;
grant execute on function public.game_feedback_eligible(uuid, uuid) to service_role;

-- The venue's rating: the average stars (1 decimal) and how many, counting
-- only answers whose player still counts; null below venue_rating_min_count.
create function public.venue_rating(p_venue_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when count(*) >= (select r.venue_rating_min_count from public.app_rules r where r.id)
              then jsonb_build_object('average', round(avg(f.stars)::numeric, 1), 'count', count(*)) end
  from public.game_feedback f
  where f.venue_id = p_venue_id and f.stars is not null
    and public.game_feedback_eligible(f.match_id, f.profile_id);
$$;
revoke all on function public.venue_rating(uuid) from public, anon, authenticated;
grant execute on function public.venue_rating(uuid) to service_role;

-- The checks submit and dismiss share. Returns the match's venue.
create function public.game_feedback_check(p_match_id uuid, p_profile_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_match public.matches;
begin
  select m.* into v_match from public.matches m
  where m.id = p_match_id
    and exists (select 1 from public.match_players mp where mp.match_id = m.id and mp.profile_id = p_profile_id);
  if not found or v_match.venue_id is null then
    raise exception 'not_found';
  end if;
  perform public.assert_not_demo_venue(v_match.venue_id);
  if now() < v_match.ends_at then
    raise exception 'too_early';
  end if;
  if not public.game_feedback_eligible(p_match_id, p_profile_id) then
    raise exception 'not_played';
  end if;
  if exists (select 1 from public.game_feedback f where f.match_id = p_match_id and f.profile_id = p_profile_id) then
    raise exception 'already_answered';
  end if;
  return v_match.venue_id;
end;
$$;
revoke all on function public.game_feedback_check(uuid, uuid) from public, anon, authenticated;
grant execute on function public.game_feedback_check(uuid, uuid) to service_role;

-- ---- App-facing ---------------------------------------------------------------------

-- Home's cards: games the caller is asked about that ended less than
-- game_feedback_hours ago, newest first.
create function public.get_my_game_feedback_due()
returns table (match_id uuid, venue_id uuid, venue_name text, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hours interval := make_interval(hours => (select r.game_feedback_hours from public.app_rules r where r.id));
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  return query
    select m.id, v.id, v.name, m.ends_at
    from public.matches m
    join public.venues v on v.id = m.venue_id
    where m.ends_at <= now() and now() < m.ends_at + v_hours
      and exists (select 1 from public.match_players mp
                  where mp.match_id = m.id and mp.profile_id = v_uid and mp.left_at is null)
      and not v.is_demo
      and public.game_feedback_eligible(m.id, v_uid)
      and not exists (select 1 from public.game_feedback f where f.match_id = m.id and f.profile_id = v_uid)
    order by m.ends_at desc, m.id;
end;
$$;
revoke all on function public.get_my_game_feedback_due() from public, anon;
grant execute on function public.get_my_game_feedback_due() to authenticated, service_role;

-- One game, with no time limit (the after-game sheet and the notification):
-- {due, venue_name}. Someone else's game is not_found.
create function public.get_game_feedback_status(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_venue public.venues;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select m.* into v_match from public.matches m
  where m.id = p_match_id
    and exists (select 1 from public.match_players mp where mp.match_id = m.id and mp.profile_id = v_uid);
  if not found then
    raise exception 'not_found';
  end if;
  select v.* into v_venue from public.venues v where v.id = v_match.venue_id;
  return jsonb_build_object(
    'due', v_venue.id is not null and not v_venue.is_demo
           and v_match.ends_at <= now()
           and public.game_feedback_eligible(p_match_id, v_uid)
           and not exists (select 1 from public.game_feedback f where f.match_id = p_match_id and f.profile_id = v_uid),
    'venue_name', v_venue.name);
end;
$$;
revoke all on function public.get_game_feedback_status(uuid) from public, anon;
grant execute on function public.get_game_feedback_status(uuid) to authenticated, service_role;

-- Answer: 1 to 5 stars and an optional comment, once. Returns
-- {google_review_url}, shown after every answer whatever the stars.
create function public.submit_game_feedback(p_match_id uuid, p_stars integer, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_venue_id uuid;
  v_comment text := nullif(btrim(p_comment), '');
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  v_venue_id := public.game_feedback_check(p_match_id, v_uid);
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'invalid_stars';
  end if;
  if char_length(v_comment) > (select r.game_feedback_comment_max from public.app_rules r where r.id) then
    raise exception 'comment_too_long';
  end if;

  insert into public.game_feedback (match_id, profile_id, venue_id, stars, comment)
  values (p_match_id, v_uid, v_venue_id, p_stars, v_comment)
  on conflict do nothing;
  if not found then
    raise exception 'already_answered';
  end if;

  return jsonb_build_object('google_review_url', (select v.google_review_url from public.venues v where v.id = v_venue_id));
end;
$$;
revoke all on function public.submit_game_feedback(uuid, integer, text) from public, anon;
grant execute on function public.submit_game_feedback(uuid, integer, text) to authenticated, service_role;

-- "Not now": not asked again about this game.
create function public.dismiss_game_feedback(p_match_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_venue_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  v_venue_id := public.game_feedback_check(p_match_id, v_uid);
  insert into public.game_feedback (match_id, profile_id, venue_id, dismissed_at)
  values (p_match_id, v_uid, v_venue_id, now())
  on conflict do nothing;
  if not found then
    raise exception 'already_answered';
  end if;
end;
$$;
revoke all on function public.dismiss_game_feedback(uuid) from public, anon;
grant execute on function public.dismiss_game_feedback(uuid) to authenticated, service_role;

-- ---- set_venue_contact: plus the Google review link --------------------------------

drop function public.set_venue_contact(uuid, text, text);

-- As 20261124200000, plus p_google_review_url: a Google review link (https;
-- google.com or a subdomain, g.page or maps.app.goo.gl) up to 200
-- characters, https:// added without a scheme (invalid_review_link). Blank
-- clears it.
create function public.set_venue_contact(p_venue_id uuid, p_phone text, p_website text, p_google_review_url text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text := nullif(btrim(p_phone), '');
  v_website text := nullif(btrim(p_website), '');
  v_review text := nullif(btrim(p_google_review_url), '');
  v_host text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;

  if v_phone is not null
     and (v_phone !~ '^\+?[0-9 ()-]{6,20}$' or char_length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 6) then
    raise exception 'invalid_phone';
  end if;

  if v_website is not null then
    if v_website !~* '^[a-z][a-z0-9+.-]*:' then
      v_website := 'https://' || v_website;
    end if;
    if char_length(v_website) > 200
       or v_website !~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]+)?(/[^[:space:]]*)?$' then
      raise exception 'invalid_website';
    end if;
  end if;

  -- A Google review link only (Panos, 5 December): https, and the host,
  -- lower-cased and compared exactly, is google.com or a subdomain of it,
  -- g.page or maps.app.goo.gl. No user part, no port.
  if v_review is not null then
    if v_review !~* '^[a-z][a-z0-9+.-]*:' then
      v_review := 'https://' || v_review;
    end if;
    v_host := lower(substring(v_review from '^[Hh][Tt][Tt][Pp][Ss]://([A-Za-z0-9.-]+)(/[^[:space:]]*)?$'));
    if char_length(v_review) > 200
       or v_host is null
       or not (v_host ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)*google\.com$'
               or v_host in ('g.page', 'maps.app.goo.gl')) then
      raise exception 'invalid_review_link';
    end if;
  end if;

  update public.venues set phone = v_phone, website = v_website, google_review_url = v_review where id = p_venue_id;
  return jsonb_build_object('phone', v_phone, 'website', v_website, 'google_review_url', v_review);
end;
$$;

revoke all on function public.set_venue_contact(uuid, text, text, text) from public, anon;
grant execute on function public.set_venue_contact(uuid, text, text, text) to authenticated, service_role;

-- ---- venue_page: plus google_review_url and rating ------------------------------------

-- venue_page: from its latest definition (20261201170000); the diff is in the PR.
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
      'instagram', v_venue.instagram, 'is_live', public.venue_open(v_venue), 'allows_6v6_on_5s', v_venue.allows_6v6_on_5s,
      'google_review_url', v_venue.google_review_url),
    -- N3: {average, count} once the venue has enough ratings, else null.
    'rating', public.venue_rating(p_venue_id),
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

-- ---- match_reminders_tick: plus "How was the game?" for games with nothing to log ----

-- From its latest definition (20261202221000); the diff is in the PR.
create or replace function public.match_reminders_tick(p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_24h integer := 0;
  v_2h integer := 0;
  v_followed integer := 0;
  v_after integer := 0;
  v_feedback integer := 0;
  v_time text;
  v_day text;
begin
  -- 24 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '24 hours' <= p_now and p_now < m.kickoff_at - interval '2 hours'
      and m.created_at <= m.kickoff_at - interval '24 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_day := public.match_day_word(v_row.kickoff_at, p_now);
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_24h', jsonb_build_object(
         'title', 'Game ' || v_day,
         'body', case when v_row.venue_name is null then initcap(left(v_day, 1)) || substr(v_day, 2)
                      else v_row.venue_name || ', ' || v_day end
                 || ' at ' || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_24h := v_24h + 1;
    end if;
  end loop;

  -- 2 hours before.
  for v_row in
    select m.id, m.booking_id, m.kickoff_at, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled'
      and mp.profile_id is not null and mp.left_at is null
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
    order by m.kickoff_at, m.id, mp.profile_id
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_reminder_2h', jsonb_build_object(
         'title', 'Kick-off in 2 hours',
         'body', coalesce(v_row.venue_name || ' at ', 'At ') || v_time || '. ' || public.match_roster_line(v_row.id),
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_2h := v_2h + 1;
    end if;
  end loop;

  -- "X play Y tonight": followers of a named team who aren't in the match,
  -- once each (a follower of both teams hears about side a).
  for v_row in
    select distinct on (m.id, f.follower_id)
           m.id, m.kickoff_at, f.follower_id, s.team_id, s.label, o.label as opponent_label, v.name as venue_name
    from public.matches m
    join public.match_sides s on s.match_id = m.id and s.team_id is not null
    join public.match_sides o on o.match_id = m.id and o.side <> s.side
    join public.user_follows f on f.target_type = 'team' and f.target_id = s.team_id
    left join public.venues v on v.id = m.venue_id
    where m.status = 'scheduled' and m.kind = 'named'
      and m.kickoff_at - interval '2 hours' <= p_now and p_now < m.kickoff_at
      and m.created_at <= m.kickoff_at - interval '2 hours'
      and not public.match_is_member(m.id, f.follower_id)
    order by m.id, f.follower_id, s.side
  loop
    v_time := to_char(v_row.kickoff_at at time zone 'Asia/Nicosia', 'HH24:MI');
    if public.match_notify_once(v_row.id, v_row.follower_id, 'followed_team_match', jsonb_build_object(
         'title', v_row.label,
         'body', format('%s play %s %s at %s%s.', v_row.label, v_row.opponent_label,
                        case when (v_row.kickoff_at at time zone 'Asia/Nicosia')::time >= time '18:00'
                             then 'tonight' else 'today' end,
                        v_time, coalesce(', ' || v_row.venue_name, '')),
         'matchId', v_row.id, 'teamId', v_row.team_id)) then
      v_followed := v_followed + 1;
    end if;
  end loop;

  -- After the game: from the end until the result deadline.
  for v_row in
    select m.id, m.booking_id, mp.profile_id
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    where m.status <> 'void'
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and coalesce(public.match_has_opponent(m.id), false)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'match_after_game', jsonb_build_object(
         'title', 'How did it go?',
         'body', 'Confirm the score, vote for man of the match and rate the players.',
         'matchId', v_row.id, 'bookingId', v_row.booking_id)) then
      v_after := v_after + 1;
    end if;
  end loop;

  -- N3 (05 section 17): a game with nothing to log gets no after-game push,
  -- so its players get one "How was the game at <venue>?" instead: in the
  -- same window, only for games that ended once this went live, and not
  -- for players who already answered or said "Not now".
  for v_row in
    select m.id, mp.profile_id, v.name as venue_name
    from public.matches m
    join public.match_players mp on mp.match_id = m.id
    join public.venues v on v.id = m.venue_id
    where m.status <> 'void' and not v.is_demo
      and mp.profile_id is not null and mp.left_at is null
      and m.ends_at <= p_now and p_now < m.result_deadline_at
      and m.ends_at >= (select r.game_feedback_from from public.app_rules r where r.id)
      and not coalesce(public.match_has_opponent(m.id), true)
      and public.game_feedback_eligible(m.id, mp.profile_id)
      and not exists (select 1 from public.game_feedback f where f.match_id = m.id and f.profile_id = mp.profile_id)
    order by m.ends_at, m.id, mp.profile_id
  loop
    if public.match_notify_once(v_row.id, v_row.profile_id, 'game_feedback', jsonb_build_object(
         'title', format('How was the game at %s?', v_row.venue_name),
         'matchId', v_row.id)) then
      v_feedback := v_feedback + 1;
    end if;
  end loop;

  return jsonb_build_object('reminder_24h', v_24h, 'reminder_2h', v_2h,
                            'followed_team_match', v_followed, 'after_game', v_after,
                            'game_feedback', v_feedback);
end;
$$;

-- Grants as before (create or replace keeps them).
