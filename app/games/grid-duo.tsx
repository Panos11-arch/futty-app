// The Grid for two (Futty Games v2, decided by Panos, 30 November 2026), from
// the hub's "Play a friend" (one phone, passed) and "Play the bot". First the
// mark (and the bot's level), then a new board from the server. On your turn
// tap a square and name a footballer who fits it: right, the square is
// yours; wrong, or 20 seconds without answering, the turn passes. First to
// three in a row wins; a full board, or 3 misses in a row by both, is a draw.
// The rules are lib/games-duo.ts's; nothing here counts for the daily
// leaderboard, streaks or lives.
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { GridBoard } from '@/components/games/grid-board';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { space } from '@/constants/futty-theme';
import { categoryText } from '@/lib/games';
import {
  BOT_LEVELS,
  type BotLevel,
  duoMoveText,
  duoOutcomeText,
  duoTurnText,
  type DuoMode,
  type Mark,
  markText,
} from '@/lib/games-duo';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGridDuo } from '@/lib/use-grid-duo';

const MARKS: Mark[] = ['x', 'o'];

function goToGames() {
  if (router.canGoBack()) router.back();
  else router.replace('/games');
}

export default function GridDuoScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const mode: DuoMode = params.mode === 'bot' ? 'bot' : 'friend';
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const duo = useGridDuo(mode);
  const [level, setLevel] = useState<BotLevel>('beginner');
  const [mark, setMark] = useState<Mark>('x');
  const [square, setSquare] = useState<number | null>(null);

  const { phase, state } = duo;
  const game = phase.status === 'playing' ? phase.game : null;
  const over = state.outcome !== null;
  const personsTurn = game !== null && !over && !duo.botsTurn;
  const row = square !== null && game ? game.rows[Math.floor(square / 3)] : undefined;
  const col = square !== null && game ? game.cols[square % 3] : undefined;
  // The timer or the bot moved on while the search was open: close it.
  const [movesSeen, setMovesSeen] = useState(state.last);
  if (movesSeen !== state.last) {
    setMovesSeen(state.last);
    if (square !== null) setSquare(null);
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.canvas }]} testID="duo-screen">
      <Stack.Screen
        options={{
          title: 'Grid for two',
          headerShown: true,
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
        }}
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xxl }]}>
        {phase.status === 'setup' ? (
          <>
            {mode === 'bot' ? (
              <View style={styles.section}>
                <SectionHeader title="Level" />
                <View style={styles.chips}>
                  {BOT_LEVELS.map((l) => (
                    <Chip
                      key={l.level}
                      label={l.label}
                      selected={level === l.level}
                      onPress={() => setLevel(l.level)}
                      testID={`duo-level-${l.level}`}
                    />
                  ))}
                </View>
              </View>
            ) : null}
            <View style={styles.section}>
              <SectionHeader title={mode === 'bot' ? 'Your mark' : 'Player 1'} />
              <View style={styles.chips}>
                {MARKS.map((m) => (
                  <Chip key={m} label={markText(m)} selected={mark === m} onPress={() => setMark(m)} testID={`duo-mark-${m}`} />
                ))}
              </View>
            </View>
            <Button label="Start game" fullWidth onPress={() => duo.start({ level, firstMark: mark })} testID="duo-start" />
          </>
        ) : phase.status === 'starting' ? (
          <View style={styles.section} testID="duo-skeleton">
            <SkeletonBlock width="100%" height={space.xxl} />
            <SkeletonBlock width="100%" height={space.xxl * 6} />
          </View>
        ) : phase.status === 'error' ? (
          <Banner tone="danger" message={phase.message} action={{ label: 'Try again', onPress: duo.retry }} />
        ) : game ? (
          <>
            {over && state.outcome ? (
              <Card tone="night" testID="duo-result">
                <View style={styles.result}>
                  <Text variant="title" tone="onNight" testID="duo-outcome">
                    {duoOutcomeText(state.outcome, mode, duo.firstMark)}
                  </Text>
                  <Button label="Play again" fullWidth onPress={duo.newGame} testID="duo-again" />
                  <Button label="Go to games" variant="secondary" fullWidth onPress={goToGames} testID="duo-done" />
                </View>
              </Card>
            ) : (
              <View style={styles.turnRow}>
                <Text variant="headline" testID="duo-turn">
                  {duoTurnText(mode, state.turn, duo.firstMark)}
                </Text>
                {personsTurn ? (
                  <Text
                    variant="headline"
                    tabular
                    tone={duo.secondsLeft <= 5 ? 'danger' : 'inkMuted'}
                    accessibilityLabel={`${duo.secondsLeft} seconds left`}
                    testID="duo-timer"
                  >
                    {`${duo.secondsLeft}s`}
                  </Text>
                ) : null}
              </View>
            )}

            {state.last ? (
              <Text variant="callout" tone="inkMuted" testID="duo-last" accessibilityLiveRegion="polite">
                {duoMoveText(state.last)}
              </Text>
            ) : null}

            {duo.actionError ? <Banner tone="danger" message={duo.actionError} /> : null}

            <GridBoard
              grid={{ rows: game.rows, cols: game.cols, cells: game.cells, filled: 0, solutions: null }}
              marks={state.board}
              winLine={state.outcome?.kind === 'win' ? state.outcome.line : null}
              playing={personsTurn}
              busy={duo.busy}
              onSquare={setSquare}
            />
          </>
        ) : null}
      </ScrollView>

      <FootballerSearchSheet
        variant="guess"
        title={row && col ? `${categoryText(row)} × ${categoryText(col)}` : undefined}
        visible={square !== null && personsTurn}
        position={null}
        inTeam={game?.cells.flatMap((c) => (c ? [c.id] : [])) ?? []}
        onClose={() => setSquare(null)}
        onPick={(f) => {
          const picked = square;
          setSquare(null);
          if (picked !== null) duo.answer(picked, f.id);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  screen: { flex: 1 },
  content: { padding: space.lg, gap: space.lg },
  section: { gap: space.sm },
  chips: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  turnRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  result: { gap: space.md },
}));
