// Futty Redesign 2 (12 to 14): the pieces the games screens share, in light
// and dark and at the largest text size.
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { flatStyle, withTheme } from '@/components/ui/test-utils';
import { paletteFor, radius } from '@/constants/futty-theme';
import type { Footballer } from '@/lib/dream-teams';
import { duoOutcomeText, duoTurnText, type DuoBoard } from '@/lib/games-duo';
import type { GridState } from '@/lib/games';

import { CareerList } from './career-list';
import { ClueList } from './clue-list';
import { DuoTurnBar, sideName } from './duo-turn-bar';
import { GameActionBar } from './game-action-bar';
import { GameHero, HeroTitle, LivesPill, StreakPill } from './game-hero';
import { GridBoard } from './grid-board';
import { LeaderboardRowView } from './leaderboard-row';
import { LivesDots } from './lives-dots';
import { QuizChoices, QuizOptions } from './quiz-review';
import { WrongGuesses } from './wrong-guesses';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const hidden = { includeHiddenElements: true };

const footballer = (id: string, name: string, countryCode: string | null = 'ES'): Footballer => ({
  id,
  name,
  nationality: countryCode ? 'Spain' : null,
  countryCode,
  position: 'MID',
  birthYear: 1980,
  activeFrom: 1998,
  activeTo: 2019,
  shirtColours: [],
});

const grid = (cells: (Footballer | null)[] = [], solutions: GridState['solutions'] = null): GridState => ({
  rows: [1, 2, 3].map((n) => ({ kind: 'club', id: `Q${n}`, name: `Club ${n}` })),
  cols: [
    { kind: 'nation', id: 'Q155', name: 'Brazil', code: 'BR' },
    { kind: 'nation', id: 'Q29', name: 'Spain', code: 'ES' },
    { kind: 'position', id: 'FWD', name: 'Forward' },
  ],
  cells: Array.from({ length: 9 }, (_, i) => cells[i] ?? null),
  filled: 0,
  solutions,
});

const marks = (...m: DuoBoard): DuoBoard => Array.from({ length: 9 }, (_, i) => m[i] ?? null);
const bg = (id: string) => flatStyle(screen.getByTestId(id)).backgroundColor;

