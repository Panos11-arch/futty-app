-- Notifications inbox, step 3 (20261130174549_pay_slot_notice_date.sql):
-- "A slot just opened up" says the day as people read it ("Mon 1 Mar"), and
-- tells the posters whose open post is on that CYPRUS day at the venue.

-- ---- A booking at the venue on p_day, then cancelled -------------------------
create function pg_temp.slot_booking(p_venue uuid, p_day date, p_by uuid)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, booking_type, booking_kind, payment_mode, amount_cents)
  values (p_venue, p_day, '20:00', '21:00', 1, 10, '5-a-side', 'confirmed', p_by,
          'user_booking', 'whole', 'each_pays_responsible', 6000)
  returning id into v;
  return v;
end;
$$;

create function pg_temp.post(p_venue uuid, p_poster uuid, p_at timestamptz, p_status text default 'open')
returns uuid
language sql
as $$
  insert into public.squad_posts (type, venue_id, scheduled_at, format, players_needed, status, posted_by)
  values ('players', p_venue, p_at, '5-a-side', 3, p_status, p_poster)
  returning id;
$$;

create function pg_temp.slot_notices(p_profile uuid)
returns setof public.notifications
language sql
as $$
  select * from public.notifications where profile_id = p_profile and type = 'booking_slot' order by created_at, id;
$$;

