-- One demo venue (decided by Panos, 1 December; spec 13 "Demo venue"):
-- Apple's reviewer, and for now every player, can go through a whole booking
-- with no money moving. Whole pitch only, each player pays their own share
-- with Pay at venue (no fee, no card, no guarantee), and nothing at the demo
-- venue can reach Stripe. app_rules.demo_venue_visibility 'review' keeps it
-- to the App Review account and app admins. Every other venue is unchanged.
begin;

-- The demo venue: live, no owner, no Stripe account, no payouts.
create function tests.demo_venue(p_name text default 'Demo Arena')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (select v.id from public.venues v where v.is_demo);
begin
  -- Each block starts from 'everyone', the default.
  update public.app_rules set demo_venue_visibility = 'everyone';
  -- There is at most one: the blocks below share it.
  if v_id is null then
    v_id := tests.create_venue();
    update public.venues set is_demo = true, name = p_name, city = 'Nicosia', is_live = true where id = v_id;
  end if;
  return v_id;
end;
$$;

-- The booker books the demo venue's whole pitch, each paying their own share.
create function tests.book_demo(p_booker uuid, p_venue uuid, p_day date, p_start time default '12:00')
returns public.venue_bookings
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
begin
  perform tests.act_as(p_booker);
  v_booking := public.book_slot(p_venue, p_day, p_start, p_start + interval '1 hour', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  return v_booking;
end;
$$;

-- Pay at venue for p_profile's share in p_booking, as the app does.
create function tests.pay_demo(p_booking uuid, p_profile uuid)
returns public.booking_payment_shares
language plpgsql
as $$
declare
  v_share public.booking_payment_shares;
begin
  perform tests.act_as(p_profile);
  v_share := public.pay_demo_share((tests.share_of(p_booking, p_profile)).id);
  perform tests.act_as_postgres();
  return v_share;
end;
$$;

-- No money row of any kind for the booking.
create function tests.no_money(p_booking uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.money_ledger l where l.booking_id = p_booking) then 'ledger row'
    when exists (select 1 from public.booking_guarantees g where g.booking_id = p_booking) then 'guarantee'
    when exists (select 1 from public.booking_collections c where c.booking_id = p_booking) then 'collection'
    when exists (select 1 from public.venue_debts d where d.booking_id = p_booking) then 'debt'
    when exists (select 1 from public.venue_credits c where c.source_booking_id = p_booking) then 'credit'
    when exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking
                 and (s.stripe_payment_intent_id is not null or s.stripe_setup_intent_id is not null
                      or s.cash_intent_id is not null or s.fee_cents <> 0 or s.amount_cents <> 0
                      or s.credit_cents <> 0)) then 'a share with money'
    else null
  end;
$$;

-- ---- The venue and its switches ---------------------------------------------
do $$
declare
  v_demo uuid := tests.demo_venue();
  v_other uuid := tests.create_venue();
  v_owner uuid := tests.create_user('demo-owner@futty.test');
  v_player uuid := tests.create_user('demo-switch-player@futty.test');
  v_error text;
begin
  -- At most one demo venue.
  v_error := tests.error_of(format('update public.venues set is_demo = true where id = %L', v_other));
  assert v_error like '%venues_one_demo%' or v_error like 'duplicate key%', 'a second demo venue refused, got ' || coalesce(v_error, 'no error');

  -- Live, with no owner.
  v_error := tests.error_of(format('update public.venues set owner_profile_id = %L where id = %L', v_owner, v_demo));
  assert v_error like '%venues_demo_shape%', 'the demo venue has no owner, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_of(format('update public.venues set is_live = false where id = %L', v_demo));
  assert v_error like '%venues_demo_shape%', 'the demo venue stays live, got ' || coalesce(v_error, 'no error');

  -- Only the service role sets is_demo and app_review.
  perform tests.set_claims('authenticated', v_player);
  v_error := tests.error_of(format('update public.venues set is_demo = false where id = %L', v_demo));
  perform tests.act_as_postgres();
  assert v_error is not null, 'a player cannot change is_demo';
  perform tests.act_as(v_player);
  v_error := tests.error_of(format('update public.profiles set app_review = true where id = %L', v_player));
  perform tests.act_as_postgres();
  assert v_error is not null, 'a player cannot set app_review';
  assert not (select app_review from public.profiles where id = v_player), 'still not app_review';
  perform tests.act_as_service_role();
  update public.profiles set app_review = true where id = v_player;
  perform tests.act_as_postgres();
  assert (select app_review from public.profiles where id = v_player), 'the service role sets app_review';

  -- The switch: 'everyone' by default, 'review' or 'everyone' only, with history.
  assert (public.app_rules_now()).demo_venue_visibility = 'everyone', 'everyone by default';
  v_error := tests.error_of('update public.app_rules set demo_venue_visibility = ''nobody''');
  assert v_error is not null, 'only everyone or review';
  update public.app_rules set demo_venue_visibility = 'review';
  assert exists (select 1 from public.app_rules_history h
                 where h.new_rules ->> 'demo_venue_visibility' = 'review'
                   and h.old_rules ->> 'demo_venue_visibility' = 'everyone'),
    'the change is in app_rules_history';
