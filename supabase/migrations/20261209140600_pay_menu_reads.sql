-- P3a: reading a menu from a photo or PDF (docs/specs/13-payments-bookings.md,
-- "In-app orders from the venue's menu": "staff upload a photo or PDF of
-- their menu; the app reads the items and prices and staff check every one
-- before it is published").
--
-- Staff upload the file to the private menu-uploads bucket, into their
-- venue's folder (<venue id>/<uuid>.<jpg|jpeg|png|webp|pdf>); only that
-- venue's staff can upload and read its files. read-menu (an Edge Function)
-- checks the caller and the file with start_menu_read, asks Claude for the
-- items and returns them as drafts: nothing is saved or shown to players
-- until staff check each item and publish it through save_menu_item.
--
-- At most app_rules.menu_read_daily_limit reads per venue per Cyprus day
-- (default 10); the next is refused with menu_read_limit. A read counts when
-- it starts, whatever Claude answers.

alter table public.app_rules
  add column menu_read_daily_limit integer not null default 10
    constraint app_rules_menu_read_daily_limit_check check (menu_read_daily_limit between 1 and 1000);
comment on column public.app_rules.menu_read_daily_limit is
  'P3a: menu reads (read-menu) a venue may make per Cyprus day.';

-- Each read: which venue, who, which file, when.
create table public.venue_menu_reads (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  path text not null,
  created_at timestamptz not null default now()
);
create index venue_menu_reads_venue_idx on public.venue_menu_reads (venue_id, created_at);
alter table public.venue_menu_reads enable row level security;
revoke all on public.venue_menu_reads from public, anon, authenticated;
grant all on public.venue_menu_reads to service_role;

-- ---- The bucket ----------------------------------------------------------------------------------

-- Private; photos and PDFs up to 5 MB (as venue-photos).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('menu-uploads', 'menu-uploads', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The venue a menu upload belongs to, from its path
-- (<venue id>/<uuid>.<jpg|jpeg|png|webp|pdf>); null for any other path.
create function public.menu_upload_venue(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|pdf)$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

-- Whether the caller is staff of the venue whose folder this is.
create function public.menu_upload_own_file(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and public.menu_upload_venue(p_name) is not null
     and public.is_venue_staff(public.menu_upload_venue(p_name));
$$;

create policy "Venue staff upload menus to their venue's folder" on storage.objects
  for insert to authenticated with check (bucket_id = 'menu-uploads' and public.menu_upload_own_file(name));
create policy "Venue staff read their venue's menu uploads" on storage.objects
  for select to authenticated using (bucket_id = 'menu-uploads' and public.menu_upload_own_file(name));

-- ---- Starting a read -----------------------------------------------------------------------------

-- For read-menu (service role), after it checked who's calling: the caller
-- is staff of the venue (not_venue_staff), the file is in that venue's folder
-- (not_your_file), and the venue has reads left today in Cyprus time
-- (menu_read_limit). Records the read. p_now is for tests only.
create function public.start_menu_read(p_profile_id uuid, p_venue_id uuid, p_path text, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := (public.app_rules_now()).menu_read_daily_limit;
  v_day_start timestamptz := (public.cyprus_date(p_now)::timestamp) at time zone 'Asia/Nicosia';
  v_count integer;
begin
  if p_profile_id is null or p_venue_id is null or not public.is_venue_staff(p_venue_id, p_profile_id) then
    raise exception 'not_venue_staff';
  end if;
  if public.menu_upload_venue(p_path) is distinct from p_venue_id then
    raise exception 'not_your_file';
  end if;
  -- One read at a time per venue, so the limit holds under concurrent calls.
  perform 1 from public.venues where id = p_venue_id for update;
  select count(*) into v_count from public.venue_menu_reads r
  where r.venue_id = p_venue_id and r.created_at >= v_day_start and r.created_at < v_day_start + interval '1 day';
  if v_count >= v_limit then
    raise exception 'menu_read_limit';
  end if;
  insert into public.venue_menu_reads (venue_id, profile_id, path, created_at) values (p_venue_id, p_profile_id, p_path, p_now);
  return jsonb_build_object('reads_today', v_count + 1, 'limit', v_limit);
end;
$$;

revoke all on function public.menu_upload_venue(text) from public, anon;
revoke all on function public.menu_upload_own_file(text) from public, anon;
revoke all on function public.start_menu_read(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.menu_upload_venue(text) to authenticated, service_role;
grant execute on function public.menu_upload_own_file(text) to authenticated, service_role;
grant execute on function public.start_menu_read(uuid, uuid, text, timestamptz) to service_role;
