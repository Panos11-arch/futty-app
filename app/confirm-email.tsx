import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Trans } from 'react-i18next';
import { ActivityIndicator } from 'react-native';

import {
  AuthError,
  AuthLink,
  AuthNotice,
  AuthScreen,
  AuthSubtitle,
  AuthTitle,
  AuthWordmark,
} from '@/components/auth-form';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useTheme } from '@/lib/theme';
import { signInHref, useAuth } from '@/lib/auth';
import { describeAuthError } from '@/lib/auth-errors';
import { i18n, useTranslation } from '@/lib/i18n';

export default function ConfirmEmailScreen() {
  const { colors } = useTheme();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const { session, resendConfirmation } = useAuth();
  const { t } = useTranslation();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // How many times it was sent again: "Sent." or "Sent 2 times.", with the
  // spam line, as one sentence in each language (N4b-1a).
  const [noticeShown, setNoticeShown] = useState(false);
  const [sendCount, setSendCount] = useState(0);

  // The link in the email signs the user in (lib/auth.tsx). Once the session
  // lands, the root layout's guards take this screen away and route the user
  // on to choose-username or Home; until then, show that it's happening.
  if (session) {
    return (
      <AuthScreen>
        <AuthWordmark />
        <ActivityIndicator color={colors.positive} accessibilityLabel={t('auth.confirm.signingIn')} />
      </AuthScreen>
    );
  }

  // No artificial cooldown — resend as often as you like. The button is only
  // disabled while a request is in flight, to stop a double tap sending twice.
  // Supabase still enforces its own per-hour cap server side.
  async function resend() {
    if (!email || busy) return;

    setBusy(true);
    setError(null);
    setNoticeShown(false);

    try {
      await resendConfirmation(email);
      setSendCount((count) => count + 1);
      setNoticeShown(true);
    } catch (cause) {
      setError(describeAuthError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthScreen>
      <AuthWordmark />
      <AuthTitle>{t('auth.common.checkInbox')}</AuthTitle>
      <AuthSubtitle>
        {/* The address in bold inside the sentence; each language places it. */}
        <Trans
          i18n={i18n}
          i18nKey="auth.confirm.body"
          values={{ email: email ?? t('auth.confirm.yourEmail') }}
          components={{ b: <Text variant="headline" /> }}
        />
      </AuthSubtitle>

      {error ? <AuthError>{error}</AuthError> : null}
      {noticeShown ? <AuthNotice>{t('auth.confirm.resent', { count: sendCount })}</AuthNotice> : null}

      <Button
        label={t('auth.common.resendEmail')}
        onPress={resend}
        disabled={!email}
        loading={busy}
        size="lg"
        fullWidth
      />

      <AuthLink
        label={t('auth.confirm.changeEmail')}
        onPress={() => router.replace(signInHref('sign-up', email))}
        disabled={busy}
      />

      <AuthLink
        label={t('auth.common.signIn')}
        onPress={() => router.replace(signInHref('sign-in', email))}
        disabled={busy}
      />
    </AuthScreen>
  );
}