end $$;

-- ---- 'everyone': any player books it with Pay at venue, and no money moves ---
do $$
declare
  v_demo uuid := tests.demo_venue();
  v_booker uuid := tests.create_user('demo-booker@futty.test');
  v_joiner uuid := tests.create_user('demo-joiner@futty.test');
  v_premium uuid := tests.create_user('demo-premium@futty.test');
  v_day date := tests.cyprus_today() + 1;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
  v_error text;
begin
  perform tests.make_premium(v_premium);

  -- The quote: whole pitch, Pay at venue only, nothing by card.
  perform tests.act_as(v_booker);
  v_quote := public.booking_quote_v2(v_demo, v_day, '12:00', '13:00', '5-a-side', 5);
  perform tests.act_as_postgres();
  assert (v_quote ->> 'demo')::boolean, 'the quote says demo';
  assert (v_quote ->> 'cash_allowed')::boolean, 'Pay at venue offered';
  assert not (v_quote -> 'half' ->> 'available')::boolean, 'no half pitch';
  assert not (v_quote -> 'half' -> 'losers_pay' ->> 'available')::boolean, 'no Losers pay';
  assert (v_quote -> 'whole' -> 'cash' ->> 'card_cents')::integer = 0, 'nothing by card';
  assert (v_quote -> 'whole' -> 'cash' ->> 'guarantee_cents')::integer = 0, 'no guarantee';
  assert (v_quote -> 'whole' -> 'cash' ->> 'cash_cents')::integer = 600, format('the pitch part, €60 / 10 = 600, got %s', v_quote -> 'whole' -> 'cash');
  assert (v_quote -> 'whole' -> 'pay_for_myself' ->> 'fee_cents')::integer = 0, 'no service fee';
  assert not (v_quote ->> 'non_refundable')::boolean, 'never non-refundable';

  v_booking := tests.book_demo(v_booker, v_demo, v_day);
  assert v_booking.status = 'pending_payment', 'booked, waiting for Pay at venue';

  -- Card, credit and anything that would reach Stripe are refused.
  v_share := tests.share_of(v_booking.id, v_booker);
  -- (create-share-payment plans as the service role, before any Stripe call.)
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.plan_share_payment(%L, %L, ''card'', true)', v_share.id, v_booker));
  assert v_error = 'demo_not_available', 'card refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_of(format('select public.plan_share_payment(%L, %L, ''cash'', true, true)', v_share.id, v_booker));
  assert v_error = 'demo_not_available', 'credit refused, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_of(format('select public.plan_share_payment(%L, %L, ''cash'', true)', v_share.id, v_booker));
  assert v_error = 'demo_not_available', 'no Stripe plan for cash either, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_postgres();

  -- Someone else's share can't be paid for them.
  v_error := tests.error_as(v_joiner, format('select public.pay_demo_share(%L)', v_share.id));
  assert v_error = 'not_your_share', 'not your share, got ' || coalesce(v_error, 'no error');

  -- Pay at venue: confirmed, nothing taken.
  v_share := tests.pay_demo(v_booking.id, v_booker);
  assert v_share.status = 'paid' and v_share.payment_method = 'cash', 'paid at the venue';
  assert v_share.fee_cents = 0 and v_share.amount_cents = 0 and v_share.cash_cents = 600, format('no fee, €6.00 at the venue, got %s', row_to_json(v_share));
  assert (select status from public.venue_bookings where id = v_booking.id) = 'confirmed', 'the booking is confirmed';
  assert tests.no_money(v_booking.id) is null, 'no money: ' || coalesce(tests.no_money(v_booking.id), '');

  -- Paying twice is refused.
  v_error := tests.error_as(v_booker, format('select public.pay_demo_share(%L)', v_share.id));
  assert v_error = 'share_not_pending', 'paid once, got ' || coalesce(v_error, 'no error');

  -- Players who join pay at the venue too, a Premium one included.
  perform tests.join_booking(v_booking.id, v_joiner);
  perform tests.join_booking(v_booking.id, v_premium);
  v_share := tests.pay_demo(v_booking.id, v_joiner);
  assert v_share.status = 'paid' and v_share.fee_cents = 0 and v_share.cash_cents = 600, 'the joiner pays at the venue';
  v_share := tests.pay_demo(v_booking.id, v_premium);
  assert v_share.status = 'paid' and v_share.fee_cents = 0, 'Premium too, no fee';
  assert tests.no_money(v_booking.id) is null, 'still no money: ' || coalesce(tests.no_money(v_booking.id), '');

  -- After the game: no cash prompt, collection, guarantee hold or debt.
  perform tests.end_match(v_booking.id);
  perform tests.act_as_service_role();
  perform public.send_cash_prompts();
  perform public.cancellation_fees_to_debts();
  assert not exists (select 1 from public.collections_due() c where c.booking_id = v_booking.id), 'no collection due';
  assert not exists (select 1 from public.guarantees_due_for_hold(null) g where g.booking_id = v_booking.id), 'no guarantee hold due';
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.booking_payment_shares where booking_id = v_booking.id and cash_prompted_at is not null), 'no cash prompt';
  assert tests.no_money(v_booking.id) is null, 'after the game, no money: ' || coalesce(tests.no_money(v_booking.id), '');

  -- A Pay at venue share can't be paid by card afterwards.
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.plan_cash_payment(%L, %L)', (tests.share_of(v_booking.id, v_joiner)).id, v_joiner));
  perform tests.act_as_postgres();
  assert v_error = 'demo_not_available', 'no card after the game, got ' || coalesce(v_error, 'no error');
