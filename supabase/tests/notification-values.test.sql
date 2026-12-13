-- N4c-1a: notifications in the player's language, the foundation
-- (migration match_n4c_notification_values; Panos, 8 December).
--   1. An old-style notification is unchanged: title and body as given (or
--      the type's name and an empty body), no marker.
--   2. push_deliveries_due also returns the receiver's profiles.language
--      (en, el or null); profile_languages gives the set ones. Both internal.
--   3. premium_ended and competition_not_premium are no longer always sent:
--      on by default, a player can switch them off.
--   4. premium_ended: today's English plus the values and the marker; a push
--      when on, none when off (the inbox row is still written), held in quiet
--      hours; once per ending, not on every profile update.
--   5. competition_not_premium at kickoff, league and tournament (one side or
--      both short): today's English plus variant, short_side, other_side
--      (left out when both are short) and players_needed; one notification
--      and one push per captain, the tick run twice.
--   6. The converted types are not WhatsApp types, except N4c-1c's three
--      match reminders (WhatsApp sends their stored English: decision 3);
--      no function other than the converted writers (five here, 18 more in
--      N4c-1b, 21 in N4c-1c, 21 in N4c-1d, two in P3a, 20 more in N4c-1e, three
--      more in N4c-1e2, six more in N4c-1f) puts the "words": "values" marker
--      in data.
-- The other three converted writers (match_score_rejected,
-- booking_invite_declined, credit_released) are checked beside the English
-- their own tests already pin: match-s13b-8-playtomic-levels,
-- match-i1-invite-popup and pay-c1-credit-refunds.
begin;

update public.app_rules set premium_competition_from = now() - interval '30 days';

create function tests.nv_token(p_profile uuid, p_token text)
returns void
language sql
as $$
  insert into public.push_tokens (profile_id, token, platform) values (p_profile, p_token, 'ios');
$$;

-- p_profile's deliveries of p_type: status, in order.
create function tests.nv_deliveries(p_profile uuid, p_type text)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(d.status order by d.created_at, d.id), '{}')
  from public.notification_deliveries d join public.notifications n on n.id = d.notification_id
  where n.profile_id = p_profile and n.type = p_type;
$$;

-- Quiet hours around now, in Cyprus time.
create function tests.nv_quiet_now(p_profile uuid)
returns void
language sql
as $$
  insert into public.notification_quiet_hours (profile_id, starts_local, ends_local)
  values (p_profile, ((now() at time zone 'Asia/Nicosia') - interval '1 hour')::time,
          ((now() at time zone 'Asia/Nicosia') + interval '1 hour')::time);
$$;

create function tests.nv_off(p_profile uuid, p_type text)
returns void
language sql
as $$
  insert into public.notification_settings (profile_id, type, enabled) values (p_profile, p_type, false);
$$;

create function tests.nv_lapse(p_profile uuid, p_ago interval)
returns void
language sql
as $$
  update public.profiles set is_premium = false where id = p_profile;
  update public.profiles set premium_ended_at = now() - p_ago where id = p_profile;
$$;

create function tests.nv_kicked_off(p_match uuid)
returns void
language sql
as $$
  update public.matches
  set kickoff_at = now() - interval '1 minute', ends_at = now() + interval '49 minutes',
      result_deadline_at = now() + interval '1 day'
  where id = p_match;
$$;

-- ---- 1. Old style: unchanged ---------------------------------------------------------------------------------------

do $$
declare
  v_player uuid := tests.create_user('nv-1@futty.test');
  v_row public.notifications;
