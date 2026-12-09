-- P3a: placing an in-app order from the venue's menu
-- (docs/specs/13-payments-bookings.md, "In-app orders from the venue's menu
-- (decided by Panos, 7 December)"):
--   1. the service fee covers Stripe's 1.5% + €0.25 on the whole payment:
--      €5.00 → €0.33, €7.00 → €0.36 (the same examples as
--      supabase/functions/_shared/money.test.ts);
--   2. an order is priced from the database: a price the app sends is never
--      read, the name and price are copied onto the order;
--   3. refused without a booking that day (no spot, his spot cancelled,
--      another day, the booking cancelled), for another venue's item, an
--      inactive one, alcohol, an empty basket, below Stripe's €0.50;
--   4. "before kickoff" until kickoff, "after the match" until 2 hours after
--      it ends (Panos, 9 December);
--   5. staff set the alcohol flag through save_menu_item;
--   6. RLS: a player reads his own orders, staff their venue's, nobody writes.
begin;

-- 1. The fee.
do $$
declare
  v_items integer;
  v_fee integer;
begin
  assert public.order_service_fee_cents(500) = 33, '€5.00 → €0.33';
  assert public.order_service_fee_cents(700) = 36, '€7.00 → €0.36';
  assert tests.stripe_fee(533) = 33 and tests.stripe_fee(736) = 36, 'each covers Stripe''s fee on the whole payment';
  assert tests.stripe_fee(532) > 32, 'a cent less doesn''t';
  for v_items in 1 .. 20000 loop
    v_fee := public.order_service_fee_cents(v_items);
    if v_fee < tests.stripe_fee(v_items + v_fee) or v_fee - 1 >= tests.stripe_fee(v_items + v_fee - 1) then
      raise exception 'the fee on % is %, not the smallest that covers Stripe', v_items, v_fee;
    end if;
  end loop;
  assert public.order_service_fee_cents(99000000) = 1507640, 'large totals as in money.test.ts';
  assert tests.error_of('select public.order_service_fee_cents(0)') = 'invalid_items', 'nothing to pay a fee on';
end $$;

-- 2. Priced from the database; a forged price is ignored.
do $$
declare
  v_owner uuid := tests.create_user('mo1-price-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo1-price');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_toast uuid := tests.mo_item(v_booking.venue_id, 'Toast', 350);
  v_order public.venue_orders;
  v_quote jsonb;
begin
  perform tests.act_as_service_role();
  v_order := tests.mo_order(v_player, v_booking.id,
    jsonb_build_array(jsonb_build_object('item_id', v_water, 'quantity', 1, 'price_cents', 1),
                      jsonb_build_object('item_id', v_toast, 'quantity', 1, 'price_cents', 1, 'total_cents', 2),
                      jsonb_build_object('item_id', v_water, 'quantity', 1)),
    tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();
  assert (v_order.items_cents, v_order.service_fee_cents, v_order.total_cents, v_order.status, v_order.timing)
         = (650, 35, 685, 'started', 'before_kickoff'),
    format('2 × €1.50 + €3.50 = €6.50 from the database, fee €0.35; got %s', row_to_json(v_order));
  assert v_order.stripe_payment_intent_id = 'pi_' || v_order.id, 'its payment attached';
  assert (select array_agg((name, price_cents, quantity)::text order by name) from public.venue_order_items
          where order_id = v_order.id) = array['(Toast,350,1)', '(Water,150,2)'],
    'the same item twice is one line; names and prices copied';

  -- A later price change doesn't touch the order.
  update public.venue_menu_items set price_cents = 999, name = 'Sparkling water' where id = v_water;
  assert (select (name, price_cents) from public.venue_order_items where order_id = v_order.id and menu_item_id = v_water)
         = ('Water'::text, 150), 'what was ordered stays as ordered';

  -- The fee create-order-payment sends must be the database's.
  perform tests.act_as_service_role();
  assert tests.error_of(format('select public.start_venue_order(%L, %L, ''before_kickoff'', %L, 35, false, %L)',
                               v_player, v_booking.id, tests.mo_items(v_toast), tests.mo_at(v_booking, '18:00')))
         = 'fee_mismatch', 'a fee that isn''t the database''s is refused';
  v_quote := public.venue_order_quote_at(v_booking.id, v_player, 'before_kickoff', tests.mo_items(v_toast, 2),
                                         tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();
  assert v_quote @> jsonb_build_object('items_cents', 700, 'service_fee_cents', 36, 'total_cents', 736),
    format('the quote: €7.00 + €0.36; got %s', v_quote);
end $$;

-- 3. Refusals.
do $$
declare
  v_owner uuid := tests.create_user('mo1-refuse-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo1-refuse');
  v_other public.venue_bookings := tests.mo_booking(tests.create_user('mo1-refuse-other-owner@futty.test'), 'mo1-other');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_stranger uuid := tests.create_user('mo1-refuse-stranger@futty.test');
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_theirs uuid := tests.mo_item(v_other.venue_id, 'Water', 150);
  v_off uuid := tests.mo_item(v_booking.venue_id, 'Old pie', 300, p_active => false);
  v_beer uuid := tests.mo_item(v_booking.venue_id, 'Beer', 400, p_alcohol => true);
  v_gum uuid := tests.mo_item(v_booking.venue_id, 'Gum', 20);
  v_at timestamptz := tests.mo_at(v_booking, '18:00');
  v_sql text := 'select tests.mo_order(%L, %L, %L, %L)';
begin
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_stranger, v_booking.id, tests.mo_items(v_water), v_at)) = 'no_booking_today',
    'not in the booking';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), v_at - interval '1 day'))
         = 'no_booking_today', 'the day before';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), v_at + interval '1 day'))
         = 'no_booking_today', 'the day after';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_theirs), v_at)) = 'item_not_found',
    'another venue''s item';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(gen_random_uuid()), v_at)) = 'item_not_found',
    'an item that doesn''t exist';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_off), v_at)) = 'item_inactive',
    'an inactive item';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_beer), v_at)) = 'alcohol_not_sold_in_app',
    'alcohol';
  assert tests.error_of(format(v_sql, v_player, v_booking.id,
                               jsonb_build_array(jsonb_build_object('item_id', v_water, 'quantity', 1),
                                                 jsonb_build_object('item_id', v_beer, 'quantity', 1)), v_at))
         = 'alcohol_not_sold_in_app', 'alcohol in a basket with something else';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, '[]', v_at)) = 'invalid_items', 'an empty basket';
  assert tests.error_of(format(v_sql, v_player, v_booking.id,
                               jsonb_build_array(jsonb_build_object('item_id', v_water, 'quantity', 0)), v_at))
         = 'invalid_items', 'no quantity';
  assert tests.error_of(format(v_sql, v_player, v_booking.id,
                               jsonb_build_array(jsonb_build_object('item_id', v_water, 'quantity', 1.5)), v_at))
         = 'invalid_items', 'part of an item';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_gum), v_at)) = 'order_too_small',
    '€0.20 + €0.26 = €0.46 is below Stripe''s €0.50';
  assert tests.error_of(format('select tests.mo_order(%L, %L, %L, %L, %L)', v_player, v_booking.id, tests.mo_items(v_water),
                               v_at, 'whenever')) = 'invalid_timing', 'before kickoff or after the match only';
  perform tests.act_as_postgres();

  -- His spot cancelled: no booking that day any more.
  update public.booking_payment_shares set status = 'cancelled' where id = (tests.player(v_booking.id, 1)).id;
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), v_at)) = 'no_booking_today',
    'his spot cancelled';
  perform tests.act_as_postgres();

  -- The booker, still in, until the booking is cancelled.
  perform tests.act_as_service_role();
  assert (tests.mo_order((tests.player(v_booking.id, 0)).profile_id, v_booking.id, tests.mo_items(v_water), v_at)).id is not null,
    'the booker orders on his own spot';
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'cancelled' where id = v_booking.id;
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, (tests.player(v_booking.id, 0)).profile_id, v_booking.id, tests.mo_items(v_water), v_at))
         = 'no_booking_today', 'a cancelled booking';
  perform tests.act_as_postgres();
