-- N4c-1e: money notifications in the player's language.
--
-- Each converted writer keeps storing today's English in title and body and
-- adds its values and the marker "words": "values" to data (#420's pattern).
-- The inbox (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words in the reader's language.
--
-- Converted here: guarantee_hold_failed, top_up_charged, debt_created,
-- debt_settled, guarantee_charged, booking_cancelled, cancellation_fee_failed,
-- match_payment_due, gipedo_no_opponent, gipedo_settled,
-- venue_condition_warning, no_opponent_reminder, cash_unpaid_prompt,
-- short_game_warning, credit_refunded, credit_on_hold, credit_dispute_lost.
-- The Edge Functions cancel-unpaid-bookings, notify-opposition-matched and
-- stripe-webhook add the same marker to the rows they insert.
-- Left for N4c-1e2: no_opponent and booking_switched.
--
-- Amounts are the cents each writer already has; none is worked out again.
-- Each writer below is re-created from its latest definition, word for word
-- apart from the lines marked N4c-1e. booking_cancel_free and
-- gipedo_cancel_booking take a third argument, p_values (default '{}'): the
-- variant and values of the p_body sentence their callers pass. Without a
-- variant (a two-argument call) the notice has no marker, as before.

drop function public.booking_cancel_free(uuid, text);
drop function public.gipedo_cancel_booking(uuid, text);

-- guarantee_hold_failed: latest definition in 20261109164845_pay_modes_recovery.sql
create or replace function public.guarantee_hold_failed(
  p_guarantee_id uuid,
  p_intent_id text,
  p_error text,
  p_needs_action boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guarantee public.booking_guarantees;
  v_notify boolean;
begin
  select * into v_guarantee from public.booking_guarantees where id = p_guarantee_id for update;
  if v_guarantee.status not in ('scheduled', 'failed') then
    return jsonb_build_object('result', 'ignored');
  end if;
  v_notify := v_guarantee.failure_notified_at is null;

  update public.booking_guarantees
  set status = 'failed',
      attempts = attempts + 1,
      api_errors = 0,
      last_error = p_error,
      stripe_payment_intent_id = coalesce(p_intent_id, stripe_payment_intent_id),
      next_attempt_at = public.money_guarantee_retry_at(now()),
      failure_notified_at = coalesce(failure_notified_at, now())
  where id = p_guarantee_id
  returning * into v_guarantee;

  if v_notify then
    perform public.send_notification(v_guarantee.profile_id, 'guarantee_hold_failed', jsonb_build_object(
      'title', case when p_needs_action then 'Confirm your card' else 'Update your card' end,
      'body', case when p_needs_action
                then 'Your bank needs you to confirm your card for your booking''s guarantee. Your booking stays on. '
                     || 'Open the booking to confirm it.'
                else 'We couldn''t hold your card as the guarantee for your booking. Your booking stays on. '
                     || 'Update your card and we''ll try again.'
              end,
      'bookingId', v_guarantee.booking_id,
      'needsAction', coalesce(p_needs_action, false),
      -- N4c-1e: the variant the words are built from (no other values).
      'words', 'values',
      'variant', case when p_needs_action then 'needs_action' else 'update_card' end
    ));
  end if;

  return jsonb_build_object('result', 'failed', 'attempts', v_guarantee.attempts, 'notified', v_notify);
end;
$$;

-- collection_top_up_paid: latest definition in 20261110190001_pay_collection_collect.sql
create or replace function public.collection_top_up_paid(
  p_item_id uuid,
  p_intent_id text,
  p_amount_cents integer,
  p_stripe_fee_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.booking_collection_items;
  v_booking public.venue_bookings;
  v_joined integer;
begin
  select * into v_item from public.booking_collection_items where id = p_item_id and kind = 'top_up' for update;
  if v_item.id is null then
    raise exception 'item_not_found';
  end if;
  if v_item.status = 'paid' and v_item.stripe_payment_intent_id = p_intent_id then
    return jsonb_build_object('result', 'duplicate');
  end if;
  perform public.record_intent_capture(v_item.booking_id, v_item.share_id, null, p_intent_id, p_amount_cents, 0,
                                       p_stripe_fee_cents, 'top_up');
  if v_item.status <> 'pending' or p_amount_cents is distinct from v_item.amount_cents then
    return jsonb_build_object('result', 'refund', 'booking_id', v_item.booking_id, 'share_id', v_item.share_id,
      'reason', case when v_item.status <> 'pending' then 'top_up_not_due' else 'amount_mismatch' end);
  end if;

  update public.booking_collection_items
  set status = 'paid', stripe_payment_intent_id = p_intent_id, attempts = attempts + 1, last_error = null,
      next_attempt_at = null, done_at = now()
  where id = p_item_id;

  select * into v_booking from public.venue_bookings where id = v_item.booking_id;
  select joined_players into v_joined from public.booking_collections where id = v_item.collection_id;
  perform public.send_notification(v_item.profile_id, 'top_up_charged', jsonb_build_object(
    'title', 'Extra charge for your game',
    'body', format('We charged %s for your game at %s: %s players joined, so the pitch price was shared between them.',
                   public.money_format_euros(v_item.amount_cents), public.booking_label(v_booking), v_joined),
    'bookingId', v_item.booking_id,
    'amountCents', v_item.amount_cents
  -- N4c-1e: the values the words are built from.
  ) || jsonb_build_object('words', 'values', 'amount_cents', v_item.amount_cents, 'players_joined', v_joined)
    || public.booking_label_values(v_booking));
  return jsonb_build_object('result', 'paid');
end;
$$;

-- create_venue_debt: latest definition in 20261110190001_pay_collection_collect.sql
create or replace function public.create_venue_debt(
  p_profile_id uuid,
  p_owed_to text,
  p_venue_id uuid,
  p_booking_id uuid,
  p_amount_cents integer,
  p_venue_cents integer,
  p_futty_cents integer,
  p_reason text,
  p_collection_id uuid,
  p_cancellation_fee_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_debt public.venue_debts;
  v_booking public.venue_bookings;
  v_to text;
begin
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents,
                                  reason, collection_id, cancellation_fee_id)
  values (p_profile_id, p_owed_to, p_venue_id, p_booking_id, p_amount_cents, p_venue_cents, p_futty_cents,
          p_reason, p_collection_id, p_cancellation_fee_id)
  returning * into v_debt;
  perform public.record_debt_entry(v_debt, 'debt_created', 'debt-created-' || v_debt.id, p_reason);

  select * into v_booking from public.venue_bookings where id = p_booking_id;
  v_to := case when p_owed_to = 'futty' then 'Futty'
               else (select v.name from public.venues v where v.id = p_venue_id) end;
  perform public.send_notification(p_profile_id, 'debt_created', jsonb_build_object(
    'title', format('You owe %s', public.money_format_euros(p_amount_cents)),
    'body', format('You owe %s to %s %s. Until it''s paid you can''t book, join a game or pay cash. Pay it in the app.',
                   public.money_format_euros(p_amount_cents), v_to,
                   case when p_reason = 'cancellation_fee'
                        then format('for cancelling your team''s game at %s', public.booking_label(v_booking))
                        else format('for your game at %s', public.booking_label(v_booking)) end),
    'debtId', v_debt.id,
    'bookingId', p_booking_id,
    'venueId', p_venue_id,
    'amountCents', p_amount_cents
  -- N4c-1e: the variant and values the words are built from.
  ) || jsonb_build_object('words', 'values',
         'variant', case when p_reason = 'cancellation_fee' then 'cancellation_fee' else 'game' end,
         'amount_cents', p_amount_cents, 'to', v_to)
    || public.booking_label_values(v_booking));
  return v_debt.id;
end;
$$;

-- debt_settled_now: latest definition in 20261110190002_pay_collection_debt.sql
create or replace function public.debt_settled_now(p_debt public.venue_debts, p_by text, p_by_profile uuid, p_intent_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_debt public.venue_debts;
begin
  update public.venue_debts
  set settled_at = now(), settled_by = p_by, settled_by_profile = p_by_profile,
      paid_intent_id = p_intent_id
  where id = p_debt.id and settled_at is null
  returning * into v_debt;
  if v_debt.id is null then
    return;
  end if;
  perform public.record_debt_entry(v_debt, 'debt_settled', 'debt-settled-' || v_debt.id,
                                   case when p_by = 'venue' then 'debt_settled_by_venue' else 'debt_paid' end);
  perform public.send_notification(v_debt.profile_id, 'debt_settled', jsonb_build_object(
    'title', 'Debt cleared',
    'body', case when p_by = 'venue'
                 then format('%s marked your %s as paid. You can book and join games again.',
                             (select v.name from public.venues v where v.id = v_debt.venue_id),
                             public.money_format_euros(v_debt.amount_cents))
                 else format('Your %s is paid. You can book and join games again.',
                             public.money_format_euros(v_debt.amount_cents)) end,
    'debtId', v_debt.id,
    'bookingId', v_debt.booking_id,
    'amountCents', v_debt.amount_cents
  -- N4c-1e: the variant and values the words are built from.
  ) || jsonb_build_object('words', 'values', 'variant', case when p_by = 'venue' then 'by_venue' else 'paid' end,
         'amount_cents', v_debt.amount_cents)
    || case when p_by = 'venue'
            then jsonb_build_object('venue', (select v.name from public.venues v where v.id = v_debt.venue_id))
            else '{}'::jsonb end);
end;
$$;

-- collection_guarantee_done: latest definition in 20261111090000_pay_collection_decisions.sql
create or replace function public.collection_guarantee_done(
  p_collection_id uuid,
  p_outcome text,
  p_amount_cents integer,
  p_stripe_fee_cents integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_collection public.booking_collections;
  v_booking public.venue_bookings;
  v_names text;
begin
  select * into v_collection from public.booking_collections where id = p_collection_id for update;
  if v_collection.id is null then
    raise exception 'collection_not_found';
  end if;
  if v_collection.status = 'done' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_collection.status <> 'guarantee' then
    raise exception 'collection_not_settling';
  end if;
  if p_outcome not in ('captured', 'released', 'gone') then
    raise exception 'invalid_outcome';
  end if;
  select * into v_booking from public.venue_bookings where id = v_collection.booking_id;

  if p_outcome = 'captured' then
    if v_collection.guarantee_action <> 'capture' or p_amount_cents is distinct from v_collection.guarantee_capture_cents then
      raise exception 'amount_mismatch';
    end if;
    perform public.record_intent_capture(v_collection.booking_id, null, v_collection.guarantee_id,
      v_collection.guarantee_intent_id, p_amount_cents, v_collection.guarantee_futty_cents, p_stripe_fee_cents,
      'collection_guarantee');
    update public.booking_guarantees set status = 'collected', collected_cents = p_amount_cents
    where id = v_collection.guarantee_id;

    select string_agg(n.name, ', ' order by n.joined, n.share_id) into v_names
    from (
      select distinct on (i.share_id) i.share_id, s.created_at as joined, public.profile_display_name(i.profile_id) as name
      from public.booking_collection_items i
      join public.booking_payment_shares s on s.id = i.share_id
      where i.collection_id = p_collection_id and i.status = 'covered'
    ) n;
    perform public.send_notification(v_booking.created_by, 'guarantee_charged', jsonb_build_object(
      'title', 'Taken from your hold',
      'body', format('%s was taken from your hold for unpaid spots: %s.', public.money_format_euros(p_amount_cents),
                     coalesce(v_names, '')),
      'bookingId', v_booking.id,
      'amountCents', p_amount_cents,
      -- N4c-1e: the values the words are built from (the names as typed).
      'words', 'values', 'amount_cents', p_amount_cents, 'names', coalesce(v_names, '')
    ));
  elsif p_outcome = 'released' then
    update public.booking_guarantees set status = 'released', collected_cents = 0
    where id = v_collection.guarantee_id;
  else
    perform public.collection_booker_debt(v_collection, v_booking, v_collection.guarantee_capture_cents,
      v_collection.guarantee_capture_cents - v_collection.guarantee_futty_cents, 'covered');
    update public.booking_guarantees set status = 'released', collected_cents = 0
    where id = v_collection.guarantee_id;
  end if;

  update public.booking_collections
  set status = 'done', done_at = now(), next_attempt_at = null, last_error = null
  where id = p_collection_id;
  return jsonb_build_object('result', p_outcome);
end;
$$;

-- expire_unpaid_booking: latest definition in 20261115190000_pay_app_rules.sql
create or replace function public.expire_unpaid_booking(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_share_id uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.payment_mode is null or v_booking.status <> 'pending_payment'
     or now() <= public.booking_payment_window_ends_at(v_booking) then
    return false;
  end if;

  update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and status in ('pending', 'covered') and stripe_payment_intent_id is null;
  update public.booking_guarantees set status = 'cancelled', next_attempt_at = null
  where booking_id = p_booking_id and status <> 'cancelled' and stripe_payment_intent_id is null;
  for v_share_id in
    select id from public.booking_payment_shares where booking_id = p_booking_id and status = 'pending'
  loop
    perform public.return_share_credit(v_share_id, 'booking_expired');
  end loop;

  perform public.send_notification(v_booking.created_by, 'booking_cancelled', jsonb_build_object(
    'title', 'Booking cancelled',
    'body', 'Payment wasn''t completed within ' || public.rule_duration_words(public.rule_payment_window()) || ', so the booking was cancelled and the pitch released.',
    'bookingId', p_booking_id,
    -- N4c-1e: the variant and values the words are built from.
    'words', 'values', 'variant', 'expired',
    'window_minutes', public.rule_duration_minutes(public.rule_payment_window())
  ));
  return true;
end;
$$;

-- cancel_booking_internal_modes: latest definition in 20261209120100_match_n4c_1d_notification_values.sql
CREATE OR REPLACE FUNCTION public.cancel_booking_internal_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_expected_quote text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_venue_name text;
  v_plan jsonb;
  v_line jsonb;
  v_row public.booking_cancellation_lines;
  v_cancellation_id uuid;
  v_fee_id uuid;
  v_status text;
  v_work boolean;
  v_pm text;
  v_who text;
  v_body text;
  v_profile uuid;
  v_side_id uuid;                              -- B1c fix: the side this cancel ends
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  -- A walk-in or phone booking is never an app booking.
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  if v_booking.id is not null and v_booking.payment_mode is null then
    return jsonb_build_object('legacy', true);
  end if;
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  perform 1 from public.booking_guarantees where booking_id = p_booking_id for update;
  perform 1 from public.booking_cancellation_lines where booking_id = p_booking_id and work = 'pending' for update;

  v_plan := public.cancellation_plan(p_booking_id, p_scope, p_profile_id, now());
  if p_expected_quote is null then
    raise exception 'quote_required';
  end if;
  if v_plan ->> 'quote' is distinct from p_expected_quote then
    raise exception 'quote_changed';
  end if;

  -- B1c fix: on a half pitch a captain's cancel is his side's (the plan's
  -- side, still in the game: the booking row is locked above, so it can't be
  -- relabelled in between). Each side cancels once; the booking once.
  if p_scope = 'whole_team' and v_plan ->> 'side' is not null then
    select id into v_side_id from public.booking_sides
    where booking_id = p_booking_id and side = v_plan ->> 'side' and left_at is null;
  end if;

  insert into public.booking_cancellations (booking_id, scope, cancelled_by, quote, plan, side_id)
  values (p_booking_id, p_scope, p_profile_id, v_plan ->> 'quote', v_plan, v_side_id)
  returning id into v_cancellation_id;

  for v_line in select * from jsonb_array_elements(v_plan -> 'lines') loop
    v_work := case v_line ->> 'action'
      when 'release' then v_line ->> 'stripe_intent_id' is not null
      when 'keep' then (v_line ->> 'needs_capture')::boolean
      when 'keep_and_credit' then (v_line ->> 'needs_capture')::boolean
      when 'refund_choice' then true
      -- P1a: a card refund (or a capture first), or credit going back.
      when 'keep_and_refund' then (v_line ->> 'needs_capture')::boolean or (v_line ->> 'refund_cents')::integer > 0
      when 'refund' then true
      else false end;

    if p_scope = 'venue' and v_line ->> 'share_id' is not null then
      update public.booking_cancellation_lines
      set work = 'done', outcome = 'superseded', done_at = now()
      where share_id = (v_line ->> 'share_id')::uuid and work = 'pending' and action in ('keep', 'keep_and_credit');
    end if;

    insert into public.booking_cancellation_lines (
      cancellation_id, booking_id, share_id, guarantee_id, profile_id, venue_id, is_booker, "window", action,
      paid_cents, fee_cents, credit_used_cents, value_cents, kept_cents, credit_cents, refund_cents, needs_capture,
      stripe_intent_id, reason, work, next_attempt_at, choose_by, cash_cents, cash_back_cents, cash_credit_cents, other_half_id,
      cash_kept_cents)
    values (
      v_cancellation_id, p_booking_id, (v_line ->> 'share_id')::uuid, (v_line ->> 'guarantee_id')::uuid,
      (v_line ->> 'profile_id')::uuid, v_booking.venue_id, (v_line ->> 'is_booker')::boolean, v_line ->> 'window',
      v_line ->> 'action', (v_line ->> 'paid_cents')::integer, (v_line ->> 'fee_cents')::integer,
      (v_line ->> 'credit_used_cents')::integer, (v_line ->> 'value_cents')::integer, (v_line ->> 'kept_cents')::integer,
      (v_line ->> 'credit_cents')::integer, (v_line ->> 'refund_cents')::integer, (v_line ->> 'needs_capture')::boolean,
      v_line ->> 'stripe_intent_id', p_scope || '_' || (v_line ->> 'action'),
      case when v_work then 'pending' else 'none' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice()
           -- P1a: nothing waits for a choice; refunds are due at once.
           when v_line ->> 'action' in ('refund', 'keep_and_refund') then now()
           when v_work then now() + interval '2 minutes' end,
      case when v_line ->> 'action' = 'refund_choice' then now() + public.rule_refund_choice() end,
      coalesce((v_line ->> 'cash_cents')::integer, 0), coalesce((v_line ->> 'cash_back_cents')::integer, 0),
      coalesce((v_line ->> 'cash_credit_cents')::integer, 0), (v_line ->> 'other_half_id')::uuid,
      coalesce((v_line ->> 'cash_kept_cents')::integer, 0))
    returning * into v_row;

    if v_row.guarantee_id is not null then
      update public.booking_guarantees set status = 'cancelled', next_attempt_at = null where id = v_row.guarantee_id;
      continue;
    end if;

    -- P1a: keep_and_refund is a middle-window cancel, as keep_and_credit
    -- (partly kept, the rest given back); refund waits for its refund.
    v_status := case v_row.action
      when 'none' then 'cancelled' when 'release' then 'cancelled' when 'keep' then 'forfeited'
      when 'keep_and_credit' then 'credited' when 'refund_choice' then 'refund_due'
      when 'keep_and_refund' then 'credited' when 'refund' then 'refund_due' end;
    -- La Rouleta (P4a): €0.50 taken from a hold in window 2 is a middle-window
    -- cancel (the rest released), not a forfeited share.
    if v_booking.booking_kind = 'la_rouleta' and v_row.action = 'keep' and v_row."window" = 'middle' then
      v_status := 'credited';
    end if;
    update public.booking_payment_shares set status = v_status where id = v_row.share_id;
    if not v_row.needs_capture then
      -- P1a: under the new policy nothing becomes credit.
      if v_booking.no_credit_refunds then
        perform public.cancellation_settle_refund_line(v_row);
      else
        perform public.cancellation_issue_credit(v_row, p_scope);
      end if;
    end if;
    -- Ticked cash a card player would get back: the venue hands it back
    -- (once; a reversing cash_received row). P1a: only what isn't kept, and
    -- listed for its staff until they tick it as handed back.
    if v_row.cash_back_cents > 0 then
      if v_booking.no_credit_refunds then
        perform public.reverse_cash_received_part(v_row.share_id, v_row.cash_back_cents);
      else
        perform public.reverse_cash_received(v_row.share_id);
      end if;
      insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, cancellation_line_id, reason,
                                               amount_cents)
      values (v_row.venue_id, v_row.booking_id, v_row.share_id, v_row.profile_id, v_row.id, 'cancelled', v_row.cash_back_cents)
      on conflict (share_id, reason) do nothing;
    end if;
  end loop;

  -- B1c: on a half pitch a captain's cancel ends his side; the booking goes
  -- only with its last side.
  if (v_plan ->> 'cancels_booking')::boolean then
    update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  elsif p_scope = 'whole_team' and v_booking.booking_kind = 'la_rouleta' then
    -- La Rouleta (P4a): the captain's team leaves; the other teams play on.
    perform public.la_rouleta_team_left(p_booking_id, p_profile_id, coalesce((v_plan ->> 'team_free')::boolean, false));
  elsif p_scope = 'whole_team' then
    perform public.booking_side_left(p_booking_id, p_profile_id);
  end if;

  if v_plan -> 'booker_fee' <> 'null'::jsonb then
    select coalesce(s.stripe_payment_method_id, g.stripe_payment_method_id) into v_pm
    from public.booking_payment_shares s
    left join public.booking_guarantees g on g.booking_id = s.booking_id and g.profile_id = s.profile_id
    where s.booking_id = p_booking_id and s.profile_id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid;
    insert into public.booking_cancellation_fees (cancellation_id, booking_id, profile_id, players, amount_cents,
      stripe_customer_id, stripe_payment_method_id, next_attempt_at, stop_at)
    values (v_cancellation_id, p_booking_id, (v_plan -> 'booker_fee' ->> 'profile_id')::uuid,
      (v_plan -> 'booker_fee' ->> 'players')::integer,
      (v_plan -> 'booker_fee' ->> 'amount_cents')::integer,
      (select stripe_customer_id from public.profiles where id = (v_plan -> 'booker_fee' ->> 'profile_id')::uuid), v_pm,
      now() + interval '2 minutes', (v_plan ->> 'kickoff_at')::timestamptz)
    returning id into v_fee_id;
  end if;

  select name into v_venue_name from public.venues where id = v_booking.venue_id;
  if p_scope = 'my_spot' then
    for v_profile in
      select distinct profile_id from public.booking_payment_shares
      where booking_id = p_booking_id and profile_id <> p_profile_id
        and status in ('pending', 'authorized', 'paid', 'covered')
        -- La Rouleta (P4a): his own team, whose captain can fill the spot.
        and (v_booking.booking_kind is distinct from 'la_rouleta'
             or rouleta_team_id = (select s.rouleta_team_id from public.booking_payment_shares s
                                   where s.booking_id = p_booking_id and s.profile_id = p_profile_id))
    loop
      perform public.send_notification(v_profile, 'booking_spot_released', jsonb_build_object(
        'title', 'A spot opened up',
        'body', format('A player dropped out of your game at %s on %s at %s. Invite someone to fill the spot.',
                       v_venue_name, to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'bookingId', p_booking_id
      -- N4c-1d: the variant and the booking label's values the words are built from.
      ) || jsonb_build_object('words', 'values', 'variant', 'dropped_out') || public.booking_label_values(v_booking));
    end loop;
  else
    v_who := case when p_scope = 'venue' then v_venue_name
                  when v_booking.booking_kind in ('half', 'la_rouleta') then 'Your captain' else 'The booker' end;  -- La Rouleta (P4a)
    for v_row in
      select * from public.booking_cancellation_lines
      where cancellation_id = v_cancellation_id and share_id is not null and profile_id <> p_profile_id
    loop
      v_body := format('%s cancelled your game at %s on %s at %s. ', v_who, v_venue_name,
                       to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI'))
        || case v_row.action
             when 'refund_choice' then format('You get %s back. Choose venue credit within ' || public.rule_duration_words(public.rule_refund_choice()) || ', or it goes back to your card.',
                                              public.money_format_euros(v_row.refund_cents))
             when 'release' then case when v_row.refund_cents > 0 then 'Your payment hold was released, so you won''t be charged.'
                                      else 'You weren''t charged.' end
             -- P1a: back at once, to the card (and the credit that paid), no choice.
             when 'refund' then public.cancellation_refund_words(v_row.paid_cents, v_row.credit_used_cents,
                                                                 v_row.cash_back_cents, v_venue_name)
             -- P1a: the booking's own cutoff.
             when 'keep' then 'It was cancelled less than '
                              || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))
                              || ' before kickoff, so no money goes back.'
             else 'You weren''t charged.'
           end;
      perform public.send_notification(v_row.profile_id, 'booking_cancelled', jsonb_build_object(
        'title', 'Game cancelled',
        'body', v_body,
        'bookingId', p_booking_id,
        'cancellationLineId', v_row.id,
        'action', v_row.action,
        'refundCents', v_row.refund_cents
      -- N4c-1e: the variant (who cancelled), the outcome clause and the values
      -- the words are built from, each as the body above chooses and writes it.
      -- A refund of nothing at all writes no sentence: its own variant
      -- (*_no_amount), with no clause.
      ) || jsonb_build_object('words', 'values',
             'variant', case when p_scope = 'venue' then 'by_venue'
                             when v_booking.booking_kind in ('half', 'la_rouleta') then 'by_captain' else 'by_booker' end
                        || case when v_row.action = 'refund' and coalesce(v_row.paid_cents, 0) <= 0 and coalesce(v_row.credit_used_cents, 0) <= 0
                              and coalesce(v_row.cash_back_cents, 0) <= 0 then '_no_amount' else '' end)
        || case when v_row.action = 'refund' and coalesce(v_row.paid_cents, 0) <= 0 and coalesce(v_row.credit_used_cents, 0) <= 0
                              and coalesce(v_row.cash_back_cents, 0) <= 0 then '{}'::jsonb else jsonb_build_object(
             'outcome_clause', case v_row.action
               when 'refund_choice' then 'refund_choice'
               when 'release' then case when v_row.refund_cents > 0 then 'released' else 'not_charged' end
               when 'refund' then 'refund'
                 || case when coalesce(v_row.paid_cents, 0) > 0 then '_card' else '' end
                 || case when coalesce(v_row.credit_used_cents, 0) > 0 then '_credit' else '' end
                 || case when coalesce(v_row.cash_back_cents, 0) > 0 then '_cash' else '' end
               when 'keep' then 'kept'
               else 'not_charged' end) end
        || case v_row.action
             when 'refund_choice' then jsonb_build_object('refund_cents', v_row.refund_cents,
               'choice_minutes', public.rule_duration_minutes(public.rule_refund_choice()))
             when 'refund' then jsonb_build_object(
               'back_cents', coalesce(v_row.paid_cents, 0) + coalesce(v_row.credit_used_cents, 0),
               'card_cents', v_row.paid_cents, 'credit_cents', v_row.credit_used_cents,
               'cash_cents', v_row.cash_back_cents)
             when 'keep' then jsonb_build_object('cutoff_minutes',
               public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours)))
             else '{}'::jsonb end
        || public.booking_label_values(v_booking));
    end loop;
  end if;

  return v_plan || jsonb_build_object('cancellation_id', v_cancellation_id, 'fee_id', v_fee_id);
end;
$function$;

-- booking_cancel_free: latest definition in 20261123183000_pay_b1c_no_opponent.sql
create function public.booking_cancel_free(p_booking_id uuid, p_body text, p_values jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_player uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.status = 'cancelled' then
    return;
  end if;
  update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and status = 'covered';
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending' and stripe_payment_intent_id is null;

  for v_player in
    select distinct s.profile_id from public.booking_payment_shares s where s.booking_id = p_booking_id
  loop
    perform public.send_notification(v_player, 'booking_cancelled', jsonb_build_object(
      'title', 'Game cancelled',
      'body', format('Your game at %s is cancelled. %s', public.booking_label(v_booking), p_body),
      'bookingId', p_booking_id)
      -- N4c-1e: the caller's variant and values for p_body, and the booking label's.
      || case when p_values ? 'variant'
              then jsonb_build_object('words', 'values') || p_values || public.booking_label_values(v_booking)
              else '{}'::jsonb end);
  end loop;
end;
$$;

revoke all on function public.booking_cancel_free(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.booking_cancel_free(uuid, text, jsonb) to service_role;

-- gipedo_cancel_booking: latest definition in 20261113115755_pay_gipedo_settle.sql
create function public.gipedo_cancel_booking(p_booking_id uuid, p_body text, p_values jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_player uuid;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.status = 'cancelled' then
    return;
  end if;
  update public.venue_bookings set status = 'cancelled' where id = p_booking_id;
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and status = 'covered';
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and status = 'pending' and stripe_payment_intent_id is null;
  update public.squad_posts set status = 'closed'
  where venue_booking_id = p_booking_id and type = 'opposition' and status in ('open', 'matched');
  update public.friendly_matches fm set status = 'cancelled'
  from public.squad_posts sp
  where sp.id = fm.squad_post_id and sp.venue_booking_id = p_booking_id and coalesce(fm.status, '') <> 'cancelled';

  for v_player in
    select distinct s.profile_id from public.booking_payment_shares s where s.booking_id = p_booking_id
  loop
    perform public.send_notification(v_player, 'booking_cancelled', jsonb_build_object(
      'title', 'Game cancelled',
      'body', format('Your Gipedo Pano game at %s is cancelled. %s', public.booking_label(v_booking), p_body),
      'bookingId', p_booking_id
    -- N4c-1e: the caller's variant and values for p_body, and the booking label's.
    ) || case when p_values ? 'variant'
              then jsonb_build_object('words', 'values') || p_values || public.booking_label_values(v_booking)
              else '{}'::jsonb end);
  end loop;
end;
$$;

revoke all on function public.gipedo_cancel_booking(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.gipedo_cancel_booking(uuid, text, jsonb) to service_role;

-- booking_no_opponent_auto_cancel_due: latest definition in 20261123183000_pay_b1c_no_opponent.sql
create or replace function public.booking_no_opponent_auto_cancel_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  v_count integer := 0;
begin
  for v_booking in
    select b.id from public.venue_bookings b
    where b.booking_kind = 'half' and b.status = 'confirmed'
      and b.no_opponent_at is not null and b.no_opponent_choice is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
    for update of b
  loop
    update public.venue_bookings set no_opponent_choice = 'auto_cancel' where id = v_booking;
    perform public.booking_cancel_free(v_booking,
      'Nobody took it on and no choice was made by ' || public.rule_duration_words(public.rule_refund_cutoff())
      || ' before kickoff, so it was cancelled free and everyone gets their money back.',
      -- N4c-1e: the variant and values of that sentence.
      jsonb_build_object('variant', 'free_auto', 'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff())));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- booking_no_opponent_choice: latest definition in 20261124120000_pay_b1d_losers_pay_rules.sql
create or replace function public.booking_no_opponent_choice(p_booking_id uuid, p_choice text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_side := public.half_pitch_lone_side(p_booking_id);
  if v_booking.id is null or v_side.captain_id is distinct from auth.uid() then
    raise exception 'not_your_booking';
  end if;
  if v_booking.no_opponent_choice is not null then
    raise exception 'already_chosen';
  end if;
  if v_booking.status <> 'confirmed' or v_booking.no_opponent_at is null then
    raise exception 'choice_not_due';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff() then
    raise exception 'choice_closed';
  end if;
  if p_choice = 'play_whole' and v_booking.losers_pay then
    return public.losers_pay_play_whole(p_booking_id);  -- 24 November
  end if;
  if p_choice = 'play_whole' then
    raise exception 'play_whole_needs_payment';  -- made by paying: pay-other-half, other_half_paid
  end if;
  if p_choice is distinct from 'cancel' then
    raise exception 'invalid_choice';
  end if;

  update public.venue_bookings set no_opponent_choice = 'cancel' where id = p_booking_id;
  perform public.booking_cancel_free(p_booking_id, 'Nobody took it on, so it was cancelled free and everyone gets their money back.',
    jsonb_build_object('variant', 'free_nobody'));  -- N4c-1e: the variant of that sentence.
  return jsonb_build_object('result', 'cancelled');
end;
$$;

-- gipedo_auto_cancel_due: latest definition in 20261115190000_pay_app_rules.sql
create or replace function public.gipedo_auto_cancel_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking uuid;
  v_count integer := 0;
begin
  for v_booking in
    select b.id from public.venue_bookings b
    where b.payment_mode = 'gipedo_pano' and b.status = 'confirmed'
      and b.gipedo_no_opponent_at is not null and b.gipedo_choice is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
  loop
    update public.venue_bookings set gipedo_choice = 'auto_cancel' where id = v_booking;
    perform public.gipedo_cancel_booking(v_booking,
      'Nobody took it on and no choice was made by ' || public.rule_duration_words(public.rule_refund_cutoff()) || ' before kickoff, so it was cancelled free and the hold released.',
      -- N4c-1e: the variant and values of that sentence.
      jsonb_build_object('variant', 'gipedo_auto', 'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff())));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- gipedo_no_opponent_choice: latest definition in 20261115190000_pay_app_rules.sql
create or replace function public.gipedo_no_opponent_choice(p_booking_id uuid, p_choice text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_hold public.booking_payment_shares;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.id is null or v_booking.created_by is distinct from auth.uid() then
    raise exception 'booking_not_found';
  end if;
  if v_booking.payment_mode is distinct from 'gipedo_pano' or v_booking.status <> 'confirmed' then
    raise exception 'not_gipedo';
  end if;
  if v_booking.gipedo_no_opponent_at is null then
    raise exception 'choice_not_due';
  end if;
  if v_booking.gipedo_choice is not null then
    raise exception 'already_chosen';
  end if;
  if now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff() then
    raise exception 'choice_closed';
  end if;
  if p_choice not in ('play_normal', 'cancel') then
    raise exception 'invalid_choice';
  end if;

  update public.venue_bookings set gipedo_choice = p_choice where id = p_booking_id;
  if p_choice = 'play_normal' then
    select * into v_hold from public.booking_payment_shares
    where booking_id = p_booking_id and is_booker and gipedo_side = 'a';
    update public.venue_bookings set payment_mode = 'pay_all' where id = p_booking_id;
    perform public.gipedo_add_settlement(v_hold.id, 'play_normal');
    return jsonb_build_object('result', 'play_normal', 'capture_cents', v_hold.amount_cents);
  end if;
  perform public.gipedo_cancel_booking(p_booking_id, 'Nobody took it on, so it was cancelled free and the hold released.',
    jsonb_build_object('variant', 'gipedo_nobody'));  -- N4c-1e: the variant of that sentence.
  return jsonb_build_object('result', 'cancelled');
end;
$$;

-- gipedo_pull_out: latest definition in 20261209120100_match_n4c_1d_notification_values.sql
CREATE OR REPLACE FUNCTION public.gipedo_pull_out(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_quote jsonb;
  v_side text;
  v_match public.matches;
  v_post public.squad_posts;
  v_other uuid;
  v_team text;
  v_opponent_share public.booking_payment_shares;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if v_booking.losers_pay then
    raise exception 'use_losers_pay_pull_out';  -- B1d
  end if;
  v_quote := public.gipedo_pull_out_quote(p_booking_id, v_uid);
  if v_quote is null then
    raise exception 'cannot_pull_out';
  end if;
  v_side := v_quote ->> 'side';
  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'opposition' order by created_at desc limit 1 for update;
  select * into v_opponent_share from public.booking_payment_shares
  where booking_id = p_booking_id and gipedo_side = 'b' and status in ('pending', 'authorized')
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = booking_payment_shares.id);

  if v_quote ->> 'kind' = 'free' then
    -- An offer not yet held goes with the booking.
    if v_opponent_share.id is not null then
      update public.booking_payment_shares set status = 'cancelled' where id = v_opponent_share.id;
    end if;
    perform public.gipedo_cancel_booking(p_booking_id, 'The booking team cancelled before anyone took it on; holds are released.',
      jsonb_build_object('variant', 'gipedo_team_before'));  -- N4c-1e: the variant of that sentence.
    return jsonb_build_object('result', 'cancelled', 'cents', 0);
  end if;

  v_other := case when v_side = 'a' then v_opponent_share.profile_id else v_booking.created_by end;
  select name into v_team from public.teams
  where id = case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end;

  if v_quote ->> 'kind' = 'forfeit' then
    select * into v_match from public.matches where booking_id = p_booking_id;
    if v_match.id is null then
      perform public.create_match_for_booking(p_booking_id);
      select * into v_match from public.matches where booking_id = p_booking_id;
    end if;
    if v_match.id is null then
      raise exception 'match_not_ready';
    end if;
    perform public.record_match_forfeit(v_match.id, v_side, 'pulled_out');
    perform public.send_notification(v_other, 'gipedo_pulled_out', jsonb_build_object(
      'title', 'Your opponent pulled out',
      'body', format('%s pulled out of your Gipedo Pano game at %s less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ' before kickoff, so they pay the '
                     || 'pitch and your hold is released.', coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'forfeit', 'team', coalesce(v_team, 'The other team'),
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours))
    ) || public.booking_label_values(v_booking) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
    return jsonb_build_object('result', 'forfeit', 'cents', (v_quote ->> 'cents')::integer);
  end if;

  perform public.gipedo_add_settlement((v_quote ->> 'share_id')::uuid, 'pull_out_fee');
  if v_side = 'a' then
    perform public.gipedo_cancel_booking(p_booking_id,
      'The booking team pulled out, so the slot is freed and the other team''s hold is released.',
      jsonb_build_object('variant', 'gipedo_team_pulled_out'));  -- N4c-1e: the variant of that sentence.
  else
    update public.friendly_matches set status = 'cancelled'
    where squad_post_id = v_post.id and coalesce(status, '') <> 'cancelled';
    update public.squad_posts
    set status = case when now() >= public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_gipedo_opponent_lead()
                      then 'closed' else 'open' end,
        matched_team_id = null
    where id = v_post.id;
    perform public.booking_match_drop_friendly(p_booking_id);
    perform public.send_notification(v_other, 'gipedo_pulled_out', jsonb_build_object(
      'title', 'Your opponent pulled out',
      'body', format('%s pulled out of your Gipedo Pano game at %s. Your hold stays and your post is open again.',
                     coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'reopened', 'team', coalesce(v_team, 'The other team')
    ) || public.booking_label_values(v_booking) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
  end if;
  return jsonb_build_object('result', 'pulled_out', 'cents', (v_quote ->> 'cents')::integer);
end;
$function$;

-- losers_pay_pull_out: latest definition in 20261209120100_match_n4c_1d_notification_values.sql
CREATE OR REPLACE FUNCTION public.losers_pay_pull_out(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_other public.booking_sides;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_kind text;
  v_fee integer;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  v_side := public.losers_pay_pulling_side(v_booking, auth.uid());
  v_kind := public.losers_pay_pull_out_kind(v_booking, v_side);

  if v_kind = 'cancel_free' then
    -- Rule 4: once the 24-hour choice is open, "Cancel free" instead.
    update public.venue_bookings set no_opponent_choice = 'cancel' where id = p_booking_id;
    perform public.booking_cancel_free(p_booking_id, 'The captain cancelled it free, so everyone gets their money back.',
      jsonb_build_object('variant', 'free_captain'));  -- N4c-1e: the variant of that sentence.
    return jsonb_build_object('result', 'cancelled_free', 'holds', 0);
  end if;

  if v_kind = 'lost' then
    -- Rule 3: as the losing side. Its guarantee is counted first if due.
    perform public.losers_pay_count_guarantees();
    -- B1d follow-up (b): from now on the remaining side plays for nothing.
    update public.venue_bookings set losers_pay_pulled_out_at = now() where id = p_booking_id;
    v_count := public.losers_pay_settle_booking(p_booking_id, case when v_side.side = 'a' then 'side_b_won' else 'side_a_won' end);
    update public.booking_payment_shares set status = 'cancelled'
    where booking_id = p_booking_id and side = v_side.side and status in ('pending', 'covered');
    update public.squad_posts set status = 'closed'
    where venue_booking_id = p_booking_id and type = 'players' and side = v_side.side and status = 'open';
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_side.side;
    select * into v_other from public.booking_sides where booking_id = p_booking_id and side <> v_side.side;
    -- Question 1 from #185 (24 November): every player on the remaining side
    -- who hasn't placed a hold yet is covered: no hold is asked, and a hold
    -- request he started is cancelled at Stripe (money_releases) and
    -- remembered, so a late confirmation of it is released, never taken.
    -- Players who already hold were settled as the winning side above.
    for v_share in
      select * from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.side = v_other.side and s.status = 'pending' and s.gipedo_side is not null
      order by s.created_at
      for update
    loop
      if v_share.stripe_payment_intent_id is not null then
        insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
        values (p_booking_id, v_share.id, v_share.stripe_payment_intent_id, 'losers_pay_covered')
        on conflict (stripe_intent_id) where status = 'pending' do nothing;
      end if;
      update public.booking_payment_shares
      set status = 'covered', amount_cents = 0, pitch_cents = 0, fee_cents = 0, cash_cents = 0, gipedo_side = null,
          stripe_payment_intent_id = null,
          replaced_intent_ids = case when v_share.stripe_payment_intent_id is null then replaced_intent_ids
                                     else array_append(replaced_intent_ids, v_share.stripe_payment_intent_id) end
      where id = v_share.id;
    end loop;
    perform public.send_notification(v_other.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side pulled out',
      -- B1d follow-up (c): Panos's words (24 November).
      'body', 'The other team pulled out. They pay for the pitch, and your hold is released.',
      'bookingId', p_booking_id,
      'words', 'values', 'variant', 'pulled_out')  -- N4c-1d: fixed words, the variant only.
      || public.notice_ids(null, v_side.team_id));
    return jsonb_build_object('result', 'lost', 'holds', v_count);
  end if;

  -- 'fee' and 'alone': €1 per player of his side.
  for v_share in
    select * from public.booking_payment_shares s
    where s.booking_id = p_booking_id and s.side = v_side.side and s.gipedo_side is not null and s.status = 'authorized'
      and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id)
    order by s.created_at
    for update
  loop
    if v_side.payment_mode = 'pay_all' then
      -- Rule 2 (24 November): from the captain's hold, for every player of his side.
      v_fee := least(v_booking.cancel_fee_cents * v_side.players, v_share.pitch_cents + v_share.fee_cents);
    else
      -- Rule 2 (23 November): from each player's own hold.
      v_fee := least(v_booking.cancel_fee_cents, v_share.pitch_cents + v_share.fee_cents);
    end if;
    insert into public.gipedo_settlements
      (booking_id, share_id, profile_id, side, reason, capture_cents, venue_cents, futty_cents)
    values (p_booking_id, v_share.id, v_share.profile_id, v_side.side, 'pull_out_fee', v_fee, 0, v_fee);
    v_count := v_count + 1;
  end loop;
  update public.booking_payment_shares set status = 'cancelled'
  where booking_id = p_booking_id and side = v_side.side and status in ('pending', 'covered');

  if v_kind = 'alone' then
    -- Rule 4: nobody is left, so the booking is cancelled; the release step
    -- gives back the guarantee and whatever isn't being settled.
    update public.squad_posts set status = 'closed' where venue_booking_id = p_booking_id and status = 'open';
    perform public.booking_cancel_free(p_booking_id,
      format('The captain pulled the side out, so %s per player was kept and the rest is released.',
             public.money_format_euros(v_booking.cancel_fee_cents)),
      -- N4c-1e: the variant and values of that sentence.
      jsonb_build_object('variant', 'free_pulled_out', 'fee_cents', v_booking.cancel_fee_cents));
    return jsonb_build_object('result', 'cancelled', 'holds', v_count);
  end if;

  select * into v_guarantee from public.booking_guarantees
  where booking_id = p_booking_id and profile_id = v_side.captain_id and status <> 'cancelled' for update;
  if v_guarantee.id is not null then
    if v_guarantee.status = 'held' then
      insert into public.gipedo_settlements
        (booking_id, guarantee_id, profile_id, side, reason, capture_cents, venue_cents, futty_cents)
      values (p_booking_id, v_guarantee.id, v_guarantee.profile_id, v_side.side, 'pull_out_fee', 0, 0, 0);
    else
      update public.booking_guarantees set status = 'cancelled', next_attempt_at = null where id = v_guarantee.id;
    end if;
  end if;

  update public.squad_posts set status = 'closed'
  where venue_booking_id = p_booking_id and type = 'players' and side = v_side.side and status = 'open';
  perform public.booking_side_left(p_booking_id, auth.uid());
  return jsonb_build_object('result', 'pulled_out', 'holds', v_count);
end;
$function$;

-- cancellation_fee_attempted: latest definition in 20261115190000_pay_app_rules.sql
CREATE OR REPLACE FUNCTION public.cancellation_fee_attempted(p_fee_id uuid, p_intent_id text, p_outcome text, p_error text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_fee public.booking_cancellation_fees;
  v_notify boolean := false;
begin
  if p_outcome not in ('requires_action', 'failed', 'error') then
    raise exception 'invalid_outcome';
  end if;
  select * into v_fee from public.booking_cancellation_fees where id = p_fee_id for update;
  if v_fee.id is null or v_fee.status = 'paid' then
    return jsonb_build_object('result', 'ignored');
  end if;

  if p_outcome = 'error' then
    update public.booking_cancellation_fees
    set api_errors = api_errors + 1, last_error = p_error, next_attempt_at = public.money_backoff_at(api_errors + 1),
        stripe_payment_intent_id = coalesce(p_intent_id, stripe_payment_intent_id)
    where id = p_fee_id;
    return jsonb_build_object('result', 'retry');
  end if;

  v_notify := p_outcome = 'failed' and v_fee.failure_notified_at is null;
  update public.booking_cancellation_fees
  set status = p_outcome, attempts = attempts + 1, api_errors = 0, last_error = coalesce(p_error, p_outcome),
      stripe_payment_intent_id = coalesce(p_intent_id, stripe_payment_intent_id),
      next_attempt_at = public.money_guarantee_retry_at(now()),
      failure_notified_at = case when v_notify then now() else failure_notified_at end
  where id = p_fee_id;

  if v_notify then
    perform public.send_notification(v_fee.profile_id, 'cancellation_fee_failed', jsonb_build_object(
      'title', 'Update your card',
      'body', format('We couldn''t take the %s for cancelling your team''s game (%s players x ' || public.money_format_euros(v_fee.amount_cents / v_fee.players) || '). '
                     || 'The game is still cancelled. Update your card and we''ll try again.',
                     public.money_format_euros(v_fee.amount_cents), v_fee.players),
      'bookingId', v_fee.booking_id,
      'feeId', v_fee.id,
      -- N4c-1e: the values the words are built from; the per-player amount as the body works it out.
      'words', 'values', 'amount_cents', v_fee.amount_cents, 'players', v_fee.players,
      'per_player_cents', v_fee.amount_cents / v_fee.players
    ));
  end if;
  return jsonb_build_object('result', p_outcome, 'notified', v_notify);
end;
$function$;

-- release_share_credit_reservation_modes: latest definition in 20261115190000_pay_app_rules.sql
CREATE OR REPLACE FUNCTION public.release_share_credit_reservation_modes(p_share_id uuid, p_intent_id text, p_hold_released boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_booking_id uuid;
  v_new_window boolean := false;
begin
  select booking_id into v_booking_id from public.booking_payment_shares where id = p_share_id;
  select * into v_booking from public.venue_bookings where id = v_booking_id for update;
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null
     or p_intent_id is distinct from coalesce(v_share.stripe_payment_intent_id, v_share.stripe_setup_intent_id) then
    return false;
  end if;

  if v_share.status = 'pending' then
    if not exists (select 1 from public.venue_credit_spends where share_id = p_share_id and status = 'reserved') then
      return false;
    end if;
    perform public.share_drop_credit(p_share_id, 'payment_not_completed');
    return true;
  end if;

  if v_share.status <> 'authorized' or not coalesce(p_hold_released, false)
     or v_share.stripe_payment_intent_id is distinct from p_intent_id or v_booking.status = 'cancelled' then
    return false;
  end if;

  update public.booking_payment_shares set status = 'pending', held_at = null, capture_due_at = null
  where id = p_share_id;

  if v_share.release_job_intent_id = p_intent_id then
    -- The release job cancelled it: the payment wasn't completed in time.
    perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'cancel', v_share.amount_cents,
                                         p_intent_id, p_intent_id, 'payment_not_completed');
    v_new_window := v_share.is_booker and v_booking.status in ('confirmed', 'pending_payment');
    if v_new_window then
      update public.venue_bookings set status = 'pending_payment', payment_window_started_at = now()
      where id = v_booking.id;
    end if;
    perform public.send_notification(v_share.profile_id, 'match_payment_due', jsonb_build_object(
      'title', 'Pay again to keep your spot',
      'body', 'Your payment wasn''t completed in time, so your card wasn''t charged and your credit is back. '
              || case when v_new_window
                      then 'Pay again within ' || public.rule_duration_words(public.rule_payment_window()) || ' to keep your booking, or it''s cancelled and the pitch released.'
                      else 'Pay again to keep your spot.' end,
      'bookingId', v_share.booking_id
    -- N4c-1e: the variant and values the words are built from.
    ) || case when v_new_window
              then jsonb_build_object('words', 'values', 'variant', 'not_completed_window',
                                      'window_minutes', public.rule_duration_minutes(public.rule_payment_window()))
              else jsonb_build_object('words', 'values', 'variant', 'not_completed_spot') end);
    perform public.share_drop_credit(p_share_id, 'payment_not_completed');
    return true;
  end if;

  -- Cancelled some other way (expired after 7 days, or in the Stripe
  -- dashboard): the money for this share is released, the booking stays.
  perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'cancel', v_share.amount_cents,
                                       p_intent_id, p_intent_id, 'hold_cancelled');
  perform public.share_drop_credit(p_share_id, 'hold_cancelled');
  -- Before kickoff the player is asked to pay again, at the share's price
  -- now (without credit); after kickoff collection handles it.
  if now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) then
    perform public.send_notification(v_share.profile_id, 'match_payment_due', jsonb_build_object(
      'title', 'Your payment didn''t go through',
      'body', format('Your payment for %s, %s, %s didn''t go through. Pay %s to keep your spot.',
                     (select name from public.venues where id = v_booking.venue_id),
                     to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI'),
                     public.money_format_euros((select amount_cents from public.booking_payment_shares where id = p_share_id))),
      'bookingId', v_share.booking_id
    -- N4c-1e: the variant and values the words are built from (the amount read as above).
    ) || jsonb_build_object('words', 'values', 'variant', 'hold_cancelled',
           'amount_cents', (select amount_cents from public.booking_payment_shares where id = p_share_id))
      || public.booking_label_values(v_booking));
  end if;
  insert into public.admin_alerts (kind, booking_id, share_id, details)
  values ('hold_cancelled', v_share.booking_id, v_share.id, jsonb_build_object(
    'intent_id', p_intent_id, 'amount_cents', v_share.amount_cents, 'credit_cents', v_share.credit_cents,
    'is_booker', v_share.is_booker, 'booking_status', v_booking.status))
  on conflict do nothing;
  return true;
end;
$function$;

-- share_payment_held_modes: latest definition in 20261208120005_pay_cancel_policy_functions.sql
CREATE OR REPLACE FUNCTION public.share_payment_held_modes(p_share_id uuid, p_intent_id text, p_amount_cents integer, p_payment_method_id text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_release jsonb;
begin
  select * into v_booking from public.venue_bookings
  where id = (select booking_id from public.booking_payment_shares where id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_booking.payment_mode is null then
    return jsonb_build_object('result', 'legacy');
  end if;
  v_release := jsonb_build_object('result', 'release', 'booking_id', v_share.booking_id, 'share_id', v_share.id);

  if v_share.stripe_payment_intent_id is distinct from p_intent_id then
    perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'hold', p_amount_cents, p_intent_id,
                                         p_intent_id, 'replaced_intent_held');
    return v_release || jsonb_build_object('reason', 'replaced_intent');
  end if;
  if v_share.status in ('credited', 'forfeited', 'refund_due') then
    return jsonb_build_object('result', 'duplicate', 'share_id', v_share.id);
  end if;
  if v_booking.status = 'cancelled' or v_share.status in ('cancelled', 'refunded') then
    perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'hold', p_amount_cents, p_intent_id,
                                         p_intent_id, 'share_held');
    return v_release || jsonb_build_object('reason', 'booking_cancelled');
  end if;
  if p_amount_cents is distinct from v_share.amount_cents then
    perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'hold', p_amount_cents, p_intent_id,
                                         p_intent_id, 'amount_mismatch_held');
    return v_release || jsonb_build_object('reason', 'amount_mismatch');
  end if;
  if v_share.status <> 'pending' then
    return jsonb_build_object('result', 'duplicate', 'share_id', v_share.id);
  end if;

  perform public.record_money_movement(v_share.booking_id, v_share.id, null, 'hold', p_amount_cents, p_intent_id,
                                       p_intent_id, 'share_held');

  if v_share.is_booker and v_booking.status = 'pending_payment'
     and p_at > public.booking_payment_window_ends_at(v_booking) then
    perform public.expire_unpaid_booking(v_booking.id);
    return jsonb_build_object('result', 'expired', 'booking_id', v_booking.id, 'share_id', v_share.id);
  end if;

  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  if public.money_is_non_refundable(p_at, v_kickoff, make_interval(hours => v_booking.refund_cutoff_hours)) and v_share.non_refundable_accepted_at is null then
    perform public.send_notification(v_share.profile_id, 'match_payment_due', jsonb_build_object(
      'title', 'Pay again to keep your spot',
      'body', 'Your game starts in less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ', so it''s non-refundable. Your card wasn''t charged: '
              || 'accept the notice and pay again.',
      'bookingId', v_share.booking_id,
      -- N4c-1e: the variant and values the words are built from.
      'words', 'values', 'variant', 'non_refundable_card',
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours))
    ));
    return v_release || jsonb_build_object('reason', 'non_refundable_not_accepted');
  end if;

  update public.booking_payment_shares
  set status = 'authorized', held_at = p_at, capture_due_at = public.money_capture_due_at(p_at, v_kickoff, make_interval(hours => v_booking.refund_cutoff_hours)),
      stripe_payment_method_id = p_payment_method_id
  where id = v_share.id
  returning * into v_share;

  return jsonb_build_object('result', 'held', 'share_id', v_share.id, 'booking_id', v_share.booking_id)
         || public.booker_share_settled(v_share, p_payment_method_id);
end;
$function$;

-- share_card_saved: latest definition in 20261209120000_pay_la_rouleta.sql
CREATE OR REPLACE FUNCTION public.share_card_saved(p_share_id uuid, p_setup_intent_id text, p_payment_method_id text, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
begin
  -- La Rouleta (P4a): before confirmation the card is only saved and
  -- checked; nothing is paid yet.
  if exists (select 1 from public.booking_payment_shares s
             join public.la_rouleta_bookings r on r.booking_id = s.booking_id
             where s.id = p_share_id and r.confirmed_at is null) then
    return public.la_rouleta_card_saved(p_share_id, p_setup_intent_id, p_payment_method_id, p_at);
  end if;
  select * into v_booking from public.venue_bookings
  where id = (select booking_id from public.booking_payment_shares where id = p_share_id) for update;
  select * into v_share from public.booking_payment_shares
  where id = p_share_id and status = 'pending' and amount_cents = 0 and stripe_setup_intent_id = p_setup_intent_id
  for update;
  if v_share.id is null then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_booking.status = 'cancelled' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if v_share.is_booker and v_booking.status = 'pending_payment'
     and p_at > public.booking_payment_window_ends_at(v_booking) then
    perform public.expire_unpaid_booking(v_booking.id);
    return jsonb_build_object('result', 'expired', 'booking_id', v_booking.id, 'share_id', v_share.id);
  end if;

  if v_share.credit_cents > 0 and v_share.non_refundable_accepted_at is null
     and public.money_is_non_refundable(p_at, public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time), make_interval(hours => v_booking.refund_cutoff_hours)) then
    perform public.share_drop_credit(v_share.id, 'non_refundable_not_accepted');
    perform public.send_notification(v_share.profile_id, 'match_payment_due', jsonb_build_object(
      'title', 'Pay again to keep your spot',
      'body', 'Your game starts in less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ', so it''s non-refundable. Your credit wasn''t used: '
              || 'accept the notice and pay again.',
      'bookingId', v_share.booking_id,
      -- N4c-1e: the variant and values the words are built from.
      'words', 'values', 'variant', 'non_refundable_credit',
      'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_booking.refund_cutoff_hours))
    ));
    return jsonb_build_object('result', 'refused', 'reason', 'non_refundable_not_accepted', 'share_id', v_share.id);
  end if;

  update public.booking_payment_shares
  set status = 'paid', paid_at = p_at, stripe_payment_method_id = p_payment_method_id
  where id = v_share.id
  returning * into v_share;
  return jsonb_build_object('result', 'saved', 'share_id', v_share.id, 'setup_intent_id', p_setup_intent_id)
         || public.booker_share_settled(v_share, p_payment_method_id);
end;
$function$;

-- gipedo_no_opponent_due: latest definition in 20261115190000_pay_app_rules.sql
create or replace function public.gipedo_no_opponent_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_count integer := 0;
  v_hold record;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    where b.payment_mode = 'gipedo_pano' and b.status = 'confirmed' and b.gipedo_no_opponent_at is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_gipedo_opponent_lead()
      and not public.gipedo_has_opponent(b.id)
    for update of b
  loop
    update public.venue_bookings set gipedo_no_opponent_at = now() where id = v_booking.id;
    update public.squad_posts set status = 'closed'
    where venue_booking_id = v_booking.id and type = 'opposition' and status = 'open';
    select amount_cents into v_hold from public.booking_payment_shares
    where booking_id = v_booking.id and is_booker and gipedo_side = 'a';
    perform public.send_notification(v_booking.created_by, 'gipedo_no_opponent', jsonb_build_object(
      'title', 'No opponent yet',
      'body', format('Nobody has taken on your Gipedo Pano game at %s. Play it as a normal booking for %s, or cancel '
                     || 'free and your hold is released. If you don''t choose by ' || public.rule_duration_words(public.rule_refund_cutoff()) || ' before kickoff, it''s cancelled free.',
                     public.booking_label(v_booking), public.money_format_euros(v_hold.amount_cents)),
      'bookingId', v_booking.id
    -- N4c-1e: the values the words are built from.
    ) || jsonb_build_object('words', 'values', 'amount_cents', v_hold.amount_cents,
           'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff()))
      || public.booking_label_values(v_booking));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- gipedo_settlement_done: latest definition in 20261124120000_pay_b1d_losers_pay_rules.sql
create or replace function public.gipedo_settlement_done(
  p_settlement_id uuid,
  p_outcome text,
  p_amount_cents integer default null,
  p_stripe_fee_cents integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.gipedo_settlements;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_booking public.venue_bookings;
  v_intent text;
  v_debt uuid;
  v_owed_to text;
  v_name text;
begin
  select * into v_row from public.gipedo_settlements where id = p_settlement_id for update;
  if v_row.id is null then
    raise exception 'settlement_not_found';
  end if;
  if v_row.status <> 'due' then
    return jsonb_build_object('result', 'duplicate');
  end if;
  if p_outcome not in ('captured', 'released', 'gone') then
    raise exception 'invalid_outcome';
  end if;
  if v_row.share_id is not null then
    select * into v_share from public.booking_payment_shares where id = v_row.share_id for update;
    v_intent := v_share.stripe_payment_intent_id;
  else
    select * into v_guarantee from public.booking_guarantees where id = v_row.guarantee_id for update;
    v_intent := v_guarantee.stripe_payment_intent_id;
  end if;
  select * into v_booking from public.venue_bookings where id = v_row.booking_id;
  v_name := case when v_booking.losers_pay or v_row.reason = 'play_whole' then 'Losers pay' else 'Gipedo Pano' end;

  if p_outcome = 'captured' then
    if v_row.capture_cents = 0 or p_amount_cents is distinct from v_row.capture_cents then
      raise exception 'amount_mismatch';
    end if;
    perform public.record_intent_capture(v_row.booking_id, v_row.share_id, v_row.guarantee_id, v_intent,
      p_amount_cents, v_row.futty_cents, coalesce(p_stripe_fee_cents, 0),
      case when v_booking.losers_pay or v_row.reason = 'play_whole' then 'losers_pay_' else 'gipedo_' end || v_row.reason);
    if v_row.share_id is not null then
      update public.booking_payment_shares
      set status = case when v_row.reason = 'pull_out_fee' then 'forfeited'
                        when v_row.reason = 'left' and v_row.credit_cents > 0 then 'credited'
                        when v_row.reason = 'left' then 'forfeited'
                        else 'paid' end,
          paid_at = now(),
          -- 24 November: played as a whole pitch, it's an ordinary share now.
          gipedo_side = case when v_row.reason = 'play_whole' then null else gipedo_side end
      where id = v_row.share_id;
    end if;
    if v_row.reason = 'left' and v_row.credit_cents > 0 then
      -- As today: the €1 is kept (Futty's), the rest of his share is credit at the venue.
      perform public.issue_venue_credit(v_row.profile_id, v_booking.venue_id, v_row.credit_cents, 'player_cancelled',
                                        v_row.booking_id, v_row.share_id);
      if v_row.capture_cents - v_row.credit_cents - v_row.futty_cents > 0 then
        perform public.record_money_transfer(v_row.booking_id, v_row.share_id,
          v_row.capture_cents - v_row.credit_cents - v_row.futty_cents, 'cancel-kept-' || v_row.id, 'losers_pay_left');
      end if;
    end if;
    update public.gipedo_settlements set status = 'done', outcome = 'captured', done_at = now(), last_error = null
    where id = v_row.id;
  elsif p_outcome = 'released' then
    if v_row.capture_cents <> 0 then
      raise exception 'amount_mismatch';
    end if;
    perform public.record_intent_cancelled(v_row.booking_id, v_row.share_id, v_row.guarantee_id, v_intent,
      case when v_booking.losers_pay or v_row.reason = 'play_whole' then 'losers_pay_' else 'gipedo_' end || v_row.reason);
    if v_row.share_id is not null then
      update public.booking_payment_shares set status = 'cancelled' where id = v_row.share_id;
    else
      update public.booking_guarantees set status = 'cancelled' where id = v_row.guarantee_id;
    end if;
    update public.gipedo_settlements set status = 'done', outcome = 'released', done_at = now(), last_error = null
    where id = v_row.id;
  else
    if v_intent is not null then
      perform public.record_intent_cancelled(v_row.booking_id, v_row.share_id, v_row.guarantee_id, v_intent,
                                             'gipedo_hold_expired');
    end if;
    if v_row.share_id is not null then
      update public.booking_payment_shares set status = 'cancelled' where id = v_row.share_id;
    else
      update public.booking_guarantees set status = 'cancelled' where id = v_row.guarantee_id;
    end if;
    if v_row.capture_cents > 0 then
      -- Decisions 3 and 8: the venue is owed what the hold should have
      -- paid, Futty a pull-out fee.
      v_owed_to := case when v_row.reason = 'pull_out_fee' then 'futty' else 'venue' end;
      v_debt := public.create_venue_debt(v_row.profile_id, v_owed_to,
        case when v_owed_to = 'venue' then v_booking.venue_id end, v_row.booking_id,
        v_row.capture_cents, v_row.venue_cents, v_row.futty_cents, 'gipedo_hold_expired', null, null);
    end if;
    update public.gipedo_settlements
    set status = case when v_debt is null then 'done' else 'debt' end, outcome = 'gone', debt_id = v_debt,
        done_at = now(), last_error = null
    where id = v_row.id;
  end if;

  if v_row.reason in ('lost', 'won', 'split') then
    perform public.send_notification(v_row.profile_id, 'gipedo_settled', jsonb_build_object(
      'title', case v_row.reason when 'won' then 'You won: hold released'
                                 when 'lost' then v_name || ': you pay the pitch'
                                 else v_name || ': split 50/50' end,
      'body', case when v_row.reason = 'won' then format('Your hold for %s is released.', public.booking_label(v_booking))
                   when p_outcome = 'gone' then format('Your hold for %s had expired, so you owe %s.',
                                                       public.booking_label(v_booking), public.money_format_euros(v_row.capture_cents))
                   else format('%s was taken from your hold for %s.', public.money_format_euros(v_row.capture_cents),
                               public.booking_label(v_booking)) end,
      'bookingId', v_row.booking_id,
      'amountCents', v_row.capture_cents
    -- N4c-1e: the variant (the outcome), the mode and the hold clause the words
    -- are built from, as the title and body above choose them.
    ) || jsonb_build_object('words', 'values', 'variant', v_row.reason,
           'mode_code', case when v_booking.losers_pay or v_row.reason = 'play_whole' then 'losers_pay' else 'gipedo_pano' end,
           'hold_clause', case when p_outcome = 'gone' then 'expired' else 'taken' end,
           'amount_cents', v_row.capture_cents)
      || public.booking_label_values(v_booking));
  end if;
  return jsonb_build_object('result', p_outcome, 'debt_id', v_debt);
end;
$$;

-- flag_conditions: latest definition in 20261208120005_pay_cancel_policy_functions.sql
CREATE OR REPLACE FUNCTION public.flag_conditions(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_pitch_id uuid, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_flag public.venue_condition_flags;
  v_venue_name text;
  v_row record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_venue_staff(p_venue_id) then
    raise exception 'not_venue_staff';
  end if;
  if p_day is null or p_day < (now() at time zone 'Asia/Nicosia')::date then
    raise exception 'day_in_past';
  end if;
  if (p_start is null) <> (p_end is null) or p_end <= p_start then
    raise exception 'invalid_time_range';
  end if;
  if p_pitch_id is not null
     and not exists (select 1 from public.pitches where id = p_pitch_id and venue_id = p_venue_id) then
    raise exception 'invalid_pitch';
  end if;

  insert into public.venue_condition_flags (venue_id, pitch_id, flag_day, starts_at, ends_at, note, created_by)
  values (p_venue_id, p_pitch_id, p_day, p_start, p_end, nullif(btrim(p_note), ''), auth.uid())
  returning * into v_flag;

  select name into v_venue_name from public.venues where id = p_venue_id;
  v_venue_name := coalesce(v_venue_name, 'The venue');

  -- Every player still in each game the flag covers that hasn't ended
  -- (Cyprus time), each once per game: a game already warned about by an
  -- earlier flag isn't warned again. Still in = a share pending, authorized,
  -- paid or covered (as cancellation_plan counts them), so a player who left
  -- with credit, by forfeit or for a refund isn't told; that includes the
  -- booker, who holds a share like everyone else. A free game has no shares
  -- at all: its booker can't have left, so they're told.
  for v_row in
    select distinct b.id as booking_id, b.booking_day, b.start_time, player.profile_id,
           b.refund_cutoff_hours, b.cancel_fee_cents, b.no_credit_refunds   -- P1a: the booking's policy
    from public.venue_bookings b
    cross join lateral (
      select s.profile_id from public.booking_payment_shares s
      where s.booking_id = b.id and s.status in ('pending', 'authorized', 'paid', 'covered')
      union
      select b.created_by
      where not exists (select 1 from public.booking_payment_shares s where s.booking_id = b.id)
    ) as player
    where b.venue_id = p_venue_id
      and b.booking_day = p_day
      and b.booking_type = 'user_booking'
      and b.status <> 'cancelled'
      and b.booking_day + b.end_time > (now() at time zone 'Asia/Nicosia')
      and (p_start is null or (b.start_time < p_end and b.end_time > p_start))
      and (p_pitch_id is null
           or exists (select 1 from public.booking_pitches bp where bp.booking_id = b.id and bp.pitch_id = p_pitch_id))
      and player.profile_id is not null
  loop
    insert into public.venue_condition_warnings (booking_id, profile_id, venue_id, flag_id)
    values (v_row.booking_id, v_row.profile_id, p_venue_id, v_flag.id)
    on conflict (booking_id, profile_id) do nothing;
    if not found then
      continue;
    end if;
    perform public.send_notification(
      v_row.profile_id,
      'venue_condition_warning',
      jsonb_build_object(
        'title', 'Conditions may be unsuitable',
        'body', v_venue_name || ' says conditions may be unsuitable on '
                || to_char(v_row.booking_day, 'FMDay FMDD FMMonth') || ' at ' || to_char(v_row.start_time, 'HH24:MI')
                || '. Normal cancellation rules apply: cancel at least '
                || public.rule_duration_words(make_interval(hours => v_row.refund_cutoff_hours)) || ' before kickoff '
                -- P1a: the booking's own cutoff; under the new policy the money goes back to the card.
                || case when v_row.no_credit_refunds
                        then 'to get your money back, less ' || public.money_format_euros(v_row.cancel_fee_cents) || '.'
                        else 'to keep your money as credit at ' || v_venue_name || '.' end,
        'bookingId', v_row.booking_id,
        'venueId', p_venue_id,
        'flagId', v_flag.id
      -- N4c-1e: the variant and values the words are built from.
      ) || jsonb_build_object('words', 'values', 'variant', case when v_row.no_credit_refunds then 'refund' else 'credit' end,
             'venue', v_venue_name, 'game_longdate', to_char(v_row.booking_day, 'YYYY-MM-DD'),
             'time', to_char(v_row.start_time, 'HH24:MI'),
             'cutoff_minutes', public.rule_duration_minutes(make_interval(hours => v_row.refund_cutoff_hours)))
        || case when v_row.no_credit_refunds then jsonb_build_object('fee_cents', v_row.cancel_fee_cents)
                else '{}'::jsonb end
    );
  end loop;

  return v_flag.id;
end;
$function$;

-- booking_no_opponent_reminder_due: latest definition in 20261124090000_pay_b3_after_pay.sql
create or replace function public.booking_no_opponent_reminder_due()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_money record;
  v_count integer := 0;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    where b.booking_kind = 'half' and b.status = 'confirmed'
      and b.no_opponent_at is not null and b.no_opponent_choice is null and b.no_opponent_reminded_at is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
                   - public.rule_no_opponent_reminder_lead()
      and now() < public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
    for update of b
  loop
    v_side := public.half_pitch_lone_side(v_booking.id);
    if v_side.booking_id is null then
      continue;
    end if;
    update public.venue_bookings set no_opponent_reminded_at = now() where id = v_booking.id;
    select * into v_money from public.no_opponent_amounts(v_booking, v_side);
    perform public.send_notification(v_side.captain_id, 'no_opponent_reminder', jsonb_build_object(
      'title', 'Choose for your game',
      'body', format('Still no opponent for your game at %s. Pay the whole pitch and play for %s more, or cancel free. '
                     || 'If you don''t choose by %s before kickoff, it''s cancelled free.',
                     public.booking_label(v_booking), public.money_format_euros(v_money.amount_cents),
                     public.rule_duration_words(public.rule_refund_cutoff())),
      'bookingId', v_booking.id)
      -- N4c-1e: the values the words are built from.
      || jsonb_build_object('words', 'values', 'amount_cents', v_money.amount_cents,
           'cutoff_minutes', public.rule_duration_minutes(public.rule_refund_cutoff()))
      || public.booking_label_values(v_booking));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- send_cash_prompts: latest definition in 20261201170000_pay_demo_venue.sql
CREATE OR REPLACE FUNCTION public.send_cash_prompts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row record;
  v_amount integer;
  v_count integer := 0;
begin
  for v_row in
    select s.id as share_id, s.profile_id, b.id as booking_id, b.venue_id, b.payment_mode, b.created_by,
           v.name as venue_name
    from public.booking_payment_shares s
    join public.venue_bookings b on b.id = s.booking_id
    join public.venues v on v.id = b.venue_id
    where s.payment_method = 'cash'
      and not v.is_demo
      and s.status in ('authorized', 'paid')
      and s.cash_received_at is null
      and s.cash_prompted_at is null
      and b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
      and b.status = 'confirmed'
      and b.booking_day <= (now() at time zone 'Asia/Nicosia')::date
      and now() >= public.booking_ends_at(b.booking_day, b.end_time)
      and not exists (select 1 from public.booking_collections c where c.booking_id = b.id)
    for update of s skip locked
  loop
    select a.due_pitch_cents into v_amount from public.collection_amounts(v_row.booking_id) a
    where a.share_id = v_row.share_id;
    update public.booking_payment_shares set cash_prompted_at = now() where id = v_row.share_id;
    if coalesce(v_amount, 0) <= 0 then
      continue;
    end if;
    perform public.send_notification(v_row.profile_id, 'cash_unpaid_prompt', jsonb_build_object(
      'title', 'Pay for your game',
      'body', case when v_row.payment_mode = 'each_pays_responsible'
                   then format('Pay %s by card now, or %s will be charged for your spot.',
                               public.money_format_euros(v_amount), public.profile_display_name(v_row.created_by))
                   else format('Pay %s by card now, or remain in debt to %s.',
                               public.money_format_euros(v_amount), v_row.venue_name) end,
      'bookingId', v_row.booking_id,
      'shareId', v_row.share_id,
      'venueId', v_row.venue_id,
      'amountCents', v_amount
    -- N4c-1e: the variant and values the words are built from.
    ) || jsonb_build_object('words', 'values', 'amount_cents', v_amount)
      || case when v_row.payment_mode = 'each_pays_responsible'
              then jsonb_build_object('variant', 'responsible', 'name', public.profile_display_name(v_row.created_by))
              else jsonb_build_object('variant', 'own_spot', 'venue', v_row.venue_name) end);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- send_short_game_warnings: latest definition in 20261201170000_pay_demo_venue.sql
CREATE OR REPLACE FUNCTION public.send_short_game_warnings()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_joined integer;
  v_extra integer;
  v_profile uuid;
  v_count integer := 0;
begin
  for v_booking in
    select b.* from public.venue_bookings b
    where b.payment_mode in ('each_pays_responsible', 'each_pays_own_spot')
      and b.status = 'confirmed'
      and b.booking_type = 'user_booking'
      and not public.venue_is_demo(b.venue_id)
      and b.short_game_warned_at is null
      and now() >= public.booking_kickoff_at(b.booking_day, b.start_time) - public.rule_refund_cutoff()
      and now() < public.booking_kickoff_at(b.booking_day, b.start_time)
    for update skip locked
  loop
    update public.venue_bookings set short_game_warned_at = now() where id = v_booking.id;
    select count(*), coalesce(min(a.due_pitch_cents - a.normal_pitch_cents) filter (where not a.is_booker),
                              max(a.due_pitch_cents - a.normal_pitch_cents))
    into v_joined, v_extra
    from public.collection_amounts(v_booking.id) a;
    if v_joined = 0 or v_joined >= v_booking.capacity or v_extra <= 0 then
      continue;
    end if;
    for v_profile in select a.profile_id from public.collection_amounts(v_booking.id) a loop
      perform public.send_notification(v_profile, 'short_game_warning', jsonb_build_object(
        'title', format('You''re %s of %s', v_joined, v_booking.capacity),
        'body', format('If nobody else joins, each player pays %s extra after the match.',
                       public.money_format_euros(v_extra)),
        'bookingId', v_booking.id,
        'joined', v_joined,
        'players', v_booking.capacity,
        'extraCents', v_extra,
        'actions', jsonb_build_array('request_venue_player', 'post_public_request'),
        -- N4c-1e: the values the words are built from, beside joined and players above.
        'words', 'values', 'extra_cents', v_extra
      ));
    end loop;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;

-- credit_purchase_refunded: latest definition in 20261207125223_pay_credit_refunds.sql
create or replace function public.credit_purchase_refunded(p_intent_id text, p_charge_id text, p_refunded_total_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_new integer;
  v_take integer;
  v_venue text;
  v_amount text;
  v_key text;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'refund',
      jsonb_build_object('charge_id', p_charge_id, 'refunded_cents', p_refunded_total_cents));
  end if;
  if p_charge_id is null or p_refunded_total_cents is null or p_refunded_total_cents < 0
     or p_refunded_total_cents > v_purchase.amount_cents then
    raise exception 'invalid_refund';
  end if;
  v_new := p_refunded_total_cents - v_purchase.refunded_cents;
  if v_new <= 0 then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases set refunded_cents = p_refunded_total_cents where id = v_purchase.id;
  v_key := p_charge_id || ':refunded:' || p_refunded_total_cents;
  v_take := public.credit_purchase_take_back(v_purchase.id, v_key, v_new, 'credit_purchase_refunded');

  if v_take > 0 then
    v_venue := (select name from public.venues where id = v_purchase.venue_id);
    v_amount := public.money_format_euros(v_take);
    -- N4c-1e: the player's notice as credit_purchase_notify sent it, plus the
    -- values and the "words": "values" marker; the staff notice is unchanged.
    if v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_refunded', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
        'title', 'Credit refunded',
        'body', format('%s of your credit at %s was refunded to your card.', v_amount, v_venue),
        'words', 'values', 'amount_cents', v_take, 'venue', v_venue));
    end if;
    perform public.credit_purchase_notify(v_purchase,
      null, null, null,
      'venue_credit_refunded', 'Credit refunded',
      format('A %s credit purchase was refunded. It comes off your next payout.', v_amount),
      v_key, v_take);
  end if;
  return jsonb_build_object('result', 'refunded', 'refunded_cents', v_new, 'taken_back_cents', v_take);
end;
$$;

-- credit_purchase_dispute_opened: latest definition in 20261207125223_pay_credit_refunds.sql
create or replace function public.credit_purchase_dispute_opened(p_intent_id text, p_dispute_id text, p_amount_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_held integer := 0;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'dispute_cents', p_amount_cents));
  end if;
  if p_dispute_id is null or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_dispute';
  end if;
  if v_purchase.dispute_id is not null then
    if v_purchase.dispute_id <> p_dispute_id then
      perform public.credit_purchase_money_alert(p_intent_id, 'dispute',
        jsonb_build_object('dispute_id', p_dispute_id, 'problem', 'second_dispute'));
      return jsonb_build_object('result', 'ignored');
    end if;
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases
  set dispute_id = p_dispute_id, dispute_status = 'open', dispute_amount_cents = p_amount_cents,
      dispute_opened_at = now()
  where id = v_purchase.id;

  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    v_held := greatest(v_credit.remaining_cents, 0);
    update public.venue_credits set frozen_at = now() where id = v_credit.id and frozen_at is null;
    insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                     venue_cents, futty_cents, credit_cents)
    values (v_purchase.id, v_credit.id, 'credit_frozen', v_held, 'credit-frozen-' || p_dispute_id,
            'credit_dispute_opened', 0, 0, 0);
  end if;

  if v_held > 0 then
    -- N4c-1e: as credit_purchase_notify sent it (the player only; no staff
    -- notice here), plus the values and the "words": "values" marker.
    if v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_on_hold', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_held,
        'title', 'Credit on hold',
        'body', format('%s of your credit at %s is on hold while your bank reviews a payment.',
                       public.money_format_euros(v_held), (select name from public.venues where id = v_purchase.venue_id)),
        'words', 'values', 'amount_cents', v_held,
        'venue', (select name from public.venues where id = v_purchase.venue_id)));
    end if;
  end if;
  return jsonb_build_object('result', 'frozen', 'on_hold_cents', v_held);
end;
$$;

-- credit_purchase_dispute_closed: latest definition in 20261208134139_match_n4c_notification_values.sql
create or replace function public.credit_purchase_dispute_closed(p_intent_id text, p_dispute_id text, p_status text,
                                                      p_amount_cents integer, p_fee_cents integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_lost boolean := p_status = 'lost';
  v_was_frozen boolean := false;
  v_left integer := 0;
  v_take integer;
  v_venue text;
begin
  select * into v_purchase from public.credit_purchases where stripe_payment_intent_id = p_intent_id for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if v_purchase.status <> 'paid' then
    return public.credit_purchase_not_paid(v_purchase, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'dispute_status', p_status, 'dispute_cents', p_amount_cents));
  end if;
  if p_dispute_id is null or p_status not in ('won', 'lost', 'warning_closed')
     or p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > v_purchase.amount_cents
     or (v_lost and (p_fee_cents is null or p_fee_cents < 0)) then
    raise exception 'invalid_dispute';
  end if;
  if v_purchase.dispute_id is not null and v_purchase.dispute_id <> p_dispute_id then
    perform public.credit_purchase_money_alert(p_intent_id, 'dispute',
      jsonb_build_object('dispute_id', p_dispute_id, 'problem', 'second_dispute'));
    return jsonb_build_object('result', 'ignored');
  end if;
  if v_purchase.dispute_status in ('won', 'lost') then
    return jsonb_build_object('result', 'duplicate');
  end if;

  update public.credit_purchases
  set dispute_id = p_dispute_id, dispute_status = case when v_lost then 'lost' else 'won' end,
      dispute_amount_cents = p_amount_cents, dispute_opened_at = coalesce(dispute_opened_at, now()),
      dispute_closed_at = now(), dispute_fee_cents = case when v_lost then p_fee_cents end
  where id = v_purchase.id;

  -- Unfrozen, won or lost: the expiry moves later by the time it was frozen.
  if v_purchase.credit_id is not null then
    select * into v_credit from public.venue_credits where id = v_purchase.credit_id for update;
    if v_credit.frozen_at is not null then
      v_was_frozen := true;
      update public.venue_credits
      set expires_at = expires_at + (now() - frozen_at), frozen_at = null
      where id = v_credit.id
      returning * into v_credit;
      v_left := greatest(v_credit.remaining_cents, 0);
      insert into public.money_ledger (credit_purchase_id, credit_id, kind, amount_cents, ref, reason,
                                       venue_cents, futty_cents, credit_cents)
      values (v_purchase.id, v_credit.id, 'credit_released', v_left, 'credit-released-' || p_dispute_id,
              case when v_lost then 'credit_dispute_lost' else 'credit_dispute_won' end, 0, 0, 0);
    end if;
  end if;

  v_venue := (select name from public.venues where id = v_purchase.venue_id);
  if not v_lost then
    -- N4c-1a: as credit_purchase_notify sends it (the player only; no staff
    -- notice here), plus the values and the "words": "values" marker.
    if v_was_frozen and v_left > 0 and v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_released', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_left,
        'title', 'Credit released',
        'body', format('Your %s credit at %s can be used again.', public.money_format_euros(v_left), v_venue),
        'words', 'values', 'amount_cents', v_left, 'venue', v_venue));
    end if;
    return jsonb_build_object('result', 'won', 'released_cents', v_left);
  end if;

  v_take := public.credit_purchase_take_back(v_purchase.id, p_dispute_id, p_amount_cents, 'credit_dispute_lost');
  select * into v_purchase from public.credit_purchases where id = v_purchase.id;
  if p_fee_cents > 0 then
    insert into public.money_ledger (credit_purchase_id, kind, amount_cents, stripe_intent_id, stripe_id, reason,
                                     venue_cents, futty_cents, stripe_fee_cents, credit_cents)
    values (v_purchase.id, 'dispute_fee', p_fee_cents, v_purchase.stripe_payment_intent_id, p_dispute_id,
            'credit_dispute_fee', 0, -p_fee_cents, p_fee_cents, 0);
    perform public.credit_purchase_owe(v_purchase, p_fee_cents, 'credit_dispute_fee');
  end if;
  if v_take > 0 then
    -- N4c-1e: the player's notice as credit_purchase_notify sent it, plus the
    -- values and the "words": "values" marker; the staff notice is unchanged.
    if v_purchase.profile_id is not null then
      perform public.send_notification(v_purchase.profile_id, 'credit_dispute_lost', jsonb_build_object(
        'venueId', v_purchase.venue_id, 'creditPurchaseId', v_purchase.id, 'amountCents', v_take,
        'title', 'Credit removed',
        'body', format('%s of your credit at %s was removed after your bank''s decision.', public.money_format_euros(v_take), v_venue),
        'words', 'values', 'amount_cents', v_take, 'venue', v_venue));
    end if;
    perform public.credit_purchase_notify(v_purchase,
      null, null, null,
      'venue_credit_dispute_lost', 'Dispute lost',
      format('A %s credit purchase was lost in a card dispute. %s and Stripe''s %s fee come off your next payout.',
             public.money_format_euros(p_amount_cents), public.money_format_euros(v_take),
             public.money_format_euros(p_fee_cents)),
      p_dispute_id || ':closed', v_take);
  end if;
  return jsonb_build_object('result', 'lost', 'taken_back_cents', v_take, 'dispute_fee_cents', p_fee_cents);
end;
$$;
