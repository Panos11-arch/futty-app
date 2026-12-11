// LANGUAGE (Panos, 11 December): Settings › Language. A sheet titled
// «Γλώσσα / Language» (the same in both languages, so anyone can find it)
// with three choices: Ελληνικά, English (each in its own language in both
// files) and Same as the phone, the default, with its small line under it.
// The choices are one radio group, the picked one filled night with a green
// check as in Appearance (Futty Redesign 2 settings rows; the "Futty dark mode
// palettes" canvas wasn't available). A tap applies at once and the sheet
// stays open, so the player sees the whole app switch; ✕ closes it.
import { Pressable, View } from 'react-native';

import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { haptic } from '@/lib/haptics';
import { type LanguageChoice, t as word, useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

/** The choice's name, in the language Futty shows now (as the Settings row shows it). */
export function languageChoiceLabel(choice: LanguageChoice): string {
  if (choice === 'el') return word('language.el');
  if (choice === 'en') return word('language.en');
  return word('language.phone');
}

const CHOICES: LanguageChoice[] = ['el', 'en', 'phone'];

export function LanguageSheet({
  visible,
  onClose,
  choice,
  onChoose,
}: {
  visible: boolean;
  onClose: () => void;
  /** The stored choice (lib/i18n languageChoice()). */
  choice: LanguageChoice;
  /** Applies the choice at once (lib/i18n setLanguage). */
  onChoose: (choice: LanguageChoice) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <Sheet visible={visible} onClose={onClose} title={t('language.sheetTitle')}>
      <View testID="language-sheet" style={styles.body}>
        <View testID="language-choices" accessibilityRole="radiogroup" accessibilityLabel={t('language.sheetTitle')} style={styles.choices}>
          {CHOICES.map((value) => {
            const label = languageChoiceLabel(value);
            const hint = value === 'phone' ? t('language.phoneHint') : undefined;
            const selected = choice === value;
            return (
              <Pressable
                key={value}
                testID={`language-${value}`}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityHint={hint}
                accessibilityState={{ checked: selected }}
                hitSlop={slopTo44(controlSize.chip)}
                onPress={() => {
                  if (selected) return;
                  haptic.tap();
                  onChoose(value);
                }}
                style={[styles.choice, selected && styles.choiceSelected]}>
                <View style={styles.checkSlot}>
                  {selected ? (
                    <View testID={`language-${value}-check`} style={styles.check}>
                      <IconSymbol name="checkmark" size={space.lg} color={colors.greenInk} />
                    </View>
                  ) : null}
                </View>
                <View style={styles.texts}>
                  <Text variant="callout" style={selected ? styles.selectedText : undefined}>
                    {label}
                  </Text>
                  {hint ? (
                    <Text variant="caption" tone={selected ? undefined : 'inkMuted'} style={selected ? styles.selectedText : undefined}>
                      {hint}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <Text variant="caption" tone="inkMuted" testID="language-footer">
          {t('language.footer')}
        </Text>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  body: { gap: space.lg },
  choices: { gap: space.sm },
  choice: {
    minHeight: controlSize.chip,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    paddingLeft: space.sm,
    paddingRight: space.lg,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  choiceSelected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  // The check's slot is always there, so a label never moves when it's picked.
  checkSlot: { width: ICON.regular, height: ICON.regular },
  check: {
    width: ICON.regular,
    height: ICON.regular,
    borderRadius: radius.pill,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  texts: { flex: 1, gap: 2 },
  selectedText: { color: colors.onSelected },
}));
