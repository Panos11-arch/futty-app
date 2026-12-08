import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { controlSize, hairline, radius, space } from '@/constants/futty-theme';
import { dateKeyToDate, toDateKey } from '@/lib/days';
import { useTranslation } from '@/lib/i18n';
import { makeStyles } from '@/lib/theme';

const DEFAULT_DOB = new Date(2000, 0, 1);

type Props = {
  /** YYYY-MM-DD, or '' for none yet. */
  value: string;
  onChange: (next: string) => void;
  testID?: string;
  disabled?: boolean;
  /** Shown above the field, like TextField's label (sign-up). */
  label?: string;
};

/**
 * A date of birth (S12, A1), on sign-up and on the date of birth screen.
 * Android shows its date picker as an imperative native dialog
 * (DateTimePickerAndroid.open) rather than a rendered component: rendering
 * <DateTimePicker> continuously there would pop the dialog immediately and
 * repeatedly. iOS renders it inline as a spinner, toggled by the same tap.
 */
export function DateOfBirthField({ value, onChange, testID = 'dob-field', disabled = false, label }: Props) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [showIOSPicker, setShowIOSPicker] = useState(false);
  const dateValue = value ? dateKeyToDate(value) : DEFAULT_DOB;
  const maximumDate = new Date(); // can't be born in the future

  function open() {
    if (disabled) return;
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: dateValue,
        mode: 'date',
        maximumDate,
        onChange: (event, selected) => {
          if (event.type === 'set' && selected) onChange(toDateKey(selected));
        },
      });
    } else {
      setShowIOSPicker((v) => !v);
    }
  }

  return (
    <View style={styles.wrap}>
      {label ? <Text variant="callout">{label}</Text> : null}
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={value ? t('auth.dob.withDate', { date: value }) : t('auth.common.dateOfBirth')}
        accessibilityState={{ disabled }}
        onPress={open}>
        <View testID={`${testID}-box`} style={styles.input} pointerEvents="none">
          <Text variant="body" tone={value ? 'ink' : 'inkMuted'} tabular>
            {value || t('auth.dob.pickDate')}
          </Text>
        </View>
      </Pressable>
      {Platform.OS === 'ios' && showIOSPicker ? (
        <DateTimePicker
          testID={`${testID}-picker`}
          value={dateValue}
          mode="date"
          display="spinner"
          maximumDate={maximumDate}
          onChange={(event, selected) => {
            if (event.type === 'set' && selected) onChange(toDateKey(selected));
          }}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  wrap: { gap: space.xs },
  // R5c part 2 (image 24): a pill like the other fields. Still one field
  // that opens the phone's date picker, as before.
  input: {
    justifyContent: 'center',
    minHeight: controlSize.input,
    paddingHorizontal: space.lg,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
}));
