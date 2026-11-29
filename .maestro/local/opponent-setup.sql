-- S20C's local Maestro journeys (.maestro/local/find-opponent.yaml,
-- browse-teams.yaml): automatic opponent matching and Browse teams.
-- LOCAL STACK ONLY: run against 127.0.0.1:54322 after `npx supabase db reset`,
-- from the repo root:
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -f .maestro/local/opponent-setup.sql
-- Never on staging or production. It loads the SQL tests' helpers (the
-- `tests` schema, as supabase/tests/run.sh does) to book through book_slot.
--
-- It leaves:
--   * player1@futty.test captaining Nicosia Rovers (the seed's team) on a
--     half pitch 3 days ahead at 12:00, side A paid, Play as set to Nicosia
--     Rovers, opposition open: Find me an opponent starts at once;
--   * Larnaca Lions, captained by a new local user, Looking for games for
--     5-a-side every day, at the same level (4.0; Nicosia Rovers has no levels, so 4.0 provisional):
--     the first candidate, and a row in Browse teams.
\set ON_ERROR_STOP on

-- Stops unless this is the local seed: its @futty.test logins exist only in
-- supabase/seed.sql, never on staging or production.
do $$
begin
  if (select count(*) from auth.users
      where email in ('player1@futty.test', 'player2@futty.test')) <> 2 then
    raise exception 'local stack only: the local seed''s logins are missing';
  end if;
end $$;

\ir ../../supabase/tests/helpers.sql

update public.booking_v2_settings set half_pitch_enabled = true;

-- Adults with a known age, so they can act (A1) and count as adult teams.
update public.profiles set date_of_birth = date '1995-05-05'
where id in ('a0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000003',
             'a0000000-0000-4000-8000-000000000004')
  and date_of_birth is null;

do $$
declare
  v_player1 uuid := 'a0000000-0000-4000-8000-000000000002';
  v_rovers uuid := 'c0000000-0000-4000-8000-000000000001';
  v_captain uuid;
  v_lions uuid;
  v_venue uuid;
begin
  if exists (select 1 from public.teams where name = 'Larnaca Lions') then
    raise notice 'opponent-setup already ran: db reset first for a fresh start';
    return;
  end if;

  v_captain := tests.create_user('opponent-captain@futty.test');
  v_lions := tests.s20c_team('Larnaca Lions', v_captain, array[4.0], 'Larnaca');
  update public.teams set kit_colour = 'kitBlue' where id = v_lions;
  perform tests.s20c_looking(v_lions);

  v_venue := tests.s20c_venue('Nicosia');
  update public.venues set name = 'Local Arena' where id = v_venue;
  perform tests.s20c_booking(v_player1, v_rovers, v_venue);
end $$;