end $$;

-- Every amount a cancellation plan would keep, refund, credit or charge, and
-- every Stripe intent it would touch.
create function tests.plan_cents(p_plan jsonb)
returns integer
language sql
as $$
  select coalesce(sum((kv.value)::text::integer), 0)::integer
  from jsonb_path_query(p_plan, 'lax $.**') o(obj),
       lateral jsonb_each(case when jsonb_typeof(o.obj) = 'object' then o.obj else '{}'::jsonb end) kv
  where kv.key in ('kept_cents', 'refund_cents', 'credit_cents', 'cash_credit_cents', 'cash_back_cents',
                   'fee_cents', 'amount_cents', 'value_cents')
    and jsonb_typeof(kv.value) = 'number';
$$;

create function tests.plan_intents(p_plan jsonb)
returns integer
language sql
as $$
  select count(*)::integer
  from jsonb_path_query(p_plan, 'lax $.**') o(obj),
       lateral jsonb_each(case when jsonb_typeof(o.obj) = 'object' then o.obj else '{}'::jsonb end) kv
  where kv.key in ('stripe_intent_id', 'guarantee_id', 'other_half_id') and jsonb_typeof(kv.value) <> 'null'
     or (kv.key = 'needs_capture' and kv.value = 'true'::jsonb);
$$;

-- ---- Cancelling is free at any time, with no Stripe call to make -------------
do $$
declare
  v_demo uuid := tests.demo_venue();
  v_booker uuid := tests.create_user('demo-cancel-booker@futty.test');
  v_joiner uuid := tests.create_user('demo-cancel-joiner@futty.test');
  v_booking public.venue_bookings;
  v_plan jsonb;
  v_when text;
