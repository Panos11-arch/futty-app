-- P2: switching a 7 v 7 booking to 5 v 5 (docs/specs/13-payments-bookings.md,
-- "7 v 7 → 5 v 5", decided by Panos on 7 and 8 December). Whole pitch only;
-- a half pitch is P2b.
--
-- A 7 v 7 on two 5-a-side pitches combined becomes a 5 v 5 on one of them:
--   * only the booker, once per booking, until app_rules' 6 hours before
--     kickoff (rule_refund_cutoff, not the booking's own cutoff; exactly 6
--     hours is still allowed), and every player is told. Not a 7 v 7 on a
--     single 7-a-side pitch, and not at a slot the venue has no 5-a-side
--     price for (both not_switchable);
--   * the game keeps the combination's first pitch; the other one's
--     booking_pitches row goes at once, so it is free to book, and the venue's
--     staff are told (venue_pitch_freed);
--   * every player above 10 is marked by the booker (Panos, 8 December: a
--     whole pitch has no sides, so any player but the booker):
--       remove  everything he paid goes back, on a booking made before the
--               venue cancellation policy too: card to card (the fee
--               included), credit to its credit, ticked cash handed back.
--               Futty bears Stripe's fee. His spot is gone
--               (switch_remove_share, through the cancellation lines the
--               jobs already work: scope switch_removed, window switch);
--       bench   stays in the booking and pays an equal share;
--   * the booking now costs the venue's 5-a-side price for the slot, split
--     between the players still in it (10, or 10 + the benched; the leftover
--     cents on the booker's share): capacity becomes that many and
--     switch_benched keeps the benched, so the game still reads 5 v 5
--     (booking_players_per_side). A part that went down goes back to the
--     card (a credit-paid part to its credit, ticked cash handed back by the
--     venue; Panos, 8 December: on a booking made before the policy too),
--     with the existing switch refund (switch_refund_cents,
--     run-payment-jobs); a part that went up is charged with the after-match
--     top-ups (collection_amounts reads amount_cents / capacity). The service
--     fee doesn't change;
--   * the booker paid for everyone: removed spots just go; the pitch-price
--     difference goes back to the booker's card;
--   * the venue's €0.05 is counted on the players left (Panos, 8 December).
--
-- Re-created from their latest definitions, with P2's changes marked:
--   switch_credit_due         (20261116124400) the difference after 7 -> 5,
--                             pay-all's booker included
--   issue_switch_credit       (20261208120005) back to the card after 7 -> 5
--                             on any booking
--   switch_notice_body        (20261208120005) 5 v 5 on the kept pitch; the
--                             removed and the benched told so
--   switch_players_per_side   (20261208120005) now with p_choices; the old
--                             two-argument function is dropped
--   booking_switch_info       (20261208120005) what the 7 v 7 screen shows
--   booking_detail_modes      (20261208120005) players per side
--   create_match_for_booking  (20261125140000) players per side
--   venue_app_fee_players     (20261205085622) pay-all counts the players left
--   switch_refusal            (20261123014011) 7 v 7 -> 5 v 5
--   cancellation_plan_modes   (20261208120005) ticked cash after 7 -> 5 went
--                             back in cash on any booking

-- ---- Columns -----------------------------------------------------------------

alter table public.venue_bookings
  add column booked_amount_cents integer check (booked_amount_cents >= 0),
  add column booked_format text,
  add column switch_benched integer not null default 0 check (switch_benched >= 0),
  add column switch_freed_pitch_id uuid references public.pitches (id) on delete set null;
comment on column public.venue_bookings.booked_amount_cents is
  'P2: the pitch price at booking, kept when a 7 v 7 is switched to 5 v 5 (null otherwise).';
comment on column public.venue_bookings.booked_format is
  'P2: the format at booking, kept when a 7 v 7 is switched to 5 v 5 (null otherwise).';
comment on column public.venue_bookings.switch_benched is
  'P2: players the booker benched when switching 7 v 7 to 5 v 5: in the booking and paying, but not on the pitch count.';
comment on column public.venue_bookings.switch_freed_pitch_id is
  'P2: the pitch a 7 v 7 -> 5 v 5 switch gave back.';

alter table public.booking_payment_shares
  add column switch_choice text check (switch_choice in ('bench', 'remove'));
comment on column public.booking_payment_shares.switch_choice is
  'P2: what the booker chose for this player when switching 7 v 7 to 5 v 5.';

alter table public.booking_cancellations drop constraint booking_cancellations_scope_check;
alter table public.booking_cancellations add constraint booking_cancellations_scope_check
  check (scope in ('my_spot', 'whole_team', 'venue', 'switch_removed'));
alter table public.booking_cancellation_lines drop constraint booking_cancellation_lines_window_check;
alter table public.booking_cancellation_lines add constraint booking_cancellation_lines_window_check
  check ("window" in ('free', 'middle', 'late', 'other', 'venue', 'switch'));
alter table public.venue_cash_hand_backs drop constraint venue_cash_hand_backs_reason_check;
alter table public.venue_cash_hand_backs add constraint venue_cash_hand_backs_reason_check
  check (reason in ('cancelled', 'format_switch', 'switch_removed'));

insert into public.notification_types (type, always_sent) values ('venue_pitch_freed', false)
on conflict (type) do nothing;

-- ---- Helpers -----------------------------------------------------------------

-- Players a side: the benched (P2) are in the booking but not on the pitch.
create or replace function public.booking_players_per_side(p_booking public.venue_bookings)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (p_booking.capacity - coalesce(p_booking.switch_benched, 0)) / 2;
$$;

-- The 7-a-side combination of two 5-a-side pitches a booking holds: the
-- pitch its game keeps (the first) and the one a switch to 5 v 5 frees.
-- Nulls when the booking isn't on such a combination.
create or replace function public.switch_seven_pitches(p_booking public.venue_bookings,
                                                       out kept_pitch_id uuid, out freed_pitch_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select c.pitch_ids[1], c.pitch_ids[2]
  from public.pitch_combinations c
  join public.pitches kept on kept.id = c.pitch_ids[1]
  join public.pitches freed on freed.id = c.pitch_ids[2]
  where c.venue_id = p_booking.venue_id and c.format = '7-a-side' and cardinality(c.pitch_ids) = 2
    and '5-a-side' = any (kept.formats) and kept.size = '5-a-side' and freed.size = '5-a-side'
    and (select array_agg(bp.pitch_id order by bp.pitch_id) from public.booking_pitches bp
         where bp.booking_id = p_booking.id)
        = (select array_agg(x order by x) from unnest(c.pitch_ids) as x)
  order by c.id
  limit 1;
$$;

-- ---- A removed player --------------------------------------------------------

-- The booker removed this player when switching 7 v 7 to 5 v 5: everything
-- he paid goes back (Panos, 8 December; on a booking made before the venue
-- cancellation policy too), through one cancellation line the jobs already
-- work (scope switch_removed, window switch):
--   held          release: the hold is cancelled, nothing taken;
--   taken         refund: the card part, fee included, back to the card
--                 (cancel-refund-<line id>); the credit that paid goes back to
--                 it when the share is refunded (share_credit_follows_status);
--   ticked cash   handed back by the venue (a reversing cash_received row,
--                 listed for its staff until they tick it);
--   nothing paid  a payment started is released; otherwise nothing.
-- Futty bears Stripe's fee: cancellation_venue_payable only charges the
-- venue's own cancels (window venue). The booking isn't cancelled
-- (plan.cancels_booking false, so ends_booking is false).
create or replace function public.switch_remove_share(p_share_id uuid, p_by uuid)
returns public.booking_cancellation_lines
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_has_money boolean;
  v_paid integer;
  v_credit integer;
  v_cash integer;
  v_action text;
  v_plan jsonb;
  v_cancellation_id uuid;
  v_line public.booking_cancellation_lines;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null or v_share.is_booker or v_share.status not in ('pending', 'authorized', 'paid', 'covered') then
    raise exception 'invalid_choices';
  end if;
  select * into v_booking from public.venue_bookings where id = v_share.booking_id;

  v_has_money := v_share.status in ('authorized', 'paid') and v_share.amount_cents + v_share.credit_cents > 0;
  v_paid := case when v_has_money then v_share.amount_cents else 0 end;
  v_credit := case when v_has_money then v_share.credit_cents else 0 end;
  v_action := case
    when v_has_money and v_share.status = 'authorized' then 'release'
    when v_has_money then 'refund'
    when v_share.status = 'pending' and v_share.stripe_payment_intent_id is not null then 'release'
    else 'none' end;
  v_cash := case when v_share.payment_method = 'cash' and v_share.cash_received_at is not null
                 then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                where m.share_id = v_share.id and m.kind = 'cash_received'), 0)::integer
                 else 0 end;

  v_plan := jsonb_build_object('scope', 'switch_removed', 'cancels_booking', false, 'share_id', v_share.id,
                               'action', v_action, 'paid_cents', v_paid, 'credit_used_cents', v_credit,
                               'cash_back_cents', v_cash);
  insert into public.booking_cancellations (booking_id, scope, cancelled_by, quote, plan)
  values (v_share.booking_id, 'switch_removed', p_by, md5(v_plan::text), v_plan)
  returning id into v_cancellation_id;

  insert into public.booking_cancellation_lines (
    cancellation_id, booking_id, share_id, profile_id, venue_id, is_booker, "window", action,
    paid_cents, fee_cents, credit_used_cents, value_cents, kept_cents, credit_cents, refund_cents, needs_capture,
    stripe_intent_id, reason, work, next_attempt_at, cash_cents, cash_back_cents)
  values (
    v_cancellation_id, v_share.booking_id, v_share.id, v_share.profile_id, v_booking.venue_id, false, 'switch', v_action,
    v_paid, case when v_paid > 0 then coalesce(v_share.fee_cents, 0) else 0 end, v_credit, v_paid + v_credit, 0, 0,
    v_paid + v_credit, false, v_share.stripe_payment_intent_id, 'switch_removed_' || v_action,
    case when v_action = 'refund' or (v_action = 'release' and v_share.stripe_payment_intent_id is not null)
         then 'pending' else 'none' end,
    case when v_action in ('refund', 'release') then now() end,
    v_cash, v_cash)
  returning * into v_line;

  update public.booking_payment_shares
  set status = case when v_action = 'refund' then 'refund_due' else 'cancelled' end, switch_choice = 'remove'
  where id = v_share.id;

  -- Paid with credit only: nothing for Stripe, so it is settled now.
  if v_action = 'refund' and v_paid = 0 then
    perform public.cancellation_line_card_refunded(v_line.id, null, 0);
  end if;

  if v_cash > 0 then
    perform public.reverse_cash_received_part(v_share.id, v_cash);
    insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, cancellation_line_id, reason,
                                             amount_cents)
    values (v_booking.venue_id, v_share.booking_id, v_share.id, v_share.profile_id, v_line.id, 'switch_removed', v_cash)
    on conflict (share_id, reason) do nothing;
  end if;

  select * into v_line from public.booking_cancellation_lines where id = v_line.id;
  return v_line;
