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
import { DuoTurnBar } from '@/components/games/duo-turn-bar';
import { GameHero } from '@/components/games/game-hero';
import { GridBoard } from '@/components/games/grid-board';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { SectionHeader } from '@/components/ui/section-header';
import { SkeletonBlock } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { controlSize, radius, space } from '@/constants/futty-theme';
import { categoryText } from '@/lib/games';
import {
  BOT_LEVELS,
  type BotLevel,
  duoMoveText,
  duoOutcomeSpoken,
  duoOutcomeText,
  type DuoMode,
  type Mark,
  markText,
} from '@/lib/games-duo';
import { useTranslation } from '@/lib/i18n';
import { makeStyles, useTheme } from '@/lib/theme';
import { useGridDuo } from '@/lib/use-grid-duo';
import { useReloadOnReconnect } from '@/lib/use-reload-on-reconnect';

const MARKS: Mark[] = ['x', 'o'];

function goToGames() {
  // Bug hunt 12 Dec (bug 19): the hub, never Home (see toGames in game-frame).
  router.dismissTo('/games');
}

export default function GridDuoScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const mode: DuoMode = params.mode === 'bot' ? 'bot' : 'friend';
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const duo = useGridDuo(mode);
  const [level, setLevel] = useState<BotLevel>('beginner');
  const [mark, setMark] = useState<Mark>('x');
  const [square, setSquare] = useState<number | null>(null);

  const { phase, state } = duo;
  // Only after an error: a game for two in progress is never restarted.
  useReloadOnReconnect(() => (phase.status === 'error' ? duo.retry() : undefined), { failed: phase.status === 'error' });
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
          title: t('games.duo.title'),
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
                <SectionHeader title={t('games.duo.level')} />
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
              <SectionHeader title={mode === 'bot' ? t('games.duo.yourMark') : t('games.duo.player1')} />
              <View style={styles.chips}>
                {MARKS.map((m) => (
                  <Chip key={m} label={markText(m)} selected={mark === m} onPress={() => setMark(m)} testID={`duo-mark-${m}`} />
                ))}
              </View>
            </View>
            <Button label={t('games.duo.startGame')} size="lg" fullWidth onPress={() => duo.start({ level, firstMark: mark })} testID="duo-start" />
          </>
        ) : phase.status === 'starting' ? (
          <View style={styles.section} testID="duo-skeleton">
            <SkeletonBlock width="100%" height={space.xxl} />
            <SkeletonBlock width="100%" height={space.xxl * 6} />
          </View>
        ) : phase.status === 'error' ? (
          <Banner tone="danger" message={phase.message} action={{ label: t('ui.tryAgain'), onPress: duo.retry }} />
        ) : game ? (
          <>
            {over && state.outcome ? (
              <>
                <GameHero testID="duo-result">
                  <Text
                    variant="title"
                    tone="onNight"
                    numberOfLines={2}
                    accessibilityLabel={duoOutcomeSpoken(state.outcome, mode, duo.firstMark)}
                    testID="duo-outcome"
                  >
                    {duoOutcomeText(state.outcome, mode, duo.firstMark)}
                  </Text>
                </GameHero>
                <View style={styles.overActions}>
                  <Button label={t('games.duo.playAgain')} onPress={duo.newGame} testID="duo-again" />
                  <Button label={t('games.goToGames')} variant="secondary" onPress={goToGames} testID="duo-done" />
                </View>
              </>
            ) : (
              <DuoTurnBar mode={mode} turn={state.turn} firstMark={duo.firstMark} secondsLeft={personsTurn ? duo.secondsLeft : null} />
            )}

            {/* Always there: the board never moves when the first move is made. */}
            <View style={styles.lastSlot}>
              {state.last ? (
                <View
                  style={styles.last}
                  accessible
                  accessibilityLabel={duoMoveText(state.last)}
                  accessibilityLiveRegion="polite"
                  testID="duo-last"
                >
                  <Text variant="callout" tone="inkMuted" numberOfLines={1}>
                    {duoMoveText(state.last)}
                  </Text>
                </View>
              ) : null}
            </View>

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
        categories={row && col ? [row, col] : undefined}
        mark={state.turn}
        visible={square !== null && personsTurn}
        position={null}
        inTeam={game?.cells.flatMap((c) => (c ? [c.id] : [])) ?? []}
        takenNames={game?.cells.flatMap((c) => (c ? [c.name] : [])) ?? []}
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

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1 },
  content: { padding: space.lg, gap: space.lg },
  section: { gap: space.sm },
  chips: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  overActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  lastSlot: { minHeight: controlSize.pill.sm, alignItems: 'flex-start' },
  last: {
    minHeight: controlSize.pill.sm,
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
}));