-- ---- 1. The day in words, with the venue's name --------------------------------
begin;
do $$
declare
  v_booker uuid := tests.create_user('slot-booker@futty.test');
  v_poster uuid := tests.create_user('slot-poster@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking uuid;
  v_note public.notifications;
begin
  update public.venues set name = 'Kamares Arena' where id = v_venue;
  -- 20:00 on Monday 1 March 2027 in Cyprus.
  perform pg_temp.post(v_venue, v_poster, '2027-03-01 20:00+02');
  v_booking := pg_temp.slot_booking(v_venue, '2027-03-01', v_booker);
  update public.venue_bookings set status = 'cancelled' where id = v_booking;

  select * into strict v_note from pg_temp.slot_notices(v_poster);
  if v_note.title <> 'A slot just opened up' then
    raise exception 'title: %', v_note.title;
  end if;
  if v_note.body <> 'Kamares Arena has a free slot on Mon 1 Mar' then
    raise exception 'body: %', v_note.body;
  end if;
  -- The app opens Book with the same data as before.
  -- N4c-1d: plus the venue and the marker the words are built from ("day" is the value).
  if v_note.data - array['words', 'venue'] <> jsonb_build_object('venueId', v_venue, 'day', '2027-03-01') then
    raise exception 'data: %', v_note.data;
  end if;
  if v_note.data ->> 'words' is distinct from 'values' or v_note.data ->> 'venue' is distinct from 'Kamares Arena' then
    raise exception 'values: %', v_note.data;
  end if;
  raise notice 'slot notice: the day in words, with the venue name: passed';
end $$;
rollback;

-- ---- 2. Two-digit days and other months; no venue name ----------------------------
begin;
do $$
declare
  v_booker uuid := tests.create_user('slot-booker@futty.test');
  v_poster uuid := tests.create_user('slot-poster@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking uuid;
  v_body text;
begin
  update public.venues set name = 'Kamares Arena' where id = v_venue;
  perform pg_temp.post(v_venue, v_poster, '2027-12-14 19:00+02');
  v_booking := pg_temp.slot_booking(v_venue, '2027-12-14', v_booker);
  update public.venue_bookings set status = 'cancelled' where id = v_booking;
  select body into strict v_body from pg_temp.slot_notices(v_poster);
  if v_body <> 'Kamares Arena has a free slot on Tue 14 Dec' then
    raise exception 'two-digit day: %', v_body;
  end if;
  raise notice 'slot notice: Tue 14 Dec: passed';
end $$;
rollback;

-- ---- 3. The post's Cyprus day, whatever the session's time zone ---------------------
begin;
set local timezone = 'UTC';
do $$
declare
  v_booker uuid := tests.create_user('slot-booker@futty.test');
  v_early uuid := tests.create_user('slot-early@futty.test');
  v_late uuid := tests.create_user('slot-late@futty.test');
  v_next uuid := tests.create_user('slot-next@futty.test');
  v_venue uuid := tests.create_venue();
  v_booking uuid;
begin
  -- 00:30 on 1 March in Cyprus is 22:30 UTC on 28 February: still 1 March.
  perform pg_temp.post(v_venue, v_early, '2027-03-01 00:30+02');
  -- 23:30 on 1 March in Cyprus.
  perform pg_temp.post(v_venue, v_late, '2027-03-01 23:30+02');
  -- 00:30 on 2 March in Cyprus is 22:30 UTC on 1 March: not 1 March.
  perform pg_temp.post(v_venue, v_next, '2027-03-02 00:30+02');
  v_booking := pg_temp.slot_booking(v_venue, '2027-03-01', v_booker);
  update public.venue_bookings set status = 'cancelled' where id = v_booking;

  if (select count(*) from pg_temp.slot_notices(v_early)) <> 1 then
    raise exception 'a post at 00:30 Cyprus time on the day was missed';
  end if;
  if (select count(*) from pg_temp.slot_notices(v_late)) <> 1 then
    raise exception 'a post at 23:30 Cyprus time on the day was missed';
  end if;
  if (select count(*) from pg_temp.slot_notices(v_next)) <> 0 then
    raise exception 'a post on the next Cyprus day was told';
  end if;
  raise notice 'slot notice: posts matched by their Cyprus day: passed';
end $$;
rollback;

-- ---- 4. Who is not told ----------------------------------------------------------
begin;
do $$
declare
  v_booker uuid := tests.create_user('slot-booker@futty.test');
  v_closed uuid := tests.create_user('slot-closed@futty.test');
  v_elsewhere uuid := tests.create_user('slot-elsewhere@futty.test');
  v_poster uuid := tests.create_user('slot-poster@futty.test');
  v_venue uuid := tests.create_venue();
  v_other uuid := tests.create_venue();
  v_booking uuid;
begin
  perform pg_temp.post(v_venue, v_closed, '2027-03-01 20:00+02', 'matched');
  perform pg_temp.post(v_other, v_elsewhere, '2027-03-01 20:00+02');
  perform pg_temp.post(v_venue, v_poster, '2027-03-01 20:00+02');
  v_booking := pg_temp.slot_booking(v_venue, '2027-03-01', v_booker);

  -- A change that isn't a cancellation tells nobody.
  update public.venue_bookings set end_time = '21:30' where id = v_booking;
  if (select count(*) from pg_temp.slot_notices(v_poster)) <> 0 then
    raise exception 'told before any cancellation';
  end if;

  update public.venue_bookings set status = 'cancelled' where id = v_booking;
  if (select count(*) from pg_temp.slot_notices(v_closed)) <> 0 then
    raise exception 'a closed post was told';
  end if;
  if (select count(*) from pg_temp.slot_notices(v_elsewhere)) <> 0 then
    raise exception 'a post at another venue was told';
  end if;
  if (select count(*) from pg_temp.slot_notices(v_poster)) <> 1 then
    raise exception 'the open post was not told once';
  end if;

  -- Saving the cancelled booking again tells nobody twice.
  update public.venue_bookings set status = 'cancelled' where id = v_booking;
  if (select count(*) from pg_temp.slot_notices(v_poster)) <> 1 then
    raise exception 'told twice';
  end if;
  raise notice 'slot notice: closed posts, other venues and repeats: passed';
end $$;
rollback;

-- ---- 5. Notices already sent keep their words -------------------------------------
begin;
do $$
declare
  v_poster uuid := tests.create_user('slot-poster@futty.test');
  v_id uuid;
begin
  insert into public.notifications (profile_id, type, title, body, data)
  values (v_poster, 'booking_slot', 'A slot just opened up', 'Kamares Arena has a free slot on 2026-11-30', '{}')
  returning id into v_id;
  if (select body from public.notifications where id = v_id) <> 'Kamares Arena has a free slot on 2026-11-30' then
    raise exception 'an old notice changed';
  end if;
  raise notice 'slot notice: old notices unchanged: passed';
end $$;
rollback;

-- ---- 6. Internal: security definer, empty search_path, service role only -----------
begin;
do $$
declare
  v_fn regprocedure := 'public.notify_booking_slot_freed()'::regprocedure;
begin
  if not (select prosecdef from pg_proc where oid = v_fn) then
    raise exception 'not security definer';
  end if;
  if not (select proconfig @> array['search_path=""'] from pg_proc where oid = v_fn) then
    raise exception 'search_path is not empty: %', (select proconfig from pg_proc where oid = v_fn);
  end if;
  if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute') then
    raise exception 'callable by the app';
  end if;
  if not has_function_privilege('service_role', v_fn, 'execute') then
    raise exception 'not callable by the service role';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'on_booking_slot_freed_notify' and tgfoid = v_fn) then
    raise exception 'the trigger is gone';
  end if;
  raise notice 'slot notice: internal function: passed';
end $$;
rollback;
