-- P1a: the venue cancellation policy (docs/specs/13-payments-bookings.md,
-- "Venue cancellation policy (decided by Panos, 7 December)"): the
-- functions. The tables are in 20261207213338_pay_cancel_policy_schema.sql.
--
-- Every refund timing and every fee now comes from the booking itself
-- (venue_bookings.refund_cutoff_hours, cancel_fee_cents), never from
-- app_rules: the refund windows, the "this booking is non-refundable" notice
-- and immediate capture (and so the end of the free hour), and pulling out of
-- a half pitch or Losers pay early or late. The timings that aren't refunds
-- stay on app_rules' 6 hours (Panos, 7 December): the no-opponent choice
-- and its reminder, switching 5 v 5 <-> 6 v 6, the short-game notice
-- (booking_no_opponent_*, my_no_opponent_choices, plan_other_half_payment,
-- gipedo_no_opponent_*, gipedo_auto_cancel_due, booking_switch_info,
-- switch_refusal, send_short_game_warnings: unchanged).
--
-- On a booking under the new policy (no_credit_refunds) nothing becomes
-- venue credit: the card part goes back to the card as a refund, a part paid
-- with credit goes back to the credit it came from (keeping its expiry,
-- latest-expiring first), the fee is kept from the card part first. Bookings
-- made before it are untouched: every old-policy branch below is the latest
-- definition as it was.
--
-- Each function is re-created from its latest definition; the PR lists the
-- migration each one comes from and the diff.

-- ---- The booking's cutoff ------------------------------------------------------

-- A booking's refund cutoff as an interval.
create or replace function public.booking_refund_cutoff(p_booking_id uuid)
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select make_interval(hours => b.refund_cutoff_hours) from public.venue_bookings b where b.id = p_booking_id;
$$;

revoke all on function public.booking_refund_cutoff(uuid) from public, anon, authenticated;
grant execute on function public.booking_refund_cutoff(uuid) to service_role;

-- The free hour ends p_held_at + the free hour, or at the cutoff if that
-- comes first (it replaces the version without a cutoff).
create or replace function public.money_capture_due_at(p_held_at timestamptz, p_kickoff timestamptz, p_cutoff interval)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select least(p_held_at + public.rule_capture_delay(), p_kickoff - p_cutoff);
$$;

-- Paid inside the cutoff: taken at once and never refunded. Exactly at the
-- cutoff is still before it.
create or replace function public.money_is_non_refundable(p_paid_at timestamptz, p_kickoff timestamptz, p_cutoff interval)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_paid_at > p_kickoff - p_cutoff;
$$;

revoke all on function public.money_capture_due_at(timestamptz, timestamptz, interval) from public, anon, authenticated;
revoke all on function public.money_is_non_refundable(timestamptz, timestamptz, interval) from public, anon, authenticated;
grant execute on function public.money_capture_due_at(timestamptz, timestamptz, interval) to service_role;
grant execute on function public.money_is_non_refundable(timestamptz, timestamptz, interval) to service_role;

