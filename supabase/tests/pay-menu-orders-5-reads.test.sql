-- P3a: reading a menu from a photo or PDF, and the reads the order screens
-- (P3b) use (docs/specs/13-payments-bookings.md, "In-app orders from the
-- venue's menu"):
--   1. the menu-uploads bucket: staff of a venue upload and read their own
--      venue's files only (<venue id>/<uuid>.<jpg|jpeg|png|webp|pdf>);
--      players, other venues' staff and anyone signed out can't;
--   2. start_menu_read (read-menu): staff only, the venue's own file only,
--      at most app_rules.menu_read_daily_limit (10) reads per venue per
--      Cyprus day, the 11th refused (menu_read_limit); a new day starts
--      again; nothing is saved to the menu;
--   3. the reads: venue_order_menu and venue_order_quote (signed in, his
--      booking), my_venue_orders (his orders with their cancellation
--      moments), venue_orders_for_day (staff, with a count of new ones).
begin;

-- 1. The bucket.
do $$
declare
  v_owner_a uuid := tests.create_user('mo5-up-owner-a@futty.test');
  v_owner_b uuid := tests.create_user('mo5-up-owner-b@futty.test');
  v_player uuid := tests.create_user('mo5-up-player@futty.test');
  v_venue_a uuid := tests.create_venue(p_owner => v_owner_a);
  v_venue_b uuid := tests.create_venue(p_owner => v_owner_b);
  v_sql text := 'insert into storage.objects (bucket_id, name) values (''menu-uploads'', %L)';
  v_mine text := v_venue_a || '/' || gen_random_uuid() || '.pdf';
  v_error text;
  v_count integer;
begin
  assert (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'menu-uploads')
         = (false, 5242880::bigint, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
    'private, 5 MB, photos and PDFs';
  assert tests.error_as(v_owner_a, format(v_sql, v_mine)) is null, 'a PDF in his venue''s folder';
  assert tests.error_as(v_owner_a, format(v_sql, v_venue_a || '/' || gen_random_uuid() || '.jpg')) is null, 'a photo';
  foreach v_error in array array[
    format(v_sql, v_venue_b || '/' || gen_random_uuid() || '.pdf'),
    format(v_sql, v_venue_a || '/' || gen_random_uuid() || '.exe'),
    format(v_sql, v_venue_a || '/menus/' || gen_random_uuid() || '.pdf'),
    format(v_sql, v_venue_a || '/menu.pdf')
  ] loop
    assert tests.error_as(v_owner_a, v_error) like '%row-level security%', format('refused: %s', v_error);
  end loop;
  assert tests.error_as(v_player, format(v_sql, v_venue_a || '/' || gen_random_uuid() || '.pdf')) like '%row-level security%',
    'a player';
  perform tests.act_as_anon();
  v_error := tests.error_of(format(v_sql, v_venue_a || '/' || gen_random_uuid() || '.pdf'));
  perform tests.act_as_postgres();
  assert v_error like '%row-level security%' or v_error like 'permission denied%', format('signed out: %s', v_error);

  perform tests.act_as(v_owner_a);
  select count(*) into v_count from storage.objects where bucket_id = 'menu-uploads';
  assert v_count = 2, 'staff read their own files';
  perform tests.act_as(v_owner_b);
  select count(*) into v_count from storage.objects where bucket_id = 'menu-uploads';
  assert v_count = 0, 'another venue''s staff don''t';
  perform tests.act_as(v_player);
  select count(*) into v_count from storage.objects where bucket_id = 'menu-uploads';
  assert v_count = 0, 'players don''t';
  perform tests.act_as_postgres();
end $$;

-- 2. start_menu_read.
do $$
declare
  v_owner_a uuid := tests.create_user('mo5-read-owner-a@futty.test');
  v_owner_b uuid := tests.create_user('mo5-read-owner-b@futty.test');
  v_player uuid := tests.create_user('mo5-read-player@futty.test');
  v_venue_a uuid := tests.create_venue(p_owner => v_owner_a);
  v_venue_b uuid := tests.create_venue(p_owner => v_owner_b);
  v_path text := v_venue_a || '/' || gen_random_uuid() || '.jpg';
  v_noon timestamptz := (tests.cyprus_today() + time '12:00') at time zone 'Asia/Nicosia';
  v_sql text := 'select public.start_menu_read(%L, %L, %L, %L)';
  v_items integer := (select count(*) from public.venue_menu_items);
  i integer;
begin
  assert (select menu_read_daily_limit from public.app_rules) = 10, 'ten a day by default';
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_player, v_venue_a, v_path, v_noon)) = 'not_venue_staff', 'a player';
  assert tests.error_of(format(v_sql, v_owner_b, v_venue_a, v_path, v_noon)) = 'not_venue_staff', 'another venue''s staff';
  assert tests.error_of(format(v_sql, v_owner_b, v_venue_b, v_path, v_noon)) = 'not_your_file', 'another venue''s file';
  assert tests.error_of(format(v_sql, v_owner_a, v_venue_a, '../' || v_path, v_noon)) = 'not_your_file', 'any other path';
  for i in 1 .. 10 loop
    assert (public.start_menu_read(v_owner_a, v_venue_a, v_path, v_noon + make_interval(mins => i))) ->> 'reads_today'
           = i::text, format('read %s', i);
  end loop;
  assert tests.error_of(format(v_sql, v_owner_a, v_venue_a, v_path, v_noon + interval '1 hour')) = 'menu_read_limit',
    'the 11th of the day is refused';
  assert (public.start_menu_read(v_owner_b, v_venue_b, v_venue_b || '/' || gen_random_uuid() || '.pdf', v_noon)) ->> 'reads_today'
         = '1', 'per venue';
  assert (public.start_menu_read(v_owner_a, v_venue_a, v_path, v_noon + interval '12 hours')) ->> 'reads_today' = '1',
    'a new Cyprus day (midnight) starts again';
  perform tests.act_as_postgres();
  assert (select count(*) from public.venue_menu_items) = v_items, 'nothing saved to the menu';

  update public.app_rules set menu_read_daily_limit = 12;
  perform tests.act_as_service_role();
  assert (public.start_menu_read(v_owner_a, v_venue_a, v_path, v_noon + interval '2 hours')) ->> 'reads_today' = '11',
    'the limit is app_rules''';
  perform tests.act_as_postgres();
  assert tests.error_as(v_owner_a, format(v_sql, v_owner_a, v_venue_a, v_path, v_noon)) like 'permission denied%',
    'only read-menu (the service role) calls it';