end $$;

-- 4. When he can order: before kickoff until kickoff (22:00); after the match
-- until 2 hours after it ends (23:00 + 2 hours, but never past midnight, so
-- 24:00 here).
do $$
declare
  v_booking public.venue_bookings := tests.mo_booking(tests.create_user('mo1-window-owner@futty.test'), 'mo1-window');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_sql text := 'select tests.mo_order(%L, %L, %L, %L, %L)';
  v_menu jsonb;
begin
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '00:00'),
                               'before_kickoff')) is null, 'from the start of the day';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '21:59'),
                               'before_kickoff')) is null, 'a minute before kickoff';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '22:00'),
                               'before_kickoff')) = 'ordering_closed', 'not at kickoff';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '08:00'),
                               'after_match')) is null, 'after the match, ordered in the morning';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '23:59'),
                               'after_match')) is null, 'after the match, until midnight';

  v_menu := public.venue_order_menu_at(v_booking.id, v_player, tests.mo_at(v_booking, '22:30'));
  assert v_menu @> '{"can_order_before_kickoff": false, "can_order_after_match": true, "reason": null}',
    format('during the match: after the match only; got %s', v_menu);
  v_menu := public.venue_order_menu_at(v_booking.id, v_player, tests.mo_at(v_booking, '08:00') - interval '1 day');
  assert v_menu @> '{"can_order_before_kickoff": false, "can_order_after_match": false, "reason": "no_booking_today"}',
    format('the day before: nothing; got %s', v_menu);
  perform tests.act_as_postgres();

  -- An earlier game: it ends at 13:00, so after the match until 15:00.
  update public.venue_bookings set start_time = '12:00', end_time = '13:00' where id = v_booking.id;
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '14:59'),
                               'after_match')) is null, '2 hours after the end, less a minute';
  assert tests.error_of(format(v_sql, v_player, v_booking.id, tests.mo_items(v_water), tests.mo_at(v_booking, '15:00'),
                               'after_match')) = 'ordering_closed', '2 hours after the end';
  v_menu := public.venue_order_menu_at(v_booking.id, v_player, tests.mo_at(v_booking, '15:00'));
  assert v_menu @> '{"can_order_before_kickoff": false, "can_order_after_match": false, "reason": "ordering_closed"}',
    format('closed; got %s', v_menu);
  perform tests.act_as_postgres();
