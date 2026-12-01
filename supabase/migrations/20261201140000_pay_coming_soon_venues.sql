-- Venues that aren't live show greyed as "Coming soon" in Book (decided by
-- Panos, 1 December). At launch no venue is live, but players still see
-- every venue's name. A founder sets venues.is_live; from then on the venue
-- shows and books as before, with no app build.
--
-- coming_soon_venues() gives signed-in players only the id, name and city of
-- every venue that isn't live, sorted by name: nothing about its owner,
-- contact, prices, pitches, hours, photos or coordinates.
--
-- Nothing else changes: venue_visible, the venues RLS policies and every
-- booking, join, invite and post function stay as they are, so a venue that
-- isn't live stays hidden from every other read and is still refused
-- (venue_not_live).

create function public.coming_soon_venues()
returns table (id uuid, name text, city text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  return query
    select v.id, v.name, v.city
    from public.venues v
    where not v.is_live
    order by v.name, v.id;
end;
$$;

revoke all on function public.coming_soon_venues() from public, anon;
grant execute on function public.coming_soon_venues() to authenticated, service_role;