begin
  perform public.send_notification(v_player, 'match_result_submitted',
    jsonb_build_object('title', 'Check the score', 'body', 'Bibs 5–3 Non-bibs', 'matchId', 'm1'));
  select * into v_row from public.notifications where profile_id = v_player and type = 'match_result_submitted';
  assert (v_row.title, v_row.body, v_row.data) = ('Check the score'::text, 'Bibs 5–3 Non-bibs'::text, '{"matchId": "m1"}'::jsonb),
    format('as given, no marker, got %s', to_jsonb(v_row));
  perform public.send_notification(v_player, 'streak_badge', '{}');
  select * into v_row from public.notifications where profile_id = v_player and type = 'streak_badge';
  assert (v_row.title, v_row.body, v_row.data) = ('Streak Badge'::text, ''::text, '{}'::jsonb),
    format('the type''s name and an empty body, got %s', to_jsonb(v_row));
end $$;

-- ---- 2. The receiver's language -------------------------------------------------------------------------------------

do $$
declare
  v_en uuid := tests.create_user('nv-2-en@futty.test');
  v_el uuid := tests.create_user('nv-2-el@futty.test');
  v_none uuid := tests.create_user('nv-2-none@futty.test');
  v jsonb;
begin
  update public.profiles set language = 'en' where id = v_en;
  update public.profiles set language = 'el' where id = v_el;
  perform tests.nv_token(v_en, 'ExponentPushToken[nv-en]');
  perform tests.nv_token(v_el, 'ExponentPushToken[nv-el]');
  perform tests.nv_token(v_none, 'ExponentPushToken[nv-none]');
  perform public.send_notification(x, 'match_score_rejected',
    jsonb_build_object('title', 'Your score was rejected', 'body', 'Check it and fix it.', 'words', 'values'))
  from unnest(array[v_en, v_el, v_none]) x;

  perform tests.act_as_service_role();
  select jsonb_object_agg(d.token, coalesce(d.language, 'none')) into v
  from public.push_deliveries_due(500) d where d.token like 'ExponentPushToken[nv-%';
  perform tests.act_as_postgres();
  assert v = '{"ExponentPushToken[nv-en]": "en", "ExponentPushToken[nv-el]": "el", "ExponentPushToken[nv-none]": "none"}'::jsonb,
    format('each push with its receiver''s language, got %s', v);

  perform tests.act_as_service_role();
  v := public.profile_languages(array[v_en, v_el, v_none]);
  perform tests.act_as_postgres();
  assert v = jsonb_build_object(v_en, 'en', v_el, 'el'), format('the set ones only, got %s', v);
  assert public.profile_languages('{}') = '{}'::jsonb, 'none asked: none';

  assert not has_function_privilege('authenticated', 'public.push_deliveries_due(integer)', 'execute')
     and not has_function_privilege('anon', 'public.push_deliveries_due(integer)', 'execute'), 'push_deliveries_due: internal';
  assert not has_function_privilege('authenticated', 'public.profile_languages(uuid[])', 'execute')
     and not has_function_privilege('anon', 'public.profile_languages(uuid[])', 'execute'), 'profile_languages: internal';
  assert has_function_privilege('service_role', 'public.profile_languages(uuid[])', 'execute'), 'for the Edge Functions';
end $$;

-- ---- 3. Not always sent any more -----------------------------------------------------------------------------------

do $$
declare
  v_player uuid := tests.create_user('nv-3@futty.test');
begin
  assert (select array_agg((type, always_sent, default_enabled)::text order by type) from public.notification_types
          where type in ('premium_ended', 'competition_not_premium'))
         = array['(competition_not_premium,f,t)', '(premium_ended,f,t)'], 'a switch each, on by default';
  perform tests.act_as(v_player);
  assert tests.error_of(format('insert into public.notification_settings (profile_id, type, enabled) values (%L, %L, false)',
    v_player, 'premium_ended')) is null, 'a player can switch premium_ended off';
  assert tests.error_of(format('insert into public.notification_settings (profile_id, type, enabled) values (%L, %L, false)',
    v_player, 'competition_not_premium')) is null, 'and competition_not_premium';
  perform tests.act_as_postgres();
end $$;