end;
$$;

-- ---- Amounts -----------------------------------------------------------------

-- As in 20261116124400_pay_switching.sql, with P2's change marked.
create or replace function public.switch_credit_due(p_share public.booking_payment_shares)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
begin
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if v_booking.switched_at is null then
    return 0;
  end if;
  if v_booking.booked_amount_cents is null then
    -- 5 v 5 <-> 6 v 6: only a switch to more players, each paying.
    if v_booking.capacity <= v_booking.booked_capacity
       or v_booking.payment_mode not in ('each_pays_responsible', 'each_pays_own_spot') then
      return 0;
    end if;
  -- P2: 7 v 7 -> 5 v 5: the 5-a-side price, split between the players left;
  -- pay-all's booker gets the pitch-price difference.
  elsif v_booking.payment_mode not in ('pay_all', 'each_pays_responsible', 'each_pays_own_spot')
        or p_share.switch_choice = 'remove' then
    return 0;
  end if;
  if p_share.payment_method = 'cash' and p_share.cash_received_at is null then
    return 0;
  end if;
  return greatest(coalesce(p_share.pitch_cents, 0) - public.switch_pitch_part(v_booking, p_share, v_booking.capacity), 0);
end;
$$;

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's change
-- marked: after 7 v 7 -> 5 v 5 the difference goes back to the card (the
-- credit that paid, or in cash) on any booking (Panos, 8 December).
CREATE OR REPLACE FUNCTION public.issue_switch_credit(p_share_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_used integer;
  v_back integer;
  v_rest integer;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null or v_share.switch_credit_issued_at is not null or v_share.switch_credit_cents = 0 then
    return 0;
  end if;
  select * into v_booking from public.venue_bookings where id = v_share.booking_id;
  select coalesce(sum(amount_cents), 0)::integer into v_used from public.venue_credit_spends
  where share_id = v_share.id and status in ('reserved', 'spent');
  v_back := public.return_share_credit_part(v_share.id, least(v_share.switch_credit_cents, v_used), 'format_switch');
  v_rest := v_share.switch_credit_cents - v_back;
  if v_rest > 0 and (v_booking.no_credit_refunds or v_booking.booked_amount_cents is not null) then  -- P2
    if v_share.payment_method = 'cash' then
      perform public.record_ledger_entry(v_share.booking_id, v_share.id, null, 'cash_received', v_rest,
        'cash_reversal_switch:' || v_share.id, 'cash_returned', -v_rest, 0, 0);
      insert into public.venue_cash_hand_backs (venue_id, booking_id, share_id, profile_id, reason, amount_cents)
      values (v_booking.venue_id, v_share.booking_id, v_share.id, v_share.profile_id, 'format_switch', v_rest)
      on conflict (share_id, reason) do nothing;
    else
      update public.booking_payment_shares set switch_refund_cents = v_rest where id = v_share.id;
    end if;
  elsif v_rest > 0 then
    perform public.issue_venue_credit(v_share.profile_id, v_booking.venue_id, v_rest, 'format_switch',
      v_share.booking_id, v_share.id);
  end if;
  update public.booking_payment_shares
  set switch_credit_back_cents = v_back, switch_credit_issued_at = now()
  where id = v_share.id;
  return v_share.switch_credit_cents;
end;
$function$;

-- ---- What each player is told ----------------------------------------------------

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's changes
-- marked.
CREATE OR REPLACE FUNCTION public.switch_notice_body(p_booking venue_bookings, p_share booking_payment_shares, p_old_capacity integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_side integer := public.booking_players_per_side(p_booking);  -- P2: the benched aren't on the pitch
  v_seven boolean := p_booking.booked_amount_cents is not null;   -- P2: 7 v 7 -> 5 v 5
  v_venue text := (select name from public.venues where id = p_booking.venue_id);
  v_head text;
  v_extra integer;
  v_line public.booking_cancellation_lines;
begin
  v_head := format('%s switched your game on %s at %s to %s v %s',
    public.profile_display_name(p_booking.created_by),
    to_char(p_booking.booking_day, 'Dy DD Mon'), to_char(p_booking.start_time, 'HH24:MI'), v_side, v_side)
    -- P2: on the pitch it kept.
    || case when v_seven then coalesce(' on ' || (select p.name from public.booking_pitches bp
                                                  join public.pitches p on p.id = bp.pitch_id
                                                  where bp.booking_id = p_booking.id
                                                  order by p.sort_order, p.name limit 1), '')
            else '' end;
  -- P2: a removed player is told what comes back.
  if p_share.switch_choice = 'remove' then
    select * into v_line from public.booking_cancellation_lines l
    where l.share_id = p_share.id and l."window" = 'switch'
    order by l.id limit 1;
    return v_head || ' and took you off it. ' || coalesce(nullif(concat_ws(' ',
      case when v_line.action = 'refund' then
             public.cancellation_refund_words(v_line.paid_cents, v_line.credit_used_cents, 0, v_venue)
           when v_line.action = 'release' and v_line.value_cents > 0 then
             'Your payment hold was released, so you won''t be charged.' end,
      case when v_line.cash_back_cents > 0 then public.cancellation_refund_words(0, 0, v_line.cash_back_cents, v_venue) end),
      ''), 'You weren''t charged.');
  end if;
  v_head := v_head || '.'
    || case when p_share.switch_choice = 'bench' and p_booking.payment_mode = 'pay_all' then ' You''re on the bench.'
            when p_share.switch_choice = 'bench' then ' You''re on the bench and pay an equal share.' else '' end;
  if p_booking.payment_mode = 'pay_all' and p_share.switch_credit_cents = 0 then  -- P2: pay-all's booker gets the difference
    return v_head || ' The booking is paid in full, so no money changes.';
  end if;
  -- P1a: under the new policy it goes back to the card (the credit that
  -- paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on any booking.
  if p_share.switch_credit_cents > 0 and (p_booking.no_credit_refunds or v_seven) then
    if p_share.switch_credit_issued_at is null then
      return v_head || format(' You get %s back to your card when your payment is taken.',
                              public.money_format_euros(p_share.switch_credit_cents));
    end if;
    return v_head || ' ' || public.cancellation_refund_words(
      p_share.switch_refund_cents, p_share.switch_credit_back_cents,
      case when p_share.payment_method = 'cash' then p_share.switch_credit_cents - p_share.switch_credit_back_cents else 0 end,
      v_venue);
  end if;
  if p_share.switch_credit_cents > 0 then
    return v_head || format(' You get %s credit at %s%s.', public.money_format_euros(p_share.switch_credit_cents),
      v_venue,
      case when p_share.switch_credit_issued_at is null then ' when your payment is taken' else '' end);
  end if;
  if (p_booking.capacity < p_old_capacity or v_seven)  -- P2: a part that went up
     and (p_share.status in ('authorized', 'paid') and p_share.payment_method = 'card'
          or p_share.payment_method = 'cash' and p_share.cash_received_at is not null) then
    v_extra := public.switch_pitch_part(p_booking, p_share, p_booking.capacity) - coalesce(p_share.pitch_cents, 0);
    if v_extra > 0 then
      return v_head || format(' You''ll pay %s more after the match.', public.money_format_euros(v_extra));
    end if;
  end if;
  if p_share.payment_method = 'cash' and p_share.cash_received_at is null then
    return v_head || format(' You now pay %s in cash at the venue.', public.money_format_euros(p_share.cash_cents));
  end if;
  return v_head;
end;
$function$;

-- ---- The switch --------------------------------------------------------------

drop function public.switch_players_per_side(uuid, integer);

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's changes
-- marked. p_choices (P2, a 7 v 7 only): each extra player's share id ->
-- 'bench' or 'remove', exactly one for each player above 10, never the
-- booker. Everything else is the server's.
create or replace function public.switch_players_per_side(p_booking_id uuid, p_players_per_side integer,
                                                          p_choices jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_old_capacity integer;
  v_refusal text;
  v_share public.booking_payment_shares;
  v_part integer;
  v_price record;
  v_credit integer := 0;
  -- P2: 7 v 7 -> 5 v 5.
  v_seven boolean;
  v_choices jsonb := coalesce(p_choices, '{}'::jsonb);
  v_extras integer := 0;
  v_marked integer;
  v_valid integer;
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_new_price integer;
  v_benched integer := 0;
  v_removed integer := 0;
  v_kept_name text;
  v_freed_name text;
  v_staff uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  -- Every share too, so no payment lands half-way through.
  perform 1 from public.booking_payment_shares where booking_id = p_booking_id for update;
  v_refusal := public.switch_refusal(v_booking, v_uid, p_players_per_side);
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;

  -- P2: the booker's choices for the players above 10.
  v_seven := v_booking.format = '7-a-side';
  if jsonb_typeof(v_choices) <> 'object' then
    raise exception 'invalid_choices';
  end if;
  if v_seven then
    v_extras := greatest(public.booking_spots_taken(p_booking_id) - 10, 0);
    select count(*) into v_marked from jsonb_object_keys(v_choices);
    if v_extras > 0 and v_marked = 0 then
      raise exception 'choices_needed';
    end if;
    select count(*) into v_valid
    from jsonb_each_text(v_choices) c
    join public.booking_payment_shares s on s.id::text = c.key
    where s.booking_id = p_booking_id and not s.is_booker
      and s.status in ('pending', 'authorized', 'paid', 'covered') and c.value in ('bench', 'remove');
    if v_marked <> v_extras or v_valid <> v_marked then
      raise exception 'invalid_choices';
    end if;
  elsif v_choices <> '{}'::jsonb then
    raise exception 'invalid_choices';
  end if;

  v_old_capacity := v_booking.capacity;
  if v_seven then
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    v_new_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                           v_booking.end_time, '5-a-side');
    -- Removed: everything back, the spot gone.
    for v_share in
      select s.* from public.booking_payment_shares s join jsonb_each_text(v_choices) c on c.key = s.id::text
      where s.booking_id = p_booking_id and c.value = 'remove'
      order by s.created_at, s.id
    loop
      perform public.switch_remove_share(v_share.id, v_uid);
      v_removed := v_removed + 1;
    end loop;
    -- Benched: in the booking, paying an equal share.
    update public.booking_payment_shares s set switch_choice = 'bench'
    from jsonb_each_text(v_choices) c
    where s.booking_id = p_booking_id and c.key = s.id::text and c.value = 'bench';
    get diagnostics v_benched = row_count;

    -- The game keeps the combination's first pitch; the other is free now.
    delete from public.booking_pitches where booking_id = p_booking_id and pitch_id = v_freed_pitch;
    update public.venue_bookings
    set booked_amount_cents = amount_cents, booked_format = format,
        booked_capacity = coalesce(booked_capacity, capacity),
        amount_cents = v_new_price, format = '5-a-side', pitches = 1,
        capacity = greatest(10, public.booking_spots_taken(p_booking_id)),
        switch_benched = v_benched, switch_freed_pitch_id = v_freed_pitch,
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
    -- A guarantee not held yet holds the new price.
    if v_new_price > 0 then
      update public.booking_guarantees set amount_cents = v_new_price
      where booking_id = p_booking_id and status in ('awaiting_card', 'scheduled', 'failed')
        and amount_cents > v_new_price;
    end if;

    select name into v_kept_name from public.pitches where id = v_kept_pitch;
    select name into v_freed_name from public.pitches where id = v_freed_pitch;
    for v_staff in select public.venue_staff_profiles(v_booking.venue_id) loop
      perform public.venue_staff_notify_once(v_booking.venue_id, v_staff, 'venue_pitch_freed', v_booking.id::text,
        jsonb_build_object(
          'title', format('%s is free', v_freed_name),
          'body', format('%s switched %s at %s to 5 v 5 on %s, so %s is free to book.',
                         public.profile_display_name(v_booking.created_by), public.venue_notice_day(v_booking.booking_day),
                         to_char(v_booking.start_time, 'HH24:MI'), v_kept_name, v_freed_name),
          'bookingId', v_booking.id,
          'pitchId', v_freed_pitch));
    end loop;
  else
    update public.venue_bookings
    set capacity = p_players_per_side * 2, booked_capacity = coalesce(booked_capacity, capacity),
        switched_at = now(), switched_by = v_uid
    where id = p_booking_id
    returning * into v_booking;
  end if;

  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid')
      order by is_booker desc, created_at, id
    loop
      if v_share.payment_method = 'cash' and v_share.cash_received_at is null then
        -- Cash not yet paid: they owe the new pitch part at the venue.
        v_part := public.switch_pitch_part(v_booking, v_share, v_booking.capacity);
        update public.booking_payment_shares set pitch_cents = v_part, cash_cents = v_part where id = v_share.id;
      elsif v_share.status = 'pending' and v_share.payment_method = 'card'
            and v_share.stripe_payment_intent_id is null and v_share.stripe_setup_intent_id is null then
        -- Not paying yet: shown at the new price (paying prices it again).
        select * into v_price from public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode,
          v_share.is_booker, exists (select 1 from public.profiles where id = v_share.profile_id and is_premium), 'card');
        update public.booking_payment_shares
        set amount_cents = v_price.card_cents, pitch_cents = v_price.pitch_cents, fee_cents = v_price.fee_cents,
            cash_cents = v_price.cash_cents
        where id = v_share.id;
      elsif v_share.status in ('authorized', 'paid') or v_share.payment_method = 'cash' then
        -- Paid (or held, or cash received): back if the pitch part went down.
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' or v_share.payment_method = 'cash' then
          v_credit := v_credit + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  elsif v_seven and v_booking.payment_mode = 'pay_all' then
    -- P2: the booker paid for everyone: the pitch-price difference goes back
    -- to his card (when his payment is taken, if it is only held).
    for v_share in
      select * from public.booking_payment_shares
      where booking_id = p_booking_id and is_booker and status in ('authorized', 'paid')
    loop
      update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
      where id = v_share.id
      returning * into v_share;
      if v_share.status = 'paid' then
        v_credit := v_credit + public.issue_switch_credit(v_share.id);
      end if;
    end loop;
  end if;

  -- Every player is told, with what it means for them (P2: the removed too).
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id
      and (status in ('pending', 'authorized', 'paid', 'covered') or switch_choice = 'remove')
    order by is_booker desc, created_at, id
  loop
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', public.booking_players_per_side(v_booking), public.booking_players_per_side(v_booking)),
      'body', public.switch_notice_body(v_booking, v_share, v_old_capacity),
      'bookingId', v_booking.id,
      'playersPerSide', public.booking_players_per_side(v_booking),
      'creditCents', v_share.switch_credit_cents,
      'removed', v_share.switch_choice = 'remove'));
  end loop;

  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  -- P1a: under the new policy what goes back is refunded (to the card, the
  -- credit that paid, or in cash), never credit. P2: after 7 v 7 -> 5 v 5 on
  -- any booking.
  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', public.booking_players_per_side(v_booking),
                            'capacity', v_booking.capacity,
                            'credit_cents', case when v_booking.no_credit_refunds or v_seven then 0 else v_credit end,
                            'refund_cents', case when v_booking.no_credit_refunds or v_seven then v_credit else 0 end,
                            'removed', v_removed, 'benched', v_benched, 'freed_pitch', v_freed_name);
