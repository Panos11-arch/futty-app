import { Platform } from 'react-native';

import { getAppleDeletionCode } from '@/lib/auth-providers';
import { readFunctionError } from '@/lib/edge-functions';
import { t } from '@/lib/i18n';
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
    const { message, body } = await readFunctionError(error);
    const reason = body?.reason;
    return failure(message, reason === 'upcoming_games' ? 'bookings' : reason === 'money_owed' ? 'payments' : null);
  }
  // The account is gone: this device must not remember it as having a username.
  await clearHasUsername(userId);
  return null;
}
