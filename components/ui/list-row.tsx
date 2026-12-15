import { useState, type ReactNode } from 'react';
import { Pressable, View, type AccessibilityRole, type AccessibilityState, type LayoutChangeEvent } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';
import { useTextScale } from '@/lib/use-text-scale';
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
  // The text size the player sees: the app's «Μέγεθος κειμένου» times the
  // phone's. Large, the trailing part goes under the text (the slider alone
  // never reaches React Native's fontScale, so the wrap can't see it).
  const { large } = useTextScale();
  const stacked = large && trailing != null;
  // Bug hunt 15 December, bug 23: a pill row grown taller than one line
  // keeps the one-line pill's corners (a card), never an oval.
  const [tall, setTall] = useState(false);
  const onLayout = pill ? (e: LayoutChangeEvent) => setTall(e.nativeEvent.layout.height > 2 * PILL_ROW_RADIUS) : undefined;
  const pillStyle = pill && [styles.pill, tall && styles.pillTall];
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
      {/* Bug hunt 15 December, bugs 19 and 23: the text and the trailing
          part share a row that wraps; the text claims at least 55% of it,
          so at large text the trailing part moves under the text instead of
          squeezing it into a thin column that breaks inside words. */}
      <View testID="list-row-body" style={[styles.body, stacked && styles.bodyStacked]}>
        <View testID="list-row-text" style={[styles.text, stacked && styles.textStacked]}>
          <Text variant="body">{title}</Text>
          {subtitle ? (
            <Text variant="callout" tone="inkMuted">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing ? (
          <View testID="list-row-trailing" style={styles.trailing}>
            {trailing}
          </View>
        ) : null}
      </View>
      {chevron ? (
        <View testID="list-row-chevron" style={pill && styles.chevronCircle}>
          <IconSymbol name="chevron.right" size={ICON.small} color={pill ? colors.ink : colors.inkMuted} />
        </View>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View testID={testID} onLayout={onLayout} style={[styles.row, pillStyle]}>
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
      onLayout={onLayout}
      style={({ pressed }) => [styles.row, pillStyle, pressed && styles.pressed]}>
      {content}
    </Pressable>
  );
}

/** The trailing chevron's circle on a pill row. */
const CHEVRON = 36;

/** A taller pill row's corners: the one-line pill's (a 44 circle and its
 *  padding), so it reads as a card, never an oval (bug hunt 15 December,
 *  bug 23). */
const PILL_ROW_RADIUS = (controlSize.circle.md + 2 * space.sm) / 2;

/** The least of the row the text keeps before the trailing part wraps under it. */
const TEXT_SHARE = '55%';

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
  pillTall: { borderRadius: PILL_ROW_RADIUS },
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
  body: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, rowGap: space.xs },
  text: { flexGrow: 1, flexShrink: 1, flexBasis: TEXT_SHARE, gap: 2 },
  trailing: { flexShrink: 0, maxWidth: '100%' },
  bodyStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  textStacked: { flexBasis: 'auto', alignSelf: 'stretch' },
  pressed: { backgroundColor: colors.canvas },
}));
