// G3: Grid (decided by Dimitris, 29 November 2026). Rows 3 clubs, columns
// 3 nations (at most one a position). Tap an empty square and pick a
// footballer who fits both; each footballer once. The server checks every
// guess: a miss (or a footballer already on the board) costs a life. All 9
// filled: done; no lives left: over, with an answer for each empty square.
// The frame is GameFrame's, shared with the other daily games.
import { useState } from 'react';
import { View } from 'react-native';

import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { GameFrame } from '@/components/games/game-frame';
import { GridBoard } from '@/components/games/grid-board';
import { LivesDots } from '@/components/games/lives-dots';
import { Banner } from '@/components/ui/banner';
import { Card } from '@/components/ui/card';
import { ListRow } from '@/components/ui/list-row';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { footballerLine } from '@/lib/dream-teams';
import { categoryText, GRID, gridFilledText } from '@/lib/games';
import { makeStyles } from '@/lib/theme';
import { useGamePlay } from '@/lib/use-games';

export default function GridScreen() {
  const styles = useStyles();
  const game = useGamePlay(GRID);
  const [square, setSquare] = useState<number | null>(null);
  const play = game.status === 'ready' ? game.play : null;
  const grid = play?.grid ?? null;
  const row = grid && square !== null ? grid.rows[Math.floor(square / 3)] : null;
  const col = grid && square !== null ? grid.cols[square % 3] : null;

  return (
    <GameFrame
      title="Grid"
      game={game}
      // .maestro/flows/grid.yaml uses these: never rename them.
      ids={{
        screenTestID: 'grid-screen',
        skeletonTestID: 'grid-skeleton',
        doneTestID: 'grid-done',
        watchCardTestID: 'grid-watch-card',
        watchTestID: 'grid-watch',
        showAnswerTestID: 'grid-show-answer',
      }}
      overlay={
        <FootballerSearchSheet
          variant="guess"
          title={row && col ? `${categoryText(row)} × ${categoryText(col)}` : undefined}
          visible={square !== null}
          position={null}
          inTeam={play?.guesses.map((g) => g.id) ?? []}
          onClose={() => setSquare(null)}
          onPick={(f) => {
            const picked = square;
            setSquare(null);
            if (picked !== null) game.guessSquare(picked, f.id);
          }}
        />
      }
    >
      {(current) => {
        const board = current.grid;
        if (!board) return <Banner tone="danger" message="Something went wrong. Try again." action={{ label: 'Try again', onPress: game.reload }} />;
        const placed = new Set(board.cells.filter((c) => c !== null).map((c) => c!.id));
        const wrong = current.guesses.filter((g) => !placed.has(g.id));
        const playing = current.status === 'playing';
        return (
          <>
            {playing ? (
              <View style={styles.livesRow}>
                <LivesDots livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID="grid-lives" />
                <Text variant="callout" tone="inkMuted" tabular testID="grid-count">
                  {gridFilledText(board.filled)}
                </Text>
              </View>
            ) : (
              <Card tone="night" testID="grid-result">
                <View style={styles.result}>
                  <Text variant="callout" tone="onNightMuted">
                    {current.status === 'won' ? 'Full grid' : 'Out of lives'}
                  </Text>
                  <Text variant="title" tone="onNight" tabular>
                    {gridFilledText(board.filled)}
                  </Text>
                </View>
              </Card>
            )}

            {game.actionError ? <Banner tone="danger" message={game.actionError} /> : null}

            <GridBoard grid={board} playing={playing} busy={game.busy} onSquare={setSquare} />

            {wrong.length > 0 ? (
              <View style={styles.guesses} testID="grid-wrong">
                <Text variant="headline" accessibilityRole="header">
                  Wrong guesses
                </Text>
                {wrong.map((g) => (
                  <ListRow key={g.id} testID="grid-wrong-row" leading={{ icon: 'xmark' }} title={g.name} subtitle={footballerLine(g)} />
                ))}
              </View>
            ) : null}
          </>
        );
      }}
    </GameFrame>
  );
}

const useStyles = makeStyles(() => ({
  livesRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  result: { gap: space.xs },
  guesses: { gap: space.sm },
}));