describe.each(['light', 'dark'] as const)('%s', (appearance) => {
  const c = paletteFor(appearance);
  const show = (ui: ReactElement) => render(withTheme(ui, { appearance }));

  it('X is night with a green badge, O light blue with a blue one', async () => {
    await show(
      <GridBoard
        grid={grid([footballer('a', 'Xavi'), footballer('b', 'Owen')])}
        marks={marks('x', 'o')}
        playing
        busy={false}
        onSquare={jest.fn()}
      />,
    );
    expect(bg('grid-square-0')).toBe(c.night);
    expect(bg('grid-mark-0')).toBe(c.green);
    expect(screen.getByTestId('grid-mark-0')).toHaveTextContent('X');
    expect(screen.getByTestId('grid-square-0').props.accessibilityLabel).toBe('Club 1, Brazil, X, Xavi');
    expect(bg('grid-square-1')).toBe(c.infoLight);
    expect(bg('grid-mark-1')).toBe(c.info);
    expect(screen.getByTestId('grid-mark-1')).toHaveTextContent('O');
    expect(screen.getByTestId('grid-square-1').props.accessibilityLabel).toBe('Club 1, Spain, O, Owen');
    expect(flatStyle(screen.getByTestId('grid-name-0')).color).toBe(c.onNight);
    expect(flatStyle(screen.getByTestId('grid-name-1')).color).toBe(c.info);
    expect(screen.getByTestId('grid-name-0').props.numberOfLines).toBe(2);
    expect(bg('grid-square-2')).toBe(c.surface);
  });

  it('the turn bar: both sides, the one to move filled', async () => {
    await show(<DuoTurnBar mode="bot" turn="o" firstMark="x" secondsLeft={null} />);
    expect(screen.getByTestId('duo-side-x')).toHaveTextContent('XYou');
    expect(screen.getByTestId('duo-side-o')).toHaveTextContent('OBot');
    expect(bg('duo-side-o')).toBe(c.green);
    expect(bg('duo-side-x')).toBe(c.onNightPill);
    expect(screen.getByTestId('duo-side-o').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('duo-side-x').props.accessibilityState.selected).toBe(false);
    expect(screen.getByTestId('duo-turn')).toHaveTextContent('Bot');
    expect(screen.getByTestId('duo-turn').props.accessibilityLabel).toBe('Bot · O');
    expect(screen.queryByTestId('duo-timer')).toBeNull();
  });

  it('wrong guesses are danger-tinted pills', async () => {
    await show(<WrongGuesses guesses={[footballer('a', 'Xavi')]} testID="w" rowTestID="w-row" />);
    expect(flatStyle(screen.getByTestId('w-row'))).toMatchObject({ backgroundColor: c.dangerLight, borderRadius: radius.pill });
  });

  it('a tapped Quiz answer is filled; right and wrong use positive and danger', async () => {
    const q = { kind: 'nationality' as const, subject: { name: 'A' }, options: ['Spain', 'France'], chosen: null, answer: null };
    const view = await show(<QuizChoices question={q} selected={1} disabled onAnswer={jest.fn()} />);
    const pills = () => screen.getAllByTestId('quiz-option-pill').map(flatStyle);
    expect(pills()[1]).toMatchObject({ backgroundColor: c.selectedFill, borderRadius: radius.pill, minHeight: 48 });
    expect(pills()[0].backgroundColor).toBe(c.surface);
    expect(screen.getByTestId('quiz-option-1').props.accessibilityState).toMatchObject({ selected: true });
    await view.unmount();
    await show(<QuizOptions question={{ ...q, chosen: 1, answer: 0 }} />);
    expect(pills()[0]).toMatchObject({ backgroundColor: c.greenSoft, borderColor: c.positive });
    expect(pills()[1]).toMatchObject({ backgroundColor: c.dangerLight, borderColor: c.danger });
  });

  it('the hero is one night panel', async () => {
    await show(<GameHero pills={<StreakPill streak={2} />} segments={{ done: 2, total: 6 }} />);
    expect(flatStyle(screen.getByTestId('game-hero'))).toMatchObject({ backgroundColor: c.night, borderRadius: radius.hero });
    expect(screen.getByText('Streak 2 days')).toBeTruthy();
    expect(screen.getAllByTestId('segment-done', hidden)).toHaveLength(2);
    expect(screen.getAllByTestId('segment-left', hidden)).toHaveLength(4);
  });
});

