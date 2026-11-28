-- S21: dream teams (decided by Dimitris, 28 November 2026).
--
--   footballers         Notable footballers from Wikidata (CC0), loaded by
--                       scripts/import-footballers through import_footballers
--                       (service_role only). Read-only to signed-in players.
--                       No photos, no club crests.
--   dream_teams         One per player per format (5, 6, 7, 9, 11-a-side),
--                       with a formation preset.
--   dream_team_players  Starters in slots S1..S<format> (S1 is the goalkeeper)
--                       and a bench of up to three (B1..B3). A footballer
--                       appears once per team.
--
-- Only the owner writes, through save_dream_team; a team may be saved before
-- it's full. Everyone signed in reads, except across a block either way. A
-- minor's name is cut to the first name with no username (A5), and only an
-- adult owner gets the futty.app/p/<username>/dream/<n> link; a minor shares
-- the image only.

create extension if not exists unaccent with schema extensions;

-- ---- Footballers ---------------------------------------------------------------

create table if not exists public.footballers (
  id text primary key,
  name text not null,
  aliases text[] not null default '{}',
  nationality_id text,
  nationality_name text,
  position text not null,
  birth_year smallint,
  active_from smallint,
  active_to smallint,
  fame integer not null default 0,
  shirt_colours text[] not null default '{}',
  search_text text not null,
  updated_at timestamptz not null default now(),
  constraint footballers_wikidata_id check (id ~ '^Q[1-9][0-9]*$'),
  constraint footballers_name check (length(trim(name)) between 1 and 200),
  constraint footballers_nationality_id check (nationality_id is null or nationality_id ~ '^Q[1-9][0-9]*$'),
  constraint footballers_position check (position in ('GK', 'DEF', 'MID', 'FWD')),
  constraint footballers_birth_year check (birth_year is null or birth_year between 1850 and 2030),
  constraint footballers_years_active check (
    (active_from is null or active_from between 1850 and 2100)
    and (active_to is null or active_to between 1850 and 2100)
    and (active_from is null or active_to is null or active_to >= active_from)),
  constraint footballers_fame check (fame >= 0),
  constraint footballers_shirt_colours check (
    array_to_string(shirt_colours, ',') ~ '^(#[0-9A-Fa-f]{6}(,#[0-9A-Fa-f]{6}){0,2})?$')
);

create index if not exists footballers_position_fame on public.footballers (position, fame desc);

alter table public.footballers enable row level security;
drop policy if exists "Signed-in players read footballers" on public.footballers;
create policy "Signed-in players read footballers" on public.footballers
  for select to authenticated using (true);
revoke all on public.footballers from anon;
revoke insert, update, delete, truncate on public.footballers from authenticated;

-- Lower case, accents off, anything that isn't a letter or digit a single
-- space: "Víctor Valdés" and "VICTOR valdes" both give "victor valdes".
create or replace function public.footballer_search_key(p_text text)
returns text
language sql
stable
set search_path = ''
as $$
  select trim(regexp_replace(
    lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_text, ''))),
    '[^[:alnum:]]+', ' ', 'g'));
$$;

