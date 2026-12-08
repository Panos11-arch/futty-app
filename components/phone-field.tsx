import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { PopupModal } from '@/components/popup-modal';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { COUNTRIES, type Country } from '@/lib/countries';
import { flagName } from '@/lib/flags';
import { useTranslation } from '@/lib/i18n';

/** Dial-code picker + national number field, replacing a plain free-text
 *  phone input — tapping the code pill opens a country list; the number
 *  typed next to it is always just the national number, never the code.
 *  Countries show as their two-letter code, not a flag (no emoji in the UI);
 *  their names come from flagName, in the phone's language (N4b-1a). */
export function PhoneField({
  country,
  national,
  onChangeCountry,
  onChangeNational,
}: {
  country: Country;
  national: string;
  onChangeCountry: (country: Country) => void;
  onChangeNational: (national: string) => void;
}) {
  const styles = useStyles();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <View style={styles.row}>
      <Pressable
        testID="phone-field-code"
        accessibilityRole="button"
        accessibilityLabel={t('phone.countryCode', { country: flagName(country.iso2), dialCode: country.dialCode })}
        onPress={() => setPickerOpen(true)}
        style={styles.codePill}>
        <Text variant="body" tabular>
          {country.iso2} {country.dialCode}
        </Text>
        <IconSymbol name="chevron.down" size={20} color={colors.inkMuted} />
      </Pressable>

      <TextInput
        testID="phone-field-number"
        accessibilityLabel={t('phone.number')}
        value={national}
        onChangeText={onChangeNational}
        placeholder="99 123456"
        placeholderTextColor={colors.inkMuted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        keyboardType="phone-pad"
        style={styles.input}
      />

      <PopupModal visible={pickerOpen} onClose={() => setPickerOpen(false)} title={t('phone.selectCountry')}>
        <FlatList
          data={COUNTRIES}
          keyExtractor={(item) => item.iso2}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${flagName(item.iso2)} ${item.dialCode}`}
              accessibilityState={{ selected: item.iso2 === country.iso2 }}
              onPress={() => {
                onChangeCountry(item);
                setPickerOpen(false);
              }}
              style={[styles.countryRow, item.iso2 === country.iso2 && styles.countryRowSelected]}>
              <Text variant="body" style={styles.countryName}>
                {flagName(item.iso2)}
              </Text>
              <Text variant="callout" tone="inkMuted" tabular>
                {item.dialCode}
              </Text>
            </Pressable>
          )}
        />
      </PopupModal>
    </View>
  );
}

const useStyles = makeStyles(({ colors, type }) => ({
  row: { flexDirection: 'row', gap: space.sm },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    minHeight: controlSize.input,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
  },
  input: {
    // No lineHeight: on iOS it pushes one line of text down until it clips.
    fontSize: type.body.fontSize,
    fontFamily: type.body.fontFamily,
    flex: 1,
    minWidth: 0,
    color: colors.ink,
    minHeight: controlSize.input,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  countryRowSelected: { backgroundColor: colors.brandSoft },
  countryName: { flex: 1 },
}));
