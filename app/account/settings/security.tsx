import { Stack } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ListRow } from '@/components/ui/list-row';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useAppLock } from '@/lib/app-lock';

// lib/biometrics names the method in English ('Face ID', 'face unlock', ...);
// Face ID and Touch ID are Apple's names in every language, the rest are
// words (my call: mapped here so the unlock prompt elsewhere stays as it is
// until its own step).
const METHOD_KEYS: Record<string, string> = {
  'face unlock': 'security.faceUnlock',
  fingerprint: 'security.fingerprint',
  biometrics: 'security.biometrics',
};

export default function SecuritySettingsScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { supported, enabled, label, setEnabled } = useAppLock();
  const [busy, setBusy] = useState(false);
  const method = METHOD_KEYS[label] ? t(METHOD_KEYS[label]) : label;

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      await setEnabled(next);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('security.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* R5c part 2 (image 23, look only): the switch in a pill row. */}
        {supported ? (
          <ListRow
            variant="pill"
            testID="security-app-lock"
            title={t('security.lockWith', { method })}
            leading={{ icon: 'lock.fill' }}
            trailing={
              <Switch
                accessibilityLabel={t('security.lockWith', { method })}
                value={enabled}
                onValueChange={toggle}
                disabled={busy}
                trackColor={{ true: colors.green, false: colors.border }}
              />
            }
          />
        ) : (
          <ListRow
            variant="pill"
            testID="security-app-lock"
            title={
              Platform.OS === 'web' ? t('security.webOnly') : t('security.setUpBiometrics')
            }
            leading={{ icon: 'lock.fill' }}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg },
}));
