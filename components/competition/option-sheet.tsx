// A bottom sheet with one choice per row (season, round, team, matchday),
// and a search field when the list is long (teams). Futty Redesign 2 (R4b):
// each choice is a pill row; the selected one is filled with a green check.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { TextField } from '@/components/ui/text-field';
import { radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { keyboardListProps, searchInputProps } from '@/lib/keyboard';

export type SheetOption = { key: string; label: string };

export function OptionSheet({
  visible,
  onClose,
  title,
  options,
  selectedKey,
  onSelect,
  search = false,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: SheetOption[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  search?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {search ? (
        <TextField
          label={t('leagues.options.search')}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          testID={`${testID}-search`}
          accessibilityLabel={t('leagues.options.searchIn', { title: title.toLowerCase() })}
          {...searchInputProps}
        />
      ) : null}
      <ScrollView style={styles.list} {...keyboardListProps} testID={testID}>
        {shown.length === 0 ? (
          <Text variant="callout" tone="inkMuted" style={styles.empty}>
            {t('leagues.options.nothingFound')}
          </Text>
        ) : (
          shown.map((o) => {
            const selected = o.key === selectedKey;
            return (
              <Pressable
                key={o.key}
                testID={`${testID}-${o.key}`}
                accessibilityRole="radio"
                accessibilityLabel={o.label}
                accessibilityState={{ selected }}
                onPress={() => {
                  onSelect(o.key);
                  onClose();
                }}
                style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}>
                <Text variant="body" style={[styles.label, selected && styles.onSelected]}>
                  {o.label}
                </Text>
                {selected ? (
                  <View style={styles.check}>
                    <IconSymbol name="checkmark" size={ICON.small} color={colors.greenInk} />
                  </View>
                ) : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </Sheet>
  );
}

const CHECK = space.xl;

const useStyles = makeStyles(({ colors, hairline }) => ({
  list: { maxHeight: space.xxl * 10 },
  empty: { paddingVertical: space.md },
  option: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    marginBottom: space.xs,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.selectedFill, borderColor: colors.selectedFill },
  label: { flex: 1 },
  onSelected: { color: colors.onSelected },
  check: { width: CHECK, height: CHECK, borderRadius: radius.pill, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
}));
