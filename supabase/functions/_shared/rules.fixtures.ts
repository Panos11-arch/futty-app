// Test-only: spec 13's rules as the migration's defaults
// (supabase/migrations/*_pay_app_rules.sql), and a changed copy to check that
// what's built from the rules follows them with no code change.
import type { AppRules } from './rules.ts';

/** The defaults in the migration, which are spec 13's numbers. */
export const SPEC_RULES: AppRules = {
  // F1 (decided 4 December): €0.45 per player however you pay
  // (20261205085622_pay_f1_fees.sql), and the venue's €0.05 per player.
  fee_each_pays_cents: 45,
  fee_pay_all_cents: 45,
  fee_premium_cents: 0,
  gipedo_fee_cents: 45,
  venue_fee_per_player_cents: 5,
  window_standard_days: 7,
  window_premium_days: 14,
  free_cancel_minutes: 60,
  // P1a (decided 7 December): €0.50 kept; the venue chooses 6, 12 or 24
  // hours (12 by default); 6 hours stays for older bookings. 13 December
  // (spec 13, "Moving bookings, refunds until kickoff ..."): or until
  // kickoff, 0.
  cancel_fee_cents: 50,
  refund_cutoff_hours: 6,
  refund_cutoff_choices: [0, 6, 12, 24],
  refund_cutoff_default_hours: 12,
  refund_choice_hours: 48,
  capture_delay_minutes: 60,
  payment_window_minutes: 15,
  guarantee_hold_lead_hours: 72,
  guarantee_retry_hours: 6,
  collection_delay_hours: 2,
  credit_expiry_months: 12,
  gipedo_max_days: 5,
  gipedo_opponent_hours: 24,
  premium_price_label: '€4.99',
  premium_plus_price_label: '€7.99',
  weather_rain_chance_pct: 60,
  weather_heavy_rain: true,
  weather_wind_kmh: 40,
  weather_thunderstorms: true,
  weather_heat_c: 38,
  saved_searches_max: 5,
  // The ads switch's default (20261201120151_pay_ads_switch.sql): off.
  ads_live: false,
  // G1's default (20261128205607_match_g1_games.sql).
  games_lives_per_day: 3,
  // The demo venue's default (20261201170000_pay_demo_venue.sql).
  demo_venue_visibility: 'everyone',
};

export const CHANGED_RULES: AppRules = {
  ...SPEC_RULES,
  fee_each_pays_cents: 90,
  fee_pay_all_cents: 60,
  fee_premium_cents: 10,
  gipedo_fee_cents: 70,
  venue_fee_per_player_cents: 8,
  window_standard_days: 3,
  window_premium_days: 5,
  free_cancel_minutes: 30,
  capture_delay_minutes: 30,
  cancel_fee_cents: 150,
  refund_cutoff_hours: 4,
  refund_cutoff_choices: [4, 8],
  refund_cutoff_default_hours: 8,
  refund_choice_hours: 24,
  payment_window_minutes: 30,
  guarantee_hold_lead_hours: 48,
  collection_delay_hours: 3,
  credit_expiry_months: 6,
  gipedo_max_days: 3,
  gipedo_opponent_hours: 12,
  premium_price_label: '€4.49',
  premium_plus_price_label: '€7.49',
  games_lives_per_day: 5,
};
