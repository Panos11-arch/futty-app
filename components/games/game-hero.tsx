// Futty Redesign 2 (12 to 14): the one night panel at the top of a games
// screen: its state as translucent pills, its title or result, and how far
// you are as segments. The streak's slot has a fixed size, so nothing moves
// when it arrives (or never does).
import { type ReactNode } from 'react';
import { type StyleProp, type TextStyle, View } from 'react-native';

import { LivesDots } from '@/components/games/lives-dots';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { keepLastWords } from '@/lib/community-feed';
import { streakText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

export function GameHero({
  pills,
  children,
  segments,
  testID = 'game-hero',
}: {
  pills?: ReactNode;
  children?: ReactNode;
  segments?: { done: number; total: number };
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.hero} testID={testID}>
      {pills ? <View style={styles.pills}>{pills}</View> : null}
      {children}
      {segments && segments.total > 0 ? (
        // The count pill says it in words.
        <View
          style={styles.segments}
          testID="game-segments"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {Array.from({ length: segments.total }, (_, i) => (
            <View
              key={i}
              testID={i < segments.done ? 'segment-done' : 'segment-left'}
              style={[styles.segment, i < segments.done && styles.segmentDone]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A game's lives in a translucent pill: the dots, or "Unlimited lives". */
export function LivesPill({ livesLeft, livesPerDay, testID }: { livesLeft: number | null; livesPerDay: number; testID: string }) {
  const styles = useStyles();
  return (
    <View style={styles.lives}>
      <LivesDots livesLeft={livesLeft} livesPerDay={livesPerDay} onNight testID={testID} />
    </View>
  );
}

/** Null: not known yet (or never): the empty slot. */
export function StreakPill({ streak, testID = 'game-streak' }: { streak: number | null; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.streak}>
      {streak === null ? null : <StatusPill tone="onNight" icon="flame.fill" label={streakText(streak)} testID={testID} />}
    </View>
  );
}

/** The hero's title: never shrinks; at most 2 lines, its last two words together. */
export function HeroTitle({ children, header = false, style, testID }: { children: string; header?: boolean; style?: StyleProp<TextStyle>; testID?: string }) {
  return (
    <Text
      variant="title"
      tone="onNight"
      tabular
      numberOfLines={2}
      accessibilityRole={header ? 'header' : undefined}
      accessibilityLabel={children}
      style={style}
      testID={testID}
    >
      {keepLastWords(children)}
    </Text>
  );
}

const SEGMENT = space.xs + 2;
/** Fits "Streak 100 days" with its flame. */
const STREAK_WIDTH = space.xxl * 4 + space.lg;

const useStyles = makeStyles(({ colors }) => ({
  hero: { backgroundColor: colors.night, borderRadius: radius.hero, padding: space.lg, gap: space.md },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  lives: {
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
  },
  streak: { minWidth: STREAK_WIDTH, minHeight: controlSize.pill.sm, justifyContent: 'center' },
  segments: { flexDirection: 'row', gap: space.xs },
  segment: { flex: 1, height: SEGMENT, borderRadius: radius.pill, backgroundColor: colors.onNightPill },
  segmentDone: { backgroundColor: colors.green },
}));