-- ---- 4. premium_ended ----------------------------------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('nv-4-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_team uuid := tests.s10a_team('NV-4 Rovers', 5);
  m uuid[] := tests.s10a_members(v_team);
  v_league uuid := tests.s10_league();
  v_row public.notifications;
begin
  assert tests.s10a_register(v_t, v_team) is null, 'in the tournament';
  assert tests.error_as(m[1], format('select public.register_team_for_league(%L, %L)', v_league, v_team)) is null, 'in the league';
  perform tests.nv_token(m[2], 'ExponentPushToken[nv-4-on]');
  perform tests.nv_token(m[3], 'ExponentPushToken[nv-4-off]');
  perform tests.nv_token(m[4], 'ExponentPushToken[nv-4-quiet]');
  perform tests.nv_off(m[3], 'premium_ended');
  perform tests.nv_quiet_now(m[4]);

  update public.profiles set is_premium = false where id = any(m[2:4]);

  select * into v_row from public.notifications where profile_id = m[2] and type = 'premium_ended';
  assert (v_row.title, v_row.body) = ('Premium ended'::text, 'Renew within 7 days to keep playing in S10 League, S10A Cup'::text),
    'today''s English, got ' || v_row.body;
  assert v_row.data = '{"words": "values", "competitions": "S10 League, S10A Cup"}'::jsonb, format('the values, got %s', v_row.data);
  assert tests.nv_deliveries(m[2], 'premium_ended') = array['queued'], 'on (no saved row): pushed';
  assert (select count(*) from public.notifications where profile_id = m[3] and type = 'premium_ended') = 1
         and tests.nv_deliveries(m[3], 'premium_ended') = '{}', 'switched off: in the inbox, no push';
  assert tests.nv_deliveries(m[4], 'premium_ended') = array['held_quiet_hours'], 'in quiet hours: held';

  -- Other updates to a lapsed profile: nothing more.
  update public.profiles set first_name = 'Nikos' where id = m[2];
  update public.profiles set premium_ended_at = premium_ended_at where id = m[2];
  assert (select count(*) from public.notifications where profile_id = m[2] and type = 'premium_ended') = 1,
    'once per ending';
  assert cardinality(tests.nv_deliveries(m[2], 'premium_ended')) = 1, 'one push';

  -- Renewed, then ended again: a second ending, a second notice.
  perform tests.make_premium(m[2]);
  update public.profiles set is_premium = false where id = m[2];
  assert (select count(*) from public.notifications where profile_id = m[2] and type = 'premium_ended') = 2,
    'a new ending: told again';
end $$;

-- ---- 5. competition_not_premium: a league ------------------------------------------------------------------------

do $$
declare
  h uuid[] := array[tests.create_user('nv-5-h1@futty.test'), tests.create_user('nv-5-h2@futty.test'),
                    tests.create_user('nv-5-h3@futty.test'), tests.create_user('nv-5-h4@futty.test'),
                    tests.create_user('nv-5-h5@futty.test')];
  a uuid[] := array[tests.create_user('nv-5-a1@futty.test'), tests.create_user('nv-5-a2@futty.test'),
                    tests.create_user('nv-5-a3@futty.test'), tests.create_user('nv-5-a4@futty.test'),
                    tests.create_user('nv-5-a5@futty.test')];
  t_h uuid := tests.s10_team('NV-5 Short', h[1], h[2:5]);
  t_a uuid := tests.s10_team('NV-5 Deep', a[1], a[2:5]);
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_h, t_a]);
  v_match uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_h, t_a), now() + interval '2 days');
  v_row public.notifications;
