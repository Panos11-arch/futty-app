// Date of birth (S12, A1): a signed-in player with none yet (an existing
// player, or a new Apple or Google user) sees only this screen, with no way
// past it but saving or signing out. The server checks the age; under 14
// the root layout swaps to app/age-locked.tsx and a kept invite link is
// dropped; otherwise Home redeems it.
import { useState } from 'react';
import { View } from 'react-native';

import { AuthError, AuthLink, AuthScreen, AuthTitle, AuthWordmark } from '@/components/auth-form';
import { DateOfBirthField } from '@/components/date-of-birth-field';
import { Button } from '@/components/ui/button';
import { markAgeStatus, saveDateOfBirth } from '@/lib/age';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { clearPendingInviteCode } from '@/lib/invite-links';

export default function DateOfBirthScreen() {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!dateOfBirth || busy) return;
    setBusy(true);
    setError(null);
    const result = await saveDateOfBirth(dateOfBirth);
    setBusy(false);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    haptic.success();
    // Locked: an invite link kept for Home is never redeemed.
    if (result.status === 'too_young') await clearPendingInviteCode();
    // The root layout's gate lets the player in, or locks them.
    markAgeStatus(result.status);
  }

  return (
    <AuthScreen>
      <View testID="dob-screen" />
      <AuthWordmark />
      <AuthTitle>{t('auth.common.dateOfBirth')}</AuthTitle>
      <DateOfBirthField value={dateOfBirth} onChange={setDateOfBirth} disabled={busy} />
      {error ? (
        <View testID="dob-error">
          <AuthError>{error}</AuthError>
        </View>
      ) : null}
      <Button
        testID="dob-save"
        label={t('auth.common.save')}
        onPress={save}
        disabled={!dateOfBirth}
        loading={busy}
        size="lg"
        fullWidth
      />
      <AuthLink label={t('auth.common.signOut')} onPress={() => signOut().catch(() => {})} disabled={busy} />
    </AuthScreen>
  );
}
