import type { PostgrestError } from '@supabase/supabase-js';

import { t } from '@/lib/i18n';

/** Maps the plain-text exceptions raised by supabase/legacy/squads.sql. */
export function describeSquadError(error: PostgrestError) {
  switch (error.message) {
    // Spec 13, phone numbers: no joining without a mobile.
    case 'phone_required':
      return t('accountPhone.ask');
    case 'not_authenticated':
      return t('bookSearch.squadErrors.not_authenticated');
    case 'team_required':
      return t('bookSearch.squadErrors.team_required');
    case 'not_captain':
      return t('bookSearch.squadErrors.not_captain');
    case 'players_needed_required':
      return t('bookSearch.squadErrors.players_needed_required');
    case 'invalid_post_type':
      return t('bookSearch.squadErrors.invalid_post_type');
    case 'post_not_found':
      return t('bookSearch.squadErrors.post_not_found');
    case 'not_a_players_post':
      return t('bookSearch.squadErrors.not_a_players_post');
    case 'not_an_opposition_post':
      return t('bookSearch.squadErrors.not_an_opposition_post');
    case 'post_closed':
      return t('bookSearch.squadErrors.post_closed');
    case 'squad_full':
      return t('bookSearch.squadErrors.squad_full');
    case 'already_joined':
      return t('bookSearch.squadErrors.already_joined');
    case 'cannot_offer_own_post':
      return t('bookSearch.squadErrors.cannot_offer_own_post');
    case 'not_joined':
      return t('bookSearch.squadErrors.not_joined');
    case 'not_your_post':
      return t('bookSearch.squadErrors.not_your_post');
    case 'not_matched':
      return t('bookSearch.squadErrors.not_matched');
    case 'too_late_to_cancel':
      return t('bookSearch.squadErrors.too_late_to_cancel');
    case 'invalid_payment_mode':
      return t('bookSearch.squadErrors.invalid_payment_mode');
    case 'not_venue_owner':
      return t('bookSearch.squadErrors.not_venue_owner');
    case 'not_your_venue':
      return t('bookSearch.squadErrors.not_your_venue');
    case 'not_linked_to_booking':
      return t('bookSearch.squadErrors.not_linked_to_booking');
    case 'name_required':
      return t('bookSearch.squadErrors.name_required');
    case 'venue_not_live':
      return t('bookSearch.squadErrors.venue_not_live');
    case 'not_your_booking':
      return t('bookSearch.squadErrors.not_your_booking');
    case 'booking_mismatch':
      return t('bookSearch.squadErrors.booking_mismatch');
    case 'booking_cancelled':
      return t('bookSearch.squadErrors.booking_cancelled');
    // Gipedo Pano (P8).
    case 'already_in_booking':
      return t('bookSearch.squadErrors.already_in_booking');
    case 'cannot_rejoin':
      return t('bookSearch.squadErrors.cannot_rejoin');
    case 'use_gipedo_pull_out':
      return t('bookSearch.squadErrors.use_gipedo_pull_out');
    default:
      return error.message;
  }
}
