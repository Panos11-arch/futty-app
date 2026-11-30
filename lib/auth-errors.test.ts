import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js';

import {
  describeAuthError,
  EMAIL_TAKEN_MESSAGE,
  EmailTakenError,
  LINK_EXPIRED_MESSAGE,
  LINK_FAILED_MESSAGE,
  RESEND_NEEDS_EMAIL_MESSAGE,
} from '@/lib/auth-errors';

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

// Messages a player reads: no Supabase, SMTP or project talk. Each says what
// happened and what to do, in one line of at most 10 words (Words rules).
describe('describeAuthError', () => {
  it('the email rate limit says to try again later', () => {
    const cause = new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit');
    expect(describeAuthError(cause)).toBe("Couldn't send the email. Try again in a few minutes.");
  });

  it('no connection (status 0) says to check the connection', () => {
    const cause = new AuthRetryableFetchError('Failed to fetch', 0);
    expect(describeAuthError(cause)).toBe("Can't reach Futty. Check your connection and try again.");
  });

  it('a server error (5xx) says something went wrong on our side', () => {
    const cause = new AuthRetryableFetchError('{}', 500);
    expect(describeAuthError(cause)).toBe('Something went wrong on our side. Try again soon.');
  });

  it.each([
    ['over_request_rate_limit', 'Too many attempts. Wait a moment and try again.'],
    ['email_not_confirmed', 'Confirm your email first. Open the link we sent.'],
    ['invalid_credentials', 'Wrong email or password. Try again.'],
    ['user_already_exists', EMAIL_TAKEN_MESSAGE],
    ['email_exists', EMAIL_TAKEN_MESSAGE],
    ['otp_expired', LINK_EXPIRED_MESSAGE],
    // The app asks for more than the server's minimum, so no number here.
    ['weak_password', 'Password too weak. Choose a stronger one.'],
    ['email_address_invalid', "That email can't get mail. Use another one."],
    ['same_password', "That's your current password. Choose a new one."],
  ])('%s has its own line', (code, line) => {
    expect(describeAuthError(new AuthApiError('raw', 400, code))).toBe(line);
  });

  it('an unknown code shows the server message as is', () => {
    expect(describeAuthError(new AuthApiError('Some new problem', 400, 'something_new'))).toBe('Some new problem');
  });

  it('the email taken error, a plain error and anything else', () => {
    expect(describeAuthError(new EmailTakenError())).toBe(EMAIL_TAKEN_MESSAGE);
    expect(describeAuthError(new Error('Plain'))).toBe('Plain');
    expect(describeAuthError('nope')).toBe('Something went wrong. Try again.');
  });

  it('every fixed line is at most 10 words', () => {
    const lines = [
      EMAIL_TAKEN_MESSAGE,
      LINK_EXPIRED_MESSAGE,
      LINK_FAILED_MESSAGE,
      RESEND_NEEDS_EMAIL_MESSAGE,
      ...['over_email_send_rate_limit', 'over_request_rate_limit', 'email_not_confirmed', 'invalid_credentials',
        'weak_password', 'email_address_invalid', 'same_password'].map((code) =>
        describeAuthError(new AuthApiError('raw', 400, code)),
      ),
    ];
    for (const line of lines) expect(words(line)).toBeLessThanOrEqual(10);
  });

  it('the email taken line sends the player to sign in, and resend names the button', () => {
    expect(EMAIL_TAKEN_MESSAGE).toBe('This email already has an account. Sign in instead.');
    expect(RESEND_NEEDS_EMAIL_MESSAGE).toBe('Enter your email, then tap Resend email.');
  });
});