begin
  perform tests.nv_token(h[1], 'ExponentPushToken[nv-5-h]');
  perform tests.nv_token(a[1], 'ExponentPushToken[nv-5-a]');
  perform tests.nv_lapse(h[5], interval '8 days');
  perform tests.nv_kicked_off(v_match);

  perform public.competition_premium_tick(now());
  perform public.competition_premium_tick(now());

  for v_row in select * from public.notifications where profile_id in (h[1], a[1]) and type = 'competition_not_premium' loop
    assert (v_row.title, v_row.body)
           = ('Forfeit: not enough Premium players'::text,
              'NV-5 Short didn''t have 5 players with Premium at kickoff, so NV-5 Deep win by forfeit.'::text),
      'today''s English, got ' || v_row.body;
    assert v_row.data = jsonb_build_object('matchId', v_match, 'words', 'values', 'variant', 'league',
                                           'short_side', 'NV-5 Short', 'other_side', 'NV-5 Deep', 'players_needed', 5),
      format('the values, got %s', v_row.data);
  end loop;
  assert tests.notified(h[1], 'competition_not_premium') = 1 and tests.notified(a[1], 'competition_not_premium') = 1,
    'one notification per captain, the tick run twice';
  assert tests.nv_deliveries(h[1], 'competition_not_premium') = array['queued']
     and tests.nv_deliveries(a[1], 'competition_not_premium') = array['queued'], 'and one push each';
end $$;

-- A captain who switched it off: in the inbox, no push. In quiet hours: held.
do $$
declare
  cap_h uuid := tests.create_user('nv-5b-cap-h@futty.test');
  cap_a uuid := tests.create_user('nv-5b-cap-a@futty.test');
  h uuid[] := array[tests.create_user('nv-5b-h2@futty.test'), tests.create_user('nv-5b-h3@futty.test'),
                    tests.create_user('nv-5b-h4@futty.test'), tests.create_user('nv-5b-h5@futty.test')];
  a uuid[] := array[tests.create_user('nv-5b-a2@futty.test'), tests.create_user('nv-5b-a3@futty.test'),
                    tests.create_user('nv-5b-a4@futty.test'), tests.create_user('nv-5b-a5@futty.test')];
  t_h uuid := tests.s10_team('NV-5B Home', cap_h, h);
  t_a uuid := tests.s10_team('NV-5B Away', cap_a, a);
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_h, t_a]);
  v_match uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_h, t_a), now() + interval '2 days');
begin
  perform tests.nv_token(cap_h, 'ExponentPushToken[nv-5b-h]');
  perform tests.nv_token(cap_a, 'ExponentPushToken[nv-5b-a]');
  perform tests.nv_off(cap_h, 'competition_not_premium');
  perform tests.nv_quiet_now(cap_a);
  perform tests.nv_lapse(a[4], interval '8 days');
  perform tests.nv_kicked_off(v_match);
  perform public.competition_premium_tick(now());
  assert tests.notified(cap_h, 'competition_not_premium') = 1 and tests.nv_deliveries(cap_h, 'competition_not_premium') = '{}',
    'switched off: in the inbox, no push';
  assert tests.nv_deliveries(cap_a, 'competition_not_premium') = array['held_quiet_hours'], 'in quiet hours: held';
  assert (select data ->> 'short_side' from public.notifications where profile_id = cap_h and type = 'competition_not_premium')
         = 'NV-5B Away', 'the away side is the short one';
end $$;

-- ---- 5. competition_not_premium: a tournament ----------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('nv-5t-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_teams uuid[] := tests.s10a_groups(v_admin, v_t);
  v_one uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[1], v_teams[2]), now() + interval '2 days');
  v_both uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[5], v_teams[6]), now() + interval '2 days');
  v_label text;
  v_other text;
  v_data jsonb;
  v_cap uuid;