begin
  foreach v_when in array array['free hour', 'middle', 'late'] loop
    v_booking := tests.book_demo(v_booker, v_demo, tests.cyprus_today() + 2,
                                 case v_when when 'free hour' then time '10:00' when 'middle' then time '12:00' else time '14:00' end);
    perform tests.pay_demo(v_booking.id, v_booker);
    perform tests.join_booking(v_booking.id, v_joiner);
    perform tests.pay_demo(v_booking.id, v_joiner);
    if v_when = 'middle' then
      update public.booking_payment_shares set paid_at = now() - interval '2 hours' where booking_id = v_booking.id;
    elsif v_when = 'late' then
      perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
      update public.booking_payment_shares set paid_at = now() - interval '2 hours' where booking_id = v_booking.id;
    end if;

    -- The joiner's own spot, then the whole team: nothing kept, nothing back, no Stripe work.
    perform tests.act_as_service_role();
    v_plan := public.cancellation_plan(v_booking.id, 'my_spot', v_joiner, now());
    assert tests.plan_cents(v_plan) = 0, format('%s, own spot: nothing at stake, got %s', v_when, v_plan);
    assert tests.plan_intents(v_plan) = 0, format('%s, own spot: no Stripe work, got %s', v_when, v_plan);
    v_plan := public.cancellation_plan(v_booking.id, 'whole_team', v_booker, now());
    assert tests.plan_cents(v_plan) = 0, format('%s, whole team: nothing at stake, got %s', v_when, v_plan);
    assert tests.plan_intents(v_plan) = 0, format('%s, whole team: no Stripe work, got %s', v_when, v_plan);

    -- And cancelling for real (what cancel-booking does): no fee to charge,
    -- no Stripe work, no money row.
    v_plan := public.cancel_booking_internal(v_booking.id, 'whole_team', v_booker, v_plan ->> 'quote');
    assert v_plan ->> 'fee_id' is null, format('%s: no fee to charge, got %s', v_when, v_plan);
    assert not exists (select 1 from public.cancellation_work((v_plan ->> 'cancellation_id')::uuid)),
      format('%s: no Stripe work, got %s', v_when, v_plan);
    perform tests.act_as_postgres();
    assert (select status from public.venue_bookings where id = v_booking.id) = 'cancelled', 'cancelled';
    assert tests.no_money(v_booking.id) is null, format('%s: no money, got %s', v_when, tests.no_money(v_booking.id));
  end loop;
end $$;

-- ---- Refused at the demo venue: half pitch, Losers pay, Pay for everyone,
-- posts, opposition, Gipedo Pano and the venue's offered players -------------
do $$
declare
  v_demo uuid := tests.demo_venue();
  v_booker uuid := tests.create_user('demo-refused@futty.test');
  v_day date := tests.cyprus_today() + 2;
  v_booking public.venue_bookings;
  v_team uuid;
  v_error text;
begin
  update public.booking_v2_settings set half_pitch_enabled = true;

  v_error := tests.error_as(v_booker, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''each_pays_responsible'', null, null, ''half'', false)', v_demo, v_day));
  assert v_error = 'demo_not_available', 'half pitch, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(v_booker, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''each_pays_responsible'', null, null, ''half'', true)', v_demo, v_day + 1));
  assert v_error = 'demo_not_available', 'Losers pay, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(v_booker, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''pay_all'', null, null, ''whole'', false)', v_demo, v_day));
  assert v_error = 'demo_not_available', 'Pay for everyone, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(v_booker, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''gipedo_pano'')', v_demo, v_day));
  assert v_error = 'demo_not_available', 'Gipedo Pano, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(v_booker, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''each_pays_responsible'')', v_demo, v_day));
  assert v_error = 'demo_not_available', 'an older build without a kind, got ' || coalesce(v_error, 'success');

  v_booking := tests.book_demo(v_booker, v_demo, v_day);
  perform tests.pay_demo(v_booking.id, v_booker);

  -- Posts.
  v_error := tests.error_as(v_booker, format(
    'select public.create_squad_post(%L::uuid, now() + interval ''2 days'', ''5-a-side'', ''players'', p_players_needed => 3, p_venue_booking_id => %L::uuid)',
    v_demo, v_booking.id));
  assert v_error = 'demo_not_available', 'a players post, got ' || coalesce(v_error, 'success');
  v_error := tests.error_as(v_booker, format('select public.publish_booking(%L::uuid, ''players'')', v_booking.id));
  assert v_error = 'demo_not_available', 'publish game, got ' || coalesce(v_error, 'success');

  -- Opposition search: the demo venue's games are never offered.
  perform tests.act_as(v_booker);
  assert not exists (select 1 from public.find_matches(null, null, null, null, null, null) m where m.venue_id = v_demo),
    'no demo venue game in opposition search';
  perform tests.act_as_postgres();

  -- The venue's offered players.
  v_error := tests.error_as(v_booker, format('select public.offer_venue_player(%L::uuid, ''House Player'')', v_booking.id));
  assert v_error = 'demo_not_available', 'offered players, got ' || coalesce(v_error, 'success');
