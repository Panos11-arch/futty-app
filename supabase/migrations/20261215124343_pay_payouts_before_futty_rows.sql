-- Bug hunt 15 December (venue report, 8; launch blocker): the Payouts
-- screen's «Πριν από τις εκκαθαρίσεις Futty» rows had only booking_id, the
-- English booking_label() and venue_cents, in the order the bookings were
-- made. Each row now also has booking_day and start_time (Cyprus time, as
-- stored) and venue_name, and the rows come by booking_day desc, then
-- start_time desc (the 20 latest games). label stays for older apps.
--
-- venue_payouts_overview: as in 20261207125223_pay_credit_refunds.sql, with
-- only before_payouts changed. Same security: security definer,
-- search_path = '', staff of the venue only, authenticated and service_role.
create or replace function public.venue_payouts_overview(p_venue_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_venue public.venues;
  v_account public.venue_stripe_accounts;
  v_mode boolean;
  v_ready integer;
  v_status text;
begin
  select * into v_venue from public.venues where id = p_venue_id;
  if v_venue.id is null then
    raise exception 'venue_not_found';
  end if;
  if not public.is_venue_staff(p_venue_id, auth.uid()) then
    raise exception 'not_venue_staff';
  end if;
  select * into v_account from public.venue_stripe_accounts where venue_id = p_venue_id;
  v_mode := coalesce(public.payouts_livemode(), v_account.livemode);
  v_status := case
    when v_account.venue_id is null or v_account.livemode is distinct from v_mode then 'not_started'
    when v_account.deauthorized_at is not null then 'disconnected'
    when v_account.payouts_enabled then 'ready'
    when v_account.details_submitted and (v_account.requirements_due > 0 or v_account.disabled_reason is not null)
      then 'needs_information'
    else 'in_progress' end;
  select coalesce(sum(r.venue_cents), 0) into v_ready from public.payout_rows(p_venue_id) r;

  return jsonb_build_object(
    'account', jsonb_build_object('status', v_status, 'venue_live', v_venue.is_live,
                                  'requirements_due', coalesce(v_account.requirements_due, 0)),
    'payouts_from', v_venue.payouts_from,
    'can_receive', coalesce(public.venue_can_receive_payouts(p_venue_id, v_mode), false),
    'ready_cents', greatest(v_ready, 0),
    'owed_to_futty_cents', greatest(-v_ready, 0),
    'sending_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                      where p.venue_id = p_venue_id and p.status = 'pending'),
    'waiting_for_balance_cents', (select coalesce(sum(p.amount_cents), 0) from public.venue_payouts p
                                  where p.venue_id = p_venue_id and p.status = 'pending' and p.waiting_since is not null),
    -- C1: what the venue owes back for credit bought there (a refund, a lost
    -- card dispute and its fee), until a payout takes it.
    'owed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', vp.id, 'reason', vp.reason, 'amount_cents', vp.amount_cents, 'created_at', vp.created_at,
               'credit_purchase_id', vp.credit_purchase_id,
               'label', 'Credit bought by ' || public.profile_display_name(cp.profile_id))
             order by vp.created_at, vp.id)
      from public.venue_payables vp
      join public.credit_purchases cp on cp.id = vp.credit_purchase_id
      where vp.venue_id = p_venue_id and vp.settled_at is null), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'booking_id', p.booking_id, 'credit_purchase_id', p.credit_purchase_id,
               'label', case when p.credit_purchase_id is not null
                             then 'Credit bought by ' || public.profile_display_name(cp.profile_id)
                             else public.booking_label(b) end,
               'amount_cents', p.amount_cents, 'status', p.status, 'created_at', p.created_at, 'sent_at', p.sent_at,
               'waiting', p.waiting_since is not null,
               'bookings', (select count(distinct i.booking_id) from public.venue_payout_items i where i.payout_id = p.id),
               'purchases', (select count(distinct i.credit_purchase_id) from public.venue_payout_items i
                             where i.payout_id = p.id))
             order by p.created_at desc, p.id)
      from (select * from public.venue_payouts where venue_id = p_venue_id order by created_at desc, id limit 50) p
      left join public.venue_bookings b on b.id = p.booking_id
      left join public.credit_purchases cp on cp.id = p.credit_purchase_id), '[]'::jsonb),
    -- Bookings with money in the app from before Futty payouts started here
    -- (all of them while payouts haven't started): never transferred.
    -- Bug hunt 15 December (venue 8): each row also carries the booking's
    -- Cyprus day and start time (as stored) and the venue's name, so the app
    -- writes the line in the venue's language; label (English) stays for
    -- older apps. Rows by when the game is, latest first.
    'before_payouts', coalesce((
      select jsonb_agg(jsonb_build_object('booking_id', x.id, 'label', x.label, 'venue_cents', x.cents,
                                          'booking_day', x.booking_day, 'start_time', x.start_time,
                                          'venue_name', v_venue.name)
                       order by x.booking_day desc, x.start_time desc, x.id)
      from (select b.id, b.booking_day, b.start_time, public.booking_label(b) as label,
                   (select coalesce(sum(l.venue_cents), 0)::integer from public.money_ledger l
                    where l.booking_id = b.id
                      and l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received', 'payout', 'payout_reversed')) as cents
            from public.venue_bookings b
            where b.venue_id = p_venue_id and (v_venue.payouts_from is null or b.created_at < v_venue.payouts_from)
              and exists (select 1 from public.money_ledger l where l.booking_id = b.id and l.venue_cents <> 0
                          and l.kind not in ('cash_received', 'counter_paid', 'debt_cash_received', 'payout', 'payout_reversed'))
            order by b.booking_day desc, b.start_time desc, b.id limit 20) x), '[]'::jsonb));
end;
$$;

revoke all on function public.venue_payouts_overview(uuid) from public, anon;
grant execute on function public.venue_payouts_overview(uuid) to authenticated, service_role;
