import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { updateProfile, useProfile } from '@/lib/use-profile';

export default function PrivacySettingsScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const profile = useProfile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (profile.status !== 'ready') {
    return (
      <SafeAreaView style={styles.screen} edges={['top']}>
        <Stack.Screen options={{ title: t('privacySettings.title') }} />
        <View style={styles.content}>
          <Card testID="privacy-skeleton">
            <SkeletonText lines={2} />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const profileId = profile.profile.id;

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    const { error: updateError } = await updateProfile(profileId, { show_phone_publicly: next });
    setBusy(false);
    if (updateError) setError(t('privacySettings.saveFailed'));
    else profile.reload();
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: t('privacySettings.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Who sees it is in Help ("Who sees my phone number?").
            R5c part 2 (image 23, look only): the switch in a pill row. */}
        <View testID="privacy-profile-section" style={styles.section}>
          <ListRow
            variant="pill"
            testID="privacy-show-phone"
            title={t('privacySettings.showPhone')}
            trailing={
              <Switch
                accessibilityLabel={t('privacySettings.showPhone')}
                value={profile.profile.show_phone_publicly}
                onValueChange={toggle}
                disabled={busy}
                trackColor={{ true: colors.green, false: colors.border }}
              />
            }
          />
          {error ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
        </View>
        {/* Spec 13, phone numbers: a line, no switch. "Show phone on
            profile" above is about other players, not venues, so the line
            has its own section under a Venues heading (retest 14 December:
            right under the switch it read as the switch's caption). */}
        <View testID="privacy-venues-section" style={styles.section}>
          <SectionHeader title={t('privacySettings.venues')} />
          <Text testID="privacy-venues-see-phone" variant="callout" tone="inkMuted">
            {t('privacySettings.venuesSeePhone')}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.xl, padding: space.lg },
  section: { gap: space.sm },
}));