-- The import: upserts by Wikidata id. Never deletes, so a dream team never
-- loses a player to a re-import. Returns how many rows it wrote.
create or replace function public.import_footballers(p_rows jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_aliases text[];
  v_count integer := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_rows';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_aliases := coalesce(array(select jsonb_array_elements_text(coalesce(v_row->'aliases', '[]'::jsonb))), '{}');
    insert into public.footballers as f (
      id, name, aliases, nationality_id, nationality_name, position, birth_year,
      active_from, active_to, fame, shirt_colours, search_text, updated_at)
    values (
      v_row->>'id',
      trim(v_row->>'name'),
      v_aliases,
      v_row->>'nationalityId',
      v_row->>'nationalityName',
      v_row->>'position',
      (v_row->>'birthYear')::smallint,
      (v_row->>'activeFrom')::smallint,
      (v_row->>'activeTo')::smallint,
      coalesce((v_row->>'fame')::integer, 0),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_row->'shirtColours', '[]'::jsonb))), '{}'),
      public.footballer_search_key(concat_ws(' ', v_row->>'name', array_to_string(v_aliases, ' '))),
      now())
    on conflict (id) do update set
      name = excluded.name,
      aliases = excluded.aliases,
      nationality_id = excluded.nationality_id,
      nationality_name = excluded.nationality_name,
      position = excluded.position,
      birth_year = excluded.birth_year,
      active_from = excluded.active_from,
      active_to = excluded.active_to,
      fame = excluded.fame,
      shirt_colours = excluded.shirt_colours,
      search_text = excluded.search_text,
      updated_at = now();
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- One footballer as the app shows it.
create or replace function public.footballer_json(p_footballer public.footballers)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', (p_footballer).id,
    'name', (p_footballer).name,
    'nationality', (p_footballer).nationality_name,
    'position', (p_footballer).position,
    'birthYear', (p_footballer).birth_year,
    'activeFrom', (p_footballer).active_from,
    'activeTo', (p_footballer).active_to,
    'shirtColours', to_jsonb((p_footballer).shirt_colours));
$$;

-- Search: every word of the query must appear in the name or an
-- also-known-as name, accents and case ignored. Names that start with the
-- query first, then the most famous. An empty query lists the most famous.
create or replace function public.search_footballers(p_query text, p_position text default null, p_limit integer default 30)
returns setof jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with q as (select public.footballer_search_key(p_query) as key)
  select public.footballer_json(f)
  from public.footballers f, q
  where (p_position is null or f.position = p_position)
    and not exists (
      select 1 from unnest(string_to_array(nullif(q.key, ''), ' ')) w
      where strpos(f.search_text, w) = 0)
  order by (q.key <> '' and f.search_text like q.key || '%') desc, f.fame desc, f.name, f.id
  limit least(greatest(coalesce(p_limit, 30), 1), 50);
$$;

-- Auto-fill: well-known players of a position (at random among the 40 most
-- famous), leaving out the ones already in the team.
create or replace function public.footballers_for_autofill(p_position text, p_exclude text[], p_count integer)
returns setof jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.footballer_json(top)
  from (
    select f.*
    from public.footballers f
    where f.position = p_position
      and f.id <> all (coalesce(p_exclude, '{}'))
    order by f.fame desc, f.id
    limit 40
  ) top
  order by random()
  limit least(greatest(coalesce(p_count, 0), 0), 14);
$$;

-- ---- Dream teams ---------------------------------------------------------------

-- The formation presets, defence-midfield-attack (2-2 in 5s: two at the
-- back, two up front). The first is the default. Null for any other format.
create or replace function public.dream_team_formations(p_format integer)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_format
    when 5 then array['1-2-1', '2-1-1', '2-2']
    when 6 then array['2-1-2', '2-2-1', '3-1-1']
    when 7 then array['2-3-1', '3-2-1', '3-1-2']
    when 9 then array['3-3-2', '3-2-3', '4-3-1']
    when 11 then array['4-3-3', '4-4-2', '3-5-2']
  end;
$$;

-- A starter slot S1..S<format> or a bench slot B1..B3.
create or replace function public.dream_team_slot_valid(p_format integer, p_slot text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (p_slot ~ '^S[1-9][0-9]?$' and substr(p_slot, 2)::integer <= p_format)
    or p_slot ~ '^B[1-3]$',
    false);
$$;

create table if not exists public.dream_teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  format smallint not null,
  formation text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dream_teams_format check (format in (5, 6, 7, 9, 11)),
  constraint dream_teams_one_per_format unique (owner_id, format)
);

create table if not exists public.dream_team_players (
  dream_team_id uuid not null references public.dream_teams (id) on delete cascade,
  slot text not null,
  footballer_id text not null references public.footballers (id) on delete cascade,
  primary key (dream_team_id, slot),
  constraint dream_team_players_once unique (dream_team_id, footballer_id),
  constraint dream_team_players_slot check (slot ~ '^(S([1-9]|1[01])|B[1-3])$')
);

create index if not exists dream_team_players_footballer on public.dream_team_players (footballer_id);

