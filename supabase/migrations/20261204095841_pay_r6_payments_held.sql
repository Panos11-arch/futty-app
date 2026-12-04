-- R6 follow-up (PR #354): my_booking_payments also returns held_cents, the
-- sum of the caller's lines on the booking with status held (not counted):
-- a share whose card is only held, in its free hour. total_paid_cents stays
-- what was taken, so a held €6.80 share is total 0 and held 680; once the
-- hold is taken, total 680 and held 0. 20261204074048_pay_r6_payments_read
-- is already on staging, so the function is recreated here, unchanged
-- otherwise, with the same grants. Read-only: no table changes.

create or replace function public.my_booking_payments(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_booking public.venue_bookings;
  v_lines jsonb;
begin
  if v_me is null then
    raise exception 'not_authenticated';
  end if;
  if not (exists (select 1 from public.booking_payment_shares where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.booking_guarantees where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.booking_collection_items where booking_id = p_booking_id and profile_id = v_me)
          or exists (select 1 from public.venue_debts where booking_id = p_booking_id and profile_id = v_me)) then
    raise exception 'not_found';
  end if;
  select * into v_booking from public.venue_bookings where id = p_booking_id;
  if v_booking.id is null then
    raise exception 'not_found';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', l.kind, 'amount_cents', abs(l.amount_cents), 'method', l.method, 'status', l.status, 'at', l.at,
           'joined_players', l.joined_players, 'capacity', l.capacity, 'reason', l.reason,
           'counts_in_total', l.counts, 'sign', case when l.amount_cents < 0 then 1 else -1 end)
         order by l.place, l.at, l.kind), '[]'::jsonb)
  into v_lines
  from (
    -- One line per way and status: two credits spent on one share are one line.
    select case when m.kind in ('share_card', 'credit_spent', 'cash') then 'share' else m.kind end as kind,
           m.method, m.status, m.counts, min(m.at) as at, sum(m.amount_cents)::integer as amount_cents,
           (m.extra ->> 'joined_players')::integer as joined_players, (m.extra ->> 'capacity')::integer as capacity,
           m.extra ->> 'reason' as reason,
           case when m.kind in ('share_card', 'credit_spent', 'cash', 'cash_card') then 1
                when m.kind in ('unpaid_spots', 'losers_pay') then 2
                when m.kind = 'top_up' then 3
                when m.kind in ('other_half', 'cancellation_fee', 'debt') then 4
                when m.kind = 'refund' then 5
                when m.kind = 'credit_issued' then 6
                else 7 end as place
    from public.payment_movements(v_me) m
    where m.booking_id = p_booking_id and m.kind <> 'credit_expired'
    group by 1, m.kind, m.method, m.status, m.counts, 7, 8, 9, 10
  ) l;

  return jsonb_build_object(
    'booking_id', v_booking.id, 'venue_id', v_booking.venue_id,
    'venue_name', (select name from public.venues where id = v_booking.venue_id),
    'booking_day', v_booking.booking_day, 'start_time', v_booking.start_time, 'format', v_booking.format,
    'lines', v_lines,
    'total_paid_cents', coalesce((
      select -sum(m.amount_cents) from public.payment_movements(v_me) m
      where m.booking_id = p_booking_id and m.counts and m.kind <> 'credit_expired'), 0)::integer,
    -- New: what is only held on the caller's card for this booking (lines
    -- with status held, not counted), so the app can say "€6.80 held".
    'held_cents', coalesce((
      select -sum(m.amount_cents) from public.payment_movements(v_me) m
      where m.booking_id = p_booking_id and m.status = 'held' and not m.counts), 0)::integer,
    'short_game', exists (select 1 from public.booking_collections c
                          where c.booking_id = p_booking_id and c.joined_players < v_booking.capacity));
end;
$$;

revoke all on function public.my_booking_payments(uuid) from public, anon;
grant execute on function public.my_booking_payments(uuid) to authenticated;
