-- Players never see the name "Gipedo Pano" (Panos, 16 December): it is
-- "Losers pay" / «Πληρώνουν οι χαμένοι», as the rest of the app says. The
-- app and pushes already build these notifications from lib/i18n (N4c); this
-- changes the English body each function still stores on the row. The
-- functions are as they stand after 20261215124343, with only that name
-- changed. Internal names (functions, columns, mode values) stay.

CREATE OR REPLACE FUNCTION public.gipedo_cancel_booking(p_booking_id uuid, p_body text, p_values jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'body', format('Your Losers pay game at %s is cancelled. %s', public.booking_label(v_booking), p_body),
      'bookingId', p_booking_id
    -- N4c-1e: the caller's variant and values for p_body, and the booking label's.
    ) || case when p_values ? 'variant'
              then jsonb_build_object('words', 'values') || p_values || public.booking_label_values(v_booking)
              else '{}'::jsonb end);
  end loop;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.gipedo_no_opponent_due()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'body', format('Nobody has taken on your Losers pay game at %s. Play it as a normal booking for %s, or cancel '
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
$function$

;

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
      'body', format('%s pulled out of your Losers pay game at %s less than ' || public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours)) || ' before kickoff, so they pay the '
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
      'body', format('%s pulled out of your Losers pay game at %s. Your hold stays and your post is open again.',
                     coalesce(v_team, 'The other team'), public.booking_label(v_booking)),
      'bookingId', p_booking_id,
      -- N4c-1d: the variant and values the words are built from.
      'words', 'values', 'variant', 'reopened', 'team', coalesce(v_team, 'The other team')
    ) || public.booking_label_values(v_booking) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
  end if;
  return jsonb_build_object('result', 'pulled_out', 'cents', (v_quote ->> 'cents')::integer);
end;
$function$

;

CREATE OR REPLACE FUNCTION public.gipedo_settlement_done(p_settlement_id uuid, p_outcome text, p_amount_cents integer DEFAULT NULL::integer, p_stripe_fee_cents integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_name := 'Losers pay';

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
$function$

;

CREATE OR REPLACE FUNCTION public.gipedo_withdraw_offer(p_post_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_post public.squad_posts;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_team text;
  v_reopened boolean;
  v_next text;
begin
  select * into v_post from public.squad_posts where id = p_post_id for update;
  if v_post.id is null or v_post.status <> 'matched' then
    return false;
  end if;
  select * into v_booking from public.venue_bookings where id = v_post.venue_booking_id for update;
  select * into v_share from public.booking_payment_shares
  where booking_id = v_booking.id and gipedo_side = 'b' and status = 'pending' for update;
  if v_share.id is null then
    return false;
  end if;

  update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
  if v_share.stripe_payment_intent_id is not null then
    insert into public.money_releases (booking_id, share_id, stripe_intent_id, reason)
    values (v_booking.id, v_share.id, v_share.stripe_payment_intent_id, 'gipedo_offer_' || p_reason)
    on conflict (stripe_intent_id) where status = 'pending' do nothing;
  end if;
  update public.friendly_matches set status = 'cancelled'
  where squad_post_id = p_post_id and coalesce(status, '') <> 'cancelled';
  select name into v_team from public.teams where id = v_post.matched_team_id;
  v_reopened := now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - public.rule_gipedo_opponent_lead();
  update public.squad_posts
  set status = case when v_reopened then 'open' else 'closed' end,
      matched_team_id = null
  where id = p_post_id;
  perform public.booking_match_drop_friendly(v_booking.id);

  v_next := case when v_reopened then 'so your post is open again.'
                 else 'It''s less than ' || public.rule_duration_words(public.rule_gipedo_opponent_lead()) || ' to kickoff, so the post stays closed and you''ll be asked how to play it.' end;
  perform public.send_notification(v_booking.created_by, 'gipedo_opponent_left', jsonb_build_object(
    'title', case when p_reason = 'withdrawn' then 'Your opponent withdrew' else 'Your opponent didn''t confirm' end,
    'body', case when p_reason = 'withdrawn'
                 then format('%s withdrew their offer for your Losers pay game at %s, %s',
                             coalesce(v_team, 'The other team'), public.booking_label(v_booking), v_next)
                 else format('%s didn''t place their hold within ' || public.rule_duration_words(public.rule_payment_window()) || ' for your Losers pay game at %s, %s',
                             coalesce(v_team, 'The other team'), public.booking_label(v_booking), v_next) end,
    'bookingId', v_booking.id,
    'reason', p_reason,
    -- N4c-1d: the reason and v_next make the variant; the values the words are built from.
    'words', 'values',
    'variant', case when p_reason = 'withdrawn' then 'withdrawn' else 'not_confirmed' end
               || case when v_reopened then '_reopened' else '_closed' end,
    'team', coalesce(v_team, 'The other team'),
    'window_minutes', public.rule_duration_minutes(public.rule_payment_window()),
    'lead_minutes', public.rule_duration_minutes(public.rule_gipedo_opponent_lead()))
  || public.booking_label_values(v_booking)
  || public.notice_ids(null, v_post.matched_team_id));
  return true;
end;
$function$

;