-- For the read policies: whether the caller may read p_owner_id's teams (no
-- block either way). It only ever answers about the caller, who knows their
-- own blocks; blocked_between itself stays internal.
create or replace function public.dream_team_readable(p_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and not public.blocked_between(auth.uid(), p_owner_id);
$$;

alter table public.dream_teams enable row level security;
alter table public.dream_team_players enable row level security;

drop policy if exists "Signed-in players read dream teams" on public.dream_teams;
create policy "Signed-in players read dream teams" on public.dream_teams
  for select to authenticated
  using (public.dream_team_readable(owner_id));

drop policy if exists "Signed-in players read dream team players" on public.dream_team_players;
create policy "Signed-in players read dream team players" on public.dream_team_players
  for select to authenticated
  using (exists (
    select 1 from public.dream_teams t
    where t.id = dream_team_id and public.dream_team_readable(t.owner_id)));

-- Only save_dream_team writes.
revoke all on public.dream_teams, public.dream_team_players from anon;
revoke insert, update, delete, truncate on public.dream_teams, public.dream_team_players from authenticated;

-- A player's team in a format, as the app shows it. Null for a deleted or
-- unknown account. Raises 'blocked' across a block either way.
create or replace function public.get_dream_team(p_profile_id uuid, p_format integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_owner public.profiles;
  v_team public.dream_teams;
  v_hidden boolean;
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  if public.dream_team_formations(p_format) is null then
    raise exception 'invalid_format';
  end if;
  if public.blocked_between(v_me, p_profile_id) then
    raise exception 'blocked';
  end if;
  if public.profile_is_deleted(p_profile_id) then
    return null;
  end if;

  select * into v_owner from public.profiles p where p.id = p_profile_id;
  if not found then
    return null;
  end if;
  v_hidden := public.name_hidden(v_owner.id, v_owner.date_of_birth);

  select * into v_team from public.dream_teams t where t.owner_id = p_profile_id and t.format = p_format;

  return jsonb_build_object(
    'ownerId', v_owner.id,
    'ownerName', case
      when v_hidden then public.minor_first_name(v_owner.first_name, v_owner.full_name)
      else coalesce(nullif(trim(v_owner.full_name), ''),
                    nullif(trim(concat_ws(' ', v_owner.first_name, v_owner.last_name)), ''),
                    v_owner.username, 'Player')
    end,
    'ownerUsername', case when v_hidden then null else v_owner.username end,
    'mine', v_owner.id = v_me,
    'canShareLink', v_owner.id = v_me and v_owner.username is not null and not public.is_minor(v_me),
    'format', p_format,
    'formation', v_team.formation,
    'updatedAt', v_team.updated_at,
    'players', coalesce((
      select jsonb_agg(public.footballer_json(f) || jsonb_build_object('slot', dp.slot)
                       order by left(dp.slot, 1) desc, substr(dp.slot, 2)::integer)
      from public.dream_team_players dp
      join public.footballers f on f.id = dp.footballer_id
      where dp.dream_team_id = v_team.id), '[]'::jsonb));
end;
$$;

-- The Profile row: every format, whether it's saved and how many starters.
create or replace function public.get_dream_team_summary(p_profile_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  if public.blocked_between(v_me, p_profile_id) then
    raise exception 'blocked';
  end if;
  if public.profile_is_deleted(p_profile_id) then
    return null;
  end if;

  return (
    select jsonb_agg(jsonb_build_object(
      'format', fmt.format,
      'saved', t.id is not null,
      'formation', t.formation,
      'starters', coalesce((
        select count(*) from public.dream_team_players dp
        where dp.dream_team_id = t.id and dp.slot like 'S%'), 0))
      order by fmt.format)
    from unnest(array[5, 6, 7, 9, 11]) as fmt(format)
    left join public.dream_teams t on t.owner_id = p_profile_id and t.format = fmt.format);
end;
$$;

-- futty.app/p/<username>/dream/<n>: the same lookup rule as
-- find_profile_by_username (A5: an adult never finds a minor). Null when
-- there's no such player or a block stands between them.
create or replace function public.get_dream_team_by_username(p_username text, p_format integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select f.id into v_id from public.find_profile_by_username(p_username) f limit 1;
  if v_id is null or public.blocked_between(auth.uid(), v_id) then
    return null;
  end if;
  return public.get_dream_team(v_id, p_format);
end;
$$;

-- Saves the caller's team in a format, replacing what was there. p_players
-- maps slots to Wikidata ids: {"S1": "Q123", "B1": "Q456"}. A partial team
-- is fine (decided 28 November); empty slots are left out.
create or replace function public.save_dream_team(p_format integer, p_formation text, p_players jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_team_id uuid;
  v_slot text;
  v_value jsonb;
begin
  if v_me is null then
    raise exception 'not_signed_in';
  end if;
  perform public.assert_age_ok();

  if public.dream_team_formations(p_format) is null then
    raise exception 'invalid_format';
  end if;
  if p_formation is null or not (p_formation = any (public.dream_team_formations(p_format))) then
    raise exception 'invalid_formation';
  end if;
  if p_players is null or jsonb_typeof(p_players) <> 'object' then
    raise exception 'invalid_slot';
  end if;

  for v_slot, v_value in select key, value from jsonb_each(p_players) loop
    if not public.dream_team_slot_valid(p_format, v_slot) then
      raise exception 'invalid_slot';
    end if;
    if jsonb_typeof(v_value) <> 'string'
       or not exists (select 1 from public.footballers f where f.id = v_value #>> '{}') then
      raise exception 'unknown_footballer';
    end if;
  end loop;

  if (select count(*) from jsonb_each_text(p_players))
     <> (select count(distinct value) from jsonb_each_text(p_players)) then
    raise exception 'duplicate_footballer';
  end if;

  insert into public.dream_teams as t (owner_id, format, formation)
  values (v_me, p_format, p_formation)
  on conflict (owner_id, format) do update set formation = excluded.formation, updated_at = now()
  returning t.id into v_team_id;

  delete from public.dream_team_players dp where dp.dream_team_id = v_team_id;
  insert into public.dream_team_players (dream_team_id, slot, footballer_id)
  select v_team_id, key, value from jsonb_each_text(p_players);

  return public.get_dream_team(v_me, p_format);
end;
$$;

-- ---- Grants --------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.footballer_search_key(text) from public, anon, authenticated;
grant execute on function public.footballer_search_key(text) to service_role;
revoke all on function public.import_footballers(jsonb) from public, anon, authenticated;
grant execute on function public.import_footballers(jsonb) to service_role;
revoke all on function public.footballer_json(public.footballers) from public, anon, authenticated;
grant execute on function public.footballer_json(public.footballers) to service_role;
revoke all on function public.dream_team_slot_valid(integer, text) from public, anon, authenticated;
grant execute on function public.dream_team_slot_valid(integer, text) to service_role;

-- Signed-in players.
revoke all on function public.dream_team_readable(uuid) from public, anon;
grant execute on function public.dream_team_readable(uuid) to authenticated, service_role;
revoke all on function public.dream_team_formations(integer) from public, anon;
grant execute on function public.dream_team_formations(integer) to authenticated, service_role;
revoke all on function public.search_footballers(text, text, integer) from public, anon;
grant execute on function public.search_footballers(text, text, integer) to authenticated, service_role;
revoke all on function public.footballers_for_autofill(text, text[], integer) from public, anon;
grant execute on function public.footballers_for_autofill(text, text[], integer) to authenticated, service_role;
revoke all on function public.get_dream_team(uuid, integer) from public, anon;
grant execute on function public.get_dream_team(uuid, integer) to authenticated, service_role;
revoke all on function public.get_dream_team_summary(uuid) from public, anon;
grant execute on function public.get_dream_team_summary(uuid) to authenticated, service_role;
revoke all on function public.get_dream_team_by_username(text, integer) from public, anon;
grant execute on function public.get_dream_team_by_username(text, integer) to authenticated, service_role;
revoke all on function public.save_dream_team(integer, text, jsonb) from public, anon;
grant execute on function public.save_dream_team(integer, text, jsonb) to authenticated, service_role;
