// S7b: the community guidelines, before a first post or comment and after a
// new version. Headings and one-line points; "I agree" stores the agreement
// on the server (agree_guidelines) and only then lets the post through.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { settleGuidelines } from '@/lib/posts/guidelines-gate';
import { GUIDELINES } from '@/lib/posts/guidelines';
import { agreeGuidelines } from '@/lib/posts/posts';
import { makeStyles } from '@/lib/theme';

export function GuidelinesList() {
  const styles = useStyles();
  // Re-renders on a language change; the sections read their words then.
  useTranslation();
  return (
    <>
      {GUIDELINES.map((section) => (
        <Card key={section.heading} style={styles.section}>
          <Text variant="headline" accessibilityRole="header">
            {section.heading}
          </Text>
          {section.points.map((p) => (
            <Text key={p} variant="body">
              {p}
            </Text>
          ))}
        </Card>
      ))}
    </>
  );
}

export default function CommunityGuidelinesScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  // From Help: to read only, no "I agree".
  const readOnly = useLocalSearchParams<{ read?: string }>().read === '1';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agreed = useRef(false);

  // Leaving without agreeing: whatever was waiting isn't sent.
  useEffect(
    () => () => {
      if (!agreed.current && !readOnly) settleGuidelines(false);
    },
    [readOnly],
  );

  async function agree() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: failed } = await agreeGuidelines();
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    haptic.success();
    agreed.current = true;
    settleGuidelines(true);
    if (router.canGoBack()) router.back();
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']} testID="community-guidelines">
      <Stack.Screen options={{ title: t('community.guidelines.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <GuidelinesList />
      </ScrollView>
      {readOnly ? null : (
        <View style={styles.bar}>
          {error ? (
            <Text variant="callout" tone="danger" accessibilityLiveRegion="polite" testID="community-guidelines-error">
              {error}
            </Text>
          ) : null}
          <Button testID="community-guidelines-agree" label={t('community.guidelines.agree')} onPress={agree} loading={busy} fullWidth />
        </View>
      )}
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.md, padding: space.lg },
  section: { gap: space.xs },
  bar: {
    gap: space.sm,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
}));
