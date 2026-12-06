// Settings → Accessibility (docs/specs/15-design.md section 0.4), stored on
// this phone and applied app-wide through the theme. Labels only.
//
// The iPhone's swipe back is off on this screen (Panos, 3 December): the
// Text size slider starts at the left edge, so dragging it also dragged the
// whole screen sideways. Back is still the header's back button.
import { Stack } from 'expo-router';
import { ScrollView, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PillStack } from '@/components/menu-row';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { SectionHeader } from '@/components/ui/section-header';
import { Slider } from '@/components/ui/slider';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { MAX_TEXT_SCALE, makeStyles, useDisplaySettings, useTheme, type DisplaySettings } from '@/lib/theme';

type Toggle = Exclude<keyof DisplaySettings, 'appearance' | 'textScale'>;

const TOGGLES: { key: Toggle; labelKey: string; testID: string }[] = [
  { key: 'dyslexiaFont', labelKey: 'accessibility.dyslexiaFont', testID: 'accessibility-dyslexia' },
  { key: 'boldText', labelKey: 'accessibility.boldText', testID: 'accessibility-bold' },
  { key: 'highContrast', labelKey: 'accessibility.highContrast', testID: 'accessibility-contrast' },
  { key: 'reduceMotion', labelKey: 'accessibility.reduceMotion', testID: 'accessibility-motion' },
  { key: 'colourBlind', labelKey: 'accessibility.colourBlind', testID: 'accessibility-colour-blind' },
  { key: 'haptics', labelKey: 'accessibility.haptics', testID: 'accessibility-haptics' },
];

const percent = (scale: number) => `${Math.round(scale * 100)}%`;

export default function AccessibilityScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { settings, updateSettings } = useDisplaySettings();

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ gestureEnabled: false, title: t('accessibility.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <SectionHeader title={t('accessibility.textSize')} />
          <Card>
            <View style={styles.sizeRow}>
              <View style={styles.slider}>
                <Slider
                  testID="accessibility-text-size"
                  accessibilityLabel={t('accessibility.textSize')}
                  value={settings.textScale}
                  min={1}
                  max={MAX_TEXT_SCALE}
                  step={0.1}
                  formatValue={percent}
                  onChange={(textScale) => updateSettings({ textScale })}
                />
              </View>
              <Text variant="headline" tabular testID="accessibility-text-size-value">
                {percent(settings.textScale)}
              </Text>
            </View>
          </Card>
        </View>

        {/* R5c part 2 (image 23, look only): each switch in its own pill row. */}
        <PillStack>
          {TOGGLES.map(({ key, labelKey, testID }) => (
            <ListRow
              key={key}
              variant="pill"
              testID={testID}
              title={t(labelKey)}
              trailing={
                <Switch
                  testID={`${testID}-switch`}
                  accessibilityLabel={t(labelKey)}
                  value={settings[key]}
                  trackColor={{ true: colors.green, false: colors.border }}
                  onValueChange={(value) => {
                    updateSettings({ [key]: value });
                    // Turning haptics on gives one, so the player feels it work.
                    if (key === 'haptics' && value) haptic.tap();
                  }}
                />
              }
            />
          ))}
        </PillStack>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.xl, padding: space.lg, paddingBottom: space.xxl },
  section: { gap: space.sm },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  slider: { flex: 1 },
}));
