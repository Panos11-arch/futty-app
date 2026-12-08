// Locked (S12, A2): a player whose date of birth is under 14 on today's
// Cyprus date sees only this screen. They can write to support or sign out
// (decided 24 November).
import { Linking, View } from 'react-native';

import { AuthError, AuthLink, AuthScreen, AuthWordmark } from '@/components/auth-form';
import { Button } from '@/components/ui/button';
import { tooYoungMessage } from '@/lib/age';
import { useAuth } from '@/lib/auth';
import { CONTACT_EMAIL } from '@/lib/contact';
import { useTranslation } from '@/lib/i18n';

// The subject stays English so support can sort it, as Help's does (N4b-1a,
// my call).
const SUPPORT_MAIL_URL = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Futty account')}`;

export default function AgeLockedScreen() {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  return (
    <AuthScreen>
      <View testID="age-locked-screen" />
      <AuthWordmark />
      <AuthError>{tooYoungMessage()}</AuthError>
      <Button
        testID="age-locked-support"
        label={t('auth.ageLocked.contactSupport')}
        onPress={() => Linking.openURL(SUPPORT_MAIL_URL).catch(() => {})}
        size="lg"
        fullWidth
      />
      <AuthLink label={t('auth.common.signOut')} onPress={() => signOut().catch(() => {})} />
    </AuthScreen>
  );
}