-- As in 20261115190000_pay_app_rules.sql, with the booking's cutoff.
CREATE OR REPLACE FUNCTION public.cancellation_window(p_share booking_payment_shares, p_kickoff timestamp with time zone, p_at timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_paid_at timestamptz := coalesce(p_share.held_at, p_share.paid_at);
  v_cutoff interval := public.booking_refund_cutoff(p_share.booking_id);   -- P1a
begin
  -- Paid inside the booking's cutoff: taken at once, no free hour, ever.
  if p_share.capture_method = 'immediate'
     or (v_paid_at is not null and public.money_is_non_refundable(v_paid_at, p_kickoff, v_cutoff)) then
    return 'late';
  end if;
  if p_at > p_kickoff - v_cutoff then
    return 'late';
  end if;
  if p_at < coalesce(p_share.capture_due_at, public.money_capture_due_at(v_paid_at, p_kickoff, v_cutoff)) then
    return 'free';
  end if;
  return 'middle';
end;
$function$;

-- ---- The venue's cutoff --------------------------------------------------------

-- Staff of a venue choose when refunds stop there: one of
-- app_rules.refund_cutoff_choices (6, 12 or 24 hours). Applies to bookings
-- made afterwards; each booking keeps its own.
create or replace function public.set_venue_refund_cutoff(p_venue_id uuid, p_hours integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_venue_id is null or not public.is_venue_staff(p_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  if p_hours is null or not (p_hours = any ((select r.refund_cutoff_choices from public.app_rules r where r.id)::integer[])) then
    raise exception 'invalid_refund_cutoff';
  end if;
  update public.venues set refund_cutoff_hours = p_hours where id = p_venue_id;
  return p_hours;
end;
$$;

revoke all on function public.set_venue_refund_cutoff(uuid, integer) from public, anon;
grant execute on function public.set_venue_refund_cutoff(uuid, integer) to authenticated, service_role;

-- What a player is told before booking (venue page, search, checkout): as in
-- 20261115190000_pay_app_rules.sql, now for a booking made today: the
-- default cutoff, €0.50, and the choices a venue has. With p_venue_id, that
-- venue's cutoff.
CREATE OR REPLACE FUNCTION public.cancellation_terms()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('fee_cents', r.cancel_fee_cents, 'free_minutes', r.free_cancel_minutes,
                            'refund_cutoff_hours', r.refund_cutoff_default_hours,
                            'refund_cutoff_choices', to_jsonb(r.refund_cutoff_choices),
                            'no_credit_refunds', true)
  from public.app_rules r where r.id;
$function$;

create or replace function public.cancellation_terms(p_venue_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.cancellation_terms()
         || jsonb_build_object('refund_cutoff_hours',
              coalesce((select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id),
                       (select r.refund_cutoff_default_hours from public.app_rules r where r.id)));
$$;

revoke all on function public.cancellation_terms(uuid) from public, anon;
grant execute on function public.cancellation_terms(uuid) to authenticated, service_role;

-- ---- What comes back, in words ---------------------------------------------------

-- P1a: one sentence for money going back under the new policy, the same in
-- every notice: "You get €6.45 back to your card.", with the credit that
-- paid for it and ticked cash the venue hands back.
create or replace function public.cancellation_refund_words(p_card_cents integer, p_credit_cents integer,
                                                            p_cash_cents integer, p_venue_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws(' ',
    case
      when coalesce(p_card_cents, 0) > 0 and coalesce(p_credit_cents, 0) > 0 then
        format('You get %s back: %s to your card and %s to your credit at %s.',
               public.money_format_euros(p_card_cents + p_credit_cents), public.money_format_euros(p_card_cents),
               public.money_format_euros(p_credit_cents), p_venue_name)
      when coalesce(p_card_cents, 0) > 0 then format('You get %s back to your card.', public.money_format_euros(p_card_cents))
      when coalesce(p_credit_cents, 0) > 0 then
        format('You get %s back to your credit at %s.', public.money_format_euros(p_credit_cents), p_venue_name)
    end,
    case when coalesce(p_cash_cents, 0) > 0 then
      format('%s hands back %s in cash.', p_venue_name, public.money_format_euros(p_cash_cents)) end);
$$;

revoke all on function public.cancellation_refund_words(integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.cancellation_refund_words(integer, integer, integer, text) to service_role;

-- P1a: a line's kind of work. keep_and_refund is taken first if it was
-- only held (outcome 'captured' once it is), then refunded.
create or replace function public.cancellation_line_kind(p_line public.booking_cancellation_lines)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_line.action = 'release' then 'release'
    when p_line.action = 'refund_choice' then 'refund'
    when p_line.action = 'refund' then 'refund_part'
    when p_line.action = 'keep_and_refund' and (not p_line.needs_capture or p_line.outcome = 'captured') then 'refund_part'
    else 'capture' end;
$$;

-- P1a: what the work moves: a card refund's amount, or what is captured.
create or replace function public.cancellation_line_amount(p_line public.booking_cancellation_lines)
returns integer
language sql
stable
set search_path = ''
as $$
  select case public.cancellation_line_kind(p_line)
    when 'refund_part' then case when p_line.action = 'refund' then p_line.paid_cents else p_line.refund_cents end
    else p_line.paid_cents end;
$$;

revoke all on function public.cancellation_line_kind(public.booking_cancellation_lines) from public, anon, authenticated;
revoke all on function public.cancellation_line_amount(public.booking_cancellation_lines) from public, anon, authenticated;
grant execute on function public.cancellation_line_kind(public.booking_cancellation_lines) to service_role;
grant execute on function public.cancellation_line_amount(public.booking_cancellation_lines) to service_role;

-- ---- The work a cancellation leaves ------------------------------------------------

-- As in 20261109180842_pay_cancellations_work.sql, with P1a's kinds:
--   refund_part  a refund of part of a card payment, under the new policy:
--                all of it after the booker or venue cancelled (refund), or
--                the card part above the fee in window 2 (keep_and_refund,
--                once a held share was taken). The amount is the line's.
-- A refund line is due at once (no choice to wait for), so cancel-booking
-- does it straight away too.
CREATE OR REPLACE FUNCTION public.cancellation_work(p_cancellation_id uuid)
 RETURNS TABLE(line_id uuid, kind text, booking_id uuid, share_id uuid, guarantee_id uuid, stripe_intent_id text, amount_cents integer, reason text, attempts integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.id,
         public.cancellation_line_kind(l),
         l.booking_id, l.share_id, l.guarantee_id, l.stripe_intent_id, public.cancellation_line_amount(l), l.reason, l.attempts
  from public.booking_cancellation_lines l
  where l.work = 'pending'
    and case when p_cancellation_id is null then l.next_attempt_at <= now()
             else l.cancellation_id = p_cancellation_id and l.action <> 'refund_choice' end
  order by l.next_attempt_at, l.id;
$function$;

CREATE OR REPLACE FUNCTION public.cancellation_line_work(p_line_id uuid)
 RETURNS TABLE(line_id uuid, kind text, booking_id uuid, share_id uuid, guarantee_id uuid, stripe_intent_id text, amount_cents integer, reason text, attempts integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.id,
         public.cancellation_line_kind(l),
         l.booking_id, l.share_id, l.guarantee_id, l.stripe_intent_id, public.cancellation_line_amount(l), l.reason, l.attempts
  from public.booking_cancellation_lines l
  where l.id = p_line_id and l.work = 'pending';
$function$;

-- P1a: a window-2 cancel under the new policy, once its card part is
-- taken: what was paid with credit goes back to the credit it came from
-- (above any part of the fee kept from it), Futty keeps the fee (the
-- venue's part of it moves to Futty), the fee kept from ticked cash is owed
-- by the venue. The card part above the fee is refunded by the Edge
-- Function (cancellation_line_card_refunded). Nothing ever becomes credit.
-- As cancellation_issue_credit (20261113223420_pay_dashboard_guards.sql)
-- without issue_venue_credit. Once per line (its ledger refs).
create or replace function public.cancellation_settle_refund_line(p_line public.booking_cancellation_lines)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kept_card integer := least(p_line.kept_cents, p_line.paid_cents);
  v_kept_credit integer := p_line.kept_cents - least(p_line.kept_cents, p_line.paid_cents);
  v_back integer;
begin
  if p_line."window" <> 'middle' then
    return;
  end if;
  v_back := p_line.credit_used_cents - v_kept_credit;
  if v_back > 0 and p_line.share_id is not null then
    perform public.return_share_credit_part(p_line.share_id, v_back, 'cancelled_credit_back');
  end if;
  perform public.record_money_transfer(p_line.booking_id, p_line.share_id, p_line.kept_cents - p_line.fee_cents,
    'cancel-kept-' || p_line.id, p_line.reason);
  if p_line.cash_kept_cents > 0 then
    insert into public.venue_payables (venue_id, booking_id, share_id, amount_cents, reason)
    values (p_line.venue_id, p_line.booking_id, p_line.share_id, p_line.cash_kept_cents, 'cancel_fee_from_cash')
    on conflict (share_id, reason) do nothing;
    if found then
      perform public.record_ledger_entry(p_line.booking_id, p_line.share_id, null, 'venue_payable', p_line.cash_kept_cents,
        'cancel-fee-cash-' || p_line.id, 'cancel_fee_from_cash', -p_line.cash_kept_cents, p_line.cash_kept_cents, 0);
    end if;
  end if;
end;
$$;

revoke all on function public.cancellation_settle_refund_line(public.booking_cancellation_lines) from public, anon, authenticated;
grant execute on function public.cancellation_settle_refund_line(public.booking_cancellation_lines) to service_role;

-- P1a: the part of ticked cash the venue hands back (cancellation_plan's
-- cash_back_cents when part of the fee was kept from the cash): a reversing
-- cash_received row for that much, once per share.
create or replace function public.reverse_cash_received_part(p_share_id uuid, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.money_ledger;
begin
  select * into v_row from public.money_ledger where kind = 'cash_received' and ref = 'cash:' || p_share_id;
  if v_row.id is null or p_amount_cents is null or p_amount_cents <= 0 then
    return false;
  end if;
  if p_amount_cents > v_row.amount_cents then
    raise exception 'more_than_received';
  end if;
  return public.record_ledger_entry(v_row.booking_id, p_share_id, null, 'cash_received', p_amount_cents,
                                    'cash_reversal:' || p_share_id, 'cash_returned', -p_amount_cents, 0, 0);
end;
$$;

revoke all on function public.reverse_cash_received_part(uuid, integer) from public, anon, authenticated;
grant execute on function public.reverse_cash_received_part(uuid, integer) to service_role;

-- As in 20261113223420_pay_dashboard_guards.sql; P1a: never for a booking
-- under the new policy (no cancellation gives credit there).
CREATE OR REPLACE FUNCTION public.cancellation_issue_credit(p_line booking_cancellation_lines, p_scope text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_kept_card integer := least(p_line.kept_cents, p_line.paid_cents);
  v_kept_credit integer := p_line.kept_cents - least(p_line.kept_cents, p_line.paid_cents);
  v_new integer;
  v_back integer;
begin
  if (select b.no_credit_refunds from public.venue_bookings b where b.id = p_line.booking_id) then
    raise exception 'new_policy_no_credit';
  end if;
  if p_line."window" <> 'middle' then
    return;
  end if;
  -- With the credit from ticked cash (cancellation_plan's cash_credit_cents):
  -- one credit per share, as issue_venue_credit keeps one per share and source.
  v_new := p_line.paid_cents - v_kept_card + p_line.cash_credit_cents;
  v_back := p_line.credit_used_cents - v_kept_credit;
  if v_new > 0 then
    perform public.issue_venue_credit(p_line.profile_id, p_line.venue_id, v_new,
      case p_scope when 'my_spot' then 'player_cancelled' when 'whole_team' then 'booking_cancelled' else 'venue_cancelled' end,
      p_line.booking_id, p_line.share_id);
  end if;
  if v_back > 0 then
    perform public.return_share_credit_part(p_line.share_id, v_back, 'cancelled_credit_back');
  end if;
  perform public.record_money_transfer(p_line.booking_id, p_line.share_id, p_line.kept_cents - p_line.fee_cents,
    'cancel-kept-' || p_line.id, p_line.reason);
end;
$function$;

-- As in 20261109180842_pay_cancellations_work.sql. P1a: a keep_and_refund
-- line taken first: settled as above, and still pending for its refund
-- (outcome 'captured') when there is card money to give back.
CREATE OR REPLACE FUNCTION public.cancellation_line_captured(p_line_id uuid, p_amount_cents integer, p_stripe_fee_cents integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.booking_cancellation_lines;
  v_share public.booking_payment_shares;
  v_scope text;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is null or v_line.action not in ('keep', 'keep_and_credit', 'keep_and_refund') or not v_line.needs_capture then
    raise exception 'line_not_found';
  end if;
  if v_line.work = 'done' or v_line.outcome = 'captured' then
    return false;
  end if;
  select * into v_share from public.booking_payment_shares where id = v_line.share_id;
  if p_amount_cents is distinct from v_line.paid_cents then
    raise exception 'amount_mismatch';
  end if;
  perform public.record_intent_capture(v_line.booking_id, v_line.share_id, null, v_line.stripe_intent_id, p_amount_cents,
                                       v_share.fee_cents, p_stripe_fee_cents, 'cancellation_taken');
  if (select b.no_credit_refunds from public.venue_bookings b where b.id = v_line.booking_id) then
    perform public.cancellation_settle_refund_line(v_line);
  else
    select scope into v_scope from public.booking_cancellations where id = v_line.cancellation_id;
    perform public.cancellation_issue_credit(v_line, v_scope);
  end if;
  if v_line.action = 'keep_and_refund' and v_line.refund_cents > 0 then
    update public.booking_cancellation_lines
    set outcome = 'captured', next_attempt_at = now(), attempts = 0, last_error = null
    where id = p_line_id;
  else
    update public.booking_cancellation_lines
    set work = 'done', outcome = 'captured', done_at = now(), last_error = null
    where id = p_line_id;
  end if;
  return true;
end;
$function$;

-- As in 20261110124905_pay_cancellations_fixes.sql. P1a: under the new
-- policy a keep_and_refund line whose hold is gone keeps the fee from the
-- credit that paid, as before, and gives the rest of it back.
CREATE OR REPLACE FUNCTION public.cancellation_line_not_taken(p_line_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.booking_cancellation_lines;
  v_kept integer;
  v_back integer := 0;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is null or v_line.action not in ('keep', 'keep_and_credit', 'keep_and_refund') or not v_line.needs_capture then
    raise exception 'line_not_found';
  end if;
  if v_line.work <> 'pending' or v_line.outcome = 'captured' then
    return false;
  end if;
  if v_line."window" = 'middle' then
    v_kept := least(v_line.credit_used_cents, v_line.kept_cents);
    v_back := public.return_share_credit_part(v_line.share_id, v_line.credit_used_cents - v_kept, 'card_not_taken');
    -- Futty's fee comes out of the credit money the venue holds.
    perform public.record_money_transfer(v_line.booking_id, v_line.share_id, v_kept,
      'cancel-kept-' || v_line.id, v_line.reason);
  else
    v_kept := v_line.credit_used_cents;
  end if;
  update public.booking_cancellation_lines
  set paid_cents = 0, fee_cents = 0, value_cents = v_line.credit_used_cents, kept_cents = v_kept,
      credit_cents = v_back, refund_cents = 0,
      work = 'done', outcome = 'not_taken', done_at = now(), last_error = null
  where id = p_line_id;
  return true;
end;
$function$;

-- As in 20261110124905_pay_cancellations_fixes.sql. P1a: a refund line
-- (new policy) has no choice to wait for.
CREATE OR REPLACE FUNCTION public.cancellation_claim_refund(p_line_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.booking_cancellation_lines;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is null or v_line.action not in ('refund_choice', 'refund') or v_line.work <> 'pending'
     or v_line.choice = 'credit'
     or (v_line.action = 'refund_choice' and v_line.choice is null and now() < v_line.choose_by) then
    return false;
  end if;
  update public.booking_cancellation_lines set choice = 'card', chosen_at = coalesce(chosen_at, now())
  where id = p_line_id;
  return true;
end;
$function$;

-- As in 20261109180842_pay_cancellations_work.sql; P1a: also a refund line.
CREATE OR REPLACE FUNCTION public.cancellation_line_refunded(p_line_id uuid, p_outcome text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.booking_cancellation_lines;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is null or v_line.action not in ('refund_choice', 'refund') then
    raise exception 'line_not_found';
  end if;
  if v_line.work = 'done' then
    return false;
  end if;
  update public.booking_payment_shares set status = 'refunded' where id = v_line.share_id and status = 'refund_due';
  perform public.cancellation_venue_payable(v_line);
  update public.booking_cancellation_lines
  set work = 'done', outcome = p_outcome, choice = coalesce(choice, 'card'), done_at = now(), last_error = null
  where id = p_line_id;
  return true;
end;
$function$;

-- P1a: the Edge Function refunded part (or all) of a line's card payment,
-- with p_refund_id (key cancel-refund-<line id>): recorded in the ledger
-- with the line's reason, and the line finished. A refund line's share is
-- refunded (any credit that paid for it goes back, the venue owes Stripe's
-- fee if it cancelled); a keep_and_refund line was settled already. Once.
create or replace function public.cancellation_line_card_refunded(p_line_id uuid, p_refund_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.booking_cancellation_lines;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is null or v_line.action not in ('refund', 'keep_and_refund') then
    raise exception 'line_not_found';
  end if;
  if v_line.work = 'done' then
    return false;
  end if;
  if public.cancellation_line_kind(v_line) <> 'refund_part' then
    raise exception 'not_taken_yet';
  end if;
  if p_amount_cents is distinct from public.cancellation_line_amount(v_line) then
    raise exception 'amount_mismatch';
  end if;
  if p_amount_cents > 0 then
    perform public.record_intent_refund(v_line.stripe_intent_id, p_refund_id, p_amount_cents, v_line.reason);
  end if;
  if v_line.action = 'refund' then
    perform public.cancellation_claim_refund(p_line_id);
    return public.cancellation_line_refunded(p_line_id, case when p_amount_cents > 0 then 'refunded' else 'nothing' end);
  end if;
  update public.booking_cancellation_lines
  set work = 'done', outcome = 'refunded', done_at = now(), last_error = null
  where id = p_line_id;
  return true;
end;
$$;

revoke all on function public.cancellation_line_card_refunded(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.cancellation_line_card_refunded(uuid, text, integer) to service_role;

-- As in 20261110124905_pay_cancellations_fixes.sql. P1a: a booking under
-- the new policy has no card-or-credit choice.
CREATE OR REPLACE FUNCTION public.choose_cancellation_refund(p_line_id uuid, p_profile_id uuid, p_choice text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.booking_cancellation_lines;
  v_scope text;
begin
  select * into v_line from public.booking_cancellation_lines where id = p_line_id for update;
  if v_line.id is not null and (v_line.action = 'refund'
       or (select b.no_credit_refunds from public.venue_bookings b where b.id = v_line.booking_id)) then
    raise exception 'no_refund_choice';
  end if;
  if v_line.id is null or v_line.action <> 'refund_choice' then
    raise exception 'refund_not_found';
  end if;
  if p_choice is null or p_choice not in ('card', 'credit') then
    raise exception 'invalid_choice';
  end if;
  if v_line.profile_id is distinct from p_profile_id then
    raise exception 'not_your_refund';
  end if;
  if v_line.choice is not null or v_line.work = 'done' then
    raise exception 'already_chosen';
  end if;
  if now() >= v_line.choose_by then
    raise exception 'choice_closed';
  end if;

  if p_choice = 'card' then
    update public.booking_cancellation_lines set choice = 'card', chosen_at = now(), next_attempt_at = now()
    where id = p_line_id;
    return jsonb_build_object('result', 'refund', 'line_id', p_line_id, 'refund_cents', v_line.refund_cents);
  end if;

  select scope into v_scope from public.booking_cancellations where id = v_line.cancellation_id;
  update public.booking_payment_shares set status = 'credited' where id = v_line.share_id and status = 'refund_due';
  perform public.return_share_credit(v_line.share_id, 'chose_credit');
  if v_line.paid_cents > 0 then
    perform public.issue_venue_credit(v_line.profile_id, v_line.venue_id, v_line.paid_cents,
      case v_scope when 'venue' then 'venue_cancelled' else 'booking_cancelled' end,
      v_line.booking_id, v_line.share_id);
    perform public.record_money_transfer(v_line.booking_id, v_line.share_id, -v_line.fee_cents,
      'chose-credit-fee-' || v_line.id, 'chose_credit');
  end if;
  perform public.cancellation_venue_payable(v_line);
  update public.booking_cancellation_lines
  set choice = 'credit', chosen_at = now(), work = 'done', outcome = 'credited', done_at = now()
  where id = p_line_id;
  return jsonb_build_object('result', 'credited', 'line_id', p_line_id, 'credit_cents', v_line.refund_cents);
end;
$function$;

-- ---- Cash to hand back -------------------------------------------------------------

-- P1a: ticked cash the venue still has to hand back, for its staff: the
-- player's name and the amount, until they tick it.
create or replace function public.venue_cash_to_hand_back(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_venue_id is null or not public.is_venue_staff(p_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', h.id, 'booking_id', h.booking_id, 'share_id', h.share_id, 'profile_id', h.profile_id,
             'player_name', coalesce(nullif(trim(p.full_name), ''), p.username, 'Player'),
             'amount_cents', h.amount_cents, 'reason', h.reason, 'created_at', h.created_at,
             'booking_day', b.booking_day, 'start_time', b.start_time)
           order by h.created_at, h.id)
    from public.venue_cash_hand_backs h
    join public.venue_bookings b on b.id = h.booking_id
    left join public.profiles p on p.id = h.profile_id
    where h.venue_id = p_venue_id and h.handed_back_at is null), '[]'::jsonb);
end;
$$;

revoke all on function public.venue_cash_to_hand_back(uuid) from public, anon;
grant execute on function public.venue_cash_to_hand_back(uuid) to authenticated, service_role;

create or replace function public.mark_cash_handed_back(p_hand_back_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.venue_cash_hand_backs;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_row from public.venue_cash_hand_backs where id = p_hand_back_id for update;
  if v_row.id is null or not public.is_venue_staff(v_row.venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  if v_row.handed_back_at is not null then
    raise exception 'already_handed_back';
  end if;
  update public.venue_cash_hand_backs set handed_back_at = now(), handed_back_by = auth.uid() where id = p_hand_back_id;
  return true;
end;
$$;

revoke all on function public.mark_cash_handed_back(uuid) from public, anon;
grant execute on function public.mark_cash_handed_back(uuid) to authenticated, service_role;

-- ---- What players see: the three moments -------------------------------------------

-- P1a: the three moments for one payment, worked out by the server
-- ("What players see"): free_until (null when there is no free hour left),
-- fee_until (the cutoff: window 2 lasts until then, exactly at it
-- included), what window 2 keeps and what it gives back (to the card, and
-- to the credit that paid). Timestamps only; the app shows them in Cyprus
-- time. p_players: the players a "pay for everyone" payment covers (1 for
-- a player's own share).
create or replace function public.cancellation_moments(
  p_kickoff timestamptz,
  p_cutoff_hours integer,
  p_fee_unit_cents integer,
  p_card_cents integer,
  p_credit_cents integer,
  p_players integer,
  p_free_until timestamptz,
  p_no_credit_refunds boolean
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_fee integer := least(coalesce(p_card_cents, 0) + coalesce(p_credit_cents, 0), p_fee_unit_cents * greatest(p_players, 1));
  v_fee_card integer := least(v_fee, coalesce(p_card_cents, 0));
begin
  return jsonb_build_object(
    'free_until', case when p_free_until > now() then p_free_until end,
    'fee_until', p_kickoff - make_interval(hours => p_cutoff_hours),
    'fee_cents', v_fee,
    'card_back_cents', coalesce(p_card_cents, 0) - v_fee_card,
    'credit_back_cents', coalesce(p_credit_cents, 0) - (v_fee - v_fee_card),
    'refund_cutoff_hours', p_cutoff_hours,
    'no_credit_refunds', p_no_credit_refunds);
end;
$$;

revoke all on function public.cancellation_moments(timestamptz, integer, integer, integer, integer, integer, timestamptz, boolean)
  from public, anon, authenticated;
grant execute on function public.cancellation_moments(timestamptz, integer, integer, integer, integer, integer, timestamptz, boolean)
  to service_role;

-- P1a: the checkout's "If you pay now", for a booking not made yet at
-- p_venue_id: its cutoff and today's fee, free for the free hour from now
-- (until the cutoff), none inside the cutoff. pay_all_* for a booker paying
-- for everyone (p_players).
create or replace function public.cancellation_moments_if_paid_now(p_venue_id uuid, p_kickoff timestamptz,
                                                                   p_share_cents integer, p_pay_all_cents integer,
                                                                   p_players integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hours integer := coalesce((select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id),
                              (select r.refund_cutoff_default_hours from public.app_rules r where r.id));
  v_cutoff interval := make_interval(hours => v_hours);
  v_unit integer := (select r.cancel_fee_cents from public.app_rules r where r.id);
  v_free timestamptz;
  v_all jsonb;
begin
  v_free := case when not public.money_is_non_refundable(now(), p_kickoff, v_cutoff)
                 then public.money_capture_due_at(now(), p_kickoff, v_cutoff) end;
  v_all := public.cancellation_moments(p_kickoff, v_hours, v_unit, p_pay_all_cents, 0, p_players, v_free, true);
  return public.cancellation_moments(p_kickoff, v_hours, v_unit, p_share_cents, 0, 1, v_free, true)
         || jsonb_build_object('pay_all_fee_cents', v_all -> 'fee_cents', 'pay_all_card_back_cents', v_all -> 'card_back_cents');
end;
$$;

revoke all on function public.cancellation_moments_if_paid_now(uuid, timestamptz, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.cancellation_moments_if_paid_now(uuid, timestamptz, integer, integer, integer)
  to service_role;

-- P1a: the calling player's three moments on a booking ("What players
-- see"): from what they paid (card and credit) and when, or, before they
-- pay, what they would pay now. Their whole booking's when they paid for
-- everyone.
create or replace function public.booking_cancellation_moments(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_kickoff timestamptz;
  v_cutoff interval;
  v_paid_at timestamptz;
  v_free timestamptz;
  v_card integer;
  v_credit integer;
  v_players integer := 1;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  select * into v_share from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = auth.uid()
    and status in ('pending', 'authorized', 'paid', 'covered')
  order by is_booker desc limit 1;
  if v_booking.id is null or v_share.id is null then
    raise exception 'not_in_booking';
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  v_cutoff := make_interval(hours => v_booking.refund_cutoff_hours);
  v_paid_at := coalesce(v_share.held_at, v_share.paid_at);
  if v_share.status in ('authorized', 'paid') then
    v_card := v_share.amount_cents;
    v_credit := v_share.credit_cents;
    v_free := case
      when v_share.capture_method = 'immediate' or public.money_is_non_refundable(v_paid_at, v_kickoff, v_cutoff) then null
      else coalesce(v_share.capture_due_at, public.money_capture_due_at(v_paid_at, v_kickoff, v_cutoff)) end;
  else
    -- Not paid yet: if they pay now.
    v_card := coalesce(v_share.pitch_cents, 0) + coalesce(v_share.fee_cents, 0);
    v_credit := 0;
    v_free := case when not public.money_is_non_refundable(now(), v_kickoff, v_cutoff)
                   then public.money_capture_due_at(now(), v_kickoff, v_cutoff) end;
  end if;
  if v_share.is_booker and v_booking.payment_mode = 'pay_all' then
    v_players := coalesce(v_booking.booked_capacity, v_booking.capacity);
  end if;
  return public.cancellation_moments(v_kickoff, v_booking.refund_cutoff_hours, v_booking.cancel_fee_cents,
                                     v_card, v_credit, v_players, v_free, v_booking.no_credit_refunds);
end;
$$;

revoke all on function public.booking_cancellation_moments(uuid) from public, anon;
grant execute on function public.booking_cancellation_moments(uuid) to authenticated, service_role;

-- ---- Re-created from their latest definitions -----------------------------------

-- As in 20261123200000_pay_b1c_cancel_per_side.sql, with P1a's changes marked.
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
              - case when v_share.payment_method = 'cash' and not v_new then v_switch_new else 0 end;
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
$function$


;

-- As in 20261124202257_pay_b1c_cancel_both_sides.sql, with P1a's changes marked.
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
    loop
      perform public.send_notification(v_profile, 'booking_spot_released', jsonb_build_object(
        'title', 'A spot opened up',
        'body', format('A player dropped out of your game at %s on %s at %s. Invite someone to fill the spot.',
                       v_venue_name, to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'bookingId', p_booking_id
      ));
    end loop;
  else
    v_who := case when p_scope = 'venue' then v_venue_name
                  when v_booking.booking_kind = 'half' then 'Your captain' else 'The booker' end;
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
      ));
    end loop;
  end if;

  return v_plan || jsonb_build_object('cancellation_id', v_cancellation_id, 'fee_id', v_fee_id);
end;
$function$


;

-- As in 20261207125223_pay_credit_refunds.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.share_payment_plan(p_share booking_payment_shares, p_profile_id uuid, p_method text, p_accept_non_refundable boolean, p_use_credit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_amounts record;
  v_paid record;
  v_available integer;
  v_credit integer := 0;
  v_fee integer;
  v_credit_fee integer := 0;  -- R7a: the part of the fee paid from credit
  v_card integer;
  v_non_refundable boolean := false;
  v_needs_card boolean := false;
  v_customer text;
  v_hold boolean := p_share.gipedo_side is not null;
  v_side public.booking_sides;  -- B1b
  v_mode text;                  -- B1b: the share's way to pay (its side's, on a half pitch)
begin
  if p_share.id is null then
    raise exception 'share_not_found';
  end if;
  if p_share.profile_id is distinct from p_profile_id then
    raise exception 'not_your_share';
  end if;
  if p_share.status <> 'pending' then
    raise exception 'share_not_pending';
  end if;
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  if public.venue_is_demo(v_booking.venue_id) then
    raise exception 'demo_not_available';
  end if;
  if v_booking.status = 'cancelled' then
    raise exception 'booking_cancelled';
  end if;
  select stripe_customer_id into v_customer from public.profiles where id = p_profile_id;

  if v_booking.payment_mode is null then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed_legacy';
    end if;
    return jsonb_build_object(
      'share_id', p_share.id, 'booking_id', p_share.booking_id, 'is_booker', p_share.is_booker,
      'payment_mode', null, 'status', p_share.status, 'payment_method', p_share.payment_method,
      'amount_cents', p_share.amount_cents, 'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
      'stripe_customer_id', v_customer, 'needs_saved_card', false, 'credit_cents', 0, 'credit_fee_cents', 0);
  end if;

  if public.collection_is_due(v_booking)
     or exists (select 1 from public.booking_collections c where c.booking_id = v_booking.id) then
    raise exception 'collection_started';
  end if;
  if p_method = 'cash' and public.profile_has_debt(p_profile_id) then
    raise exception 'player_in_debt';
  end if;

  if p_share.is_booker and v_booking.status = 'pending_payment'
     and now() > public.booking_payment_window_ends_at(v_booking) then
    raise exception 'payment_window_closed';
  end if;

  if v_hold then
    if coalesce(p_use_credit, false) then
      raise exception 'credit_not_allowed';
    end if;
    -- Side B's captain's payment window (a Losers pay side B's other players have none).
    if p_share.gipedo_side = 'b' and now() > public.money_payment_window_ends_at(p_share.created_at)
       and (not v_booking.losers_pay
            or p_share.profile_id = (select s.captain_id from public.booking_sides s
                                     where s.booking_id = v_booking.id and s.side = 'b')) then
      raise exception 'payment_window_closed';
    end if;
  end if;

  -- B1b: on a half pitch a share comes from its side: the side's half, its
  -- players, its way to pay and its captain. Cash is whole pitch only.
  v_mode := v_booking.payment_mode;
  if v_booking.booking_kind = 'half' then
    if p_method = 'cash' then
      raise exception 'cash_whole_pitch_only';
    end if;
    select * into v_side from public.booking_sides where booking_id = v_booking.id and side = p_share.side;
    if v_side.booking_id is null then
      raise exception 'side_not_found';
    end if;
    v_mode := v_side.payment_mode;
    if v_booking.losers_pay and v_hold then
      -- B1d: a Losers pay hold.
      select x.pitch_cents, x.fee_cents, x.card_cents, 0 as cash_cents into v_amounts
      from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, v_side.payment_mode,
        p_share.profile_id = v_side.captain_id, exists (select 1 from public.profiles where id = p_profile_id and is_premium)) x;
    else
      select * into v_amounts from public.money_share(
        v_side.pitch_cents, v_side.players, v_side.payment_mode, p_share.profile_id = v_side.captain_id,
        exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
    end if;
  else
    select * into v_amounts from public.money_share(
      v_booking.amount_cents, v_booking.capacity,
      case when v_hold then 'gipedo_pano' else v_booking.payment_mode end,
      p_share.is_booker or v_hold,
      exists (select 1 from public.profiles where id = p_profile_id and is_premium), p_method);
  end if;
  v_fee := v_amounts.fee_cents;
  v_card := v_amounts.card_cents;

  if coalesce(p_use_credit, false) then
    if p_method <> 'card' then
      raise exception 'credit_needs_card';
    end if;
    v_available := public.venue_credit_available_cents(p_profile_id, v_booking.venue_id)
      + coalesce((select sum(sp.amount_cents) from public.venue_credit_spends sp
                  join public.venue_credits c on c.id = sp.credit_id
                  where sp.share_id = p_share.id and sp.status = 'reserved' and c.expires_at > now()
                    and c.frozen_at is null), 0);  -- C1
    if v_available <= 0 then
      raise exception 'no_credit_at_venue';
    end if;
    select * into v_paid from public.money_credit_payment(v_amounts.pitch_cents, v_amounts.fee_cents, v_available);
    v_credit := v_paid.credit_cents;
    -- R7a: credit pays the pitch part first, the card pays the fee first.
    v_credit_fee := v_paid.credit_fee_cents;
    v_fee := v_paid.fee_cents - v_paid.credit_fee_cents;
    v_card := v_paid.card_cents;
  end if;

  v_non_refundable := public.money_is_non_refundable(now(), public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time), make_interval(hours => v_booking.refund_cutoff_hours));
  if v_non_refundable and not coalesce(p_accept_non_refundable, false) then
    raise exception 'non_refundable_not_accepted';
  end if;

  if v_card = 0 then
    if not (v_mode in ('each_pays_responsible', 'each_pays_own_spot') or v_credit > 0) then
      raise exception 'saved_card_required';
    end if;
    v_needs_card := true;
  end if;

  return jsonb_build_object(
    'share_id', p_share.id,
    'booking_id', p_share.booking_id,
    'is_booker', p_share.is_booker,
    'payment_mode', v_mode,
    'status', p_share.status,
    'payment_method', p_method,
    'amount_cents', v_card,
    'pitch_cents', v_amounts.pitch_cents,
    'fee_cents', v_fee,
    'cash_cents', v_amounts.cash_cents,
    'credit_cents', v_credit,
    'credit_fee_cents', v_credit_fee,
    'capture_method', case when v_non_refundable and not v_hold then 'immediate' else 'manual' end,
    'non_refundable', v_non_refundable,
    'stripe_payment_intent_id', p_share.stripe_payment_intent_id,
    'stripe_customer_id', v_customer,
    'needs_saved_card', v_needs_card
  );
end;
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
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
      'bookingId', v_share.booking_id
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
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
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
      'bookingId', v_share.booking_id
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
$function$


;

-- As in 20261124110000_pay_b1d_losers_pay.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.booking_detail(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  -- P12: what switching 5 v 5 / 6 v 6 would do, on every booking.
  v_detail jsonb := public.booking_detail_modes(p_booking_id)
                    || jsonb_build_object('switch', public.booking_switch_info(p_booking_id, auth.uid()));
  v_booking public.venue_bookings;
  v_post public.squad_posts;
  v_mine public.booking_payment_shares;
  v_opponent public.booking_payment_shares;
  v_booker_hold public.booking_payment_shares;
  v_settlement public.gipedo_settlements;
  v_pull jsonb;
  v_roster jsonb;
  v_cash_share public.booking_payment_shares;
  v_cash_plan jsonb;
  v_cash jsonb;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;

  -- Could the caller pay their own share in cash now, and for how much?
  -- Only the planner's refusals (raise exception) mean "no"; any other
  -- error still fails the call.
  select * into v_cash_share from public.booking_payment_shares
  where id = (v_detail -> 'me' ->> 'share_id')::uuid;
  if v_cash_share.id is not null and v_booking.payment_mode in ('each_pays_responsible', 'each_pays_own_spot') then
    begin
      v_cash_plan := public.share_payment_plan(v_cash_share, v_uid, 'cash', true, false);
      v_cash := jsonb_build_object('cash_cents', (v_cash_plan ->> 'cash_cents')::integer,
                                   'card_cents', (v_cash_plan ->> 'amount_cents')::integer);
    exception when raise_exception then
      v_cash := null;
    end;
  end if;
  v_detail := v_detail || jsonb_build_object('cash_allowed', v_cash is not null);
  if jsonb_typeof(v_detail -> 'me') = 'object' then
    v_detail := jsonb_set(v_detail, '{me,cash}', coalesce(v_cash, 'null'::jsonb));
  end if;
  -- P6e: the players the venue offered, as the caller may see them (the
  -- booker: open and accepted, with what they can do; another player:
  -- accepted names). booking_detail_modes above already refused anyone not
  -- in the booking.
  v_detail := v_detail || jsonb_build_object('venue_players',
                public.booking_venue_players_json(p_booking_id, v_uid, false));
  -- B3: Booking v2's sides, opposition, posts and no-opponent choice.
  v_detail := v_detail || jsonb_build_object('v2', public.booking_v2_detail(p_booking_id, v_uid));

  if not exists (select 1 from public.booking_payment_shares s where s.booking_id = p_booking_id and s.gipedo_side is not null)
     or (select b.losers_pay from public.venue_bookings b where b.id = p_booking_id) then  -- B1d
    return v_detail || jsonb_build_object('gipedo', null);
  end if;
  select * into v_post from public.squad_posts
  where venue_booking_id = p_booking_id and type = 'opposition' order by created_at desc limit 1;
  select * into v_mine from public.booking_payment_shares
  where booking_id = p_booking_id and profile_id = v_uid and gipedo_side is not null;
  select * into v_opponent from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.gipedo_side = 'b' and s.status in ('pending', 'authorized')
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id and g.reason = 'pull_out_fee');
  select * into v_booker_hold from public.booking_payment_shares
  where booking_id = p_booking_id and is_booker and gipedo_side = 'a';
  select * into v_settlement from public.gipedo_settlements where share_id = v_mine.id;
  v_pull := public.gipedo_pull_out_quote(p_booking_id, v_uid);
  -- A captain's card that is only held shows as held, not paid; one whose
  -- hold expired as unpaid.
  select coalesce(jsonb_agg(case when s.gipedo_side is not null and s.status = 'authorized'
                                 then r.e || jsonb_build_object('state', 'held')
                                 when s.gipedo_side is not null and s.status = 'expired'
                                 then r.e || jsonb_build_object('state', 'unpaid')
                                 else r.e end order by r.ord), '[]'::jsonb)
    into v_roster
  from jsonb_array_elements(v_detail -> 'roster') with ordinality as r(e, ord)
  left join public.booking_payment_shares s on s.id = (r.e ->> 'share_id')::uuid;

  return v_detail
    || jsonb_build_object('roster', v_roster)
    || jsonb_build_object('can_cancel', case when v_mine.id is not null and v_booking.payment_mode = 'gipedo_pano'
                                             then jsonb_build_object('my_spot', false, 'whole_team', false)
                                             else v_detail -> 'can_cancel' end)
    || jsonb_build_object('gipedo', jsonb_build_object(
      'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = v_booking.team_id),
      'opponent', jsonb_build_object(
        'state', case when v_opponent.status = 'authorized' then 'held' when v_opponent.id is not null then 'offered' else 'none' end,
        'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t
                 where t.id = v_post.matched_team_id and v_opponent.id is not null)),
      'my_side', v_mine.gipedo_side,
      'pull_out', v_pull - 'share_id' - 'side',
      'choice_due', v_booking.created_by = v_uid and v_booking.payment_mode = 'gipedo_pano'
                    and v_booking.status = 'confirmed' and v_booking.gipedo_no_opponent_at is not null
                    and v_booking.gipedo_choice is null
                    and now() < public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - make_interval(hours => v_booking.refund_cutoff_hours),
      'choice', v_booking.gipedo_choice,
      'play_normal_cents', case when v_booking.created_by = v_uid then v_booker_hold.amount_cents end,
      'settlement', case when v_settlement.id is null then null else jsonb_build_object(
        'reason', v_settlement.reason, 'capture_cents', v_settlement.capture_cents, 'status', v_settlement.status) end));
end;
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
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
      'players_per_side', v_booking.capacity / 2,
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
$function$


;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.booking_v2_detail(p_booking_id uuid, p_uid uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_lone public.booking_sides;
  v_money record;
  v_captain_of text;
  v_my_side text;
  v_cutoff timestamptz;
  v_lp record;  -- 24 November: Losers pay, played as a whole pitch
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.booking_kind is null then
    return null;
  end if;
  v_cutoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - make_interval(hours => v_booking.refund_cutoff_hours);

  select s.side into v_captain_of from public.booking_sides s
  where s.booking_id = p_booking_id and s.captain_id = p_uid and s.left_at is null
  order by s.side limit 1;
  select s.side into v_my_side from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.profile_id = p_uid
    and s.status in ('pending', 'authorized', 'paid', 'covered');

  select null::integer as pitch_cents, null::integer as fee_cents, null::integer as amount_cents into v_money;
  select null::integer as taken_cents, null::integer as player_cents, null::integer as guarantee_cents into v_lp;
  if v_booking.booking_kind = 'half' then
    v_lone := public.half_pitch_lone_side(p_booking_id);
    if v_lone.captain_id = p_uid then
      select * into v_money from public.no_opponent_amounts(v_booking, v_lone);
      if v_booking.losers_pay then
        select * into v_lp from public.losers_pay_play_whole_amounts(v_booking, v_lone);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'kind', v_booking.booking_kind,
    'losers_pay', v_booking.losers_pay,  -- 24 November: the app's ways out of a Losers pay game
    'pitch_label', public.pitch_choice_label(array(select bp.pitch_id from public.booking_pitches bp
                                                   where bp.booking_id = p_booking_id)),
    'captain_of', v_captain_of,
    'my_side', coalesce(v_my_side, v_captain_of),
    -- Each side: its captain, his team, its way to pay and whether the
    -- captain's own payment is held (not yet taken) or paid.
    'sides', coalesce((
      select jsonb_agg(jsonb_build_object(
               'side', s.side,
               'captain', jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.username)),
               'team', (select jsonb_build_object('id', t.id, 'name', t.name) from public.teams t where t.id = s.team_id),
               'payment_mode', s.payment_mode,
               'players', s.players,
               'state', case
                          when s.left_at is not null then 'left'
                          when cs.status = 'paid' then 'paid'
                          when cs.status = 'authorized' then 'held'
                          when s.paid_at is not null then 'paid'
                          else 'unpaid' end)
             order by s.side)
      from public.booking_sides s
      join public.profiles p on p.id = s.captain_id
      left join public.booking_payment_shares cs
        on cs.booking_id = s.booking_id and cs.profile_id = s.captain_id and cs.side = s.side
      where s.booking_id = p_booking_id), '[]'::jsonb),
    -- Which side each player in the roster is on (by share id).
    'roster_sides', coalesce((
      select jsonb_object_agg(s.id, s.side) from public.booking_payment_shares s
      where s.booking_id = p_booking_id and s.side is not null), '{}'::jsonb),
    'opposition', case when v_booking.booking_kind = 'half' then jsonb_build_object(
      'found', exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b'
                       and s.left_at is null),
      'open', public.opposition_open_error(v_booking) is null
              and not exists (select 1 from public.booking_sides s where s.booking_id = p_booking_id and s.side = 'b'),
      'invited', (select count(*) from public.booking_opposition_invites i where i.booking_id = p_booking_id)) end,
    -- The open posts the caller can unpublish: his side's players post and,
    -- for side A's captain, the opposition post.
    'posts', jsonb_build_object(
      'players', (select sp.id from public.squad_posts sp
                  where sp.venue_booking_id = p_booking_id and sp.type = 'players' and sp.status = 'open'
                    and sp.side is not distinct from (case when v_booking.booking_kind = 'half' then v_captain_of end)
                    and (v_captain_of is not null or v_booking.created_by = p_uid)
                  limit 1),
      'opposition', (select sp.id from public.squad_posts sp
                     where sp.venue_booking_id = p_booking_id and sp.type = 'opposition' and sp.status = 'open'
                       and v_captain_of = 'a'
                     limit 1)),
    'no_opponent', case when v_money.amount_cents is not null then jsonb_build_object(
      'due', v_booking.status = 'confirmed' and v_booking.no_opponent_at is not null
             and v_booking.no_opponent_choice is null and now() < v_cutoff,
      'choice', v_booking.no_opponent_choice,
      'pitch_cents', v_money.pitch_cents,
      'fee_cents', v_money.fee_cents,
      'amount_cents', v_money.amount_cents,
      'choose_by', v_cutoff,
      -- 24 November: on Losers pay the holds pay for the whole pitch (nothing more to pay).
      'losers_pay', v_booking.losers_pay,
      'taken_cents', v_lp.taken_cents,
      'player_cents', v_lp.player_cents,
      'guarantee_cents', v_lp.guarantee_cents) end
  );
end;
$function$


;

-- As in 20261207125223_pay_credit_refunds.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.booking_quote_modes(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_premium boolean;
  v_players integer;
  v_price integer;
  v_kickoff timestamptz;
  v_credit integer;
  v_in_debt boolean;
  v_all record;
  v_mine record;
  v_each record;
  v_cash record;
  v_all_credit jsonb;
  v_mine_credit jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = v_uid), false);
  v_players := public.booking_slot_checked(p_venue_id, p_day, p_start, p_end, p_format, p_players_per_side, v_premium);

  v_price := public.slot_price_cents(p_venue_id, p_day, p_start, p_end, p_format);
  if v_price is null then
    raise exception 'price_not_set';
  end if;
  if public.pick_pitches(p_venue_id, p_day, p_start, p_end, p_format,
                         p_players_per_side = 6 and p_format = '5-a-side') is null then
    raise exception 'slot_full';
  end if;

  select * into v_all from public.money_share(v_price, v_players, 'pay_all', true, v_premium, 'card');
  select * into v_mine from public.money_share(v_price, v_players, 'each_pays_own_spot', true, v_premium, 'card');
  select * into v_each from public.money_share(v_price, v_players, 'each_pays_own_spot', false, false, 'card');
  select * into v_cash from public.money_share(v_price, v_players, 'each_pays_own_spot', true, v_premium, 'cash');

  v_credit := public.venue_credit_available_cents(v_uid, p_venue_id);
  if v_credit > 0 then
    select jsonb_build_object('credit_cents', c.credit_cents, 'fee_cents', c.fee_cents, 'card_cents', c.card_cents)
      into v_all_credit from public.money_credit_payment(v_all.pitch_cents, v_all.fee_cents, v_credit) c;
    select jsonb_build_object('credit_cents', c.credit_cents, 'fee_cents', c.fee_cents, 'card_cents', c.card_cents)
      into v_mine_credit from public.money_credit_payment(v_mine.pitch_cents, v_mine.fee_cents, v_credit) c;
  end if;

  v_in_debt := public.profile_has_debt(v_uid);
  v_kickoff := public.booking_kickoff_at(p_day, p_start);

  return jsonb_build_object(
    'venue_id', p_venue_id,
    'day', p_day,
    'start_time', p_start,
    'end_time', p_end,
    'format', p_format,
    'players_per_side', p_players_per_side,
    'players', v_players,
    'pitch_cents', v_price,
    'is_premium', v_premium,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id)),  -- P1a: the venue's cutoff
    'non_refundable', public.money_is_non_refundable(now(), v_kickoff, make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id))),
    'pay_all', jsonb_build_object(
      'pitch_cents', v_all.pitch_cents, 'fee_cents', v_all.fee_cents, 'card_cents', v_all.card_cents,
      'with_credit', v_all_credit),
    'each_pays', jsonb_build_object(
      'player_cents', v_each.card_cents, 'player_pitch_cents', v_each.pitch_cents, 'player_fee_cents', v_each.fee_cents,
      'mine', jsonb_build_object('pitch_cents', v_mine.pitch_cents, 'fee_cents', v_mine.fee_cents,
                                 'card_cents', v_mine.card_cents, 'with_credit', v_mine_credit),
      'cash', jsonb_build_object('card_cents', v_cash.card_cents, 'cash_cents', v_cash.cash_cents)),
    'credit', jsonb_build_object(
      'available_cents', v_credit,
      'expires_at', (select min(c.expires_at) from public.venue_credits c
                     where c.profile_id = v_uid and c.venue_id = p_venue_id and c.expires_at > now() and c.remaining_cents > 0
                       and c.frozen_at is null)),  -- C1
    'in_debt', v_in_debt,
    'cash_allowed', not v_in_debt,
    'cancellation', public.cancellation_terms(p_venue_id),
    -- P1a: the three moments if the player pays now (their own share), and
    -- what paying for everyone would keep.
    'cancellation_moments', public.cancellation_moments_if_paid_now(p_venue_id, v_kickoff, v_mine.card_cents, v_all.card_cents, v_players)
  );
end;
$function$


;

-- As in 20261201170000_pay_demo_venue.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.booking_quote_v2(p_venue_id uuid, p_day date, p_start time without time zone, p_end time without time zone, p_format text, p_players_per_side integer DEFAULT 5)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_premium boolean;
  v_players integer;
  v_price integer;
  v_half integer;
  v_kickoff timestamptz;
  v_in_debt boolean;
  w_all record; w_mine record; w_each record; w_cash record;
  h_all record; h_mine record; h_each record;
  l_all record; l_mine record; l_spot record;  -- B1d
  v_quote jsonb;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  v_premium := coalesce((select is_premium from public.profiles where id = v_uid), false);
  v_players := public.booking_slot_checked(p_venue_id, p_day, p_start, p_end, p_format, p_players_per_side, v_premium);
  v_price := public.slot_price_cents(p_venue_id, p_day, p_start, p_end, p_format);
  if v_price is null then
    raise exception 'price_not_set';
  end if;
  v_half := v_price / 2;

  select * into w_all from public.money_share(v_price, v_players, 'pay_all', true, v_premium, 'card');
  select * into w_mine from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'card');
  select * into w_each from public.money_share(v_price, v_players, 'each_pays_responsible', false, false, 'card');
  select * into w_cash from public.money_share(v_price, v_players, 'each_pays_responsible', true, v_premium, 'cash');
  select * into h_all from public.money_share(v_half, v_players / 2, 'pay_all', true, v_premium, 'card');
  select * into h_mine from public.money_share(v_half, v_players / 2, 'each_pays_responsible', true, v_premium, 'card');
  select * into h_each from public.money_share(v_half, v_players / 2, 'each_pays_responsible', false, false, 'card');

  -- B1d: Losers pay holds (the whole pitch's price and players).
  select * into l_all from public.money_losers_pay_hold(v_price, v_players, 'pay_all', true, v_premium);
  select * into l_mine from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', true, v_premium);
  select * into l_spot from public.money_losers_pay_hold(v_price, v_players, 'each_pays_responsible', false, false);

  v_in_debt := public.profile_has_debt(v_uid);
  v_kickoff := public.booking_kickoff_at(p_day, p_start);

  v_quote := jsonb_build_object(
    'venue_id', p_venue_id, 'day', p_day, 'start_time', p_start, 'end_time', p_end, 'format', p_format,
    'players_per_side', p_players_per_side, 'players', v_players, 'pitch_cents', v_price, 'is_premium', v_premium,
    'kickoff_at', v_kickoff,
    'refunds_stop_at', v_kickoff - make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id)),  -- P1a: the venue's cutoff
    'non_refundable', public.money_is_non_refundable(now(), v_kickoff, make_interval(hours => (select v.refund_cutoff_hours from public.venues v where v.id = p_venue_id))),
    'whole', jsonb_build_object(
      'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', w_all.fee_cents,
                                    'card_cents', w_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', w_mine.card_cents, 'pitch_cents', w_mine.pitch_cents,
                                           'fee_cents', w_mine.fee_cents, 'player_cents', w_each.card_cents,
                                           'guarantee_cents', v_price),
      'cash', jsonb_build_object('card_cents', w_cash.card_cents, 'cash_cents', w_cash.cash_cents,
                                 'guarantee_cents', v_price)),
    'half', jsonb_build_object(
      'available', public.half_pitch_enabled(),
      'side_pitch_cents', v_half,
      'pay_all', jsonb_build_object('pitch_cents', h_all.pitch_cents, 'fee_cents', h_all.fee_cents,
                                    'card_cents', h_all.card_cents),
      'pay_for_myself', jsonb_build_object('card_cents', h_mine.card_cents, 'pitch_cents', h_mine.pitch_cents,
                                           'fee_cents', h_mine.fee_cents, 'player_cents', h_each.card_cents,
                                           'guarantee_cents', v_half),
      'losers_pay', jsonb_build_object(
        'available', public.half_pitch_enabled() and v_kickoff <= now() + public.rule_gipedo_max_ahead()
                     and v_kickoff >= now() + public.rule_gipedo_opponent_lead(),  -- 24 November: 24 hours to 5 days ahead
        'pay_all', jsonb_build_object('pitch_cents', l_all.pitch_cents, 'fee_cents', l_all.fee_cents,
                                      'card_cents', l_all.card_cents),
        'pay_for_myself', jsonb_build_object('card_cents', l_mine.card_cents, 'pitch_cents', l_mine.pitch_cents,
                                             'fee_cents', l_mine.fee_cents, 'spot_cents', l_spot.card_cents))),
    'in_debt', v_in_debt,
    'cash_allowed', not v_in_debt,
    'cancellation', public.cancellation_terms(p_venue_id),
    -- P1a: the three moments if the player pays now (their own share), and
    -- what paying for everyone would keep.
    'cancellation_moments', public.cancellation_moments_if_paid_now(p_venue_id, v_kickoff, w_mine.card_cents, w_all.card_cents, v_players)
  );
  -- Demo venue (spec 13 "Demo venue"): each player's pitch part at the
  -- venue; nothing by card, no fee, no guarantee, never non-refundable.
  if public.venue_is_demo(p_venue_id) then
    v_quote := v_quote
      || jsonb_build_object('demo', true, 'non_refundable', false)
      || jsonb_build_object('whole', jsonb_build_object(
           'pay_all', jsonb_build_object('pitch_cents', w_all.pitch_cents, 'fee_cents', 0, 'card_cents', 0),
           'pay_for_myself', jsonb_build_object('card_cents', 0, 'pitch_cents', w_cash.cash_cents, 'fee_cents', 0,
                                                'player_cents', 0, 'guarantee_cents', 0),
           'cash', jsonb_build_object('card_cents', 0, 'cash_cents', w_cash.cash_cents, 'guarantee_cents', 0)))
      || jsonb_build_object('half', jsonb_set(jsonb_set(v_quote -> 'half', '{available}', 'false'),
                                              '{losers_pay,available}', 'false'));
  else
    v_quote := v_quote || jsonb_build_object('demo', false);
  end if;
  return v_quote;
end;
$function$


;

-- As in 20261205103138_match_game_feedback.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.venue_page(p_venue_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venue public.venues;
begin
  if not public.venue_visible(p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  select * into v_venue from public.venues where id = p_venue_id;

  return jsonb_build_object(
    'venue', jsonb_build_object(
      'id', v_venue.id, 'name', v_venue.name, 'city', v_venue.city, 'address', v_venue.address,
      'google_maps_link', v_venue.google_maps_link, 'phone', v_venue.phone, 'website', v_venue.website,
      'instagram', v_venue.instagram, 'is_live', public.venue_open(v_venue), 'allows_6v6_on_5s', v_venue.allows_6v6_on_5s,
      'google_review_url', v_venue.google_review_url),
    -- N3: {average, count} once the venue has enough ratings, else null.
    'rating', public.venue_rating(p_venue_id),
    'bookable', public.venue_open(v_venue) and exists (select 1 from public.price_rules r where r.venue_id = p_venue_id),
    'cancellation', public.cancellation_terms(p_venue_id),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('storage_path', p.storage_path, 'pitch_id', p.pitch_id)
                                         order by p.pitch_id nulls first, p.sort_order, p.storage_path)
                        from public.venue_photos p where p.venue_id = p_venue_id), '[]'::jsonb),
    'amenities', coalesce((select jsonb_agg(jsonb_build_object('kind', a.kind, 'note', a.note) order by a.kind)
                           from public.venue_amenities a where a.venue_id = p_venue_id), '[]'::jsonb),
    'pitches', coalesce((select jsonb_agg(jsonb_build_object(
                                  'id', p.id, 'name', p.name, 'size', p.size, 'formats', to_jsonb(p.formats),
                                  'surface', p.surface, 'indoor', p.indoor, 'description', p.description,
                                  'is_open', p.is_open) order by p.sort_order, p.name)
                         from public.pitches p where p.venue_id = p_venue_id), '[]'::jsonb),
    'prices', coalesce((select jsonb_agg(jsonb_build_object(
                                 'format', r.format, 'hour_cents', r.price_cents)
                               order by public.format_player_count(r.format))
                        from public.price_rules r where r.venue_id = p_venue_id), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opens', h.opens, 'closes', h.closes)
                                        order by h.weekday)
                       from public.opening_hours h where h.venue_id = p_venue_id), '[]'::jsonb),
    'offers', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', i.id, 'name', i.name, 'description', i.description, 'price_cents', i.price_cents,
                                 'offer_text', i.offer_text, 'offer_price_cents', i.offer_price_cents,
                                 'photo_path', i.photo_path, 'available_from', i.available_from,
                                 'available_to', i.available_to, 'available_weekdays', to_jsonb(i.available_weekdays))
                               order by i.name)
                        from public.venue_menu_items i
                        where i.venue_id = p_venue_id and i.active and i.is_post_match_offer), '[]'::jsonb),
    -- P6e: the whole menu.
    'menu', coalesce((select jsonb_agg(jsonb_build_object(
                               'id', i.id, 'name', i.name, 'category', i.category, 'description', i.description,
                               'price_cents', i.price_cents, 'offer_price_cents', i.offer_price_cents,
                               'is_post_match_offer', i.is_post_match_offer, 'offer_text', i.offer_text,
                               'photo_path', i.photo_path, 'dietary_tags', to_jsonb(i.dietary_tags))
                             order by i.category nulls last, i.sort_order, i.name)
                      from public.venue_menu_items i
                      where i.venue_id = p_venue_id and i.active), '[]'::jsonb)
  );
end;
$function$


;

-- As in 20261201110754_pay_notification_ids.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.booking_side_left(p_booking_id uuid, p_profile_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_left public.booking_sides;
  v_stays public.booking_sides;
  v_kickoff timestamptz;
  v_name text;
  v_money record;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id for update;
  select * into v_left from public.booking_sides
  where booking_id = p_booking_id and captain_id = p_profile_id and left_at is null order by side limit 1;
  select * into v_stays from public.booking_sides
  where booking_id = p_booking_id and side <> v_left.side and left_at is null;
  if v_left.booking_id is null or v_stays.booking_id is null then
    return;
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  select coalesce(username, full_name, 'The other captain') into v_name from public.profiles where id = p_profile_id;

  -- Under 6 hours: nothing comes back and nothing reopens; the game goes ahead.
  if now() >= v_kickoff - make_interval(hours => v_booking.refund_cutoff_hours) then
    update public.booking_sides set left_at = now() where booking_id = p_booking_id and side = v_left.side;
    perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
      'title', 'The other side cancelled',
      'body', format('%s cancelled their side of %s less than %s before kickoff. Your game goes ahead.',
                     v_name, public.booking_label(v_booking), public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id)
      || public.notice_ids(null, v_left.team_id));
    return;
  end if;

  delete from public.booking_sides where booking_id = p_booking_id and side = v_left.side;
  if v_left.side = 'a' then
    -- Side B keeps the slot: it becomes side A, its captain the booker.
    update public.booking_sides set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set side = 'a' where booking_id = p_booking_id and side = 'b';
    update public.booking_payment_shares set is_booker = (profile_id = v_stays.captain_id)
    where booking_id = p_booking_id and (is_booker or profile_id = v_stays.captain_id);
    update public.venue_bookings set created_by = v_stays.captain_id where id = p_booking_id;
    v_stays.side := 'a';
  end if;
  perform public.reopen_opposition_post(p_booking_id);  -- B1e

  if now() >= v_kickoff - public.rule_gipedo_opponent_lead() then
    -- Within 24 hours: the 24-hour choice applies again.
    update public.venue_bookings set no_opponent_at = now(), no_opponent_choice = null where id = p_booking_id;
    select * into v_booking from public.venue_bookings where id = p_booking_id;
    select * into v_money from public.no_opponent_amounts(v_booking, v_stays);
    perform public.send_notification(v_stays.captain_id, 'no_opponent', jsonb_build_object(
      'title', 'No opponent any more',
      'body', format('%s cancelled their side of %s. %s, or cancel free and '
                     || 'everyone gets their money back. If you don''t choose by %s before kickoff, it''s cancelled free.',
                     v_name, public.booking_label(v_booking), public.no_opponent_play_words(v_booking, v_stays),
                     public.rule_duration_words(make_interval(hours => v_booking.refund_cutoff_hours))),
      'bookingId', p_booking_id)
      || public.notice_ids(null, v_left.team_id));
  else
    update public.venue_bookings set no_opponent_at = null, no_opponent_choice = null where id = p_booking_id;
  end if;

  perform public.send_notification(v_stays.captain_id, 'opposition_left', jsonb_build_object(
    'title', case when v_left.side = 'a' then 'The slot is yours' else 'Your opponent cancelled' end,
    'body', case when v_left.side = 'a'
                 then format('%s cancelled their half of %s. The slot is yours: invite an opponent.', v_name, public.booking_label(v_booking))
                 else format('%s cancelled their side of %s, so your invite is open again.', v_name, public.booking_label(v_booking)) end,
    'bookingId', p_booking_id)
    || public.notice_ids(null, v_left.team_id));
end;
$function$


;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.losers_pay_leave_amounts(p_share booking_payment_shares, p_kickoff timestamp with time zone, OUT leave_window text, OUT held_cents integer, OUT capture_cents integer, OUT venue_cents integer, OUT futty_cents integer, OUT credit_cents integer)
 RETURNS record
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_window_share public.booking_payment_shares := p_share;
  v_pitch integer := p_share.pitch_cents / 2;
  v_fee integer := p_share.fee_cents / 2;
  v_booking public.venue_bookings;                 -- P1a
begin
  select * into v_booking from public.venue_bookings where id = p_share.booking_id;
  held_cents := p_share.pitch_cents + p_share.fee_cents;
  v_window_share.capture_due_at := null;
  leave_window := public.cancellation_window(v_window_share, p_kickoff, now());
  capture_cents := 0;
  credit_cents := 0;
  if leave_window = 'middle' and v_booking.no_credit_refunds then
    -- P1a: only the booking's fee is taken from the hold, all of it
    -- Futty's; the rest of the hold is released (back to the card), never
    -- credit, and the venue gets nothing for a cancelled share.
    capture_cents := least(v_booking.cancel_fee_cents, v_pitch + v_fee);
    venue_cents := 0;
    futty_cents := capture_cents;
    return;
  elsif leave_window = 'middle' then
    capture_cents := v_pitch + v_fee;
    credit_cents := capture_cents - least(v_booking.cancel_fee_cents, capture_cents);
  elsif leave_window = 'late' then
    capture_cents := v_pitch + v_fee;
  end if;
  venue_cents := case when capture_cents > 0 then v_pitch else 0 end;
  futty_cents := case when capture_cents > 0 then v_fee else 0 end;
end;
$function$


;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.losers_pay_pull_out_kind(p_booking venue_bookings, p_side booking_sides)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when exists (select 1 from public.booking_sides s
                 where s.booking_id = p_booking.id and s.side <> p_side.side and s.left_at is null) then
      case when now() >= public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - make_interval(hours => p_booking.refund_cutoff_hours)  -- P1a: the booking's cutoff

           then 'lost' else 'fee' end
    when now() >= public.booking_kickoff_at(p_booking.booking_day, p_booking.start_time) - public.rule_gipedo_opponent_lead()
      then 'cancel_free'
    else 'alone'
  end;
$function$


;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.losers_pay_pull_out_quote(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_side public.booking_sides;
  v_kind text;
  v_spot record;
  v_held integer;
  v_holds integer;
  v_capture integer := 0;
  v_guarantee public.booking_guarantees;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  v_side := public.losers_pay_pulling_side(v_booking, auth.uid());
  v_kind := public.losers_pay_pull_out_kind(v_booking, v_side);
  select * into v_spot from public.money_losers_pay_hold(v_booking.amount_cents, v_booking.capacity, 'each_pays_responsible',
                                                         false, false);
  select count(*), coalesce(sum(s.pitch_cents + s.fee_cents), 0) into v_holds, v_held
  from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.side = v_side.side and s.gipedo_side is not null and s.status = 'authorized'
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id);

  if v_kind in ('fee', 'alone') then
    if v_side.payment_mode = 'pay_all' then
      v_capture := least(v_booking.cancel_fee_cents * v_side.players, v_held);
    else
      v_capture := (select coalesce(sum(least(v_booking.cancel_fee_cents, s.pitch_cents + s.fee_cents)), 0)
                    from public.booking_payment_shares s
                    where s.booking_id = p_booking_id and s.side = v_side.side and s.gipedo_side is not null
                      and s.status = 'authorized'
                      and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id));
    end if;
  elsif v_kind = 'lost' then
    v_capture := v_held;
    if v_side.payment_mode = 'each_pays_responsible' then
      select * into v_guarantee from public.booking_guarantees
      where booking_id = p_booking_id and profile_id = v_side.captain_id and status <> 'cancelled';
      if v_guarantee.id is not null then
        -- Counted at once if it isn't yet: the spots without a hold, at most the guarantee.
        v_capture := v_capture + least(v_guarantee.amount_cents, greatest(v_side.players - v_holds, 0) * v_spot.card_cents);
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'booking_id', p_booking_id, 'kind', v_kind, 'side', v_side.side, 'payment_mode', v_side.payment_mode,
    'players', v_side.players, 'fee_per_player_cents', v_booking.cancel_fee_cents,
    'held_cents', v_held, 'capture_cents', v_capture,
    'released_cents', case when v_kind = 'lost' then 0 else v_held - v_capture end,
    'cancels_booking', v_kind in ('alone', 'cancel_free'),
    'cutoff_at', public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time) - make_interval(hours => v_booking.refund_cutoff_hours));
end;
$function$


;

-- As in 20261201110754_pay_notification_ids.sql, with P1a's changes marked.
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
    perform public.booking_cancel_free(p_booking_id, 'The captain cancelled it free, so everyone gets their money back.');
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
      'bookingId', p_booking_id)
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
             public.money_format_euros(v_booking.cancel_fee_cents)));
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
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.gipedo_pull_out_quote(p_booking_id uuid, p_profile_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_hold public.booking_payment_shares;
  v_kickoff timestamptz;
  v_kind text;
  v_cents integer;
  v_per_player integer;
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.payment_mode is distinct from 'gipedo_pano' or v_booking.status <> 'confirmed' then
    return null;
  end if;
  select * into v_hold from public.booking_payment_shares s
  where s.booking_id = p_booking_id and s.profile_id = p_profile_id and s.gipedo_side is not null
    and s.status = 'authorized'
    and not exists (select 1 from public.gipedo_settlements g where g.share_id = s.id);
  if v_hold.id is null then
    return null;
  end if;
  v_kickoff := public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time);
  if now() >= v_kickoff then
    return null;
  end if;
  if v_hold.gipedo_side = 'a' and not public.gipedo_has_opponent(p_booking_id, true) then
    v_kind := 'free';
    v_cents := 0;
  elsif now() > v_kickoff - make_interval(hours => v_booking.refund_cutoff_hours) then
    v_kind := 'forfeit';
    v_cents := v_hold.amount_cents;
  else
    -- 100 cents per player in the booking, capped at the hold (decisions 2
    -- and 15), as gipedo_add_settlement takes it.
    v_kind := 'fee';
    v_per_player := v_booking.cancel_fee_cents;
    v_cents := least(v_per_player * v_booking.capacity, v_hold.amount_cents);
  end if;
  return jsonb_build_object('kind', v_kind, 'cents', v_cents, 'fee_per_player_cents', v_per_player,
                            'side', v_hold.gipedo_side, 'share_id', v_hold.id);
