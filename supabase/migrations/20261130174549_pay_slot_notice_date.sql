-- Notifications inbox: "A slot just opened up" writes its day as people read
-- it, "E2E Arena has a free slot on Mon 30 Nov", not "2026-11-30".
--
-- Re-created from its latest definition (20261108230317_baseline.sql; no
-- later migration changes it). Two changes, nothing else:
--   1. the body's day: to_char(new.booking_day, 'Dy FMDD Mon') instead of
--      new.booking_day::text. booking_day is already the Cyprus day;
--   2. which posts are on that day: (scheduled_at at time zone
--      'Asia/Nicosia')::date instead of scheduled_at::date. The same day today,
--      since the database's zone is Asia/Nicosia (20261108230318), but no
--      longer resting on that setting (CLAUDE.md rule 3).
-- Notices already sent keep their words. The grants (service_role only) and
-- the trigger on venue_bookings are unchanged by create or replace.

create or replace function public.notify_booking_slot_freed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_venue_name text;
begin
  if new.status <> 'cancelled' or old.status is not distinct from new.status then
    return new;
  end if;

  select name into v_venue_name from public.venues where id = new.venue_id;

  for v_recipient in
    select distinct posted_by from public.squad_posts
    where venue_id = new.venue_id
      and status = 'open'
      and posted_by is not null
      and (scheduled_at at time zone 'Asia/Nicosia')::date = new.booking_day
  loop
    insert into public.notifications (profile_id, type, title, body, data)
    values (
      v_recipient,
      'booking_slot',
      'A slot just opened up',
      coalesce(v_venue_name, 'A venue') || ' has a free slot on ' || to_char(new.booking_day, 'Dy FMDD Mon'),
      jsonb_build_object('venueId', new.venue_id, 'day', new.booking_day)
    );
  end loop;

  return new;
end;
$$;

revoke all on function public.notify_booking_slot_freed() from public, anon, authenticated;
grant execute on function public.notify_booking_slot_freed() to service_role;
