-- Players never see the name "Gipedo Pano" (Panos, 16 December): it is
-- "Losers pay" / «Πληρώνουν οι χαμένοι». No function writes the old name
-- into a text, and a cancelled game's notification says "Losers pay".
begin;

-- 1. No public function holds the old name outside a comment.
do $$
declare
  v_found text[];
begin
  select coalesce(array_agg(p.oid::regprocedure::text order by 1), '{}') into v_found
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.prokind = 'f'
     and regexp_replace(pg_get_functiondef(p.oid), '--[^\n]*', '', 'g') ~ '(Gipedo Pano|Γήπεδο πάνω)';
  assert v_found = '{}', 'functions still writing the old name: ' || v_found::text;
end $$;

-- 2. A cancelled game's notification names it "Losers pay".
do $$
declare
  v_home uuid := tests.create_user('lpn-home@futty.test');
  v_team uuid := tests.create_team('Name FC');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_body text;
begin
  perform tests.join_team(v_team, v_home, 'captain');
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_home);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 2, '12:00', '13:00', 1, '5-a-side', 5,
                                'gipedo_pano', v_team);
  perform tests.act_as_service_role();
  update public.venue_bookings set gipedo_choice = 'cancel' where id = v_booking.id;
  perform public.gipedo_cancel_booking(v_booking.id, 'Nobody took it on.');
  perform tests.act_as_postgres();

  select n.body into v_body
    from public.notifications n
   where n.profile_id = v_home and n.body like '%is cancelled.%'
   order by n.created_at desc
   limit 1;
  assert v_body like 'Your Losers pay game at % is cancelled. Nobody took it on.',
    'the cancelled notice says Losers pay, got ' || coalesce(v_body, 'nothing');
end $$;

rollback;