end;
$function$


;

-- As in 20261201110754_pay_notification_ids.sql, with P1a's changes marked.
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
    perform public.gipedo_cancel_booking(p_booking_id, 'The booking team cancelled before anyone took it on; holds are released.');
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
      'bookingId', p_booking_id
    ) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
    return jsonb_build_object('result', 'forfeit', 'cents', (v_quote ->> 'cents')::integer);
  end if;

  perform public.gipedo_add_settlement((v_quote ->> 'share_id')::uuid, 'pull_out_fee');
  if v_side = 'a' then
    perform public.gipedo_cancel_booking(p_booking_id,
      'The booking team pulled out, so the slot is freed and the other team''s hold is released.');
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
      'bookingId', p_booking_id
    ) || public.notice_ids(null, case when v_side = 'a' then v_booking.team_id else v_post.matched_team_id end));
  end if;
  return jsonb_build_object('result', 'pulled_out', 'cents', (v_quote ->> 'cents')::integer);
end;
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.gipedo_add_settlement(p_share_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_share public.booking_payment_shares;
  v_other public.booking_payment_shares;
  v_booking public.venue_bookings;
  v_half record;
  v_split record;
  v_pitch integer;
  v_fee integer;
  v_inserted integer;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id;
  if v_share.id is null or v_share.gipedo_side is null then
    raise exception 'not_a_gipedo_hold';
  end if;
  select * into v_booking from public.venue_bookings where id = v_share.booking_id;

  if p_reason in ('lost', 'play_normal') then
    v_pitch := v_share.pitch_cents;
    v_fee := v_share.fee_cents;
  elsif p_reason = 'won' then
    v_pitch := 0;
    v_fee := 0;
  elsif p_reason = 'split' then
    select * into v_half from public.money_gipedo_half(v_share.pitch_cents, v_share.fee_cents, v_share.gipedo_side = 'a');
    v_pitch := v_half.pitch_cents;
    v_fee := v_half.fee_cents;
    -- The other team's hold in this match (not one that pulled out).
    select * into v_other from public.booking_payment_shares o
    where o.booking_id = v_share.booking_id and o.gipedo_side is not null and o.gipedo_side <> v_share.gipedo_side
      and (o.status in ('authorized', 'expired')
           or exists (select 1 from public.gipedo_settlements g where g.share_id = o.id and g.reason = 'split'))
    order by o.created_at desc
    limit 1;
    if v_other.id is not null then
      select * into v_split from public.money_gipedo_split_fee(
        case when v_share.gipedo_side = 'a' then v_share.fee_cents else v_other.fee_cents end,
        case when v_share.gipedo_side = 'a' then v_other.fee_cents else v_share.fee_cents end);
      v_fee := case when v_share.gipedo_side = 'a' then v_split.a_fee_cents else v_split.b_fee_cents end;
    end if;
  elsif p_reason = 'pull_out_fee' then
    -- 100 cents per player in the booking, to Futty (decided 12 November).
    v_pitch := 0;
    v_fee := least(v_booking.cancel_fee_cents * v_booking.capacity, v_share.pitch_cents + v_share.fee_cents);
  else
    raise exception 'invalid_reason';
  end if;

  insert into public.gipedo_settlements
    (booking_id, share_id, profile_id, side, reason, capture_cents, venue_cents, futty_cents)
  values
    (v_share.booking_id, v_share.id, v_share.profile_id, v_share.gipedo_side, p_reason, v_pitch + v_fee, v_pitch, v_fee)
  on conflict (share_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$function$


;

-- As in 20261115190000_pay_app_rules.sql, with P1a's changes marked.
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
      )
    );
  end loop;

  return v_flag.id;
