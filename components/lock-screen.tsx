import { useEffect, useState } from 'react';

import { AuthError, AuthLink, AuthScreen, AuthTitle, AuthWordmark } from '@/components/auth-form';
import { Button } from '@/components/ui/button';
import { useAppLock } from '@/lib/app-lock';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';

// lib/biometrics names the method ('Face ID', 'face unlock', ...); each has
// its own button words, as Greek changes the word's ending (N4b-1a).
const USE_KEYS: Record<string, string> = {
  'Face ID': 'auth.lock.use.faceId',
  'Touch ID': 'auth.lock.use.touchId',
  'face unlock': 'auth.lock.use.faceUnlock',
  fingerprint: 'auth.lock.use.fingerprint',
  biometrics: 'auth.lock.use.biometrics',
};

export function LockScreen() {
  const { unlock, label } = useAppLock();
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function attempt() {
    if (busy) return;

    setBusy(true);
    setFailed(false);

    try {
      const ok = await unlock();
      if (!ok) setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  // Prompt straight away rather than making the user tap first; the button below
  // is the retry path after a cancel or a failed scan.
  useEffect(() => {
    attempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthScreen>
      <AuthWordmark />
      <AuthTitle>{t('auth.lock.title')}</AuthTitle>

      {failed ? <AuthError>{t('auth.lock.failed')}</AuthError> : null}

      <Button label={t(USE_KEYS[label] ?? USE_KEYS.biometrics)} onPress={attempt} loading={busy} size="lg" fullWidth />

      <AuthLink label={t('auth.common.signOut')} onPress={signOut} disabled={busy} />
    </AuthScreen>
  );
}
