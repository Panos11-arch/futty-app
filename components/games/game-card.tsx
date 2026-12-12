// G1: one of today's games on the hub (image 21; Futty Redesign 2, 04 Home): a night circle with the
// game's mark, its name and one line, your lives, and Play, Continue or
// Done. The card opens the game; a finished one shows its result. G5: a
// held game (lost, a video still possible) shows Watch, which opens the
// game, where the Watch card and Show answer are (G4b). Futty Games v2
// (decided by Panos, 30 November 2026), as in SofaScore: Play and Continue
// are a round button (green since Futty Redesign 2), Done a green tick. At
// large text (Panos, 3 December) the words wrap and the lives and the button
// or Done move below them.
import { View } from 'react-native';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Feature } from '@/components/ui/feature-colours';
import { LineIconButton } from '@/components/ui/line-icon-button';
import { ResultIcon } from '@/components/ui/result-icon';
import { Text } from '@/components/ui/text';
import { radius, space } from '@/constants/futty-theme';
import { gameButton, gameSubtitle, gameTitle, type GameSummary } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { markSize, useTextScale } from '@/lib/use-text-scale';

import { LivesDots } from './lives-dots';

/** The mark on each game's tile. */
const MARKS: Record<string, string> = { guess_player: '?', career_path: 'CP', grid: '#', quiz: 'Q' };
const TILE = space.xxl + space.lg;

export function GameCard({
  game,
  livesPerDay,
  adsLive = true,
  onOpen,
  feature,
}: {
  game: GameSummary;
  livesPerDay: number;
  /** app_rules.ads_live: off, a held game opens with Continue (no video). */
  adsLive?: boolean;
  onOpen: () => void;
  /** Home: the card's hairline in its section's feature colour; the hub has none. */
  feature?: Feature;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { type } = useTheme();
  const { scale, large } = useTextScale();
  const button = gameButton(game.status, game.held === true, adsLive);
  const held = adsLive && game.held === true && game.status === 'lost';
  // The server's games table is English only: the words files name the games we know (WORDS-GREEK-GAMES).
  const title = gameTitle(game);
  const subtitle = gameSubtitle(game);
  const mark = MARKS[game.id] ?? title.charAt(0);
  const state = button.done ? t('games.buttons.done') : button.label;
  const lives = button.done ? null : <LivesDots livesLeft={game.livesLeft} livesPerDay={livesPerDay} testID={`games-lives-${game.id}`} />;
  const action = button.done ? (
    <View style={styles.done} testID={`games-done-${game.id}`}>
      <Text variant="callout" tone="inkMuted">
        {t('games.buttons.done')}
      </Text>
      <ResultIcon correct accessibilityLabel={t('games.buttons.done')} testID={`games-done-tick-${game.id}`} />
    </View>
  ) : held ? (
    <Button label={button.label} size="compact" onPress={onOpen} testID={`games-watch-${game.id}`} />
  ) : (
    <LineIconButton
      icon="play"
      variant="green"
      onPress={onOpen}
      accessibilityLabel={`${button.label} ${title}`}
      testID={`games-play-${game.id}`}
    />
  );
  return (
    <Card
      testID={`games-card-${game.id}`}
      feature={feature}
      onPress={onOpen}
      accessibilityLabel={`${title}, ${subtitle}, ${state}`}
    >
      <View style={styles.row} testID={large ? `games-top-${game.id}` : undefined}>
        <View style={styles.tile}>
          <Text variant="title" style={[styles.mark, markSize(scale, type.title)]} accessible={false}>
            {mark}
          </Text>
        </View>
        <View style={styles.middle}>
          {/* Bug hunt 12 Dec (bug 19): the title and its line wrap between
              words at every size, never cut («Μάντεψε το όν…» on the hub). */}
          <Text variant="headline">{title}</Text>
          <Text variant="callout" tone="inkMuted">
            {subtitle}
          </Text>
          {large ? null : lives}
        </View>
        {large ? null : action}
      </View>
      {large ? (
        <View style={styles.below} testID={`games-below-${game.id}`}>
          {lives}
          <View style={styles.action}>{action}</View>
        </View>
      ) : null}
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
  below: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md, marginTop: space.md },
  action: { marginLeft: 'auto' },
  done: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
}));