end;
$function$


;

-- As in 20261116124400_pay_switching.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.switch_notice_body(p_booking venue_bookings, p_share booking_payment_shares, p_old_capacity integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_side integer := p_booking.capacity / 2;
  v_head text;
  v_extra integer;
begin
  v_head := format('%s switched your game on %s at %s to %s v %s.',
    public.profile_display_name(p_booking.created_by),
    to_char(p_booking.booking_day, 'Dy DD Mon'), to_char(p_booking.start_time, 'HH24:MI'), v_side, v_side);
  if p_booking.payment_mode = 'pay_all' then
    return v_head || ' The booking is paid in full, so no money changes.';
  end if;
  -- P1a: under the new policy it goes back to the card (the credit that
  -- paid, or in cash), never credit.
  if p_share.switch_credit_cents > 0 and p_booking.no_credit_refunds then
    if p_share.switch_credit_issued_at is null then
      return v_head || format(' You get %s back to your card when your payment is taken.',
                              public.money_format_euros(p_share.switch_credit_cents));
    end if;
    return v_head || ' ' || public.cancellation_refund_words(
      p_share.switch_refund_cents, p_share.switch_credit_back_cents,
      case when p_share.payment_method = 'cash' then p_share.switch_credit_cents - p_share.switch_credit_back_cents else 0 end,
      (select name from public.venues where id = p_booking.venue_id));
  end if;
  if p_share.switch_credit_cents > 0 then
    return v_head || format(' You get %s credit at %s%s.', public.money_format_euros(p_share.switch_credit_cents),
      (select name from public.venues where id = p_booking.venue_id),
      case when p_share.switch_credit_issued_at is null then ' when your payment is taken' else '' end);
  end if;
  if p_booking.capacity < p_old_capacity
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
$function$


;

-- As in 20261201170000_pay_demo_venue.sql, with P1a's changes marked.
CREATE OR REPLACE FUNCTION public.switch_players_per_side(p_booking_id uuid, p_players_per_side integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_booking public.venue_bookings;
  v_old_capacity integer;
  v_refusal text;
  v_share public.booking_payment_shares;
  v_part integer;
  v_price record;
  v_credit integer := 0;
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

  v_old_capacity := v_booking.capacity;
  update public.venue_bookings
  set capacity = p_players_per_side * 2, booked_capacity = coalesce(booked_capacity, capacity),
      switched_at = now(), switched_by = v_uid
  where id = p_booking_id
  returning * into v_booking;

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
        -- Paid (or held, or cash received): credit if the pitch part went down.
        update public.booking_payment_shares set switch_credit_cents = public.switch_credit_due(v_share)
        where id = v_share.id
        returning * into v_share;
        if v_share.status = 'paid' or v_share.payment_method = 'cash' then
          v_credit := v_credit + public.issue_switch_credit(v_share.id);
        end if;
      end if;
    end loop;
  end if;

  -- Every player is told, with what it means for them.
  for v_share in
    select * from public.booking_payment_shares
    where booking_id = p_booking_id and status in ('pending', 'authorized', 'paid', 'covered')
    order by is_booker desc, created_at, id
  loop
    perform public.send_notification(v_share.profile_id, 'booking_switched', jsonb_build_object(
      'title', format('Now %s v %s', v_booking.capacity / 2, v_booking.capacity / 2),
      'body', public.switch_notice_body(v_booking, v_share, v_old_capacity),
      'bookingId', v_booking.id,
      'playersPerSide', v_booking.capacity / 2,
      'creditCents', v_share.switch_credit_cents));
  end loop;

  -- The match follows the booking's players per side.
  if exists (select 1 from public.matches where booking_id = p_booking_id) then
    perform public.create_match_for_booking(p_booking_id);
  end if;

  -- P1a: under the new policy what goes back is refunded (to the card, the
  -- credit that paid, or in cash), never credit.
  return jsonb_build_object('booking_id', v_booking.id, 'players_per_side', v_booking.capacity / 2,
                            'capacity', v_booking.capacity,
                            'credit_cents', case when v_booking.no_credit_refunds then 0 else v_credit end,
                            'refund_cents', case when v_booking.no_credit_refunds then v_credit else 0 end);
end;
$function$


;

-- As in 20261116124400_pay_switching.sql. P1a: on a booking under the new
-- policy nothing becomes credit: the credit that paid for the share gets
-- its part back first (as before), a ticked cash player is handed the rest
-- back in cash (a reversing cash_received row, listed for staff), and a card
-- payment gets the rest back as a partial card refund
-- (switch_refund_cents, sent by run-payment-jobs: switch_refunds_due).
-- switch_credit_issued_at still marks the difference as given.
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
  if v_rest > 0 and v_booking.no_credit_refunds then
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

-- P1a: card refunds a switch to more players owes (new policy), for
-- run-payment-jobs. Each is refunded once, keyed switch-refund-<share id>.
create or replace function public.switch_refunds_due()
returns table (share_id uuid, booking_id uuid, stripe_intent_id text, amount_cents integer)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.booking_id, s.stripe_payment_intent_id, s.switch_refund_cents
  from public.booking_payment_shares s
  where s.switch_refund_cents > 0 and s.switch_refunded_at is null and s.stripe_payment_intent_id is not null
  order by s.switch_credit_issued_at, s.id;
$$;

-- P1a: a switch's card refund went through (p_refund_id): in the ledger with
-- its reason, once.
create or replace function public.switch_refund_done(p_share_id uuid, p_refund_id text, p_amount_cents integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
begin
  select * into v_share from public.booking_payment_shares where id = p_share_id for update;
  if v_share.id is null or v_share.switch_refund_cents = 0 then
    raise exception 'switch_refund_not_found';
  end if;
  if v_share.switch_refunded_at is not null then
    return false;
  end if;
  if p_amount_cents is distinct from v_share.switch_refund_cents then
    raise exception 'amount_mismatch';
  end if;
  perform public.record_intent_refund(v_share.stripe_payment_intent_id, p_refund_id, p_amount_cents, 'format_switch_refund');
  update public.booking_payment_shares set switch_refunded_at = now(), switch_refund_id = p_refund_id where id = p_share_id;
  return true;
end;
$$;

revoke all on function public.switch_refunds_due() from public, anon, authenticated;
revoke all on function public.switch_refund_done(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.switch_refunds_due() to service_role;
grant execute on function public.switch_refund_done(uuid, text, integer) to service_role;

-- As in 20261116124400_pay_switching.sql, with P1a's change marked (the
-- switch closes on app_rules' 6 hours still: not a refund timing).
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
begin
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null or v_booking.format <> '5-a-side' or v_booking.booking_type = 'counter'
     or v_booking.payment_mode is null or v_booking.payment_mode = 'gipedo_pano' then
    return null;
  end if;
  if v_booking.switched_at is not null then
    return jsonb_build_object('switched', true, 'switched_at', v_booking.switched_at, 'can_switch', false,
                              'refusal', 'already_switched', 'to_players_per_side', null);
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
$function$
;

-- As in 20261124120000_pay_b1d_losers_pay_rules.sql, with P1a's change marked.
CREATE OR REPLACE FUNCTION public.losers_pay_leave_quote(p_booking_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v record;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  v_share := public.losers_pay_leaving_share(v_booking, auth.uid());
  if v_share.status <> 'authorized' or v_share.gipedo_side is null then
    -- Nothing held (his side paid for everyone, or he never held): his spot is simply free again.
    return jsonb_build_object('booking_id', p_booking_id, 'held', false, 'window', null, 'held_cents', 0,
                              'capture_cents', 0, 'credit_cents', 0, 'released_cents', 0);
  end if;
  select * into v from public.losers_pay_leave_amounts(v_share,
    public.booking_kickoff_at(v_booking.booking_day, v_booking.start_time));
  return jsonb_build_object('booking_id', p_booking_id, 'held', true, 'window', v.leave_window,
                            'held_cents', v.held_cents, 'capture_cents', v.capture_cents, 'credit_cents', v.credit_cents,
                            'released_cents', v.held_cents - v.capture_cents,
                            'venue_name', (select name from public.venues where id = v_booking.venue_id),
                            -- P1a: the booking's own cutoff and policy, for the words.
                            'refund_cutoff_hours', v_booking.refund_cutoff_hours,
                            'no_credit_refunds', v_booking.no_credit_refunds);
end;
$function$
;

-- ---- The helpers without a cutoff ------------------------------------------------

-- Every caller now passes the booking's (or the venue's) cutoff.
drop function public.money_capture_due_at(timestamptz, timestamptz);
drop function public.money_is_non_refundable(timestamptz, timestamptz);
