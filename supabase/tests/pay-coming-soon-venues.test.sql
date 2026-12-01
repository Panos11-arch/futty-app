-- Venues that aren't live show greyed as "Coming soon" in Book (decided by
-- Panos, 1 December). coming_soon_venues() gives signed-in players only the
-- id, name and city of every venue that isn't live. Nothing else about the
-- venue is opened up: it stays hidden from every other read, and booking
-- there is still refused (venue_not_live).
begin;

do $$
declare
  v_player uuid := tests.create_user('soon-player@futty.test');
  v_owner uuid := tests.create_user('soon-owner@futty.test');
  v_live uuid := tests.create_venue(p_owner => v_owner);
  v_zeta uuid := tests.create_venue(p_owner => v_owner);
  v_alpha uuid := tests.create_venue(p_owner => v_owner);
  v_day date := tests.cyprus_today() + 1;
  v_rows jsonb;
  v_columns text[];
  v_error text;
begin
  -- Only the test's own venues: any seeded venue is made live first.
  update public.venues set is_live = true;
  update public.venues set name = 'Zeta Arena', city = 'Limassol', is_live = false where id = v_zeta;
  update public.venues set name = 'Alpha Park', city = 'Nicosia', is_live = false where id = v_alpha;
  update public.venues set name = 'Live Ground', city = 'Paphos' where id = v_live;

  -- A signed-in player gets every venue that isn't live, by name, and no live one.
  perform tests.act_as(v_player);
  select jsonb_agg(to_jsonb(s)) into v_rows from public.coming_soon_venues() s;
  perform tests.act_as_postgres();
  assert v_rows = jsonb_build_array(
    jsonb_build_object('id', v_alpha, 'name', 'Alpha Park', 'city', 'Nicosia'),
    jsonb_build_object('id', v_zeta, 'name', 'Zeta Arena', 'city', 'Limassol')
  ), 'only the venues that are not live, sorted by name, got ' || coalesce(v_rows::text, 'nothing');

  -- Only id, name and city: no owner, contact, prices, pitches, hours, photos or coordinates.
  select array_agg(n order by i) into v_columns
  from pg_proc p, unnest(p.proargnames, p.proargmodes) with ordinality as x(n, m, i)
  where p.oid = 'public.coming_soon_venues()'::regprocedure and m = 't';
  assert v_columns = array['id', 'name', 'city'], 'columns are id, name, city, got ' || coalesce(v_columns::text, 'none');

  -- A venue that goes live leaves the list (and shows as today).
  update public.venues set is_live = true where id = v_zeta;
  perform tests.act_as(v_player);
  assert not exists (select 1 from public.coming_soon_venues() where id = v_zeta), 'a live venue is not coming soon';
  assert exists (select 1 from public.coming_soon_venues() where id = v_alpha), 'Alpha Park still coming soon';
  perform tests.act_as_postgres();

  -- No venue live, none coming soon: an empty list, not an error.
  update public.venues set is_live = true;
  perform tests.act_as(v_player);
  assert not exists (select 1 from public.coming_soon_venues()), 'nothing coming soon';
  perform tests.act_as_postgres();
  update public.venues set is_live = false where id = v_alpha;

  -- Refused when signed out (a request with no user).
  perform tests.set_claims('authenticated', null);
  v_error := tests.error_of('select * from public.coming_soon_venues()');
  perform tests.act_as_postgres();
  assert v_error = 'not_signed_in', 'signed out refused, got ' || coalesce(v_error, 'no error');

  -- anon refused.
  perform tests.act_as_anon();
  v_error := tests.error_of('select * from public.coming_soon_venues()');
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon refused, got ' || coalesce(v_error, 'no error');

  -- Grants and shape: authenticated and service_role only; security definer, empty search_path.
  assert has_function_privilege('authenticated', 'public.coming_soon_venues()', 'execute'), 'authenticated may call it';
  assert has_function_privilege('service_role', 'public.coming_soon_venues()', 'execute'), 'service_role may call it';
  assert not has_function_privilege('anon', 'public.coming_soon_venues()', 'execute'), 'anon may not';
  assert not has_function_privilege('public', 'public.coming_soon_venues()', 'execute'), 'public may not';
  assert (select prosecdef and proconfig @> array['search_path=""']
          from pg_proc where oid = 'public.coming_soon_venues()'::regprocedure),
    'security definer, empty search_path';

  -- Unchanged: the venue itself, its pitches and hours stay hidden from the player.
  perform tests.act_as(v_player);
  assert not public.venue_visible(v_alpha), 'venue_visible still false for a venue that is not live';
  assert not exists (select 1 from public.venues where id = v_alpha), 'the venues row stays hidden';
  assert not exists (select 1 from public.pitches where venue_id = v_alpha), 'its pitches stay hidden';
  assert not exists (select 1 from public.opening_hours where venue_id = v_alpha), 'its hours stay hidden';

  -- Unchanged: booking there is still refused.
  v_error := tests.error_of(format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''each_pays_own_spot'')',
    v_alpha, v_day));
  assert v_error = 'venue_not_live', 'book_slot refused, got ' || coalesce(v_error, 'success');
  perform tests.act_as_postgres();
end $$;

select 'pay coming_soon_venues passed' as result;

rollback;
