// G1: one of today's games on the hub (image 21; Futty Redesign 2, 04 Home): a night circle with the
// game's mark, its name and one line, your lives, and Play, Continue or
// Done. The card opens the game; a finished one shows its result. G5: a
// held game (lost, a video still possible) shows Watch, which opens the
// game, where the Watch card and Show answer are (G4b). Futty Games v2
// (decided by Panos, 30 November 2026), as in SofaScore: Play and Continue
// are a round button (green since Futty Redesign 2), Done a green tick.
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LineIconButton } from '@/components/ui/line-icon-button';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { gameButton, type GameSummary } from '@/lib/games';
import { makeStyles } from '@/lib/theme';

import { LivesDots } from './lives-dots';

/** The mark on each game's tile. */
const MARKS: Record<string, string> = { guess_player: '?', career_path: 'CP', grid: '#', quiz: 'Q' };
const TILE = space.xxl + space.lg;

export function GameCard({
  game,
  livesPerDay,
  adsLive = true,
  onOpen,
}: {
  game: GameSummary;
  livesPerDay: number;
  /** app_rules.ads_live: off, a held game opens with Continue (no video). */
  adsLive?: boolean;
  onOpen: () => void;
}) {
  const styles = useStyles();
  const button = gameButton(game.status, game.held === true, adsLive);
  const held = adsLive && game.held === true && game.status === 'lost';
  const mark = MARKS[game.id] ?? game.title.charAt(0);
  const state = button.done ? 'Done' : button.label;
  return (
    <Card
      testID={`games-card-${game.id}`}
      onPress={onOpen}
      accessibilityLabel={`${game.title}, ${game.subtitle}, ${state}`}
    >
      <View style={styles.row}>
        <View style={styles.tile}>
          <Text variant="title" style={styles.mark} accessible={false}>
            {mark}
          </Text>
        </View>
        <View style={styles.middle}>
          <Text variant="headline" numberOfLines={1}>
            {game.title}
          </Text>
          <Text variant="callout" tone="inkMuted" numberOfLines={1}>
            {game.subtitle}
          </Text>
          {button.done ? null : <LivesDots livesLeft={game.livesLeft} livesPerDay={livesPerDay} testID={`games-lives-${game.id}`} />}
        </View>
        {button.done ? (
          <View style={styles.done} testID={`games-done-${game.id}`}>
            <Text variant="callout" tone="inkMuted">
              Done
            </Text>
            <ResultIcon correct accessibilityLabel="Done" testID={`games-done-tick-${game.id}`} />
          </View>
        ) : held ? (
          <Button label={button.label} size="compact" onPress={onOpen} testID={`games-watch-${game.id}`} />
        ) : (
          <LineIconButton
            icon="play"
            variant="green"
            onPress={onOpen}
            accessibilityLabel={`${button.label} ${game.title}`}
            testID={`games-play-${game.id}`}
          />
        )}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: radius.pill,
    backgroundColor: colors.night,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Green text only on night (spec 15).
  mark: { color: colors.green },
  middle: { flex: 1, gap: space.xs },
  done: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
}));
