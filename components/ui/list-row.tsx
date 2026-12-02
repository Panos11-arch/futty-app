import type { ReactNode } from 'react';
import { Pressable, View, type AccessibilityRole, type AccessibilityState } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import type { AvatarLook } from '@/lib/avatar';

export type ListRowLeading =
  | { icon: IconSymbolName }
  | { avatar: { name: string; photoUrl?: string | null; kit?: AvatarLook | null } }
  /** Any circle drawn by the screen: a team badge, a result letter. */
  | { circle: ReactNode };

export type ListRowProps = {
  /**
   * plain (the default): a full-width row for lists inside a card. pill: a
   * surface pill on the canvas, its icon in a 44 circle and its chevron in a
   * small circle (Futty Redesign 2).
   */
  variant?: 'plain' | 'pill';
  title: string;
  subtitle?: string;
  leading?: ListRowLeading;
  /** Accessory on the right, such as a StatusPill or an amount. */
  trailing?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  /** e.g. "radio" for one choice of several; defaults to "button" when pressable. */
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  testID?: string;
};

export function ListRow({
  variant = 'plain',
  title,
  subtitle,
  leading,
  trailing,
  chevron,
  onPress,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  testID,
}: ListRowProps) {
  const styles = useStyles();
  const { colors } = useTheme();
  const pill = variant === 'pill';
  const content = (
    <>
      {leading && 'icon' in leading ? (
        <View testID="list-row-leading-icon" style={pill && styles.iconCircle}>
          <IconSymbol name={leading.icon} size={ICON.regular} color={pill ? colors.ink : colors.inkMuted} />
        </View>
      ) : null}
      {leading && 'avatar' in leading ? (
        <Avatar
          name={leading.avatar.name}
          photoUrl={leading.avatar.photoUrl}
          kit={leading.avatar.kit}
          {...(pill ? { size: controlSize.circle.md } : null)}
        />
      ) : null}
      {leading && 'circle' in leading ? leading.circle : null}
      <View style={styles.text}>
        <Text variant="body">{title}</Text>
        {subtitle ? (
          <Text variant="callout" tone="inkMuted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
      {chevron ? (
        <View testID="list-row-chevron" style={pill && styles.chevronCircle}>
          <IconSymbol name="chevron.right" size={ICON.small} color={pill ? colors.ink : colors.inkMuted} />
        </View>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} style={[styles.row, pill && styles.pill]}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityState={accessibilityState}
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pill && styles.pill, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

/** The trailing chevron's circle on a pill row. */
const CHEVRON = 36;

const useStyles = makeStyles(({ colors }) => ({
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
  },
  pill: {
    borderRadius: radius.pill,
    paddingLeft: space.sm,
    paddingRight: space.md,
    paddingVertical: space.sm,
  },
  iconCircle: {
    width: controlSize.circle.md,
    height: controlSize.circle.md,
    borderRadius: controlSize.circle.md / 2,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronCircle: {
    width: CHEVRON,
    height: CHEVRON,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
  pressed: { backgroundColor: colors.canvas },
}));
