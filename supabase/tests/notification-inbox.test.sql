-- Notifications inbox: every row has a round disc (lib/notification-inbox.ts
-- NOTIFICATION_DISC_KIND, a Record over lib/notifications.ts
-- NOTIFICATION_TYPES). This fails when the server gets a type the app's list
-- lacks, or loses one: add it to NOTIFICATION_TYPES and give it a disc.

begin;
do $$
declare
  v_app text[] := array[
    'account_restricted', 'account_warned', 'booking_cancelled', 'booking_cancelled_by_venue', 'booking_goodwill_refund',
    'booking_invite', 'booking_invite_declined', 'booking_late_refund_filled', 'booking_move_pay_difference', 'booking_moved',
    'booking_pitch_moved', 'booking_slot', 'booking_spot_lapsed', 'booking_spot_released', 'booking_switched',
    'cancellation_fee_failed', 'cash_unpaid_prompt', 'competition_not_premium', 'content_hidden', 'content_removed',
    'credit_dispute_lost', 'credit_on_hold', 'credit_refunded', 'credit_released', 'debt_created',
    'debt_settled', 'fixture_agreed', 'fixture_message', 'followed_team_match', 'followed_team_opponent_wanted',
    'followed_team_result', 'friend_accepted', 'friend_request', 'futty_games', 'game_feedback', 'gipedo_no_opponent',
    'gipedo_opponent_left', 'gipedo_pulled_out', 'gipedo_result_needed', 'gipedo_settled', 'guarantee_charged',
    'guarantee_hold_failed', 'la_rouleta_cancelled', 'la_rouleta_hold_failed', 'la_rouleta_invite', 'la_rouleta_needs_teams',
    'la_rouleta_spot_released', 'match_after_game', 'match_payment_due', 'match_reminder_24h', 'match_reminder_2h',
    'match_result_confirmed', 'match_result_disputed', 'match_result_submitted', 'match_score_check',
    'match_score_mismatch', 'match_score_rejected', 'message_new', 'motm_vote_open', 'next_game_lock_screen',
    'no_opponent', 'no_opponent_reminder', 'opponent_matched', 'opponent_none_left', 'opponent_pay_now',
    'opponent_search_resumed', 'opponent_search_stopped', 'opposition_found', 'opposition_invite',
    'opposition_lapsed', 'opposition_left', 'post_commented', 'post_invite', 'post_liked', 'premium_ended', 'premium_offers', 'saved_search_match',
    'short_game_warning', 'squad_post', 'streak_badge', 'team_captain', 'team_invite', 'team_invite_accepted', 'team_invite_declined', 'team_member_removed', 'team_player_left',
    'team_of_the_week', 'top_up_charged', 'tournament_cancelled', 'tournament_deadline_moved',
    'tournament_entry_refunded', 'tournament_moved_up', 'tournament_sub_dropped', 'tournament_team_released',
    'venue_booking_cancelled', 'venue_closed_new_bookings', 'venue_condition_warning', 'venue_credit_dispute_lost',
    'venue_credit_refunded', 'venue_daily_summary',
    'venue_new_booking', 'venue_order_paid', 'venue_order_refunded', 'venue_pitch_freed', 'venue_player_accepted', 'venue_player_added', 'venue_player_declined',
    'venue_player_offered', 'venue_player_removed', 'venue_player_requested', 'venue_player_withdrawn',
    'venue_short_game'
  ];
  v_missing text[];
  v_gone text[];
begin
  select coalesce(array_agg(type order by type), '{}') into v_missing
  from public.notification_types where type <> all (v_app);
  select coalesce(array_agg(t order by t), '{}') into v_gone
  from unnest(v_app) t where t not in (select type from public.notification_types);
  if cardinality(v_missing) > 0 then
    raise exception 'types without a disc in the app (lib/notifications.ts NOTIFICATION_TYPES): %', v_missing;
  end if;
  if cardinality(v_gone) > 0 then
    raise exception 'types the app lists that the server no longer has: %', v_gone;
  end if;
  raise notice 'notification inbox: every server type has a disc in the app: passed';
end $$;
rollback;