end $$;

-- 3. The reads for the screens.
do $$
declare
  v_owner uuid := tests.create_user('mo5-screens-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo5-screens');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_stranger uuid := tests.create_user('mo5-screens-stranger@futty.test');
  v_toast uuid := tests.mo_item(v_booking.venue_id, 'Toast', 500);
  v_order public.venue_orders;
  v_done public.venue_orders;
  v_quote jsonb;
  v_mine jsonb;
  v_day jsonb;
  v_kickoff timestamptz := tests.kickoff_of(v_booking.id);
begin
  perform tests.mo_item(v_booking.venue_id, 'Beer', 400, p_alcohol => true);
  perform tests.mo_item(v_booking.venue_id, 'Old pie', 300, p_active => false);

  -- The menu, signed in and in the booking (today isn't the booking's day,
  -- so he can't order yet).
  perform tests.act_as(v_player);
  v_mine := public.venue_order_menu(v_booking.id);
  perform tests.act_as_postgres();
  assert v_mine @> '{"can_order_before_kickoff": false, "can_order_after_match": false, "reason": "no_booking_today"}',
    format('not today; got %s', v_mine);
  assert jsonb_array_length(v_mine -> 'items') = 2, 'the active items only';
  assert tests.error_as(v_stranger, format('select public.venue_order_menu(%L)', v_booking.id)) = 'not_in_booking',
    'not someone outside the booking';

  -- The quote, with the order's cancellation moments if paid now (08:00, 14
  -- hours before kickoff: free until 09:00, then €0.50 kept until 10:00).
  perform tests.act_as_service_role();
  v_quote := public.venue_order_quote_at(v_booking.id, v_player, 'before_kickoff', tests.mo_items(v_toast),
                                         tests.mo_at(v_booking, '08:00'));
  perform tests.act_as_postgres();
  assert v_quote @> '{"items_cents": 500, "service_fee_cents": 33, "total_cents": 533}', format('€5.33; got %s', v_quote);
  assert v_quote -> 'cancellation_moments' @> jsonb_build_object(
    'fee_until', v_kickoff - interval '12 hours', 'fee_cents', 50, 'card_back_cents', 483, 'refund_cutoff_hours', 12),
    format('window 2: €0.50 kept, €4.83 back, until the cutoff; got %s', v_quote -> 'cancellation_moments');
  assert (v_quote -> 'cancellation_moments' ->> 'free_until')::timestamptz = v_kickoff - interval '13 hours',
    format('free for an hour from paying; got %s', v_quote -> 'cancellation_moments');
  assert tests.error_as(v_player, format('select public.venue_order_quote(%L, ''before_kickoff'', %L)', v_booking.id,
                                         tests.mo_items(v_toast))) = 'no_booking_today', 'the app''s quote refuses as ordering would';

  -- His orders on the booking, newest first; a paid one with its moments.
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_player, v_booking.id, tests.mo_items(v_toast), tests.mo_at(v_booking, '08:00'));
  v_done := tests.mo_paid_order(v_player, v_booking.id, tests.mo_items(v_toast, 2), tests.mo_at(v_booking, '07:00'),
                                'after_match');
  perform tests.mo_order(v_player, v_booking.id, tests.mo_items(v_toast), tests.mo_at(v_booking, '08:30'));
  perform tests.mo_paid_order(v_booker, v_booking.id, tests.mo_items(v_toast), tests.mo_at(v_booking, '08:00'));
  perform tests.act_as_postgres();
  update public.venue_orders set created_at = paid_at where booking_id = v_booking.id and paid_at is not null;
  perform tests.act_as(v_owner);
  perform public.venue_order_mark_done(v_done.id);
  perform tests.act_as(v_player);
  v_mine := public.my_venue_orders(v_booking.id);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_mine) = 2, format('his paid orders only (not the unpaid one, not the booker''s); got %s', v_mine);
  assert v_mine -> 0 @> jsonb_build_object('id', v_order.id, 'status', 'paid', 'timing', 'before_kickoff', 'total_cents', 533,
                                           'items', jsonb_build_array(jsonb_build_object('name', 'Toast', 'price_cents', 500,
                                                                                         'quantity', 1))),
    format('newest first, with its lines; got %s', v_mine -> 0);
  assert v_mine -> 0 -> 'cancellation_moments' @> jsonb_build_object('fee_until', v_kickoff - interval '12 hours',
                                                                      'card_back_cents', 483),
    format('with its moments; got %s', v_mine -> 0);
  assert v_mine -> 1 @> jsonb_build_object('id', v_done.id, 'timing', 'after_match')
         and v_mine -> 1 -> 'cancellation_moments' = 'null'::jsonb and v_mine -> 1 ->> 'done_at' is not null,
    format('a done order has no moments; got %s', v_mine -> 1);

  -- The venue's day, for its staff.
  perform tests.act_as(v_owner);
  v_day := public.venue_orders_for_day(v_booking.venue_id, v_booking.booking_day);
  perform tests.act_as_postgres();
  assert (v_day ->> 'new_count')::integer = 2, format('two paid and not done yet; got %s', v_day);
  assert jsonb_array_length(v_day -> 'orders') = 3, 'the paid orders, the done one too';
  assert v_day -> 'orders' -> 0 ?& array['player_name', 'pitch', 'start_time', 'paid_out', 'items'], 'with who, where, when';
  assert (v_day -> 'orders' -> 0 ->> 'start_time') = '22:00', 'the time';
  assert tests.error_as(v_player, format('select public.venue_orders_for_day(%L, %L)', v_booking.venue_id, v_booking.booking_day))
         = 'not_venue_staff', 'staff only';
  perform tests.act_as(v_owner);
  v_day := public.venue_orders_for_day(v_booking.venue_id, v_booking.booking_day + 1);
  perform tests.act_as_postgres();
  assert v_day @> '{"new_count": 0, "orders": []}', 'another day: none';
end $$;

do $$ begin raise notice 'pay-menu-orders-5-reads: passed'; end $$;
rollback;
