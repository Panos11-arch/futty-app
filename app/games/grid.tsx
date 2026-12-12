// G3: Grid (decided by Dimitris, 29 November 2026). Rows 3 clubs, columns
// 3 nations (at most one a position). Tap an empty square and pick a
// footballer who fits both; each footballer once. The server checks every
// guess: a miss costs a life. A name already on the board can't be picked;
// if one reaches the server, it is refused with a line and costs nothing
// (Panos, 12 December, Android re-check). All 9
// filled: done; no lives left: over, with an answer for each empty square.
// The frame is GameFrame's, shared with the other daily games.
import { useState } from 'react';

import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { GameFrame } from '@/components/games/game-frame';
import { GameHero, HeroTitle, LivesPill, StreakPill } from '@/components/games/game-hero';
import { GridBoard } from '@/components/games/grid-board';
import { WrongGuesses } from '@/components/games/wrong-guesses';
import { Banner } from '@/components/ui/banner';
import { StatusPill } from '@/components/ui/status-pill';
import { categoryText, GRID, gridFilledText } from '@/lib/games';
import { useTranslation } from '@/lib/i18n';
import { useGamePlay } from '@/lib/use-games';

export default function GridScreen() {
  const { t } = useTranslation();
  const game = useGamePlay(GRID);
  const [square, setSquare] = useState<number | null>(null);
  const play = game.status === 'ready' ? game.play : null;
  const grid = play?.grid ?? null;
  const row = grid && square !== null ? grid.rows[Math.floor(square / 3)] : null;
  const col = grid && square !== null ? grid.cols[square % 3] : null;

  return (
    <GameFrame
      title={t('games.grid.title')}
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
          categories={row && col ? [row, col] : undefined}
          visible={square !== null}
          position={null}
          // Android re-check (12 December): only names on the board are
          // Guessed (and can't be picked); a wrong guess may still fit another
          // square, and the server accepts it there (my call).
          inTeam={grid?.cells.flatMap((c) => (c ? [c.id] : [])) ?? []}
          takenNames={grid?.cells.flatMap((c) => (c ? [c.name] : [])) ?? []}
          onClose={() => setSquare(null)}
          onPick={(f) => {
            const picked = square;
            setSquare(null);
            if (picked !== null) game.guessSquare(picked, f.id);
          }}
        />
      }
      hero={(current, streak) => {
        const board = current.grid;
        if (!board) return null;
        const playing = current.status === 'playing';
        return (
          <GameHero
            testID={playing ? 'game-hero' : 'grid-result'}
            segments={playing ? { done: board.filled, total: board.cells.length } : undefined}
            pills={
              <>
                {playing ? (
                  <>
                    <LivesPill livesLeft={current.livesLeft} livesPerDay={current.livesPerDay} testID="grid-lives" />
                    <StatusPill tone="onNight" label={gridFilledText(board.filled)} testID="grid-count" />
                  </>
                ) : (
                  <StatusPill tone="onNight" label={current.status === 'won' ? t('games.grid.full') : t('games.outOfLives')} testID="game-outcome" />
                )}
                <StreakPill streak={streak} />
              </>
            }
          >
            {playing ? null : (
              <HeroTitle>{gridFilledText(board.filled)}</HeroTitle>
            )}
          </GameHero>
        );
      }}
    >
      {(current) => {
        const board = current.grid;
        if (!board) return <Banner tone="danger" message={t('ui.errors.tryAgain')} action={{ label: t('ui.tryAgain'), onPress: game.reload }} />;
        const placed = new Set(board.cells.filter((c) => c !== null).map((c) => c!.id));
        const wrong = current.guesses.filter((g) => !placed.has(g.id));
        const playing = current.status === 'playing';
        return (
          <>
            {game.actionError ? <Banner tone="danger" message={game.actionError} /> : null}

            <GridBoard grid={board} playing={playing} busy={game.busy} onSquare={setSquare} />

            <WrongGuesses guesses={wrong} testID="grid-wrong" rowTestID="grid-wrong-row" />
          </>
        );
      }}
    </GameFrame>
  );
}