end;
$$;

-- ---- What the booking screen shows -------------------------------------------

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's changes
-- marked. For a 7 v 7 on a combination (P2) it also says:
--   extras_needed      how many players the booker marks (those above 10)
--   extra_players      the players he can mark (the booker only): each with
--                      what he gets back if removed (refund_cents, by card or
--                      credit; cash_back_cents, handed back) or held_cents
--                      (a hold that is released)
--   money_by_benched   for each number benched (0 to extras_needed): the
--                      players left and each player's change in pitch part
--                      (money refund / extra / none, each_cents and the
--                      booker's booker_money / booker_cents)
--   new_price_cents, kept_pitch, freed_pitch
-- The app picks the row for the number benched; it works nothing out.
CREATE OR REPLACE FUNCTION public.booking_switch_info(p_booking_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_to integer;
  v_now integer;
  v_then integer;
  v_booker_now integer;
  v_booker_then integer;
  -- P2
  v_kept_pitch uuid;
  v_freed_pitch uuid;
  v_price integer;
  v_refusal text;
  v_spots integer;
  v_extras integer;
  v_rows jsonb := '[]'::jsonb;
  v_b integer;
  v_cap integer;
  v_each integer;
  v_booker integer;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.format not in ('5-a-side', '7-a-side') or v_booking.booking_type = 'counter'
     or v_booking.payment_mode is null or v_booking.payment_mode = 'gipedo_pano' then
    return null;
  end if;
  if v_booking.switched_at is not null then
    return jsonb_build_object('switched', true, 'switched_at', v_booking.switched_at, 'can_switch', false,
                              'refusal', 'already_switched', 'to_players_per_side', null);
  end if;

  -- P2: a 7 v 7 on two 5-a-side pitches combined, whole pitch (a half pitch
  -- is P2b); nothing for one that can never switch.
  if v_booking.format = '7-a-side' then
    select p.kept_pitch_id, p.freed_pitch_id into v_kept_pitch, v_freed_pitch from public.switch_seven_pitches(v_booking) p;
    if v_booking.booking_kind = 'half' or v_booking.capacity <> 14 or v_kept_pitch is null then
      return null;
    end if;
    v_price := public.slot_price_cents(v_booking.venue_id, v_booking.booking_day, v_booking.start_time,
                                       v_booking.end_time, '5-a-side');
    v_refusal := public.switch_refusal(v_booking, p_uid, 5);
    v_spots := public.booking_spots_taken(v_booking.id);
    v_extras := greatest(v_spots - 10, 0);
    if v_price is not null and v_booking.amount_cents > 0 then
      for v_b in 0 .. v_extras loop
        v_cap := greatest(10, v_spots - v_extras + v_b);
        if v_booking.payment_mode = 'pay_all' then
          v_each := 0;
          v_booker := v_price - v_booking.amount_cents;
        else
          v_each := (public.money_share(v_price, v_cap, v_booking.payment_mode, false, false, 'card')).pitch_cents
                    - (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, false, false, 'card')).pitch_cents;
          v_booker := (public.money_share(v_price, v_cap, v_booking.payment_mode, true, false, 'card')).pitch_cents
                      - (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, true, false, 'card')).pitch_cents;
        end if;
        v_rows := v_rows || jsonb_build_array(jsonb_build_object(
          'benched', v_b,
          'players', v_cap,
          'money', case when v_each < 0 then 'refund' when v_each > 0 then 'extra' else 'none' end,
          'each_cents', abs(v_each),
          'booker_money', case when v_booker < 0 then 'refund' when v_booker > 0 then 'extra' else 'none' end,
          'booker_cents', abs(v_booker)));
      end loop;
    end if;
    return jsonb_build_object(
      'switched', false,
      'switched_at', null,
      'from_players_per_side', 7,
      'to_players_per_side', 5,
      'refusal', v_refusal,
      'can_switch', v_refusal is null,
      'closes_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff(),
      'money', coalesce(v_rows -> 0 ->> 'money', 'none'),
      'each_cents', coalesce((v_rows -> 0 ->> 'each_cents')::integer, 0),
      'booker_cents', coalesce((v_rows -> 0 ->> 'booker_cents')::integer, 0),
      'pay_all', v_booking.payment_mode = 'pay_all',
      'extras_needed', v_extras,
      'extra_players', case when v_booking.created_by = p_uid and v_extras > 0 then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'share_id', s.id,
                 'name', public.profile_display_name(s.profile_id),
                 'refund_cents', case when s.status = 'paid' then s.amount_cents + s.credit_cents else 0 end,
                 'held_cents', case when s.status = 'authorized' then s.amount_cents + s.credit_cents else 0 end,
                 'cash_back_cents', case when s.payment_method = 'cash' and s.cash_received_at is not null
                                         then coalesce((select sum(m.venue_cents) from public.money_ledger m
                                                        where m.share_id = s.id and m.kind = 'cash_received'), 0)::integer
                                         else 0 end)
               order by s.created_at desc, s.id)
        from public.booking_payment_shares s
        where s.booking_id = v_booking.id and not s.is_booker
          and s.status in ('pending', 'authorized', 'paid', 'covered')), '[]'::jsonb)
        else '[]'::jsonb end,
      'money_by_benched', v_rows,
      'new_price_cents', v_price,
      'kept_pitch', (select name from public.pitches where id = v_kept_pitch),
      'freed_pitch', (select name from public.pitches where id = v_freed_pitch));
  end if;

  v_to := case when v_booking.capacity / 2 = 5 then 6 else 5 end;
  if v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') and v_booking.amount_cents > 0 then
    v_now := (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, false, false, 'card')).pitch_cents;
    v_then := (public.money_share(v_booking.amount_cents, v_to * 2, v_booking.payment_mode, false, false, 'card')).pitch_cents;
    v_booker_now := (public.money_share(v_booking.amount_cents, v_booking.capacity, v_booking.payment_mode, true, false, 'card')).pitch_cents;
    v_booker_then := (public.money_share(v_booking.amount_cents, v_to * 2, v_booking.payment_mode, true, false, 'card')).pitch_cents;
  end if;
  return jsonb_build_object(
    'switched', false,
    'switched_at', null,
    'to_players_per_side', v_to,
    'refusal', public.switch_refusal(v_booking, p_uid, v_to),
    'can_switch', public.switch_refusal(v_booking, p_uid, v_to) is null,
    'closes_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_refund_cutoff(),
    -- 'credit' (each paid player gets credit), 'extra' (each paid player pays
    -- more after the match) or 'none' (pay-all, free). P1a: 'refund' instead
    -- of 'credit' under the 7 December policy (back to the card, the credit
    -- that paid, or in cash).
    'money', case when v_now is null then 'none'
                  when v_then < v_now and v_booking.no_credit_refunds then 'refund'
                  when v_then < v_now then 'credit' else 'extra' end,
    'each_cents', abs(v_now - v_then),
    'booker_cents', abs(v_booker_now - v_booker_then));
