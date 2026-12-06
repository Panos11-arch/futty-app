import { useState } from 'react';
import { Platform, ScrollView, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ListRow } from '@/components/ui/list-row';
import { space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useAppLock } from '@/lib/app-lock';

export default function SecuritySettingsScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { supported, enabled, label, setEnabled } = useAppLock();
  const [busy, setBusy] = useState(false);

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
      <ScrollView contentContainerStyle={styles.content}>
        {/* R5c part 2 (image 23, look only): the switch in a pill row. */}
        {supported ? (
          <ListRow
            variant="pill"
            testID="security-app-lock"
            title={`Lock with ${label}`}
            leading={{ icon: 'lock.fill' }}
            trailing={
              <Switch
                accessibilityLabel={`Lock with ${label}`}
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
              Platform.OS === 'web'
                ? 'App lock works on iOS and Android only.'
                : 'Set up biometrics on this phone to use app lock.'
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
