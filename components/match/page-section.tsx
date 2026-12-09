// One section of the match page (scorers, man of the match, lineups): a
// title, then a skeleton while loading, an inline error with retry, or the
// section itself, in a white card (radius 24; Futty Redesign 2, R4c).
// PlayerPillRow is the pill row the sections share: the player's circle in
// front, the name (never cut) and what the row is about at the end.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityRole, type AccessibilityState } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { MIN_TOUCH } from '@/components/ui/foundation';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonText } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import type { AvatarLook } from '@/lib/avatar';
import { makeStyles } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

export type SectionStatus = 'loading' | 'error' | 'ready';

export type MatchPageSectionProps = {
  title: string;
  status: SectionStatus;
  onRetry: () => void;
  /** N4b-5a: the section's own load error, from the words files (a sentence
   *  is never built from the title, so it can be translated). */
  errorMessage: string;
  children?: ReactNode;
  testID?: string;
};

export function MatchPageSection({ title, status, onRetry, errorMessage, children, testID }: MatchPageSectionProps) {
  return (
    <View style={styles.stack} testID={testID}>
      <SectionHeader title={title} />
      <Card>
        {status === 'loading' ? (
          <View testID={testID ? `${testID}-skeleton` : undefined}>
            <SkeletonText lines={3} />
          </View>
        ) : status === 'error' ? (
          <SectionError message={errorMessage} onRetry={onRetry} />
        ) : (
          children
        )}
      </Card>
    </View>
  );
}

/** An inline error with a retry, for a part of a section (the squad). */
export function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return <Banner tone="danger" message={message} action={{ label: t('match.tryAgain'), onPress: onRetry }} />;
}

export type PlayerPillRowProps = {
  name: string;
  /** A second line: the player's side. */
  subtitle?: string;
  kit?: AvatarLook | null;
  /** Instead of the player's circle (an own goal has no player). */
  circle?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  /** The selected fill (a picked nominee). */
  selected?: boolean;
  disabled?: boolean;
  testID?: string;
};

export function PlayerPillRow({
  name,
  subtitle,
  kit,
  circle,
  trailing,
  onPress,
  accessibilityLabel,
  accessibilityRole = 'button',
  accessibilityState,
  selected = false,
  disabled,
  testID,
}: PlayerPillRowProps) {
  const rowStyles = useRowStyles();
  const content = (
    <>
      {circle ?? <Avatar name={name} kit={kit} size={controlSize.circle.md} />}
      <View style={rowStyles.text}>
        <Text variant="body" style={selected && rowStyles.onSelected}>
          {name}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="inkMuted" style={selected && rowStyles.onSelected}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing}
    </>
  );
  const style = [rowStyles.row, selected && rowStyles.selected];
  if (!onPress) {
    return (
      <View testID={testID} style={style} accessible={accessibilityLabel ? true : undefined} accessibilityLabel={accessibilityLabel}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? name}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [...style, pressed && rowStyles.pressed]}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
});

const useRowStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: MIN_TOUCH,
    paddingLeft: space.xs,
    paddingRight: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.canvas,
  },
  selected: { backgroundColor: colors.selectedFill },
  onSelected: { color: colors.onSelected },
  text: { flex: 1, gap: 2 },
  pressed: { opacity: 0.8 },
}));