end $$;

-- 5. Staff set the alcohol flag; the menu shows it and it can't be ordered.
do $$
declare
  v_owner uuid := tests.create_user('mo1-alcohol-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo1-alcohol');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_beer uuid;
  v_menu jsonb;
begin
  perform tests.act_as(v_owner);
  v_beer := public.save_menu_item(v_booking.venue_id, null,
                                  '{"name": "Beer", "price_cents": 400, "category": "Drinks", "is_alcohol": true}');
  assert (public.venue_media(v_booking.venue_id) -> 'items' -> 0) @> '{"name": "Beer", "is_alcohol": true}',
    'staff see the flag';
  perform public.save_menu_item(v_booking.venue_id, v_beer, '{"name": "Beer", "price_cents": 450, "category": "Drinks"}');
  assert (select (is_alcohol, price_cents) from public.venue_menu_items where id = v_beer) = (true, 450),
    'an edit that doesn''t send the flag keeps it';
  assert tests.error_of(format('select public.save_menu_item(%L, %L, %L)', v_booking.venue_id, v_beer,
                               '{"name": "Beer", "price_cents": 450, "is_alcohol": "yes"}')) = 'invalid_alcohol',
    'true or false only';
  perform tests.act_as_postgres();

  perform tests.act_as_service_role();
  v_menu := public.venue_order_menu_at(v_booking.id, v_player, tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();
  assert (v_menu -> 'items' -> 0) @> jsonb_build_object('id', v_beer, 'is_alcohol', true, 'orderable', false,
                                                        'price_cents', 450),
    format('the menu shows it, not orderable; got %s', v_menu);

  perform tests.act_as(v_owner);
  perform public.save_menu_item(v_booking.venue_id, v_beer, '{"name": "Beer", "price_cents": 450, "is_alcohol": false}');
  perform tests.act_as_postgres();
  assert not (select is_alcohol from public.venue_menu_items where id = v_beer), 'and can clear it';
  assert tests.error_as(v_player, format('select public.save_menu_item(%L, %L, %L)', v_booking.venue_id, v_beer,
                                         '{"name": "Beer", "price_cents": 1, "is_alcohol": false}')) = 'not_venue_staff',
    'players can''t';
end $$;

-- 6. RLS.
do $$
declare
  v_owner uuid := tests.create_user('mo1-rls-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo1-rls');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_other_owner uuid := tests.create_user('mo1-rls-other-owner@futty.test');
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_order public.venue_orders;
  v_count integer;
begin
  perform tests.create_venue(p_owner => v_other_owner);
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_player, v_booking.id, tests.mo_items(v_water, 4), tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();

  perform tests.act_as(v_player);
  select count(*) into v_count from public.venue_orders;
  assert v_count = 1, 'the player reads his order';
  select count(*) into v_count from public.venue_order_items;
  assert v_count = 1, 'and its lines';
  perform tests.act_as(v_booker);
  select count(*) into v_count from public.venue_orders;
  assert v_count = 0, 'another player doesn''t';
  select count(*) into v_count from public.venue_order_items;
  assert v_count = 0, 'nor its lines';
  perform tests.act_as(v_owner);
  select count(*) into v_count from public.venue_orders;
  assert v_count = 1, 'the venue''s staff do';
  perform tests.act_as(v_other_owner);
  select count(*) into v_count from public.venue_orders;
  assert v_count = 0, 'another venue''s staff don''t';
  perform tests.act_as_postgres();

  assert tests.error_as(v_player, format('update public.venue_orders set total_cents = 1 where id = %L', v_order.id))
         like 'permission denied%', 'nobody writes';
  assert tests.error_as(v_owner, format('delete from public.venue_orders where id = %L', v_order.id))
         like 'permission denied%', 'not even staff';
  assert tests.error_as(v_player, format('insert into public.venue_order_items (order_id, name, price_cents, quantity) values (%L, ''x'', 1, 1)', v_order.id))
         like 'permission denied%', 'nor add lines';
  assert tests.error_as(v_player, format('select public.start_venue_order(%L, %L, ''before_kickoff'', %L, 26, false)',
                                         v_player, v_booking.id, tests.mo_items(v_water)))
         like 'permission denied%', 'the internal functions are the server''s';
  assert tests.error_as(v_player, format('select public.venue_order_paid(''pi_x'', 100, 1)'))
         like 'permission denied%', 'the webhook''s too';
end $$;

do $$ begin raise notice 'pay-menu-orders-1-order: passed'; end $$;
rollback;