end;
$function$;

-- ---- Re-created with players per side, the venue's fee, the refusal, and
-- ---- ticked cash after a switch ----------------------------------------------

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's change marked.
CREATE OR REPLACE FUNCTION public.booking_detail_modes(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_venue public.venues;
  v_me public.booking_payment_shares;
  v_is_booker boolean;
  v_kickoff timestamptz;
  v_refunds_stop timestamptz;
  v_active boolean;
  v_free_until timestamptz;
  v_next jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null
     or not (v_booking.created_by = v_uid
             or exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = v_uid)) then
    raise exception 'booking_not_found';
  end if;
  -- A walk-in or phone booking is never an app booking.
  if v_booking.booking_type = 'counter' then
    raise exception 'counter_booking';
  end if;
  select * into v_venue from public.venues where id = v_booking.venue_id;
  select * into v_me from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = v_uid
  order by (status not in ('cancelled', 'refunded')) desc, created_at desc
  limit 1;
  v_is_booker := v_booking.created_by = v_uid;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_refunds_stop := v_kickoff - make_interval(hours => v_booking.refund_cutoff_hours);
  v_active := v_booking.status <> 'cancelled' and now() < v_kickoff;

  if v_me.status = 'authorized' and v_me.capture_due_at > now() then
    v_free_until := v_me.capture_due_at;
  end if;
  if v_active then
    if v_free_until is not null and v_free_until < v_refunds_stop then
      v_next := jsonb_build_object('kind', 'free_hour_ends', 'at', v_free_until);
    elsif now() < v_refunds_stop then
      v_next := jsonb_build_object('kind', 'refunds_stop', 'at', v_refunds_stop);
    end if;
  end if;

  return jsonb_build_object(
    'booking', jsonb_build_object(
      'id', v_booking.id, 'status', v_booking.status, 'booking_day', v_booking.booking_day,
      'start_time', v_booking.start_time, 'end_time', v_booking.end_time, 'format', v_booking.format,
      'capacity', v_booking.capacity,
      -- P2: benched players don't make it 6 v 6.
      'players_per_side', public.booking_players_per_side(v_booking),
      'payment_mode', v_booking.payment_mode,
      'kickoff_at', v_kickoff,
      'ends_at', public.booking_ends_at(v_booking.booking_day, v_booking.end_time),
      'refunds_stop_at', v_refunds_stop,
      -- P1a: the cancellation policy this booking was made with.
      'refund_cutoff_hours', v_booking.refund_cutoff_hours,
      'cancel_fee_cents', v_booking.cancel_fee_cents,
      'no_credit_refunds', v_booking.no_credit_refunds,
      'payment_window_ends_at', case when v_booking.status = 'pending_payment'
                                     then public.booking_payment_window_ends_at(v_booking) end),
    'venue', jsonb_build_object(
      'id', v_venue.id, 'name', v_venue.name, 'city', v_venue.city, 'address', v_venue.address,
      'google_maps_link', v_venue.google_maps_link,
      'photo_path', (select p.storage_path from public.venue_photos p where p.venue_id = v_venue.id
                     order by p.pitch_id nulls first, p.sort_order, p.storage_path limit 1)),
    'is_booker', v_is_booker,
    'me', case when v_me.id is null then null else jsonb_build_object(
      'share_id', v_me.id, 'status', v_me.status, 'payment_method', v_me.payment_method,
      'amount_cents', v_me.amount_cents, 'pitch_cents', v_me.pitch_cents, 'fee_cents', v_me.fee_cents,
      'cash_cents', v_me.cash_cents, 'free_until', v_free_until) end,
    'roster', coalesce((
      select jsonb_agg(jsonb_build_object(
               'share_id', s.id,
               'profile_id', s.profile_id,
               'name', public.profile_display_name(s.profile_id),
               'username', p.username,
               'is_booker', s.is_booker,
               'is_me', s.profile_id = v_uid,
               'state', case
                          when s.status = 'covered' then 'covered'
                          when s.status = 'pending' then 'unpaid'
                          when s.payment_method = 'cash' and s.cash_received_at is not null then 'cash_paid'
                          when s.payment_method = 'cash' then 'cash'
                          else 'in_app' end,
               'amount_cents', case when v_is_booker or s.profile_id = v_uid then s.amount_cents end,
               'cash_cents', case when v_is_booker or s.profile_id = v_uid then s.cash_cents end)
             order by s.is_booker desc, s.created_at, s.id)
      from public.booking_payment_shares s
      left join public.profiles p on p.id = s.profile_id
      where s.booking_id = p_booking_id and s.status not in ('cancelled', 'refunded')), '[]'::jsonb),
    'next_cutoff', v_next,
    'can_cancel', jsonb_build_object(
      'my_spot', v_active and v_me.id is not null and v_me.status not in ('cancelled', 'refunded')
                 and not (v_me.is_booker and v_booking.payment_mode = 'pay_all'),
      'whole_team', v_active and v_is_booker)
  );
