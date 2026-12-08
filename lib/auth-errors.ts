import { AuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

import { t } from '@/lib/i18n';

// N4b-1a: functions, not constants, so each line is read in the phone's
// language when it's shown, never frozen when this file is imported.
export const emailTakenMessage = () => t('auth.errors.emailTaken');
export const linkExpiredMessage = () => t('auth.errors.linkExpired');
export const linkFailedMessage = () => t('auth.errors.linkFailed');
export const resendNeedsEmailMessage = () => t('auth.errors.resendNeedsEmail');

/**
 * Supabase's signUp for an email that already has a confirmed account returns
 * a user with no identities, sends no email and raises no error (so nobody can
 * probe which addresses are registered). Thrown by lib/auth.tsx in that case.
 */
export class EmailTakenError extends Error {
  readonly code = 'email_taken';

  constructor() {
    super(emailTakenMessage());
    this.name = 'EmailTakenError';
  }
}

/**
 * Supabase's raw messages are terse and sometimes misleading — "email rate limit
 * exceeded" reads like a broken app rather than something that clears on its
 * own. Map the codes we actually hit onto messages that say what to do next:
 * one line of at most 10 words (the Words rules, S23c).
 */
export function describeAuthError(cause: unknown) {
  if (cause instanceof EmailTakenError) return emailTakenMessage();

  if (cause instanceof AuthError) {
    // Thrown for 500-range responses before the body is even parsed, so
    // `.message` is just `JSON.stringify()` of the raw fetch Response (no
    // `.code`) — surfacing it as-is looks like `{"type":"default",...}`.
    // A 500 here means the Supabase project's auth service itself errored
    // (commonly a paused free-tier project, or broken SMTP settings), not
    // something the client can retry its way out of.
    if (isAuthRetryableFetchError(cause)) {
      return cause.status === 0 ? t('auth.errors.offline') : t('auth.errors.server');
    }

    switch (cause.code) {
      case 'over_email_send_rate_limit':
        // Forgot password treats this code as sent-with-a-cooldown, so this
        // shows on sign-up and resend only.
        return t('auth.errors.emailRateLimit');
      case 'over_request_rate_limit':
        return t('auth.errors.requestRateLimit');
      case 'email_not_confirmed':
        return t('auth.errors.emailNotConfirmed');
      case 'invalid_credentials':
        return t('auth.errors.invalidCredentials');
      case 'user_already_exists':
      case 'email_exists':
        return emailTakenMessage();
      case 'otp_expired':
        return linkExpiredMessage();
      case 'weak_password':
        // No number: the app asks for more than the server's minimum (lib/password.ts).
        return t('auth.errors.weakPassword');
      case 'email_address_invalid':
        return t('auth.errors.emailInvalid');
      case 'same_password':
        return t('auth.errors.samePassword');
      default:
        break;
    }

    // Not one the app knows: Supabase's own words, as they come (N4b-1a).
    return cause.message;
  }

  if (cause instanceof Error) return cause.message;
  return t('auth.errors.generic');
}