describe('the board', () => {
  it('the daily Grid (no marks): night answers, no badge, muted answers for the rest', async () => {
    const c = paletteFor('light');
    const solutions = Array.from({ length: 9 }, (_, i) => (i === 4 ? footballer('s', 'Answer') : null));
    await render(<GridBoard grid={grid([footballer('a', 'Xavi')], solutions)} playing={false} busy={false} onSquare={jest.fn()} />);
    expect(bg('grid-square-0')).toBe(c.night);
    expect(screen.queryByTestId(/^grid-mark-/)).toBeNull();
    expect(bg('grid-square-4')).toBe(c.surface);
    expect(flatStyle(screen.getByTestId('grid-name-4')).color).toBe(c.muted);
  });

  it('a footballer with no known flag: no circle and no initials, just his name', async () => {
    await render(
      <GridBoard
        grid={grid([footballer('a', 'Xavi Sample', null), footballer('b', 'Old State', 'ZZ')])}
        marks={marks('x', 'o')}
        playing={false}
        busy={false}
        onSquare={jest.fn()}
      />,
    );
    for (const [i, name] of [
      ['0', 'Xavi Sample'],
      ['1', 'Old State'],
    ]) {
      const content = screen.getByTestId(`grid-name-${i}`).parent!;
      expect(content.children).toHaveLength(1);
      expect(content).toHaveTextContent(name);
    }
    expect(screen.queryByText(/^(XS|OS|ZZ)$/)).toBeNull();
    expect(screen.queryByLabelText('Unknown country')).toBeNull();
  });

  it('the winning line is green', async () => {
    const c = paletteFor('light');
    await render(
      <GridBoard
        grid={grid([footballer('a', 'A')])}
        marks={marks('x')}
        winLine={[0, 1, 2]}
        playing={false}
        busy={false}
        onSquare={jest.fn()}
      />,
    );
    expect(bg('grid-square-0')).toBe(c.green);
    expect(flatStyle(screen.getByTestId('grid-name-0')).color).toBe(c.greenInk);
  });

  it('headers: a badge, a round flag with a ring (never a code), a position circle', async () => {
    await render(<GridBoard grid={grid()} playing busy={false} onSquare={jest.fn()} />);
    expect(screen.getByTestId('grid-row-0-badge')).toBeTruthy();
    const flag = flatStyle(screen.getByTestId('grid-col-0-flag'));
    expect(flag.width).toBe(flag.height);
    expect(flag.borderRadius).toBe(radius.pill);
    expect(bg('grid-col-0-ring')).toBe(paletteFor('light').onNight);
    expect(screen.queryByText('BR')).toBeNull();
    expect(screen.getByTestId('grid-col-2-position')).toHaveTextContent('FWD');
  });

  it('squares grow with the largest text (no fixed height) and open ones are tappable', async () => {
    const onSquare = jest.fn();
    await render(<GridBoard grid={grid([footballer('a', 'Xavi')])} playing busy={false} onSquare={onSquare} />);
    const s = flatStyle(screen.getByTestId('grid-square-0'));
    expect(s.height).toBeUndefined();
    expect(s.aspectRatio).toBeUndefined();
    expect(s.minHeight).toBe(flatStyle(screen.getByTestId('grid-square-1')).minHeight);
    await fireEvent.press(screen.getByTestId('grid-square-1'));
    expect(onSquare).toHaveBeenCalledWith(1);
  });
});

describe('the hero title', () => {
  it('never shrinks: 2 lines at most, the last two words together, read plainly', async () => {
    await render(<HeroTitle testID="t">Zinedine El Sample</HeroTitle>);
    const t = screen.getByTestId('t');
    expect(t.props.adjustsFontSizeToFit).toBeUndefined();
    expect(t.props.numberOfLines).toBe(2);
    expect(t.props.children).toBe('Zinedine El Sample');
    expect(t.props.accessibilityLabel).toBe('Zinedine El Sample');
  });
});

describe('the turn bar', () => {
  it('names as the game says them', () => {
    expect(sideName('friend', 'x', 'o')).toBe('Player 2');
    expect(sideName('friend', 'o', 'o')).toBe('Player 1');
    for (const turn of ['x', 'o'] as const) {
      expect(duoTurnText('friend', turn, 'o')).toContain(sideName('friend', turn, 'o'));
    }
    expect(duoOutcomeText({ kind: 'win', mark: 'x', line: [] }, 'bot', 'x')).toContain(sideName('bot', 'x', 'x'));
    expect(duoTurnText('bot', 'o', 'x')).toContain(sideName('bot', 'o', 'x'));
  });

  it('the timer’s slot never changes width; danger in the last 5 seconds', async () => {
    const c = paletteFor('light');
    const view = await render(<DuoTurnBar mode="friend" turn="x" firstMark="x" secondsLeft={20} />);
    const wide = flatStyle(screen.getByTestId('duo-timer')).minWidth;
    expect(bg('duo-timer')).toBe(c.onNightPill);
    await view.rerender(<DuoTurnBar mode="friend" turn="x" firstMark="x" secondsLeft={5} />);
    expect(flatStyle(screen.getByTestId('duo-timer')).minWidth).toBe(wide);
    expect(bg('duo-timer')).toBe(c.dangerLight);
    expect(screen.getByLabelText('5 seconds left')).toBeTruthy();
  });
});