end;
$function$;

-- As in 20261125140000_pay_s13b_match_sides.sql, with P2's changes marked.
CREATE OR REPLACE FUNCTION public.create_match_for_booking(p_booking_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_match public.matches;
  v_kickoff timestamptz;
  v_ends timestamptz;
  v_friendly public.friendly_matches;
  v_post_team uuid;
  v_team_a uuid;
  v_team_b uuid;
  v_label_a text := 'Bibs';
  v_label_b text := 'Non-bibs';
  v_captain_a uuid;
  v_captain_b uuid;
  v_side_a_team uuid;
  v_side_b_team uuid;
  v_cancelled_at timestamptz;
  -- S13B: Booking v2 sides.
  v_bside_a public.booking_sides;
  v_bside_b public.booking_sides;
  v_two_captains boolean := false;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  if not found then
    raise exception 'booking_not_found';
  end if;
  if v_booking.booking_type in ('owner_block', 'counter') then
    raise exception 'not_a_game';
  end if;

  select * into v_match from public.matches where booking_id = p_booking_id for update;

  if v_booking.status = 'cancelled' then
    if v_match.id is null then
      raise exception 'booking_not_confirmed';
    end if;
    -- When the whole booking was cancelled; now if that isn't recorded.
    select min(c.cancelled_at) into v_cancelled_at
    from public.booking_cancellations c
    where c.booking_id = p_booking_id and c.scope <> 'my_spot';
    if v_match.status in ('scheduled', 'played') and coalesce(v_cancelled_at, now()) < v_match.ends_at then
      update public.matches set status = 'void' where id = v_match.id;
    end if;
    return v_match.id;
  end if;

  if v_booking.status is distinct from 'confirmed' then
    if v_match.id is not null then
      return v_match.id;
    end if;
    raise exception 'booking_not_confirmed';
  end if;

  -- Closed, or past kickoff: nothing changes (no error).
  if v_match.id is not null and (v_match.status not in ('scheduled', 'played') or now() >= v_match.kickoff_at) then
    return v_match.id;
  end if;

  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_ends := public.booking_kickoff_at(v_booking.booking_day, v_booking.end_time);
  if v_ends <= v_kickoff then
    v_ends := v_ends + interval '1 day';  -- ends at or after midnight
  end if;

  v_captain_a := v_booking.created_by;

  -- A named game: the booking's squad post led to a friendly match.
  select fm.id, sp.team_id into v_friendly.id, v_post_team
  from public.squad_posts sp
  join public.friendly_matches fm on fm.squad_post_id = sp.id
  where sp.venue_booking_id = p_booking_id
    and coalesce(fm.status, '') <> 'cancelled'
    and fm.home_team_id is not null and fm.away_team_id is not null
  order by fm.id
  limit 1;

  if v_friendly.id is not null then
    select * into v_friendly from public.friendly_matches where id = v_friendly.id;
    -- The booker's team is side a.
    v_team_a := case
      when v_booking.team_id in (v_friendly.home_team_id, v_friendly.away_team_id) then v_booking.team_id
      when v_post_team in (v_friendly.home_team_id, v_friendly.away_team_id) then v_post_team
      when exists (select 1 from public.team_members tm
                   where tm.team_id = v_friendly.away_team_id and tm.profile_id = v_booking.created_by)
           and not exists (select 1 from public.team_members tm
                           where tm.team_id = v_friendly.home_team_id and tm.profile_id = v_booking.created_by)
        then v_friendly.away_team_id
      else v_friendly.home_team_id
    end;
    v_team_b := case when v_team_a = v_friendly.home_team_id then v_friendly.away_team_id else v_friendly.home_team_id end;
    v_label_a := coalesce((select t.name from public.teams t where t.id = v_team_a), v_label_a);
    v_label_b := coalesce((select t.name from public.teams t where t.id = v_team_b), v_label_b);
    v_captain_b := (select tm.profile_id from public.team_members tm
                    where tm.team_id = v_team_b and tm.role = 'captain'
                    order by tm.joined_at, tm.id limit 1);
  else
    -- S13B: a half pitch whose side B has its own captain is a game between
    -- two captains. The same captain on both halves ("Pay the whole pitch
    -- and play") stays a pickup.
    select * into v_bside_a from public.booking_sides
    where booking_id = p_booking_id and side = 'a' and left_at is null;
    select * into v_bside_b from public.booking_sides
    where booking_id = p_booking_id and side = 'b' and left_at is null;
    if v_bside_b.booking_id is not null
       and v_bside_b.captain_id is distinct from coalesce(v_bside_a.captain_id, v_booking.created_by) then
      v_two_captains := true;
      v_captain_a := coalesce(v_bside_a.captain_id, v_booking.created_by);
      v_captain_b := v_bside_b.captain_id;
      v_team_a := v_bside_a.team_id;
      v_team_b := v_bside_b.team_id;
      v_label_a := coalesce((select t.name from public.teams t where t.id = v_team_a), v_label_a);
      v_label_b := coalesce((select t.name from public.teams t where t.id = v_team_b), v_label_b);
    end if;
  end if;

  if v_match.id is not null then
    update public.matches
    set kickoff_at = v_kickoff,
        ends_at = v_ends,
        result_deadline_at = v_ends + interval '24 hours',
        venue_id = v_booking.venue_id,
        format = v_booking.format,
        players_per_side = greatest(public.booking_players_per_side(v_booking), 1)  -- P2
    where id = v_match.id
    returning * into v_match;

    -- Decision 1b.1: the friendly was agreed after the match was made.
    if v_match.kind = 'pickup' and v_friendly.id is not null and v_match.status = 'scheduled'
       and not exists (select 1 from public.match_result_submissions r where r.match_id = v_match.id) then
      update public.matches
      set kind = 'named', friendly_match_id = v_friendly.id
      where id = v_match.id
      returning * into v_match;

      update public.match_sides ms
      set team_id = v.team_id, label = v.label, captain_profile_id = v.captain
      from (values ('a', v_team_a, v_label_a, v_booking.created_by),
                   ('b', v_team_b, v_label_b, v_captain_b)) as v(side, team_id, label, captain)
      where ms.match_id = v_match.id and ms.side = v.side;
    end if;

    -- S13B: side B joined, changed or left a half pitch before kickoff (the
    -- early return above keeps everything as it is from kickoff on).
    if v_friendly.id is null and v_match.friendly_match_id is null and v_match.status = 'scheduled' then
      if v_two_captains then
        update public.matches set kind = 'named' where id = v_match.id;
        v_match.kind := 'named';
        update public.match_sides ms
        set team_id = v.team_id, label = v.label, captain_profile_id = v.captain
        from (values ('a', v_team_a, v_label_a, v_captain_a),
                     ('b', v_team_b, v_label_b, v_captain_b)) as v(side, team_id, label, captain)
        where ms.match_id = v_match.id and ms.side = v.side;
      elsif v_match.kind = 'named' then
        -- Side B left (or is the same captain now): back to a pickup.
        update public.matches set kind = 'pickup' where id = v_match.id;
        v_match.kind := 'pickup';
        update public.match_sides ms
        set team_id = null,
            label = case ms.side when 'a' then 'Bibs' else 'Non-bibs' end,
            captain_profile_id = case ms.side when 'a' then v_captain_a end
        where ms.match_id = v_match.id;
        update public.match_players mp set side = null
        where mp.match_id = v_match.id and mp.profile_id is distinct from v_captain_a;
      end if;
    end if;
  else
    insert into public.matches (booking_id, venue_id, friendly_match_id, kind, format, players_per_side,
                                kickoff_at, ends_at, result_deadline_at)
    values (p_booking_id, v_booking.venue_id, v_friendly.id,
            case when v_friendly.id is not null or v_two_captains then 'named' else 'pickup' end, v_booking.format,
            greatest(public.booking_players_per_side(v_booking), 1) /* P2 */, v_kickoff, v_ends, v_ends + interval '24 hours')
    returning * into v_match;

    insert into public.match_sides (match_id, side, team_id, label, captain_profile_id)
    values
      (v_match.id, 'a', v_team_a, v_label_a, v_captain_a),
      (v_match.id, 'b', v_team_b, v_label_b, v_captain_b);

    insert into public.match_check_in_codes (match_id, code)
    values (v_match.id, encode(extensions.gen_random_bytes(16), 'hex'));
  end if;

  select ms.team_id into v_side_a_team from public.match_sides ms where ms.match_id = v_match.id and ms.side = 'a';
  select ms.team_id into v_side_b_team from public.match_sides ms where ms.match_id = v_match.id and ms.side = 'b';

  if v_match.kind = 'named' and v_match.friendly_match_id is null and v_two_captains then
    -- S13B: two captains on a half pitch. Each spot holder plays on the side
    -- of the half they joined.
    insert into public.match_players (match_id, profile_id, share_id, side)
    select v_match.id, s.profile_id, s.id, case when s.side = 'b' then 'b' else 'a' end
    from public.booking_payment_shares s
    where s.booking_id = p_booking_id
      and s.status in ('pending', 'authorized', 'paid', 'covered')
    on conflict (match_id, profile_id) where profile_id is not null
    do update set side = excluded.side, share_id = excluded.share_id, left_at = null;
  elsif v_match.kind = 'named' then
    -- Named roster (decision 1b.1): spot holders, then side b's team
    -- members without a spot. Sides are set on every call.
    insert into public.match_players (match_id, profile_id, share_id, side)
    select v_match.id, r.profile_id, r.share_id, r.side
    from (
      select s.profile_id, s.id as share_id,
             case
               when s.profile_id <> v_booking.created_by
                and exists (select 1 from public.team_members tm
                            where tm.team_id = v_side_b_team and tm.profile_id = s.profile_id)
                and not exists (select 1 from public.team_members tm
                                where tm.team_id = v_side_a_team and tm.profile_id = s.profile_id)
                 then 'b'
               else 'a'
             end as side
      from public.booking_payment_shares s
      where s.booking_id = p_booking_id
        and s.status in ('pending', 'authorized', 'paid', 'covered')
      union all
      select distinct tm.profile_id, null::uuid, 'b'
      from public.team_members tm
      where tm.team_id = v_side_b_team
        and tm.profile_id is not null
        and not exists (select 1 from public.booking_payment_shares s
                        where s.booking_id = p_booking_id and s.profile_id = tm.profile_id
                          and s.status in ('pending', 'authorized', 'paid', 'covered'))
    ) r
    on conflict (match_id, profile_id) where profile_id is not null
    do update set side = excluded.side, share_id = excluded.share_id, left_at = null;
  else
    -- Pickup roster: the booker is on Bibs and the others choose.
    insert into public.match_players (match_id, profile_id, share_id, side)
    select v_match.id, s.profile_id, s.id,
           case when s.profile_id = v_captain_a then 'a' end
    from public.booking_payment_shares s
    where s.booking_id = p_booking_id
      and s.status in ('pending', 'authorized', 'paid', 'covered')
    on conflict (match_id, profile_id) where profile_id is not null
    do update set share_id = excluded.share_id, left_at = null;
  end if;

  -- Anyone who no longer holds a spot (and, in a named game, isn't on side
  -- b's team) has left.
  update public.match_players mp
  set left_at = now()
  where mp.match_id = v_match.id
    and mp.profile_id is not null
    and mp.left_at is null
    and not exists (
      select 1 from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.profile_id = mp.profile_id
        and s.status in ('pending', 'authorized', 'paid', 'covered')
    )
    and not (v_match.kind = 'named' and exists (
      select 1 from public.team_members tm where tm.team_id = v_side_b_team and tm.profile_id = mp.profile_id
    ));

  return v_match.id;
end;
$function$;

-- As in 20261205085622_pay_f1_fees.sql, with P2's change marked.
create or replace function public.venue_app_fee_players(p_booking public.venue_bookings)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Only spots whose pitch money is in the venue's payout through Futty
  -- (Panos, 5 December): card players who paid (by card or venue credit), a
  -- late drop-out whose share was kept (forfeited), and a spot left unpaid
  -- that the booker's guarantee covered (responsible mode: its collection
  -- item 'covered' and the guarantee collected). Not a spot that became the
  -- player's own debt to the venue (each pays own spot), even once he pays
  -- it; not cash players (Panos, "for cash, don't take money from the
  -- venue"); not drop-outs refunded or credited.
  v_paid constant text[] := array['authorized', 'paid', 'forfeited'];
begin
  if p_booking.id is null or p_booking.booking_type <> 'user_booking' or p_booking.status <> 'confirmed'
     or p_booking.venue_fee_per_player_cents = 0 then
    return 0;
  end if;

  -- Losers pay: the holds pay for every spot.
  if p_booking.losers_pay or p_booking.payment_mode = 'gipedo_pano' then
    return p_booking.capacity;
  end if;

  -- A half pitch, side by side: a side paying for everyone counts the
  -- spots it paid for (the other half the booker paid is a side B of his).
  if p_booking.booking_kind = 'half' then
    return coalesce((
      select sum(case
                   when sd.payment_mode in ('pay_all', 'gipedo_pano') then sd.players
                   else (select count(*) from public.booking_payment_shares s
                         where s.booking_id = p_booking.id and s.side = sd.side
                           and s.payment_method = 'card'
                           and (s.status = any (v_paid) or public.venue_app_fee_covered(s.id)))
                 end)
      from public.booking_sides sd
      where sd.booking_id = p_booking.id and sd.left_at is null), 0)::integer;
  end if;

  -- A whole pitch the booker paid for everyone: the players he paid for
  -- (kept when the booking is switched 5 v 5 / 6 v 6).
  if p_booking.payment_mode = 'pay_all' then
    -- P2 (Panos, 8 December): after 7 v 7 -> 5 v 5, the players left.
    return case when p_booking.booked_amount_cents is not null then p_booking.capacity
                else coalesce(p_booking.booked_capacity, p_booking.capacity) end;
  end if;

  return (select count(*) from public.booking_payment_shares s
          where s.booking_id = p_booking.id and s.payment_method = 'card'
            and (s.status = any (v_paid) or public.venue_app_fee_covered(s.id)))::integer;
end;
$$;

-- As in 20261123014011_pay_b1b_half_pitch.sql, with P2's changes marked.
create or replace function public.switch_refusal(
  p_booking public.venue_bookings,
  p_uid uuid,
  p_players_per_side integer
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
begin
  if p_uid is null then
    return 'not_authenticated';
  end if;
  if p_players_per_side is null or p_players_per_side not in (5, 6) then
    return 'invalid_players_per_side';
  end if;
  if p_booking.id is null then
    return 'booking_not_found';
  end if;
  if p_booking.created_by is distinct from p_uid then
    return 'not_booker';
  end if;
  if p_booking.booking_type = 'counter' or p_booking.payment_mode is null or p_booking.payment_mode = 'gipedo_pano'
     or p_booking.booking_kind = 'half'  -- B1b: a half pitch never switches to 6 v 6
     -- P2: 7 v 7 -> 5 v 5 too (on a combination, below).
     or p_booking.format not in ('5-a-side', '7-a-side')
     or (p_booking.format = '7-a-side' and (p_booking.capacity <> 14 or p_players_per_side <> 5)) then
    return 'not_switchable';
  end if;
  if p_booking.status = 'cancelled' then
    return 'booking_cancelled';
  end if;
  if p_booking.status <> 'confirmed' then
    return 'booking_not_confirmed';
  end if;
  if p_booking.switched_at is not null then
    return 'already_switched';
  end if;
  if p_booking.capacity = p_players_per_side * 2 then
    return 'already_that_format';
  end if;
  -- P2: a 7 v 7 goes to 5 v 5 only, on two 5-a-side pitches combined, at a
  -- slot the venue has a 5-a-side price for.
  if p_booking.format = '7-a-side' then
    if (public.switch_seven_pitches(p_booking)).kept_pitch_id is null
       or public.slot_price_cents(p_booking.venue_id, p_booking.booking_day, p_booking.start_time, p_booking.end_time,
                                  '5-a-side') is null then
      return 'not_switchable';
    end if;
  end if;
  if now() > public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - public.rule_refund_cutoff() then
    return 'switch_closed';
  end if;
  if p_players_per_side * 2 > p_booking.capacity and p_booking.format = '5-a-side' then
    select * into v_venue from public.venues where id = p_booking.venue_id;
    if not v_venue.allows_6v6_on_5s or exists (
         select 1 from public.booking_pitches bp join public.pitches p on p.id = bp.pitch_id
         where bp.booking_id = p_booking.id and p.size <> '5-a-side') then
      return 'six_a_side_not_allowed';
    end if;
  end if;
  -- P6e audit: every spot taken, app players and accepted venue players
  -- (booking_spots_taken), not only shares. For a booking that can switch it
  -- counts the same shares as before ('expired' is Gipedo only, refused above).
  -- P2: a 7 v 7's extra players are marked Bench or Remove instead.
  if p_booking.format = '5-a-side' and public.booking_spots_taken(p_booking.id) > p_players_per_side * 2 then
    return 'too_many_players';
  end if;
  return null;
end;
$$;

-- As in 20261208120005_pay_cancel_policy_functions.sql, with P2's change marked.
CREATE OR REPLACE FUNCTION public.cancellation_plan_modes(p_booking_id uuid, p_scope text, p_profile_id uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_kickoff timestamptz;
  v_own public.booking_payment_shares;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_late_team boolean;
  v_lines jsonb := '[]'::jsonb;
  v_has_money boolean;
  v_value integer;
  v_paid integer;
  v_card_taken boolean;
  v_window text;
  v_action text;
  v_kept integer;
  v_credit integer;
  v_refund integer;
  v_capture boolean;
  v_keep_unit integer;
  v_taken integer;
  v_fee jsonb := null;
  v_cash integer;
  v_cash_back integer;
  v_cash_credit integer;
  v_cash_share public.booking_payment_shares;
  v_cash_window text;
  v_switch_back integer;
  v_switch_new integer;
  v_card_left integer;
  v_credit_left integer;
  v_side public.booking_sides;                 -- B1c: on a half pitch, the side its captain cancels
  v_both boolean := false;                     -- B1c: he captains both sides (he paid the whole pitch)
  v_lone boolean := true;                      -- B1c: no other side left, so the booking goes
  v_team_players integer;                      -- B1c: the players a "pay for everyone" payment covered
  v_other public.booking_other_half_payments;  -- B1c: "Pay the whole pitch and play"
  v_captain_window text;
  v_new boolean;                               -- P1a: the booking is under the 7 December policy
  v_cutoff interval;                           -- P1a: the booking's own cutoff
  v_kept_card integer;                         -- P1a: the fee kept from the card part
  v_cash_kept integer;                         -- P1a: the fee kept from ticked cash
begin
  if p_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_scope is null or p_scope not in ('my_spot', 'whole_team', 'venue') then
    raise exception 'invalid_scope';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;
  if v_booking.payment_mode is null then
    raise exception 'legacy_booking';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'already_cancelled';
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  if p_at >= v_kickoff then
    raise exception 'booking_started';
  end if;

  -- B1c: on a half pitch each captain is the booker of his own half: his
  -- "whole team" is his side (both sides, once he paid the whole pitch).
  if v_booking.booking_kind = 'half' and p_scope = 'whole_team' then
    select * into v_side from public.booking_sides
    where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null
    order by side limit 1;
    if v_side.booking_id is null then
      raise exception 'not_your_booking';
    end if;
    v_both := (select count(*) from public.booking_sides
               where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null) = 2;
    v_lone := v_both or (select count(*) from public.booking_sides
                         where booking_id = p_booking_id and left_at is null) = 1;
  end if;
  if p_scope = 'whole_team' and v_booking.created_by is distinct from p_profile_id and v_side.booking_id is null then
    raise exception 'not_your_booking';
  end if;
  if p_scope = 'venue' and not exists (
    select 1 from public.venues where id = v_booking.venue_id and owner_profile_id = p_profile_id
  ) then
    raise exception 'not_your_venue';
  end if;
  if p_scope = 'my_spot' then
    select * into v_own from public.booking_payment_shares
    where booking_id = p_booking_id and profile_id = p_profile_id
      and status in ('pending', 'authorized', 'paid', 'covered');
    if v_own.id is null then
      raise exception 'not_in_booking';
    end if;
    if v_own.is_booker and v_booking.payment_mode = 'pay_all' then
      raise exception 'use_whole_team';
    end if;
    -- B1c: a captain whose side paid for everyone cancels his side.
    if v_booking.booking_kind = 'half' and exists (
         select 1 from public.booking_sides s
         where s.booking_id = p_booking_id and s.captain_id = p_profile_id and s.payment_mode = 'pay_all' and s.left_at is null) then
      raise exception 'use_whole_team';
    end if;
  end if;

  -- P1a: the booking's own cutoff and fee, and its policy.
  v_new := v_booking.no_credit_refunds;
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_late_team := p_at > v_kickoff - v_cutoff;
  v_keep_unit := v_booking.cancel_fee_cents;
  -- €1 for each player a "pay for everyone" payment covered: the booking's,
  -- or on a half pitch the captain's side's (B1c). One for a player's spot.
  v_team_players := case
    when v_side.booking_id is not null then case when v_side.payment_mode = 'pay_all' then v_side.players else 1 end
    when v_booking.booking_kind = 'half' then 1
    when v_booking.payment_mode = 'pay_all' then coalesce(v_booking.booked_capacity, v_booking.capacity)
    else 1 end;

  for v_share in
    select s.* from public.booking_payment_shares s
    where s.booking_id = p_booking_id
      and (s.status in ('pending', 'authorized', 'paid', 'covered')
           -- Q1: forfeited by a late cancellation of the player's own spot
           -- (not the €1 of a middle-window one).
           or (p_scope = 'venue' and s.status = 'forfeited'
               and exists (select 1 from public.booking_cancellation_lines l
                           where l.share_id = s.id and l."window" = 'late')))
      and (p_scope <> 'my_spot' or s.id = v_own.id)
      and (v_side.booking_id is null or v_both or s.side = v_side.side)
    order by s.is_booker desc, s.created_at, s.id
  loop
    v_kept := 0;
    v_credit := 0;
    v_refund := 0;
    v_capture := false;
    v_window := null;
    -- P12: what a switch to more players already gave back is not the
    -- player's any more. Its credit came back to the credit that paid for
    -- the share first; the rest came out of the card part (or the cash).
    v_switch_back := case when v_share.switch_credit_issued_at is not null then v_share.switch_credit_back_cents else 0 end;
    v_switch_new := case when v_share.switch_credit_issued_at is not null
                         then v_share.switch_credit_cents - v_share.switch_credit_back_cents else 0 end;
    v_card_left := v_share.amount_cents - case when v_share.payment_method = 'card' then v_switch_new else 0 end;
    v_credit_left := v_share.credit_cents - v_switch_back;

    if v_share.status = 'forfeited' then
      v_card_taken := v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null
        and exists (select 1 from public.money_ledger m
                    where m.kind = 'capture' and m.stripe_id = v_share.stripe_payment_intent_id);
      v_window := 'venue';
      if v_share.amount_cents > 0 and v_share.stripe_payment_intent_id is not null and not v_card_taken then
        -- The card part was never taken: whatever hold is left is released.
        v_paid := v_share.amount_cents;
        v_value := v_paid + v_credit_left;
        v_action := 'release';
      else
        v_paid := case when v_card_taken then v_card_left else 0 end;
        v_value := v_paid + v_credit_left;
        -- P1a: under the new policy back at once, with no choice.
        v_action := case when v_value = 0 then 'none' when v_new then 'refund' else 'refund_choice' end;
        if v_value = 0 then
          v_window := null;
        end if;
      end if;
      v_refund := v_value;
      v_has_money := v_value > 0;
    else
      v_has_money := v_share.status in ('authorized', 'paid') and v_share.amount_cents + v_share.credit_cents > 0;
      v_value := case when v_has_money then v_card_left + v_credit_left else 0 end;
      v_paid := case when v_has_money then v_card_left else 0 end;

      if not v_has_money then
        v_action := case when v_share.stripe_payment_intent_id is not null and v_share.status = 'pending'
                         then 'release' else 'none' end;
      elsif p_scope = 'venue' then
        v_window := 'venue';
        v_action := case when v_share.status = 'authorized' then 'release' when v_new then 'refund' else 'refund_choice' end;
        v_refund := v_value;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        v_window := public.cancellation_window(v_share, v_kickoff, p_at);
        if v_window = 'free' then
          v_action := 'release';
          v_refund := v_value;
        elsif v_window = 'middle' and v_new then
          -- P1a: the fee is kept from the card part first, then the credit;
          -- the rest of the card part goes back to the card, the rest of the
          -- credit to the credit it came from.
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_kept_card := least(v_kept, v_paid);
          v_refund := v_paid - v_kept_card;
          v_credit := v_credit_left - (v_kept - v_kept_card);
          v_action := case when v_refund + v_credit > 0 then 'keep_and_refund' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        elsif v_window = 'middle' then
          v_kept := least(v_value, v_keep_unit * v_team_players);
          v_credit := v_value - v_kept;
          v_action := case when v_credit > 0 then 'keep_and_credit' else 'keep' end;
          v_capture := v_share.status = 'authorized';
        else
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        end if;
      else
        v_window := 'other';
        if v_late_team then
          v_action := 'keep';
          v_kept := v_value;
          v_capture := v_share.status = 'authorized';
        elsif v_share.status = 'authorized' then
          v_action := 'release';
          v_refund := v_value;
        else
          v_action := case when v_new then 'refund' else 'refund_choice' end;   -- P1a
          v_refund := v_value;
        end if;
      end if;
    end if;

    -- Ticked cash (decided 13 November, Dimitris; for Panos to confirm)
    -- follows the cancellation rules as if it had been paid by card, beside
    -- the card amounts above, which alone reach Stripe: it goes back where a
    -- card player gets money back (the venue cancelling, a cancel in the
    -- free hour, a whole-team cancel more than 6 hours before kickoff); in
    -- the middle window the €1 is kept over card and cash together and the
    -- rest of the cash becomes credit at the venue; a late cancel keeps it.
    v_cash := coalesce((select sum(m.venue_cents) from public.money_ledger m
                        where m.share_id = v_share.id and m.kind = 'cash_received'), 0)
              -- P1a: under the new policy the switch's cash went back as a
              -- reversing cash_received row, already in the sum.
              -- P2: after 7 v 7 -> 5 v 5 too, on any booking.
              - case when v_share.payment_method = 'cash' and not v_new and v_booking.booked_amount_cents is null
                     then v_switch_new else 0 end;
    v_cash_back := 0;
    v_cash_credit := 0;
    v_cash_kept := 0;
    if v_cash > 0 then
      if p_scope = 'venue' then
        v_cash_back := v_cash;
      elsif p_scope = 'my_spot' or v_share.is_booker or v_share.profile_id = v_side.captain_id then
        -- The window a card player who paid then would be in; with nothing
        -- paid in the app, the cash is the payment.
        v_cash_share := v_share;
        if v_cash_share.held_at is null and v_cash_share.paid_at is null then
          v_cash_share.held_at := v_cash_share.cash_received_at;
          v_cash_share.capture_due_at := null;
        end if;
        v_cash_window := public.cancellation_window(v_cash_share, v_kickoff, p_at);
        if v_cash_window = 'free' then
          v_cash_back := v_cash;
        elsif v_cash_window = 'middle' and v_new then
          -- P1a (Panos, 7 December): the fee comes from the card first, then
          -- the cash; the venue owes Futty what it kept from the cash, and
          -- hands the rest back in cash.
          v_cash_kept := least(v_cash, greatest(least(v_value + v_cash, v_keep_unit * v_team_players) - v_kept, 0));
          v_cash_back := v_cash - v_cash_kept;
          if v_cash_back > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_refund';
          end if;
        elsif v_cash_window = 'middle' then
          v_cash_credit := v_cash - (least(v_value + v_cash,
                                           v_keep_unit * v_team_players)
                                     - v_kept);
          if v_cash_credit > 0 and v_action in ('keep', 'none') then
            v_action := 'keep_and_credit';
          end if;
        end if;
        v_window := coalesce(v_window, v_cash_window);
      elsif not v_late_team then
        v_cash_back := v_cash;
      end if;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'share_id', v_share.id,
      'guarantee_id', null,
      'profile_id', v_share.profile_id,
      'is_booker', v_share.is_booker,
      'window', v_window,
      'action', v_action,
      'paid_cents', v_paid,
      'fee_cents', case when v_paid > 0 then coalesce(v_share.fee_cents, 0) else 0 end,
      'credit_used_cents', case when v_has_money then v_credit_left else 0 end,
      'value_cents', v_value,
      'kept_cents', v_kept,
      'credit_cents', v_credit,
      'refund_cents', v_refund,
      'needs_capture', v_capture,
      'stripe_intent_id', v_share.stripe_payment_intent_id,
      'cash_cents', v_cash,
      'cash_back_cents', v_cash_back,
      'cash_credit_cents', v_cash_credit,
      'cash_kept_cents', v_cash_kept
    ));
  end loop;

  -- B1c: a booking can have a guarantee per captain; a captain cancelling
  -- his side releases his own.
  if p_scope <> 'my_spot' then
    for v_guarantee in
      select * from public.booking_guarantees
      where booking_id = p_booking_id and status <> 'cancelled'
        and (v_side.booking_id is null or profile_id = v_side.captain_id)
      order by created_at, id
    loop
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', v_guarantee.id, 'profile_id', v_guarantee.profile_id, 'is_booker', true,
        'window', null, 'action', 'release', 'paid_cents', 0, 'fee_cents', 0, 'credit_used_cents', 0,
        'value_cents', 0, 'kept_cents', 0, 'credit_cents', 0, 'refund_cents', 0, 'needs_capture', false,
        'stripe_intent_id', v_guarantee.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0));
    end loop;
  end if;

  -- B1c: after "Pay the whole pitch and play", his two payments are one
  -- "pay for everyone" booking (decided 23 November): the other half
  -- follows his first payment's window, €1 for each of its players kept in
  -- the middle window and the rest credit at the venue.
  if v_side.booking_id is not null then
    select * into v_other from public.booking_other_half_payments
    where booking_id = p_booking_id and profile_id = p_profile_id and status = 'paid';
    if v_other.id is not null then
      select public.cancellation_window(s, v_kickoff, p_at) into v_captain_window
      from public.booking_payment_shares s where s.booking_id = p_booking_id and s.profile_id = p_profile_id;
      v_kept := case v_captain_window
        when 'free' then 0
        when 'middle' then least(v_other.amount_cents, v_keep_unit * (v_booking.capacity / 2))
        else v_other.amount_cents end;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'share_id', null, 'guarantee_id', null, 'other_half_id', v_other.id, 'profile_id', p_profile_id, 'is_booker', true,
        'window', v_captain_window,
        -- P1a: under the new policy the card gets it back, never credit.
        'action', case
          when v_captain_window = 'free' then case when v_new then 'refund' else 'refund_choice' end
          when v_captain_window = 'middle' and v_other.amount_cents > v_kept
            then case when v_new then 'keep_and_refund' else 'keep_and_credit' end
          else 'keep' end,
        'paid_cents', v_other.amount_cents, 'fee_cents', v_other.fee_cents, 'credit_used_cents', 0,
        'value_cents', v_other.amount_cents, 'kept_cents', v_kept,
        'credit_cents', case when v_captain_window = 'middle' and not v_new then v_other.amount_cents - v_kept else 0 end,
        'refund_cents', case when v_captain_window = 'free' then v_other.amount_cents
                             when v_captain_window = 'middle' and v_new then v_other.amount_cents - v_kept
                             else 0 end,
        'needs_capture', false, 'stripe_intent_id', v_other.stripe_payment_intent_id,
        'cash_cents', 0, 'cash_back_cents', 0, 'cash_credit_cents', 0, 'cash_kept_cents', 0));
    end if;
  end if;

  -- B1c: on a half pitch, his side's players and his own charge.
  if p_scope = 'whole_team' and coalesce(v_side.payment_mode, v_booking.payment_mode) <> 'pay_all' and not v_late_team then
    select count(*) into v_taken from public.booking_payment_shares
    where booking_id = p_booking_id and not is_booker and status = 'paid' and amount_cents > 0
      and (v_side.booking_id is null or (profile_id <> v_side.captain_id and (v_both or side = v_side.side)));
    if v_taken > 0 then
      v_fee := jsonb_build_object('profile_id', coalesce(v_side.captain_id, v_booking.created_by), 'players', v_taken,
                                  'amount_cents', v_keep_unit * v_taken);   -- P1a: the booking's fee
    end if;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id,
    'scope', p_scope,
    'payment_mode', v_booking.payment_mode,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - v_cutoff,   -- P1a: the booking's cutoff
    'cancels_booking', p_scope <> 'my_spot' and v_lone,
    'side', v_side.side,
    'lines', v_lines,
    'booker_fee', v_fee,
    'quote', md5(jsonb_build_object('booking_id', p_booking_id, 'scope', p_scope, 'lines', v_lines,
                                    'booker_fee', v_fee)::text)
  );
end;
$function$;

-- ---- Who may call what ----------------------------------------------------------

revoke all on function public.booking_players_per_side(public.venue_bookings) from public, anon, authenticated;
revoke all on function public.switch_seven_pitches(public.venue_bookings) from public, anon, authenticated;
revoke all on function public.switch_remove_share(uuid, uuid) from public, anon, authenticated;
revoke all on function public.switch_players_per_side(uuid, integer, jsonb) from public, anon;
grant execute on function public.booking_players_per_side(public.venue_bookings) to service_role;
grant execute on function public.switch_seven_pitches(public.venue_bookings) to service_role;
grant execute on function public.switch_remove_share(uuid, uuid) to service_role;
grant execute on function public.switch_players_per_side(uuid, integer, jsonb) to authenticated, service_role;
