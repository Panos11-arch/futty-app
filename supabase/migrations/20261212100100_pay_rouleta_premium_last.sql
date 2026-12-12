-- Bug hunt 1a, bug 7 (Panos, 12 December): la_rouleta_slot_error answered
-- premium_required for a Basic player before any of the slot's own checks
-- (in the past, beyond the booking window, sign-ups closed 24 hours before
-- kickoff, the format, the venue's hours, the price). So la_rouleta_quote
-- gave a Basic player the slot's pairs, and the Book tab its La Rouleta row
-- with Go Premium, on slots a Premium player couldn't book either (a
-- same-day slot, say). premium_required now comes last: a Basic player is
-- told to go Premium only where Premium could book.
--
-- Re-created from 20261209120000_pay_la_rouleta.sql with only that move;
-- its grants (service_role only) carry over with create or replace.

create or replace function public.la_rouleta_slot_error(p_venue public.venues, p_day date, p_start time, p_format text,
                                                       p_premium boolean)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Nicosia';
  v_end time;
  v_hours record;
begin
  if p_venue.id is null then
    return 'venue_not_found';
  end if;
  if not public.venue_open(p_venue) or p_venue.is_demo then
    return 'venue_not_live';
  end if;
  if p_start is null or extract(minute from p_start) not in (0, 30) or extract(second from p_start) <> 0 then
    return 'slot_not_on_grid';
  end if;
  if p_day < v_now::date or (p_day = v_now::date and p_start <= v_now::time) then
    return 'slot_in_past';
  end if;
  if p_day - v_now::date > public.rule_window_days(true) then
    return 'beyond_booking_window';
  end if;
  if now() >= public.booking_kickoff_at(p_day, p_start) - public.rule_rouleta_signup_close() then
    return 'signups_closed';
  end if;
  if p_format is null or p_format not in ('5-a-side', '6-a-side', '7-a-side', '9-a-side', '11-a-side')
     or (select count(*) from public.pitches where venue_id = p_venue.id and p_format = any (formats)) < 2 then
    return 'invalid_format';
  end if;
  v_end := p_start + interval '2 hours';
  select * into v_hours from public.venue_hours_on(p_venue.id, p_day);
  if v_hours.closed then
    return 'venue_closed';
  end if;
  if v_end <= p_start or v_hours.opens is null or p_start < v_hours.opens or v_end > v_hours.closes then
    return 'outside_opening_hours';
  end if;
  if public.slot_price_cents(p_venue.id, p_day, p_start, v_end, p_format) is null then
    return 'price_not_set';
  end if;
  -- Bug 7: last, so only a slot Premium could book says premium_required.
  if not p_premium then
    return 'premium_required';
  end if;
  return null;
end;
$$;
