-- Book shows only venues a player can book (decided by Panos, 16 December;
-- spec 13 "Demo venue"). It replaces the 1 December "Coming soon" list:
-- Book never names a venue that isn't live, greyed or otherwise. With no
-- venue the player can book, Book shows only "Venues coming soon".
--
-- book_venues() gives a signed-in player the id, name and city of every
-- venue open to them (venue_open): the live venues, and the demo venue only
-- when demo_venue_visibility lets them (everyone, or under 'review' the App
-- Review account and app admins). Book uses it for its venue names and to
-- decide "nothing to book".
--
-- Why not the venues table: its RLS (venue_visible) also shows a venue the
-- player owns or has a booking, debt or credit at, so under 'review' a
-- player who booked the demo venue earlier would still see it there.
--
-- coming_soon_venues() stays in place; the app no longer calls it.

create function public.book_venues()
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
    where public.venue_open(v)
    order by v.city, v.name, v.id;
end;
$$;

revoke all on function public.book_venues() from public, anon;
grant execute on function public.book_venues() to authenticated, service_role;
