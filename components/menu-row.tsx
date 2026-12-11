import type { ComponentProps, ReactNode } from 'react';
import { Children } from 'react';
import { Pressable, View } from 'react-native';

import { useTextScale } from '@/components/games/use-text-scale';
import { UnreadBadge, unreadLabel } from '@/components/messages/unread-badge';
import { ICON, MIN_TOUCH } from '@/components/ui/foundation';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SectionHeader } from '@/components/ui/section-header';
import { Text } from '@/components/ui/text';
import { IconCircle, type CircleTone } from '@/components/venue/icon-circle';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { makeStyles, useTheme } from '@/lib/theme';

type IconName = ComponentProps<typeof IconSymbol>['name'];

/** One tappable row in the account menu hierarchy (app/account/*) — an
 *  icon, a label, and a chevron. Shared so every menu/section page looks
 *  and behaves the same rather than each screen rolling its own row.
 *  R5c (Futty Redesign 2, image 23): each row is its own white pill, its
 *  icon in a circle in front and its chevron in a small circle at the end.
 *  The circle's tone is the screen's choice; destructive rows (Log out,
 *  Delete account) have the danger tone and no chevron.
 *  LANGUAGE (11 December): a row may show its current value (Settings ›
 *  Language) before the chevron; from 120% text it moves under the label. */
export function MenuRow({
  icon,
  label,
  sublabel,
  value,
  onPress,
  destructive,
  tone = 'neutral',
  badge = 0,
  testID,
}: {
  icon: IconName;
  label: string;
  sublabel?: string;
  /** The current choice, shown before the chevron (under the label at large text). */
  value?: string;
  onPress: () => void;
  /** Danger label and circle — Log out and Delete account. */
  destructive?: boolean;
  /** The circle in front (image 23): night for the main items, neutral grey for the rest. */
  tone?: CircleTone;
  /** S13: an unread count before the chevron (Messages). */
  badge?: number;
  /** For the Maestro tests (.maestro). */
  testID?: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { large } = useTextScale();
  const valueText = value ? (
    <Text variant="callout" tone="inkMuted" testID={testID ? `${testID}-value` : undefined} style={large ? undefined : styles.value}>
      {value}
    </Text>
  ) : null;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={[label, value, sublabel, unreadLabel(badge)].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <IconCircle icon={icon} tone={destructive ? 'danger' : tone} testID={testID ? `${testID}-circle` : undefined} />
      <View style={styles.textBlock}>
        <Text variant="body" tone={destructive ? 'danger' : 'ink'}>
          {label}
        </Text>
        {large ? valueText : null}
        {sublabel ? (
          <Text variant="callout" tone="inkMuted">
            {sublabel}
          </Text>
        ) : null}
      </View>
      {large ? null : valueText}
      <UnreadBadge count={badge} testID={testID ? `${testID}-badge` : undefined} />
      {!destructive ? (
        <View
          testID={testID ? `${testID}-chevron` : undefined}
          style={styles.chevron}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <IconSymbol name="chevron.right" size={ICON.small} color={colors.ink} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** A titled group of pill rows, stacked with a gap: no box, no dividers (image 23). */
export function MenuSection({ title, children }: { title?: string; children: ReactNode }) {
  const styles = useStyles();
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.section}>
      {title ? <SectionHeader title={title} /> : null}
      <PillStack>{rows}</PillStack>
    </View>
  );
}

/** Pill rows stacked with a gap, for the settings screens' switches and rows. */
export function PillStack({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.stack}>{children}</View>;
}

const useStyles = makeStyles(({ colors }) => ({
  section: { gap: space.sm },
  stack: { gap: space.sm },
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingLeft: space.sm,
    paddingRight: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.fill },
  textBlock: { flex: 1, gap: 2 },
  value: { flexShrink: 0 },
  chevron: {
    width: controlSize.pill.sm,
    height: controlSize.pill.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
