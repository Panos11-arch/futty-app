// G5: who a leaderboard ranks: Friends, each of your teams, your city, Futty.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { ICON, slopTo44 } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { type LeaderboardScope, scopeKey, scopeLabel } from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';

const ICONS: Record<LeaderboardScope['kind'], IconSymbolName> = {
  friends: 'person.2.fill',
  team: 'shield.fill',
  city: 'mappin.and.ellipse',
  futty: 'trophy.fill',
};

export function ScopeSheet({
  visible,
  options,
  value,
  onChange,
  onClose,
  scopeTestID,
}: {
  visible: boolean;
  options: LeaderboardScope[];
  value: LeaderboardScope;
  onChange: (scope: LeaderboardScope) => void;
  onClose: () => void;
  /** Rows are `${scopeTestID}-${key}`. */
  scopeTestID: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const selected = scopeKey(value);
  return (
    <Sheet visible={visible} onClose={onClose} title={t('games.leaderboard.title')}>
      <View style={{ gap: space.xs }}>
        {options.map((option) => {
          const key = scopeKey(option);
          const on = key === selected;
          return (
            <Pressable
              key={key}
              testID={`${scopeTestID}-${key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={scopeLabel(option)}
              onPress={() => {
                haptic.tap();
                onChange(option);
                onClose();
              }}
              style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && styles.pressed]}
            >
              <View style={[styles.circle, on && styles.circleOn]}>
                <IconSymbol name={ICONS[option.kind]} size={ICON.small} color={on ? colors.selectedIcon : colors.ink} />
              </View>
              <Text variant="body" numberOfLines={1} style={[styles.name, on && styles.nameOn]}>
                {scopeLabel(option)}
              </Text>
              {on ? <IconSymbol name="checkmark" size={ICON.small} color={colors.selectedIcon} /> : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** "Friends ⌄" (image 21; a pill since Futty Redesign 2): opens the sheet. The button is scopeTestID; each row `${scopeTestID}-${key}`. */
export function ScopePicker({
  options,
  value,
  onChange,
  scopeTestID,
  onDark = false,
}: {
  options: LeaderboardScope[];
  value: LeaderboardScope;
  onChange: (scope: LeaderboardScope) => void;
  scopeTestID: string;
  onDark?: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const label = scopeLabel(value);
  return (
    <>
      <Pressable
        testID={scopeTestID}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('games.leaderboard.scope', { scope: label })}
        hitSlop={slopTo44(controlSize.chip)}
        style={[styles.picker, onDark && styles.pickerDark]}
      >
        <Text variant="callout" tone={onDark ? 'onNight' : 'ink'} numberOfLines={1} style={styles.pickerLabel}>
          {label}
        </Text>
        <IconSymbol name="chevron.down" size={space.md} color={onDark ? colors.onNight : colors.muted} />
      </Pressable>
      <ScopeSheet
        visible={open}
        options={options}
        value={value}
        onChange={onChange}
        onClose={() => setOpen(false)}
        scopeTestID={scopeTestID}
      />
    </>
  );
}

const useStyles = makeStyles(({ colors, hairline }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, paddingRight: space.lg, borderRadius: radius.pill },
  rowOn: { backgroundColor: colors.selectedFill },
  pressed: { opacity: 0.8 },
  circle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleOn: { backgroundColor: 'transparent' },
  name: { flex: 1 },
  nameOn: { color: colors.onSelected },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    flexShrink: 1,
    minHeight: controlSize.chip,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: hairline * 2,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pickerDark: { backgroundColor: colors.onNightPill, borderColor: 'transparent' },
  pickerLabel: { flexShrink: 1 },
}));
