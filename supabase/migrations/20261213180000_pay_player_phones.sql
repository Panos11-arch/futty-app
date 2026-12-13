-- Player phone numbers for venues (docs/specs/13-payments-bookings.md
-- "Moving bookings, refunds until kickoff and phone numbers", section 1;
-- spec 05 section 18; decided by Panos, 13 December).
--
--   Phone is required. Sign-up stores it (handle_new_user copies it from the
--   sign-up metadata). One account per number: a number is compared in one
--   normalised form (normalize_cy_phone, so +357 99 123456 and 99123456 are
--   the same number), and saving a number another account already uses is
--   refused (phone_taken). Numbers two accounts already share stay until one
--   of them changes it (decided by Panos, 13 December). The server refuses
--   to create or join a booking without a phone (phone_required). No SMS
--   code.
--
--   venue_booking_phones: the staff of a venue see the phone of every player
--   on a booking at that venue: the booker and every player with a share,
--   including invited players who joined. Adults (18 or over on the booking
--   day): upcoming bookings and bookings played in the last 90 days.
--   Under-18s: upcoming bookings only, until the booking ends. A player with
--   no date of birth counts as under 18 (decided by Panos, 13 December).
--   Never another venue's players, never the email.

-- ---- One account per number ------------------------------------------------

-- A number in one form for comparing. normalize_cy_phone refuses a number it
-- can't read (invalid_phone); one saved before the picker existed is then
-- compared by its digits.
create function public.profile_phone_key(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  return public.normalize_cy_phone(p_phone);
exception when others then
  return nullif(regexp_replace(p_phone, '[^0-9+]', '', 'g'), '');
end;
$$;

-- No index on the key: an index expression needs execute for whoever saves
-- a profile, and this stays internal. The check reads profiles that have a
-- number, only when a number is saved or changed.

-- Another account already uses this number (in any form).
create function public.profile_phone_taken(p_phone text, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.profile_phone_key(p_phone) is not null and exists (
    select 1 from public.profiles p
    where p.phone is not null
      and public.profile_phone_key(p.phone) = public.profile_phone_key(p_phone)
      and p.id <> p_profile_id);
$$;

-- Refuses a new or changed number another account uses. Saving the number
-- the profile already has (the edit screen sends every field) is not a
-- change, so two accounts that already share one can still save the rest.
create function public.profiles_phone_unique()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := public.profile_phone_key(new.phone);
begin
  if v_key is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_key is not distinct from public.profile_phone_key(old.phone) then
    return new;
  end if;
  -- Two accounts saving the same number at once: one waits for the other.
  perform pg_advisory_xact_lock(hashtext('profile_phone:' || v_key));
  if public.profile_phone_taken(new.phone, new.id) then
    raise exception 'phone_taken';
  end if;
  return new;
end;
$$;

create trigger profiles_phone_unique
  before insert or update of phone on public.profiles
  for each row execute function public.profiles_phone_unique();

-- handle_new_user (latest: 20261124224929_match_age_safety.sql): also copies
-- the phone from the sign-up metadata. A number another account uses is
-- left out rather than failing the sign-up (Supabase would only say
-- "Database error"): the player is asked for it before their first booking,
-- where saving it says phone_taken.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_username text := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
  meta_full_name text := nullif(trim(new.raw_user_meta_data ->> 'full_name'), '');
  meta_phone text := nullif(trim(new.raw_user_meta_data ->> 'phone'), '');
  meta_dob date;
begin
  begin
    meta_dob := nullif(trim(new.raw_user_meta_data ->> 'date_of_birth'), '')::date;
  exception when others then
    meta_dob := null;
  end;

  if meta_phone is not null and public.profile_phone_taken(meta_phone, new.id) then
    meta_phone := null;
  end if;

  begin
    insert into public.profiles (id, email, username, full_name, date_of_birth, phone)
    values (new.id, new.email, meta_username, meta_full_name, meta_dob, meta_phone)
    on conflict (id) do nothing;
  exception when unique_violation then
    -- The username was claimed between the client's availability check and this
    -- insert. Losing a rare race is not a reason to fail account creation, so
    -- keep the account and leave username null for the user to set later.
    insert into public.profiles (id, email, username, full_name, date_of_birth, phone)
    values (new.id, new.email, null, meta_full_name, meta_dob, meta_phone)
    on conflict (id) do nothing;
  end;

  return new;
end;
$$;

-- ---- No booking without a phone --------------------------------------------

create function public.profile_has_phone(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_profile_id and nullif(btrim(p.phone), '') is not null);
$$;

-- A player creating a booking (book_slot, book_la_rouleta). Staff's own
-- blocks and walk-in or phone bookings aren't a player's booking.
create function public.venue_bookings_phone_required()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.booking_type = 'user_booking' and auth.uid() is not null and new.created_by = auth.uid()
     and not public.profile_has_phone(auth.uid()) then
    raise exception 'phone_required';
  end if;
  return new;
end;
$$;

create trigger venue_bookings_phone_required
  before insert on public.venue_bookings
  for each row execute function public.venue_bookings_phone_required();

-- A player joining a booking: their first share in it, added by themselves
-- (accepting an invite, joining a post or La Rouleta, taking a side). Every
-- way in adds the share, so this one check covers them all. A share added
-- for them by the server or a webhook (no signed-in caller) isn't them
-- joining.
create function public.booking_shares_phone_required()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and new.profile_id = auth.uid()
     and not exists (select 1 from public.booking_payment_shares s
                     where s.booking_id = new.booking_id and s.profile_id = new.profile_id)
     and not public.profile_has_phone(auth.uid()) then
    raise exception 'phone_required';
  end if;
  return new;
end;
$$;

create trigger booking_shares_phone_required
  before insert on public.booking_payment_shares
  for each row execute function public.booking_shares_phone_required();

-- ---- What a venue's staff see ----------------------------------------------

-- Every player on the venue's bookings (or one booking) whose number staff
-- may see now, from the booker and the players' shares. A player who left
-- (their share cancelled, refunded, credited, forfeited, due a refund or
-- expired) isn't on the booking. Staff only (is_venue_staff, as the
-- dashboard); anyone else gets no rows.
create function public.venue_booking_phones(p_venue_id uuid, p_booking_id uuid default null)
returns table (booking_id uuid, profile_id uuid, name text, phone text, is_minor boolean, is_booker boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with b as (
    select vb.id, vb.created_by, vb.booking_day, vb.start_time,
           vb.booking_day + vb.end_time > (now() at time zone 'Asia/Nicosia') as not_ended
    from public.venue_bookings vb
    where public.is_venue_staff(p_venue_id)
      and vb.venue_id = p_venue_id
      and (p_booking_id is null or vb.id = p_booking_id)
      and vb.booking_type = 'user_booking'
      and vb.status is distinct from 'cancelled'
      and vb.booking_day + vb.end_time > (now() at time zone 'Asia/Nicosia') - interval '90 days'
  ), people as (
    select s.booking_id, s.profile_id, s.is_booker
    from public.booking_payment_shares s
    join b on b.id = s.booking_id
    where s.status not in ('cancelled', 'refunded', 'credited', 'forfeited', 'refund_due', 'expired')
    union all
    select b.id, b.created_by, true from b where b.created_by is not null
  ), listed as (
    select p.booking_id, p.profile_id, bool_or(p.is_booker) as is_booker
    from people p
    group by p.booking_id, p.profile_id
  )
  select l.booking_id, l.profile_id, public.profile_display_name(l.profile_id), pr.phone,
         pr.date_of_birth is null or public.age_in_years(pr.date_of_birth, b.booking_day) < 18,
         l.is_booker
  from listed l
  join b on b.id = l.booking_id
  join public.profiles pr on pr.id = l.profile_id
  where nullif(btrim(pr.phone), '') is not null
    and (b.not_ended or (pr.date_of_birth is not null and public.age_in_years(pr.date_of_birth, b.booking_day) >= 18))
  order by b.booking_day, b.start_time, l.booking_id, l.is_booker desc, 3;
$$;

-- ---- Grants ----------------------------------------------------------------

revoke all on function public.profile_phone_key(text) from public, anon, authenticated;
grant execute on function public.profile_phone_key(text) to service_role;
revoke all on function public.profile_phone_taken(text, uuid) from public, anon, authenticated;
grant execute on function public.profile_phone_taken(text, uuid) to service_role;
revoke all on function public.profiles_phone_unique() from public, anon, authenticated;
revoke all on function public.profile_has_phone(uuid) from public, anon, authenticated;
grant execute on function public.profile_has_phone(uuid) to service_role;
revoke all on function public.venue_bookings_phone_required() from public, anon, authenticated;
revoke all on function public.booking_shares_phone_required() from public, anon, authenticated;
revoke all on function public.venue_booking_phones(uuid, uuid) from public, anon;
grant execute on function public.venue_booking_phones(uuid, uuid) to authenticated;
