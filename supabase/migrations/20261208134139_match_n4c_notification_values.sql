-- N4c-1a: notifications in the player's language, the foundation (Panos,
-- 8 December). Spec: docs/specs/14-claude-code-prompts.md, N4c.
--
-- Option (b), confirmed by Panos on 8 December: notifications.title and body
-- stay not null and a converted writer still stores today's English there
-- (app builds already on phones, WhatsApp and anything else read them), plus
-- the values the words are built from and the marker "words": "values" in
-- data. The app (lib/notification-words.ts) and notify-send-pushes
-- (_shared/notification-text.ts) build the words from push.<type> in
-- lib/i18n/en.json and el.json, in the receiver's profiles.language (none =
-- English). Without the marker, or with no words for the type, the stored
-- text is used. Notifications already stored stay as they are. No table
-- changes.
--
-- 1. push_deliveries_due also returns the receiver's profiles.language.
--    Deploy notify-send-pushes and live-activity-pushes before this
--    migration: they treat a missing language as English.
-- 2. profile_languages: the Live Activity's start alert language.
-- 3. premium_ended and competition_not_premium push (Panos, 8 December),
--    following the player's settings like every other push: no longer
--    always sent, on until switched off (default_enabled stays true). No
--    player has a saved row for them (they had no switch).
-- 4. Five writers converted: premium_ended, competition_not_premium,
--    match_score_rejected, booking_invite_declined, credit_released. Each is
--    re-created from its latest definition; only the lines marked N4c-1a
--    change.

-- ---- 1. push_deliveries_due (latest: 20261110200001_match_record_notifications.sql) ----
-- Re-created: the return shape gains language (drop and create, no overload).
drop function public.push_deliveries_due(integer);