describe('lives, clues and clubs', () => {
  it('the lives pill reads the same values; Home’s dots are unchanged', async () => {
    const c = paletteFor('light');
    const view = await render(<LivesPill livesLeft={1} livesPerDay={3} testID="lives" />);
    expect(screen.getByLabelText('1 of 3 lives')).toBeTruthy();
    expect(screen.getAllByTestId('life-left')).toHaveLength(1);
    expect(flatStyle(screen.getAllByTestId('life-used')[0]).backgroundColor).toBe(c.onNightPill);
    await view.rerender(<LivesPill livesLeft={null} livesPerDay={3} testID="lives" />);
    expect(screen.getByText('Unlimited lives')).toBeTruthy();
    await view.rerender(<LivesDots livesLeft={1} livesPerDay={3} />);
    expect(flatStyle(screen.getAllByTestId('life-used')[0]).backgroundColor).toBe(c.fill);
  });

  it('an unknown streak says nothing', async () => {
    await render(<GameHero pills={<StreakPill streak={null} />} />);
    expect(screen.queryByTestId('game-streak')).toBeNull();
  });

  it('clues still to come show a number and nothing else; none once over', async () => {
    const clues = [{ kind: 'position' as const, value: 'MID' as const }];
    const view = await render(<ClueList clues={clues} total={3} />);
    expect(screen.getByTestId('guess-clue-1').props.accessibilityLabel).toBe('Position: Midfielder');
    expect(screen.getByTestId('icon-soccerball')).toBeTruthy();
    expect(screen.getByTestId('guess-clue-left-2', hidden)).toHaveTextContent('2Clue 2');
    expect(screen.getByTestId('guess-clue-left-3', hidden)).toBeTruthy();
    expect(screen.queryByTestId('guess-clue-left-4', hidden)).toBeNull();
    await view.rerender(<ClueList clues={clues} />);
    expect(screen.queryByTestId(/^guess-clue-left-/, hidden)).toBeNull();
  });

  it('Career path draws only the clubs revealed: no ? rows and no line past the last', async () => {
    const club = (name: string) => ({ kind: 'club' as const, value: { clubId: name, name, from: 1998, to: 2003 } }) as never;
    await render(<CareerList clues={[club('First'), club('Second')]} />);
    expect(screen.getAllByTestId(/^career-club-/)).toHaveLength(2);
    expect(screen.queryByText('?')).toBeNull();
    expect(screen.getAllByTestId(/^career-line-/).map((l) => l.props.testID)).toEqual(['career-line-2']);
    expect(screen.getAllByTestId(/^career-years-/)).toHaveLength(2);
  });

  it('the action bar: Next and Guess', async () => {
    const next = jest.fn();
    const guess = jest.fn();
    await render(
      <GameActionBar
        secondary={{ label: 'Next clue', onPress: next, testID: 'n' }}
        primary={{ label: 'Guess', onPress: guess, testID: 'g' }}
      />,
    );
    await fireEvent.press(screen.getByTestId('n'));
    await fireEvent.press(screen.getByTestId('g'));
    expect(next).toHaveBeenCalledTimes(1);
    expect(guess).toHaveBeenCalledTimes(1);
    expect(flatStyle(screen.getByTestId('g')).minHeight).toBe(52);
  });

  it('a leaderboard row: the player circle, the streak and the score as pills', async () => {
    const row = {
      rank: 1,
      profileId: 'p',
      name: 'E2E Android 1',
      username: null,
      avatarStyle: null,
      avatarKitColour: null,
      avatarNumber: null,
      avatarIllustration: null,
      streak: 2,
      points: 1000,
      isMe: false,
      canOpen: true,
    } as never;
    const onOpen = jest.fn();
    await render(<LeaderboardRowView row={row} onOpen={onOpen} onCard testID="r" />);
    expect(screen.getByLabelText('E2E Android 1')).toBeTruthy();
    expect(screen.getByTestId('r-points')).toHaveTextContent('1,000');
    expect(flatStyle(screen.getByTestId('r')).borderRadius).toBe(radius.pill);
    await fireEvent.press(screen.getByTestId('r'));
    expect(onOpen).toHaveBeenCalledWith('p');
  });
});
