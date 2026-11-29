// G5: who a leaderboard ranks: Friends, each of your teams, your city, Futty.
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { type LeaderboardScope, scopeKey, scopeLabel } from '@/lib/games-leaderboard';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/theme';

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
  const { colors } = useTheme();
  const selected = scopeKey(value);
  return (
    <Sheet visible={visible} onClose={onClose} title="Leaderboard">
      <View style={{ gap: space.xs }}>
        {options.map((option) => {
          const key = scopeKey(option);
          const on = key === selected;
          return (
            <ListRow
              key={key}
              testID={`${scopeTestID}-${key}`}
              title={scopeLabel(option)}
              leading={{ icon: option.kind === 'friends' ? 'person.2.fill' : option.kind === 'team' ? 'shield.fill' : option.kind === 'city' ? 'mappin.and.ellipse' : 'trophy.fill' }}
              trailing={on ? <IconSymbol name="checkmark" size={space.lg} color={colors.ink} /> : undefined}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={scopeLabel(option)}
              onPress={() => {
                haptic.tap();
                onChange(option);
                onClose();
              }}
            />
          );
        })}
      </View>
    </Sheet>
  );
}

/** "Friends ⌄" (image 21): opens the sheet. The button is scopeTestID; each row `${scopeTestID}-${key}`. */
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
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const label = scopeLabel(value);
  return (
    <>
      <Pressable
        testID={scopeTestID}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`Leaderboard: ${label}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'flex-end' }}
      >
        <Text variant="callout" tone={onDark ? 'onNightMuted' : 'inkMuted'} numberOfLines={1}>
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