begin
  foreach v_cap in array array[tests.s10a_captain(v_teams[1]), tests.s10a_captain(v_teams[2]),
                               tests.s10a_captain(v_teams[5]), tests.s10a_captain(v_teams[6])] loop
    perform tests.nv_token(v_cap, 'ExponentPushToken[nv-5t-' || v_cap || ']');
  end loop;
  perform tests.nv_lapse((tests.s10a_members(v_teams[1]))[2], interval '8 days');
  perform tests.nv_lapse((tests.s10a_members(v_teams[5]))[2], interval '8 days');
  perform tests.nv_lapse((tests.s10a_members(v_teams[6]))[2], interval '8 days');
  perform tests.nv_kicked_off(v_one);
  perform tests.nv_kicked_off(v_both);

  perform public.competition_premium_tick(now());
  perform public.competition_premium_tick(now());

  select ms.label into v_label from public.match_sides ms where ms.match_id = v_one and ms.team_id = v_teams[1];
  select ms.label into v_other from public.match_sides ms where ms.match_id = v_one and ms.team_id = v_teams[2];
  v_cap := tests.s10a_captain(v_teams[2]);
  assert (select (title, body) from public.notifications where profile_id = v_cap and type = 'competition_not_premium')
         = ('Not enough Premium players'::text,
            format('%s didn''t have 5 players with Premium at kickoff. The organiser will set the result.', v_label)),
    'one side short: today''s English';
  select data into v_data from public.notifications where profile_id = v_cap and type = 'competition_not_premium';
  assert v_data = jsonb_build_object('matchId', v_one, 'tournamentId', v_t, 'words', 'values', 'variant', 'tournament_one_short',
                                     'players_needed', 5, 'short_side', v_label, 'other_side', v_other),
    format('one side short: the values, got %s', v_data);

  v_cap := tests.s10a_captain(v_teams[6]);
  select data into v_data from public.notifications where profile_id = v_cap and type = 'competition_not_premium';
  assert v_data = jsonb_build_object('matchId', v_both, 'tournamentId', v_t, 'words', 'values',
                                     'variant', 'tournament_both_short', 'players_needed', 5),
    format('both short: no sides, got %s', v_data);

  foreach v_cap in array array[tests.s10a_captain(v_teams[1]), tests.s10a_captain(v_teams[2]),
                               tests.s10a_captain(v_teams[5]), tests.s10a_captain(v_teams[6])] loop
    assert tests.notified(v_cap, 'competition_not_premium') = 1, 'one notification per captain, the tick run twice';
    assert tests.nv_deliveries(v_cap, 'competition_not_premium') = array['queued'], 'and one push';
  end loop;
end $$;

-- ---- 6. WhatsApp and the marker --------------------------------------------------------------------------------------

