-- Book shows only venues a player can book (decided by Panos, 16 December;
-- spec 13 "Demo venue"). book_venues() is what Book reads to know which
-- venues to name and whether to show "Venues coming soon": the venues open
-- to the caller (venue_open), nothing else. A venue that isn't live is never
-- in it, even for its owner or a player with a booking there. The demo venue
-- is in it under 'everyone', and under 'review' only for the App Review
-- account and app admins, even for a player who booked it before.
begin;

do $$
declare
  v_live uuid := tests.create_venue();
  v_unsigned uuid := tests.create_venue();
  v_demo uuid := (select v.id from public.venues v where v.is_demo);
  v_owner uuid := tests.create_user('book-venues-owner@futty.test');
  v_player uuid := tests.create_user('book-venues-player@futty.test');
  v_booked uuid := tests.create_user('book-venues-booked@futty.test');
  v_review uuid := tests.create_user('book-venues-review@futty.test');
  v_admin uuid := tests.create_user('book-venues-admin@futty.test');
  v_day date := tests.cyprus_today() + 1;
  v_names text[];
  v_error text;
begin
  -- Only these three venues, so "nothing to book" can be checked.
  update public.venues set is_live = false where not is_demo and id not in (v_live, v_unsigned);
  if v_demo is null then
    v_demo := tests.create_venue();
    update public.venues set is_demo = true, is_live = true where id = v_demo;
  end if;
  update public.venues set name = 'Live Arena', city = 'Limassol', is_live = true where id = v_live;
  update public.venues set name = 'Unsigned Park', city = 'Nicosia', is_live = false, owner_profile_id = v_owner
  where id = v_unsigned;
  update public.venues set name = 'Futty Demo Arena', city = 'Nicosia' where id = v_demo;
  update public.profiles set app_review = true where id = v_review;
  insert into public.app_admins (profile_id) values (v_admin);

  -- 'everyone': the live venue and the demo venue, by city then name, only
  -- id, name and city.
  update public.app_rules set demo_venue_visibility = 'everyone';
  perform tests.act_as(v_player);
  assert (select array_agg(b.name order by ord) from public.book_venues() with ordinality as b(id, name, city, ord))
         = array['Live Arena', 'Futty Demo Arena'],
    'everyone: the live and demo venues, by city';
  perform tests.act_as_postgres();

  -- A player books the demo venue while it is open to everyone.
  perform tests.act_as(v_booked);
  perform public.book_slot(v_demo, v_day, '12:00', '13:00', 1, '5-a-side', 5,
                           'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();

  -- 'review': a normal player gets the live venue only, never the demo venue
  -- nor the unsigned one, even with a booking at the demo venue (which
  -- venue_visible still lets them read for that booking).
  update public.app_rules set demo_venue_visibility = 'review';
  foreach v_player in array array[v_player, v_booked, v_owner] loop
    perform tests.act_as(v_player);
    v_names := array(select b.name from public.book_venues() b);
    assert v_names = array['Live Arena'], format('review: the live venue only, got %s', v_names);
    perform tests.act_as_postgres();
  end loop;
  perform tests.act_as(v_booked);
  assert exists (select 1 from public.venues where id = v_demo), 'the booker still reads the venue for their booking';
  perform tests.act_as_postgres();
  perform tests.act_as(v_owner);
  assert exists (select 1 from public.venues where id = v_unsigned), 'the owner still reads their own venue';
  perform tests.act_as_postgres();

  -- The App Review account and an admin get the demo venue too.
  foreach v_player in array array[v_review, v_admin] loop
    perform tests.act_as(v_player);
    v_names := array(select b.name from public.book_venues() b);
    assert v_names = array['Live Arena', 'Futty Demo Arena'], format('review account / admin: with the demo venue, got %s', v_names);
    perform tests.act_as_postgres();
  end loop;

  -- No live venue: a normal player has nothing to book; the review account
  -- and an admin have the demo venue alone.
  update public.venues set is_live = false where id = v_live;
  perform tests.act_as(v_booked);
  assert not exists (select 1 from public.book_venues()), 'nothing to book: Venues coming soon';
  perform tests.act_as_postgres();
  foreach v_player in array array[v_review, v_admin] loop
    perform tests.act_as(v_player);
    v_names := array(select b.name from public.book_venues() b);
    assert v_names = array['Futty Demo Arena'], format('the demo venue alone, got %s', v_names);
    perform tests.act_as_postgres();
  end loop;

  -- Signed in only.
  perform tests.act_as_anon();
  v_error := tests.error_of('select * from public.book_venues()');
  perform tests.act_as_postgres();
  assert v_error is not null, 'anon cannot call it';
end $$;

select 'pay book venues passed' as result;

rollback;
