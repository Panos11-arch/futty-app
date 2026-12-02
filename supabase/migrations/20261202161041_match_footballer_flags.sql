-- Footballers: flags everywhere (decided by Panos, 1 December 2026).
--
-- A footballer's flag and the Grid's country headers now come from the same
-- place. The header used his nation's code (the most common country_code
-- among that nation's footballers); a footballer used only his own, so one
-- whose row has no code showed a blank circle.
--
--   nation_flags               nation (Wikidata id) to its flag's code, the
--                              header's rule. Kept by nation_flags_refresh
--                              after every import and filled here. The app
--                              can't read it.
--   nation_country_code        one nation's code: a primary-key lookup, so a
--                              long result list stays quick.
--   footballer_json            countryCode: his own, else his nation's; null
--                              without a nationality. Every read that returns
--                              a footballer uses it (search, auto-fill, dream
--                              teams, the games). Now stable, as it reads a
--                              table.
--   games_grid_category_json   a nation's code from the same function.
--   import_footballers         refreshes nation_flags at the end.
--
-- Re-created from 20261130210000_match_games_v2.sql (the PR has each diff).

create table public.nation_flags (
  nationality_id text primary key,
  country_code text not null check (country_code ~ '^[A-Z]{2,4}(-[A-Z]{3})?$')
);
alter table public.nation_flags enable row level security;
revoke all on public.nation_flags from public, anon, authenticated;
grant select, insert, update, delete on public.nation_flags to service_role;

-- The most common code among each nation's footballers (ties: the first by
-- the alphabet), as the Grid's headers had it.
create function public.nation_flags_refresh()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.nation_flags n
  where not exists (
    select 1 from public.footballers f
    where f.nationality_id = n.nationality_id and f.country_code is not null);

  insert into public.nation_flags as n (nationality_id, country_code)
  select distinct on (c.nationality_id) c.nationality_id, c.country_code
  from (
    select f.nationality_id, f.country_code, count(*) as footballers
    from public.footballers f
    where f.nationality_id is not null and f.country_code is not null
    group by f.nationality_id, f.country_code) c
  order by c.nationality_id, c.footballers desc, c.country_code
  on conflict (nationality_id) do update set country_code = excluded.country_code
  where n.country_code is distinct from excluded.country_code;
$$;

create function public.nation_country_code(p_nationality_id text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select n.country_code from public.nation_flags n where n.nationality_id = p_nationality_id;
$$;

revoke all on function public.nation_flags_refresh() from public, anon, authenticated;
grant execute on function public.nation_flags_refresh() to service_role;
revoke all on function public.nation_country_code(text) from public, anon, authenticated;
grant execute on function public.nation_country_code(text) to service_role;

select public.nation_flags_refresh();

-- ---- Re-created ------------------------------------------------------------------

-- Changed: his nation's code when he has none of his own; stable.
create or replace function public.footballer_json(p_footballer public.footballers)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', (p_footballer).id,
    'name', (p_footballer).name,
    -- New: the name the games show, and the flag's code.
    'displayName', coalesce((p_footballer).display_name, (p_footballer).name),
    -- New: his nation's code when he has none of his own.
    'countryCode', coalesce((p_footballer).country_code, public.nation_country_code((p_footballer).nationality_id)),
    'nationality', (p_footballer).nationality_name,
    'position', (p_footballer).position,
    'birthYear', (p_footballer).birth_year,
    'activeFrom', (p_footballer).active_from,
    'activeTo', (p_footballer).active_to,
    'shirtColours', to_jsonb((p_footballer).shirt_colours));
$$;

-- Changed: the code from nation_country_code.
create or replace function public.games_grid_category_json(p_category jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_category->>'kind'
    when 'club' then p_category || jsonb_build_object(
      'shortName', coalesce((select c.short_name from public.clubs c where c.id = p_category->>'id'), p_category->>'name'),
      'colours', coalesce((select to_jsonb(c.colours) from public.clubs c where c.id = p_category->>'id'), '[]'::jsonb))
    when 'nation' then p_category || jsonb_build_object(
      'code', public.nation_country_code(p_category->>'id'))
    else p_category
  end;
$$;

-- Changed: refreshes nation_flags.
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
      active_from, active_to, fame, shirt_colours, country_code, search_text, updated_at)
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
      -- New: the flag's code (lib/flags).
      nullif(upper(trim(v_row->>'countryCode')), ''),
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
      country_code = excluded.country_code,
      search_text = excluded.search_text,
      updated_at = now();
    v_count := v_count + 1;
  end loop;

  -- New: "Ronaldo (Brazil)" when two share a name.
  perform public.footballers_refresh_display_names();
  -- New: each nation's flag code.
  perform public.nation_flags_refresh();
  return v_count;
end;
$$;