do $$
declare
  v_converted text[] := array['premium_ended', 'competition_not_premium', 'match_score_rejected',
                              'booking_invite_declined', 'credit_released',
                              -- N4c-1b
                              'friend_request', 'friend_accepted', 'post_liked', 'post_commented', 'post_invite',
                              'message_new', 'team_captain', 'team_member_removed', 'team_invite',
                              'team_invite_declined', 'team_invite_accepted', 'team_player_left', 'content_hidden',
                              'content_removed', 'account_warned', 'account_restricted', 'squad_post', 'futty_games',
                              -- N4c-1c
                              'match_result_submitted', 'match_score_mismatch', 'match_result_confirmed',
                              'match_result_disputed', 'match_score_check', 'motm_vote_open', 'match_reminder_24h',
                              'match_reminder_2h', 'followed_team_match', 'match_after_game', 'game_feedback',
                              'followed_team_result', 'followed_team_opponent_wanted', 'team_of_the_week',
                              'premium_offers', 'streak_badge', 'fixture_agreed', 'fixture_message',
                              'tournament_moved_up', 'tournament_team_released', 'tournament_sub_dropped',
                              'tournament_cancelled', 'tournament_entry_refunded', 'tournament_deadline_moved',
                              -- P4a: written with the values from the start.
                              'la_rouleta_invite', 'la_rouleta_needs_teams', 'la_rouleta_cancelled',
                              'la_rouleta_spot_released', 'la_rouleta_hold_failed',
                              -- N4c-1d
                              'booking_spot_released', 'booking_spot_lapsed', 'venue_closed_new_bookings',
                              'booking_pitch_moved', 'booking_slot', 'booking_invite', 'opposition_invite',
                              'opposition_found', 'opposition_left', 'opposition_lapsed', 'opponent_none_left',
                              'opponent_matched', 'opponent_pay_now', 'opponent_search_resumed',
                              'opponent_search_stopped', 'saved_search_match', 'gipedo_opponent_left',
                              'gipedo_pulled_out',
                              -- N4c-1e: money (none is a WhatsApp type)
                              'guarantee_hold_failed', 'top_up_charged', 'debt_created', 'debt_settled',
                              'guarantee_charged', 'booking_cancelled', 'cancellation_fee_failed', 'match_payment_due',
                              'gipedo_no_opponent', 'gipedo_settled', 'venue_condition_warning', 'no_opponent_reminder',
                              'cash_unpaid_prompt', 'short_game_warning', 'credit_refunded', 'credit_on_hold',
                              'credit_dispute_lost',
                              -- N4c-1e2 (none is a WhatsApp type)
                              'no_opponent', 'booking_switched',
                              -- N4c-1f: venue staff (none is a WhatsApp type)
                              'venue_new_booking', 'venue_booking_cancelled', 'venue_short_game',
                              'venue_daily_summary', 'venue_player_requested', 'venue_player_accepted',
                              'venue_player_declined', 'venue_player_removed', 'venue_player_withdrawn',
                              'venue_player_added', 'venue_player_offered', 'venue_credit_refunded',
                              'venue_credit_dispute_lost', 'venue_pitch_freed',
                              -- Spec 13, moving bookings (13 December)
                              'booking_moved', 'booking_move_pay_difference'];
  -- N4c-1c: the converted WhatsApp types. Their template reads the stored
  -- title and body, which stay today's English (decision 3), so their
  -- WhatsApp messages are unchanged (match-whatsapp-2-sending checks them).
  v_whatsapp text[] := array['match_after_game', 'match_reminder_24h', 'match_reminder_2h'];
  v_writers text[] := array['profiles_premium_ended_notify', 'competition_premium_tick', 'respond_to_match_score',
                            'decline_invite', 'credit_purchase_dispute_closed',
                            -- N4c-1b (decline_invite is above: it writes team_invite_declined too)
                            'send_friend_request', 'accept_friend_request', 'add_comment_internal', 'toggle_like',
                            'invite_to_post', 'send_message', 'pass_captaincy', 'remove_team_member', 'create_my_team',
                            'invite_team_member', 'efek_tell_captain', 'reports_auto_hide', 'admin_moderate',
                            'notify_squad_post_created', 'notify_squad_post_joiner', 'notify_squad_post_matched',
                            -- games_notify_once marks every futty_games notice, including
                            -- game_plays_notify_friends' (which adds only its values).
                            'games_notify_once',
                            -- N4c-1c. match_notify carries no marker of its own: its callers
                            -- pass it in p_values. tournament_notify is unchanged; its callers add it.
                            'submit_match_result', 'respond_to_match_result', 'log_match_result',
                            'match_confirm_result', 'set_match_stats', 'match_dispute_result',
                            'match_open_score_check', 'match_motm_notify', 'notify_followed_team_result',
                            'notify_followed_team_opponent_wanted', 'match_reminders_tick', 'team_of_the_week_tick',
                            'streak_badges_tick', 'notify_fixture_agreed', 'notify_fixture_message',
                            'tournament_move_up', 'admin_cancel_tournament', 'tournament_entry_refunded',
                            'admin_set_groups', 'tournament_deadline_tick', 'admin_update_tournament',
                            -- P4a
                            'invite_la_rouleta_teams', 'la_rouleta_send_warnings', 'la_rouleta_cancel_for_teams',
                            'la_rouleta_confirm', 'la_rouleta_hold_failed',
                            -- N4c-1d
                            'cancel_booking_internal_modes', 'booking_player_lapse_due', 'notify_closed_new_bookings',
                            'notify_venue_block', 'venue_move_booking', 'notify_booking_slot_freed',
                            'booking_invite_send', 'invite_opposition', 'accept_opposition_internal',
                            'opponent_on_side_b_joined', 'booking_side_left', 'losers_pay_pull_out',
                            'booking_side_b_lapse_due', 'opponent_lapse_side_b', 'opponent_offer_next',
                            'answer_opponent_offer', 'opponent_on_side_removed', 'stop_looking',
                            'saved_searches_tick', 'gipedo_withdraw_offer', 'gipedo_pull_out',
                            -- P3a
                            'venue_order_notify_staff', 'venue_order_refunded',
                            -- P1d
                            'late_share_refund_give',
                            -- N4c-1e (cancel_booking_internal_modes, gipedo_pull_out,
                            -- losers_pay_pull_out and credit_purchase_dispute_closed are above;
                            -- the p_body callers pass p_values without the marker)
                            'guarantee_hold_failed', 'collection_top_up_paid', 'create_venue_debt',
                            'debt_settled_now', 'collection_guarantee_done', 'expire_unpaid_booking',
                            'booking_cancel_free', 'gipedo_cancel_booking', 'cancellation_fee_attempted',
                            'release_share_credit_reservation_modes', 'share_payment_held_modes', 'share_card_saved',
                            'gipedo_no_opponent_due', 'gipedo_settlement_done', 'flag_conditions',
                            'booking_no_opponent_reminder_due', 'send_cash_prompts', 'send_short_game_warnings',
                            'credit_purchase_refunded', 'credit_purchase_dispute_opened',
                            -- N4c-1e2 (booking_side_left is above; no_opponent_play and
                            -- switch_notice give the values, their writers add the marker)
                            'booking_no_opponent_due', 'switch_players_per_side', 'switch_half_seven_to_five',
                            -- N4c-1f (credit_purchase_refunded, credit_purchase_dispute_closed and
                            -- the two switch functions are above; venue_daily_summary_words gives
                            -- the values, venue_notifications_tick adds the marker)
                            'venue_notifications_tick', 'request_venue_player', 'answer_venue_player',
                            'remove_venue_player', 'withdraw_venue_player', 'offer_venue_player',
                            -- Spec 13, moving bookings (13 December): booking_moved is written by
                            -- booking_move_apply (booking_move and the paid webhook move through it),
                            -- booking_move_pay_difference by booking_move_pay_difference_notify
                            'booking_move_apply', 'booking_move_pay_difference_notify'];
  -- The marker key itself, as jsonb_build_object or as a jsonb literal writes it:
  -- not the word "words" (cancellation_refund_words, rule_duration_words…).
  v_marker text := '''words''\s*,\s*''values''|"words"\s*:';
begin
  assert (select coalesce(array_agg(type::text order by type), '{}') from public.whatsapp_notification_types
          where type = any(v_converted)) = v_whatsapp,
    'the only converted WhatsApp types are the three match reminders (their template reads the stored English)';
  assert (select strpos(p.prosrc, 'then n.title else n.body') > 0 from pg_proc p
          where p.proname = 'whatsapp_deliveries_due'),
    'WhatsApp''s template parameters are the stored title and body';
  assert (select coalesce(array_agg(p.proname::text order by p.proname), '{}') from pg_proc p
          join pg_namespace s on s.oid = p.pronamespace
          where s.nspname = 'public' and p.prosrc ~ v_marker and p.proname <> all(v_writers)) = '{}',
    'only the converted writers put the marker in data';
  assert (select count(distinct p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
          where s.nspname = 'public' and p.prosrc ~ v_marker and p.proname = any(v_writers)) = 103,
    'and each of them does';
  assert exists (select 1 from pg_proc where proname = 'rule_duration_words'), 'a *_words helper exists and isn''t matched';
end $$;

rollback;
