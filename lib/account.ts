import { Platform } from 'react-native';

import { getAppleDeletionCode } from '@/lib/auth-providers';
import { readFunctionError, wordsForReason } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
import { formatEuros } from '@/lib/money/format';
import { clearHasUsername } from '@/lib/profile-setup-flag';
import { supabase } from '@/lib/supabase';

/** Read when it's needed, so it follows the phone's language. */
const networkError = () => t('account.errors.network');

/** Why the account wasn't deleted, and where the player can sort it out:
 *  'bookings' for upcoming games (My bookings), 'payments' for money owed
 *  (Payments), from the server's `reason` (spec 13 "Deleting an account"). */
export type DeleteFailure = { message: string; fix: 'bookings' | 'payments' | null };

function failure(message: string, fix: DeleteFailure['fix'] = null): DeleteFailure {
  return { message, fix };
}

/** delete-account's `reason` codes and their words (N4c-3). The Apple line
 *  is the one the app already shows before asking Apple (same words). */
const DELETE_ERROR_KEYS: Record<string, string> = {
  upcoming_games: 'settings.deleteErrors.upcomingGames',
  owed_check_failed: 'settings.deleteErrors.owedCheckFailed',
  account_load_failed: 'settings.deleteErrors.accountLoadFailed',
  apple_id_mismatch: 'settings.deleteErrors.appleIdMismatch',
  apple_revoke_failed: 'settings.deleteErrors.appleRevokeFailed',
  apple_confirm_needed: 'settings.appleConfirm',
  profile_delete_failed: 'settings.deleteErrors.profileDeleteFailed',
  login_delete_failed: 'settings.deleteErrors.loginDeleteFailed',
};

/** The words for delete-account's refusal, in the app's language. Money owed
 *  shows the server's own cents (`owed_cents`), formatted for the language;
 *  the app never works the amount out. Without a code (a function not yet
 *  redeployed) the server's English is shown, as before. */
export function deleteErrorWords(reason: string | null, message: string, body: Record<string, unknown> | null): string {
  if (reason === 'money_owed') {
    const cents = body?.owed_cents;
    if (typeof cents === 'number' && Number.isInteger(cents)) {
      return t('settings.deleteErrors.moneyOwed', { amount: formatEuros(cents) });
    }
    return message;
  }
  return wordsForReason(reason, message, DELETE_ERROR_KEYS);
}

/** Permanently deletes the signed-in user's account
 *  (supabase/functions/delete-account). Resolves to why it wasn't deleted,
 *  or null on success.
 *
 *  An account that uses Sign in with Apple confirms with Apple once more
 *  first on iOS: the server needs that fresh code to revoke the user's Apple
 *  token, as App Review requires (P13). Android and web can't show the Apple
 *  sheet, so there the account is deleted without the revoke, which the
 *  server logs (decided 13 November, for Panos to confirm). */
export async function deleteMyAccount(): Promise<DeleteFailure | null> {
  let usesApple: boolean;
  let userId: string;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return failure(networkError());
    userId = data.user.id;
    usesApple = data.user.identities?.some((identity) => identity.provider === 'apple') ?? false;
  } catch {
    return failure(networkError());
  }

  const body: { platform: string; appleAuthorizationCode?: string } = { platform: Platform.OS };
  if (usesApple && Platform.OS === 'ios') {
    try {
      const code = await getAppleDeletionCode();
      if (!code) return failure(t('settings.appleConfirm'));
      body.appleAuthorizationCode = code;
    } catch (cause) {
      return failure(cause instanceof Error ? cause.message : t('settings.appleFailed'));
    }
  }

  const { error } = await supabase.functions.invoke<{ deleted: boolean }>('delete-account', { body });
  if (error) {
    const { message, body, reason } = await readFunctionError(error);
    return failure(
      deleteErrorWords(reason, message, body),
      reason === 'upcoming_games' ? 'bookings' : reason === 'money_owed' ? 'payments' : null
    );
  }
  // The account is gone: this device must not remember it as having a username.
  await clearHasUsername(userId);
  return null;
}
