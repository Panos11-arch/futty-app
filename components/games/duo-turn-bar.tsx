// Futty Redesign 2 (14): the Grid for two's night bar: both sides with their
// marks and names, the side to move filled green; under them whose turn it
// is, in the game's words, and the seconds left in a fixed slot.
import { View } from 'react-native';

import { GameHero } from '@/components/games/game-hero';
import { MarkBadge } from '@/components/games/mark-badge';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { type DuoMode, duoSideName, duoSideSpoken, duoTurnText, duoTurnWho, type Mark, markText } from '@/lib/games-duo';
import { useTranslation } from '@/lib/i18n';
import { tCount } from '@/lib/i18n/format';
import { makeStyles } from '@/lib/theme';

const BADGE = space.xl;
const MARKS: Mark[] = ['x', 'o'];

/** A side's name, in lib/games-duo's words. Player 1 chose firstMark. */
export function sideName(mode: DuoMode, mark: Mark, firstMark: Mark): string {
  return duoSideName(mode, mark, firstMark);
}

export function DuoTurnBar({
  mode,
  turn,
  firstMark,
  secondsLeft,
}: {
  mode: DuoMode;
  turn: Mark;
  firstMark: Mark;
  /** Null on the bot's turn: no timer. */
  secondsLeft: number | null;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const words = duoTurnText(mode, turn, firstMark);
  const late = secondsLeft !== null && secondsLeft <= 5;
  return (
    <GameHero testID="duo-bar">
      <View style={styles.row}>
        {MARKS.map((mark) => {
          const on = mark === turn;
          const name = sideName(mode, mark, firstMark);
          return (
            <View
              key={mark}
              testID={`duo-side-${mark}`}
              accessible
              accessibilityLabel={`${duoSideSpoken(mode, mark, firstMark)}, ${markText(mark)}`}
              accessibilityState={{ selected: on }}
              style={[styles.side, on && styles.sideOn]}
            >
              <View style={[styles.badgeRing, on && styles.badgeRingOn]}>
                <MarkBadge mark={mark} size={BADGE} testID={`duo-side-${mark}-badge`} />
              </View>
              <Text variant="headline" tone={on ? 'greenInk' : 'onNight'} numberOfLines={1} style={styles.name}>
                {name}
              </Text>
            </View>
          );
        })}
      </View>
      <View style={styles.row}>
        <View style={styles.turn} accessible accessibilityLabel={words} testID="duo-turn">
          <Text variant="callout" tone="onNight" numberOfLines={1}>
            {duoTurnWho(mode, turn, firstMark)}
          </Text>
        </View>
        <View style={styles.timerSlot}>
          {secondsLeft !== null ? (
            <View
              style={[styles.timer, late && styles.timerLate]}
              accessible
              accessibilityLabel={tCount('games.duo.secondsLeft', secondsLeft)}
              testID="duo-timer"
            >
              <Text variant="callout" tone={late ? 'danger' : 'onNight'} tabular numberOfLines={1}>
                {t('games.duo.seconds', { seconds: secondsLeft })}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </GameHero>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  side: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: controlSize.pill.md,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
  },
  sideOn: { backgroundColor: colors.green },
  // The green X badge still shows on the filled (green) side.
  badgeRing: { borderRadius: radius.pill, borderWidth: 2, borderColor: 'transparent' },
  badgeRingOn: { borderColor: colors.greenInk },
  name: { flex: 1 },
  turn: {
    flexShrink: 1,
    minHeight: controlSize.pill.sm,
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
  },
  timerSlot: { minWidth: space.xxl * 2, minHeight: controlSize.pill.sm, alignItems: 'flex-end' },
  timer: {
    minWidth: space.xxl * 2,
    minHeight: controlSize.pill.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.onNightPill,
  },
  timerLate: { backgroundColor: colors.dangerLight },
}));