end $$;

-- ---- 'review': only the App Review account and app admins -------------------
do $$
declare
  v_demo uuid := tests.demo_venue();
  v_player uuid := tests.create_user('demo-review-player@futty.test');
  v_review uuid := tests.create_user('demo-review-account@futty.test');
  v_admin uuid := tests.create_user('demo-review-admin@futty.test');
  v_day date := tests.cyprus_today() + 1;
  v_error text;
  v_booking public.venue_bookings;
begin
  update public.profiles set app_review = true where id = v_review;
  insert into public.app_admins (profile_id) values (v_admin);
  update public.app_rules set demo_venue_visibility = 'review';

  -- A normal player: like a venue that isn't live, and not "Coming soon" either.
  perform tests.act_as(v_player);
  assert not public.venue_visible(v_demo), 'hidden from a normal player';
  assert not exists (select 1 from public.venues where id = v_demo), 'the row is hidden';
  assert not exists (select 1 from public.coming_soon_venues() where id = v_demo), 'not in Coming soon';
  perform tests.act_as_postgres();
  v_error := tests.error_as(v_player, format(
    'select public.book_slot(%L::uuid, %L::date, ''12:00'', ''13:00'', 1, ''5-a-side'', 5, ''each_pays_responsible'', null, null, ''whole'', false)', v_demo, v_day));
  assert v_error = 'venue_not_live', 'a normal player cannot book it, got ' || coalesce(v_error, 'success');
  -- assert_venue_live is internal: asked with the player's identity, as the
  -- functions that call it do.
  perform tests.set_claims('authenticated', v_player);
  perform set_config('role', 'postgres', true);
  v_error := tests.error_of(format('select public.assert_venue_live(%L)', v_demo));
  perform tests.act_as_postgres();
  assert v_error = 'venue_not_live', 'assert_venue_live refuses it, got ' || coalesce(v_error, 'success');

  -- The App Review account and an admin see and book it.
  foreach v_player in array array[v_review, v_admin] loop
    perform tests.act_as(v_player);
    assert public.venue_visible(v_demo), 'visible';
    assert exists (select 1 from public.venues where id = v_demo), 'readable';
    perform tests.set_claims('authenticated', v_player);
    perform set_config('role', 'postgres', true);
    perform public.assert_venue_live(v_demo);
    perform tests.act_as_postgres();
    v_booking := tests.book_demo(v_player, v_demo, v_day, case when v_player = v_review then time '12:00' else time '14:00' end);
    assert (tests.pay_demo(v_booking.id, v_player)).status = 'paid', 'and pays at the venue';
  end loop;

  -- Back to 'everyone': every player again.
  update public.app_rules set demo_venue_visibility = 'everyone';
  perform tests.act_as(tests.create_user('demo-review-later@futty.test'));
  assert public.venue_visible(v_demo), 'everyone sees it';
  perform tests.act_as_postgres();
end $$;

-- ---- Other venues are as before ----------------------------------------------
do $$
declare
  v_venue uuid := tests.create_venue();
  v_booker uuid := tests.create_user('demo-other-venue@futty.test');
  v_quote jsonb;
  v_booking public.venue_bookings;
  v_plan jsonb;
begin
  perform tests.demo_venue();
  update public.app_rules set demo_venue_visibility = 'review';
  perform tests.act_as(v_booker);
  v_quote := public.booking_quote_v2(v_venue, tests.cyprus_today() + 1, '12:00', '13:00', '5-a-side', 5);
  assert not coalesce((v_quote ->> 'demo')::boolean, false), 'not a demo';
  assert (v_quote -> 'whole' -> 'cash' ->> 'card_cents')::integer = 45, 'the €0.45 fee by card, as before';
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 1, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  v_plan := public.plan_share_payment((tests.share_of(v_booking.id, v_booker)).id, v_booker, 'card', true);
  assert (v_plan ->> 'amount_cents')::integer = 645, format('€6.00 + €0.45, as before, got %s', v_plan);
  assert tests.error_as(v_booker, format('select public.pay_demo_share(%L)', (tests.share_of(v_booking.id, v_booker)).id)) = 'demo_not_available',
    'Pay at venue is the demo venue''s only';
end $$;

select 'pay demo venue passed' as result;

rollback;
