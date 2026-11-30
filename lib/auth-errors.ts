import { AuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

export const EMAIL_TAKEN_MESSAGE = 'This email already has an account. Sign in instead.';
export const LINK_EXPIRED_MESSAGE = 'This link has expired. Request a new one.';
export const LINK_FAILED_MESSAGE = "This link didn't work. Request a new one.";
export const RESEND_NEEDS_EMAIL_MESSAGE = 'Enter your email, then tap Resend email.';

/**
 * Supabase's signUp for an email that already has a confirmed account returns
 * a user with no identities, sends no email and raises no error (so nobody can
 * probe which addresses are registered). Thrown by lib/auth.tsx in that case.
 */
export class EmailTakenError extends Error {
  readonly code = 'email_taken';

  constructor() {
    super(EMAIL_TAKEN_MESSAGE);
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
  if (cause instanceof EmailTakenError) return EMAIL_TAKEN_MESSAGE;

  if (cause instanceof AuthError) {
    // Thrown for 500-range responses before the body is even parsed, so
    // `.message` is just `JSON.stringify()` of the raw fetch Response (no
    // `.code`) — surfacing it as-is looks like `{"type":"default",...}`.
    // A 500 here means the Supabase project's auth service itself errored
    // (commonly a paused free-tier project, or broken SMTP settings), not
    // something the client can retry its way out of.
    if (isAuthRetryableFetchError(cause)) {
      return cause.status === 0
        ? "Can't reach Futty. Check your connection and try again."
        : 'Something went wrong on our side. Try again soon.';
    }

    switch (cause.code) {
      case 'over_email_send_rate_limit':
        // Forgot password treats this code as sent-with-a-cooldown, so this
        // shows on sign-up and resend only.
        return "Couldn't send the email. Try again in a few minutes.";
      case 'over_request_rate_limit':
        return 'Too many attempts. Wait a moment and try again.';
      case 'email_not_confirmed':
        return 'Confirm your email first. Open the link we sent.';
      case 'invalid_credentials':
        return 'Wrong email or password. Try again.';
      case 'user_already_exists':
      case 'email_exists':
        return EMAIL_TAKEN_MESSAGE;
      case 'otp_expired':
        return LINK_EXPIRED_MESSAGE;
      case 'weak_password':
        // No number: the app asks for more than the server's minimum (lib/password.ts).
        return 'Password too weak. Choose a stronger one.';
      case 'email_address_invalid':
        return "That email can't get mail. Use another one.";
      case 'same_password':
        return "That's your current password. Choose a new one.";
      default:
        break;
    }

    return cause.message;
  }

  if (cause instanceof Error) return cause.message;
  return 'Something went wrong. Try again.';
}
