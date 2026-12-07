import { Pressable, TextInput, View, type TextInputProps } from 'react-native';

import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

/**
 * pill: a 48 single-line pill (the default). search: the pill with a
 * leading search icon and a clear circle. multiline: rounded with the card
 * radius (also chosen by the multiline prop). Futty Redesign 2.
 */
export type TextFieldVariant = 'pill' | 'search' | 'multiline';

export type TextFieldProps = Omit<TextInputProps, 'style' | 'placeholderTextColor'> & {
  /** Always given: it is what screen readers read, even when hidden. */
  label: string;
  helper?: string;
  /** Shown in place of the helper, in danger, and read out with the field. */
  error?: string;
  variant?: TextFieldVariant;
  /** Hide the label above the field (search hides it by default). */
  hideLabel?: boolean;
  /** Search: called after the clear circle empties the field. */
  onClear?: () => void;
};

export function TextField({
  label,
  helper,
  error,
  editable = true,
  variant: asked,
  hideLabel,
  onClear,
  ...rest
}: TextFieldProps) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors, maxFontSizeMultiplier } = useTheme();
  const variant: TextFieldVariant = asked ?? (rest.multiline ? 'multiline' : 'pill');
  const note = error ?? helper;
  const showLabel = !(hideLabel ?? variant === 'search');
  const border = { borderColor: error ? colors.danger : colors.fill };

  const input = (
    <TextInput
      accessibilityLabel={label}
      accessibilityHint={error}
      accessibilityState={{ disabled: !editable }}
      editable={editable}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      placeholderTextColor={colors.inkMuted}
      style={
        variant === 'search'
          ? styles.searchInput
          : [styles.input, variant === 'multiline' ? styles.multiline : styles.pill, border, !editable && styles.readOnly]
      }
      {...rest}
    />
  );

  return (
    <View style={styles.wrap}>
      {showLabel ? <Text variant="callout">{label}</Text> : null}
      {variant === 'search' ? (
        <View
          testID="text-field-search"
          style={[styles.search, { borderColor: error ? colors.danger : colors.border }, !editable && styles.readOnly]}>
          <IconSymbol name="magnifyingglass" size={ICON.small} color={colors.inkMuted} />
          {input}
          {rest.value ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('ui.clearSearch')}
              testID={rest.testID ? `${rest.testID}-clear` : undefined}
              hitSlop={slopTo44(CLEAR)}
              onPress={() => {
                rest.onChangeText?.('');
                onClear?.();
              }}
              style={styles.clear}>
              <IconSymbol name="xmark" size={CLEAR_ICON} color={colors.ink} />
            </Pressable>
          ) : null}
        </View>
      ) : (
        input
      )}
      {note ? (
        <Text variant="caption" tone={error ? 'danger' : 'inkMuted'}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

/** The clear circle inside the search pill (15 Grid search). */
const CLEAR = 28;
const CLEAR_ICON = 14;

const useStyles = makeStyles(({ colors, type }) => ({
  wrap: { gap: space.xs },
  // No lineHeight on a single-line field: on iOS a lineHeight larger than the
  // font's own adds a baseline offset that pushes the text and placeholder
  // down until they clip. Multiline text keeps it for its line spacing.
  input: {
    fontSize: type.body.fontSize,
    fontFamily: type.body.fontFamily,
    color: colors.ink,
    minHeight: controlSize.input,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderWidth: 1,
    backgroundColor: colors.fill,
  },
  pill: { borderRadius: radius.pill },
  multiline: {
    lineHeight: type.body.lineHeight,
    borderRadius: radius.card,
    paddingTop: space.md,
    textAlignVertical: 'top',
  },
  readOnly: { backgroundColor: colors.canvas, borderColor: colors.border },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: controlSize.input,
    paddingLeft: space.lg,
    paddingRight: space.md,
    borderWidth: 1,
    borderRadius: radius.pill,
    // Search sits on the screen background, where the grey fill vanished
    // (R2 review, 4 December): a raised pill with a hairline border.
    backgroundColor: colors.surfaceRaised,
  },
  searchInput: {
    flex: 1,
    fontSize: type.body.fontSize,
    fontFamily: type.body.fontFamily,
    color: colors.ink,
    minHeight: controlSize.input - 2,
    paddingVertical: space.sm,
  },
  clear: {
    width: CLEAR,
    height: CLEAR,
    borderRadius: CLEAR / 2,
    backgroundColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
