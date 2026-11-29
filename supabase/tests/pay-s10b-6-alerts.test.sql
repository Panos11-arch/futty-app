-- S10B: money nobody owns, refunds Stripe keeps refusing, and the admin's
-- squad sheet (review of #254).
--   1. A succeeded entry payment whose intent was never attached is found by
--      its metadata.payment_id and recorded as usual.
--   2. One with no row at all is an orphan: an entry_payment_orphan alert
--      (one per intent), nothing in the ledger; the webhook refunds it.
--   3. A refund Stripe refuses 3 times raises entry_refund_failing, once per
--      payment.
--   4. admin_get_tournament_squads gives each member's role.
begin;

-- 1 and 2: found by its payment id, or an orphan.
do $$
declare
  v_admin uuid := tests.s10a_admin('s10b-6-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_team uuid := tests.s10b_team(v_t, 'S10B-6 Unattached');
  v_m uuid[] := tests.s10a_members(v_team);
  v_plan jsonb;
  v_pay uuid;
  v_other uuid;
  v_result jsonb;
  v_ghost uuid := gen_random_uuid();
  v_error text;
begin
  -- The intent was made but never attached (the function died in between).
  v_plan := public.plan_tournament_entry(v_t, v_m[1]);
  v_pay := (v_plan ->> 'payment_id')::uuid;
  v_result := public.tournament_entry_paid('pi_s10b6_unattached', 1200, 43, v_pay);
  assert v_result ->> 'result' = 'paid', 'found by its payment id, got ' || v_result::text;
  assert (select stripe_intent_id from public.tournament_entry_payments where id = v_pay) = 'pi_s10b6_unattached', 'the intent is kept';
  assert (select status from public.tournament_entry_payments where id = v_pay) = 'paid', 'paid';
  assert (select futty_cents from public.money_ledger where tournament_payment_id = v_pay and kind = 'capture') = 1157,
    'Futty''s part: €12.00 less Stripe''s €0.43';
  assert (public.tournament_entry_paid('pi_s10b6_unattached', 1200, 43, v_pay)) ->> 'result' = 'duplicate', 'recorded once';

  -- No row with that intent or that id: an orphan, alerted once, nothing in the ledger.
  v_result := public.tournament_entry_paid('pi_s10b6_orphan', 1200, 43, v_ghost);
  assert v_result ->> 'result' = 'orphan', 'an orphan, got ' || v_result::text;
  assert (public.tournament_entry_paid('pi_s10b6_orphan', 1200, 43, v_ghost)) ->> 'result' = 'orphan', 'still an orphan';
  assert (select count(*) from public.admin_alerts
          where kind = 'entry_payment_orphan' and resolved_at is null and details ->> 'intent_id' = 'pi_s10b6_orphan') = 1,
    'one alert, however often the webhook comes';
  assert (select (details ->> 'amount_cents')::integer from public.admin_alerts
          where kind = 'entry_payment_orphan' and details ->> 'intent_id' = 'pi_s10b6_orphan') = 1200, 'with its amount';
  assert (select details ->> 'payment_id' from public.admin_alerts
          where kind = 'entry_payment_orphan' and details ->> 'intent_id' = 'pi_s10b6_orphan') = v_ghost::text, 'and the id it named';
  assert not exists (select 1 from public.money_ledger where stripe_intent_id = 'pi_s10b6_orphan'), 'no ledger row';
  -- Without a payment id at all, too.
  assert (public.tournament_entry_paid('pi_s10b6_bare', 1200, 43)) ->> 'result' = 'orphan', 'no metadata: an orphan';

  -- A payment id whose row already has another intent is not taken over.
  v_other := tests.s10b_pay(v_m[2], v_t);
  v_result := public.tournament_entry_paid('pi_s10b6_second', 1200, 43, v_other);
  assert v_result ->> 'result' = 'orphan', 'a second intent for a paid row is an orphan, got ' || v_result::text;
  assert (select stripe_intent_id from public.tournament_entry_payments where id = v_other) <> 'pi_s10b6_second', 'row untouched';
  assert (select count(*) from public.money_ledger where tournament_payment_id = v_other) = 1, 'one capture only';

  -- The webhook's refund goes on the alert.
  perform public.tournament_entry_orphan_refunded('pi_s10b6_orphan', 're_s10b6_orphan');
  assert (select details ->> 'refund_id' from public.admin_alerts
          where kind = 'entry_payment_orphan' and details ->> 'intent_id' = 'pi_s10b6_orphan') = 're_s10b6_orphan', 'refund noted';

  -- The server's only.
  v_error := tests.error_as(v_m[3], 'select public.tournament_entry_orphan_refunded(''pi_x'', ''re_x'')');
  assert v_error like 'permission denied%', 'not for players, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(v_m[3], format('select public.tournament_entry_paid(''pi_x'', 1200, 0, %L)', v_ghost));
  assert v_error like 'permission denied%', 'nor the webhook''s, got ' || coalesce(v_error, 'no error');
end $$;

-- 3: a refund Stripe keeps refusing.
do $$
declare
  v_admin uuid := tests.s10a_admin('s10b-6b-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_team uuid := tests.s10b_team(v_t, 'S10B-6 Withdrawn');
  v_cap uuid := tests.s10a_captain(v_team);
  v_pay uuid;
  v_error text;
begin
  v_pay := tests.s10b_pay(v_cap, v_t);
  perform tests.act_as(v_cap);
  perform public.withdraw_tournament_team(v_t, v_team);
  perform tests.act_as_postgres();
  assert (select status from public.tournament_entry_payments where id = v_pay) = 'refund_due', 'refund due';

  perform public.tournament_entry_refund_failed(v_pay, 'card_declined 1');
  perform public.tournament_entry_refund_failed(v_pay, 'card_declined 2');
  assert not exists (select 1 from public.admin_alerts where kind = 'entry_refund_failing' and tournament_payment_id = v_pay),
    'no alert after 2 refusals';
  perform public.tournament_entry_refund_failed(v_pay, 'card_declined 3');
  assert (select count(*) from public.admin_alerts where kind = 'entry_refund_failing' and tournament_payment_id = v_pay) = 1,
    'alerted on the third';
  assert (select details ->> 'error' from public.admin_alerts where kind = 'entry_refund_failing' and tournament_payment_id = v_pay)
    = 'card_declined 3', 'with the last error';
  perform public.tournament_entry_refund_failed(v_pay, 'card_declined 4');
  assert (select count(*) from public.admin_alerts where kind = 'entry_refund_failing' and tournament_payment_id = v_pay) = 1,
    'one open alert per payment';
  assert (select refund_attempts from public.tournament_entry_payments where id = v_pay) = 4, 'four attempts';

  -- Once resolved, a new run of refusals alerts again.
  update public.admin_alerts set resolved_at = now() where kind = 'entry_refund_failing' and tournament_payment_id = v_pay;
  perform public.tournament_entry_refund_failed(v_pay, 'card_declined 5');
  assert (select count(*) from public.admin_alerts
          where kind = 'entry_refund_failing' and tournament_payment_id = v_pay and resolved_at is null) = 1, 'a new open alert';

  -- It goes through in the end: recorded, the books balance.
  assert public.tournament_entry_refunded(v_pay, 're_s10b6_late'), 'refunded';
  assert (select bool_and(b.balanced) from public.tournament_entry_balance(v_pay) b), 'balanced';
  -- A refused refund after that changes nothing.
  perform public.tournament_entry_refund_failed(v_pay, 'too late');
  assert (select refund_attempts from public.tournament_entry_payments where id = v_pay) = 5, 'not counted once refunded';

  -- Any other kind is still refused.
  v_error := tests.error_of('insert into public.admin_alerts (kind) values (''entry_something'')');
  assert v_error like '%admin_alerts_kind_check%', 'unknown kinds refused, got ' || coalesce(v_error, 'no error');
end $$;

-- 4: the admin's squad sheet reads each member's role.
do $$
declare
  v_admin uuid := tests.s10a_admin('s10b-6c-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin);
  v_team uuid := tests.s10b_team(v_t, 'S10B-6 Roles', 2);
  v_m uuid[] := tests.s10a_members(v_team);
  v jsonb;
  v_squad jsonb;
begin
  perform tests.act_as(v_admin);
  v := public.admin_get_tournament_squads(v_t);
  perform tests.act_as_postgres();
  v_squad := (select e -> 'squad' from jsonb_array_elements(v -> 'teams') e where e ->> 'teamId' = v_team::text);
  assert jsonb_array_length(v_squad) = 7, 'seven in the squad, got ' || jsonb_array_length(v_squad);
  assert (select count(*) from jsonb_array_elements(v_squad) e where e ->> 'role' = 'starter') = 5, 'five starters';
  assert (select count(*) from jsonb_array_elements(v_squad) e where e ->> 'role' = 'sub') = 2, 'two subs';
  assert (select array_agg(e ->> 'profileId' order by e ->> 'profileId') from jsonb_array_elements(v_squad) e where e ->> 'role' = 'sub')
    = (select array_agg(s.profile_id::text order by s.profile_id::text) from public.tournament_squads s
       where s.tournament_id = v_t and s.team_id = v_team and s.role = 'sub'), 'the subs are the stored ones';

  -- The admin sets them with admin_set_squad's p_subs.
  perform tests.act_as(v_admin);
  perform public.admin_set_squad(v_t, v_team, v_m[1:7], array[v_m[1], v_m[2]]);
  v := public.admin_get_tournament_squads(v_t);
  perform tests.act_as_postgres();
  v_squad := (select e -> 'squad' from jsonb_array_elements(v -> 'teams') e where e ->> 'teamId' = v_team::text);
  assert (select array_agg(e ->> 'profileId' order by e ->> 'profileId') from jsonb_array_elements(v_squad) e where e ->> 'role' = 'sub')
    = (select array_agg(x::text order by x::text) from unnest(array[v_m[1], v_m[2]]) x), 'the new subs';
end $$;

rollback;
