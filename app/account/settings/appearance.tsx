// Settings → Appearance (docs/specs/15-design.md section 0.2): System,
// Light or Dark, stored on this phone. The whole app switches at once.
import { Stack } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useDisplaySettings, useTheme, type Appearance } from '@/lib/theme';

const APPEARANCE_OPTIONS: { value: Appearance; labelKey: string }[] = [
  { value: 'system', labelKey: 'appearance.system' },
  { value: 'light', labelKey: 'appearance.light' },
  { value: 'dark', labelKey: 'appearance.dark' },
];

export default function AppearanceScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { settings, updateSettings } = useDisplaySettings();

  return (
    <SafeAreaView style={styles.flex} edges={['bottom']}>
      <Stack.Screen options={{ title: t('appearance.title') }} />
      <ScrollView contentContainerStyle={styles.content}>
        {/* R5c part 2 (image 23, look only): the choices are pills, the picked
            one filled night with a green check; still one radio group. */}
        <View accessibilityRole="radiogroup" accessibilityLabel={t('appearance.title')} style={styles.choices}>
          {APPEARANCE_OPTIONS.map(({ value, labelKey }) => {
            const label = t(labelKey);
            const selected = settings.appearance === value;
            return (
              <Pressable
                key={value}
                testID={`appearance-${value}`}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: selected }}
                hitSlop={slopTo44(controlSize.chip)}
                onPress={() => {
                  if (selected) return;
                  haptic.tap();
                  updateSettings({ appearance: value });
                }}
                style={[styles.choice, selected && styles.choiceSelected]}>
                {selected ? (
                  <View testID={`appearance-${value}-check`} style={styles.check}>
                    <IconSymbol name="checkmark" size={space.lg} color={colors.greenInk} />
                  </View>
                ) : null}
                <Text variant="callout" style={selected ? styles.selectedText : undefined}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  flex: { flex: 1, backgroundColor: colors.canvas },
  content: { gap: space.xl, padding: space.lg },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  choice: {
    minHeight: controlSize.chip,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceSelected: { paddingLeft: space.sm, backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  check: {
    width: ICON.regular,
    height: ICON.regular,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedText: { color: colors.onSelected },
}));
