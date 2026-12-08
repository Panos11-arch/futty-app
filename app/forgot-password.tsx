import { AuthError } from '@supabase/supabase-js';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import {
  AuthError as AuthErrorText,
  AuthLink,
  AuthNotice,
  AuthScreen,
  AuthTitle,
  AuthWordmark,
} from '@/components/auth-form';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/lib/auth';
import { describeAuthError } from '@/lib/auth-errors';
import { emailError, useTouched } from '@/lib/auth-fields';
import { useTranslation } from '@/lib/i18n';

const RESEND_COOLDOWN_SECONDS = 60;

// Module-level rather than component state: this screen remounts every time
// the user navigates back to it, and without this a quick "back, then send
// again" would forget the cooldown and walk straight into Supabase's
// over_email_send_rate_limit error.
let cooldownUntil = 0;

function secondsRemaining() {
  return Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
}

export default function ForgotPasswordScreen() {
  const { requestPasswordReset } = useAuth();
  const { t } = useTranslation();

  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(secondsRemaining);
  const { touch, shown } = useTouched<'email'>();

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setInterval(() => setCooldown(secondsRemaining()), 1000);
    return () => clearInterval(id);
  }, [cooldown]);

  async function submit() {
    if (email.trim().length === 0 || busy || cooldown > 0) return;

    setBusy(true);
    setError(null);

    try {
      await requestPasswordReset(email.trim());
      // Supabase deliberately succeeds whether or not the address exists, so
      // this message must not imply the account was found either way.
      setSent(true);
      cooldownUntil = Date.now() + RESEND_COOLDOWN_SECONDS * 1000;
      setCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (cause) {
      // Supabase's mailer only allows a couple of sends per hour, so this
      // fires the moment someone re-submits too soon. That's not really a
      // failure from the user's point of view — an email already went out —
      // so treat it as success-with-a-wait rather than an alarming error.
      if (cause instanceof AuthError && cause.code === 'over_email_send_rate_limit') {
        setSent(true);
        cooldownUntil = Date.now() + RESEND_COOLDOWN_SECONDS * 1000;
        setCooldown(RESEND_COOLDOWN_SECONDS);
      } else {
        setError(describeAuthError(cause));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <AuthWordmark />
      {/* Sent: never says whether the address has an account. */}
      <AuthTitle>{sent ? t('auth.common.checkInbox') : t('auth.common.resetPassword')}</AuthTitle>

      {sent ? (
        <>
          <AuthNotice>{t('auth.forgot.sentBody')}</AuthNotice>
          {cooldown > 0 ? (
            <AuthNotice>{t('auth.forgot.resendIn', { seconds: cooldown })}</AuthNotice>
          ) : (
            <AuthLink label={t('auth.forgot.resendLink')} onPress={submit} />
          )}
        </>
      ) : (
        <>
          <TextField
            label={t('auth.common.email')}
            value={email}
            onChangeText={setEmail}
            onBlur={touch('email')}
            error={shown('email', emailError(email))}
            placeholder="you@example.com"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            editable={!busy}
            onSubmitEditing={submit}
            returnKeyType="go"
          />

          {error ? <AuthErrorText>{error}</AuthErrorText> : null}

          <Button
            label={cooldown > 0 ? t('auth.forgot.resendIn', { seconds: cooldown }) : t('auth.forgot.sendLink')}
            onPress={submit}
            disabled={email.trim().length === 0 || cooldown > 0}
            loading={busy}
            size="lg"
            fullWidth
          />
        </>
      )}

      <AuthLink label={t('auth.common.signIn')} onPress={() => router.replace('/sign-in')} />
    </AuthScreen>
  );
}