create function public.push_deliveries_due(p_limit integer default 100)
returns table (delivery_id uuid, notification_id uuid, type text, token text, title text, body text, data jsonb,
               language text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  update public.notification_deliveries d
  set status = 'dropped'
  from public.notifications n, public.matches m
  where n.id = d.notification_id
    and d.status = 'held_quiet_hours'
    and d.send_after <= now()
    and n.type in ('match_reminder_24h', 'match_reminder_2h')
    and m.id = case
                 when (n.data ->> 'matchId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 then (n.data ->> 'matchId')::uuid
               end
    and m.kickoff_at <= now();

  return query
  with due as (
    select d.id
    from public.notification_deliveries d
    where d.channel = 'push'
      and (d.status = 'queued' or (d.status = 'held_quiet_hours' and d.send_after <= now()))
    order by coalesce(d.send_after, d.created_at), d.id
    limit greatest(p_limit, 0)
    for update skip locked
  )
  update public.notification_deliveries d
  set status = 'sending', claimed_at = now()
  from due, public.push_tokens t, public.notifications n, public.profiles p
  where d.id = due.id and t.id = d.push_token_id and n.id = d.notification_id and p.id = n.profile_id
  returning d.id, n.id, n.type, t.token, n.title, n.body, n.data, p.language;
end;
$$;

-- ---- 2. profile_languages ----
-- Each given player's profiles.language, for those who set one: { "<id>": "el" }.
-- Internal (live-activity-pushes); none = English.
create function public.profile_languages(p_profile_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(p.id, p.language), '{}'::jsonb)
  from public.profiles p
  where p.id = any(p_profile_ids) and p.language is not null;
$$;

revoke all on function public.push_deliveries_due(integer) from public, anon, authenticated;
grant execute on function public.push_deliveries_due(integer) to service_role;
revoke all on function public.profile_languages(uuid[]) from public, anon, authenticated;
grant execute on function public.profile_languages(uuid[]) to service_role;

-- ---- 3. premium_ended and competition_not_premium follow the player's settings ----
update public.notification_types
set always_sent = false
where type in ('premium_ended', 'competition_not_premium');

-- ---- 4. The converted writers ----

-- profiles_premium_ended_notify (latest: 20261207180729_match_premium_leagues.sql).
-- Still once per ending: its trigger fires only when is_premium goes from true to false.
create or replace function public.profiles_premium_ended_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_names text := public.premium_competition_names(new.id);
begin
  if v_names is not null then
    -- N4c-1a: a push through send_notification (settings, quiet hours), with
    -- its values and the "words": "values" marker; today's English stays in
    -- title and body for app builds already on phones.
    perform public.send_notification(new.id, 'premium_ended', jsonb_build_object(
      'title', 'Premium ended',
      'body', format('Renew within 7 days to keep playing in %s', v_names),
      'words', 'values',
      'competitions', v_names));
  end if;
  return null;
end;
$$;

-- competition_premium_tick (latest: 20261208073455_match_premium_followups.sql).
create or replace function public.competition_premium_tick(p_now timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules := public.app_rules_now();
  v_from timestamptz := greatest(v_rules.premium_competition_from,
                                 p_now - make_interval(hours => v_rules.premium_kickoff_window_hours));
  r record;
  v_need integer;
  v_short_a boolean;
  v_short_b boolean;
  v_label_a text;
  v_label_b text;
  v_captains uuid[];
  v_data jsonb;
  v_resynced integer := 0;
  v_forfeited integer := 0;
  v_alerted integer := 0;
begin
  -- 1. Re-sync.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at > p_now
      and exists (
        select 1 from public.match_sides ms, public.competition_side_players(c.match_id, ms.side) x(profile_id)
        where ms.match_id = c.match_id
          and public.premium_eligible(x.profile_id, p_now) <> exists (
            select 1 from public.match_players mp
            where mp.match_id = c.match_id and mp.profile_id = x.profile_id and mp.left_at is null))
  loop
    if r.is_league then
      perform public.league_match_sync_players(r.match_id);
    else
      perform public.tournament_match_sync_players(r.match_id);
    end if;
    v_resynced := v_resynced + 1;
  end loop;

  -- 2. Kickoff.
  for r in
    select c.* from public.competition_premium_matches() c
    where c.status = 'scheduled' and c.kickoff_at <= p_now and c.kickoff_at >= v_from
      and (c.is_league or not exists (
        select 1 from public.admin_alerts a
        where a.kind = 'tournament_not_premium' and a.details ->> 'match_id' = c.match_id::text))
  loop
    v_need := public.tournament_starters(r.format);
    v_short_a := (select count(*) from public.competition_side_players(r.match_id, 'a') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    v_short_b := (select count(*) from public.competition_side_players(r.match_id, 'b') x(p)
                  where public.premium_eligible(x.p, r.kickoff_at)) < v_need;
    continue when not (v_short_a or v_short_b);
    -- League, both short: a double loss, not built yet (see match_premium_leagues).
    continue when r.is_league and v_short_a and v_short_b;

    select ms.label into v_label_a from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'a';
    select ms.label into v_label_b from public.match_sides ms where ms.match_id = r.match_id and ms.side = 'b';
    select array_agg(ms.captain_profile_id) into v_captains from public.match_sides ms where ms.match_id = r.match_id;
    v_data := jsonb_build_object('matchId', r.match_id);

    if r.is_league then
      perform public.record_match_forfeit(r.match_id, case when v_short_a then 'a' else 'b' end, 'not_premium');
      -- N4c-1a: one push per captain through send_notification (settings,
      -- quiet hours), with the values and the "words": "values" marker; today's
      -- English stays in title and body. The match is confirmed above, so the
      -- next tick doesn't pick it again.
      perform public.send_notification(c.captain, 'competition_not_premium', v_data || jsonb_build_object(
        'title', 'Forfeit: not enough Premium players',
        'body', format('%s didn''t have %s players with Premium at kickoff, so %s win by forfeit.',
                       case when v_short_a then v_label_a else v_label_b end, v_need,
                       case when v_short_a then v_label_b else v_label_a end),
        'words', 'values',
        'variant', 'league',
        'short_side', case when v_short_a then v_label_a else v_label_b end,
        'other_side', case when v_short_a then v_label_b else v_label_a end,
        'players_needed', v_need))
      from (select distinct x from unnest(v_captains) x where x is not null) c(captain);
      v_forfeited := v_forfeited + 1;
    else
      insert into public.admin_alerts (kind, details)
      values ('tournament_not_premium', jsonb_build_object(
        'match_id', r.match_id, 'fixture_id', r.fixture_id, 'tournament_id', r.tournament_id, 'stage', r.stage,
        'short_sides', to_jsonb(array_remove(array[case when v_short_a then 'a' end, case when v_short_b then 'b' end], null))));
      -- N4c-1a: as for a league. The alert above stops the next tick
      -- picking this match again. other_side and short_side are left out when
      -- both sides are short.
      perform public.send_notification(c.captain, 'competition_not_premium',
        v_data || jsonb_build_object('tournamentId', r.tournament_id) || jsonb_build_object(
          'title', 'Not enough Premium players',
          'body', case when v_short_a and v_short_b
                       then 'Neither team had enough players with Premium at kickoff. The organiser will set the result.'
                       else format('%s didn''t have %s players with Premium at kickoff. The organiser will set the result.',
                                   case when v_short_a then v_label_a else v_label_b end, v_need)
                  end,
          'words', 'values',
          'variant', case when v_short_a and v_short_b then 'tournament_both_short' else 'tournament_one_short' end,
          'players_needed', v_need)
        || case when v_short_a and v_short_b then '{}'::jsonb
                else jsonb_build_object('short_side', case when v_short_a then v_label_a else v_label_b end,
                                        'other_side', case when v_short_a then v_label_b else v_label_a end)
           end)
      from (select distinct x from unnest(v_captains) x where x is not null) c(captain);
      v_alerted := v_alerted + 1;
    end if;
  end loop;

  return jsonb_build_object('resynced', v_resynced, 'forfeited', v_forfeited, 'alerted', v_alerted);
end;
$$;

-- respond_to_match_score (latest: 20261125140100_match_s13b_logging.sql).
create or replace function public.respond_to_match_score(p_match_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_match public.matches;
  v_state text;
begin
  select * into v_match from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'match_not_found';
  end if;
  if not public.match_is_member(p_match_id, v_uid) then
    raise exception 'not_in_match';
  end if;
  if p_accept is null then
    raise exception 'invalid_answer';
  end if;
  if not exists (select 1 from public.match_score_checkers(p_match_id) c where c = v_uid) then
    raise exception 'cannot_check_score';
  end if;
  v_state := public.match_score_check_state(v_match);
  if v_state is distinct from 'pending' then
    return jsonb_build_object('status', coalesce(v_state, 'none'), 'ignored', true);
  end if;

  update public.matches
  set score_check = case when p_accept then 'accepted' else 'rejected' end, score_check_by = v_uid, score_check_at = now()
  where id = p_match_id;
  if not p_accept then
    perform public.send_notification(e.entered_by, 'match_score_rejected', jsonb_build_object(
      'title', 'Your score was rejected',
      'body', 'Check it and fix it.',
      'matchId', p_match_id,
      'words', 'values'))
    from public.match_score_entries e where e.match_id = p_match_id and e.side = 'a';
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'rejected' end, 'ignored', false);
end;
$$;

-- decline_invite (latest: 20261206204506_match_e1_efek_signup.sql).
create or replace function public.decline_invite(p_invite_id uuid)
returns public.invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invite public.invites;
  v_name text;
  v_booking public.venue_bookings;
  v_team public.teams;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_invite from public.invites where id = p_invite_id for update;
  if v_invite.id is null or v_invite.invited_profile_id <> auth.uid() then
    raise exception 'not_your_invite';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite_not_pending';
  end if;

  update public.invites set status = 'declined', responded_at = now()
  where id = p_invite_id
  returning * into v_invite;

  if not public.blocked_between(auth.uid(), v_invite.invited_by) then
    select public.minor_first_name(p.first_name, p.full_name) into v_name from public.profiles p where p.id = auth.uid();
    if v_invite.kind = 'booking' then
      select * into v_booking from public.venue_bookings where id = v_invite.booking_id;
      perform public.send_notification(v_invite.invited_by, 'booking_invite_declined', jsonb_build_object(
        'title', 'Game invite',
        'body', format('%s declined your game invite for %s at %s.', v_name,
                       to_char(v_booking.booking_day, 'Dy FMDD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
        'inviteId', v_invite.id, 'bookingId', v_invite.booking_id, 'profileId', auth.uid(),
        -- N4c-1a: the values the words are built from.
        'words', 'values', 'name', v_name, 'day', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
        'time', to_char(v_booking.start_time, 'HH24:MI')));
    else
      select * into v_team from public.teams where id = v_invite.team_id;
      perform public.send_notification(v_invite.invited_by, 'team_invite_declined', jsonb_build_object(
        'title', 'Team invite',
        'body', format('%s declined to join %s.', v_name, v_team.name),
        'inviteId', v_invite.id, 'teamId', v_invite.team_id, 'profileId', auth.uid())
        -- E1 decision 9: on an EFEK team's decline the captain gets Resend.
        || coalesce((select jsonb_build_object('tournamentId', t.id)
                     from public.efek_team_tournament(v_invite.team_id) t where t.id is not null), '{}'::jsonb));
    end if;
  end if;
  return v_invite;
end;
$$;

-- credit_purchase_dispute_closed (latest: 20261207125223_pay_credit_refunds.sql).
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
    perform public.credit_purchase_notify(v_purchase,
      'credit_dispute_lost', 'Credit removed',
      format('%s of your credit at %s was removed after your bank''s decision.', public.money_format_euros(v_take), v_venue),
      'venue_credit_dispute_lost', 'Dispute lost',
      format('A %s credit purchase was lost in a card dispute. %s and Stripe''s %s fee come off your next payout.',
             public.money_format_euros(p_amount_cents), public.money_format_euros(v_take),
             public.money_format_euros(p_fee_cents)),
      p_dispute_id || ':closed', v_take);
  end if;
  return jsonb_build_object('result', 'lost', 'taken_back_cents', v_take, 'dispute_fee_cents', p_fee_cents);
end;
$$;
