// Tournament awards (Panos, 11 December; the «Βραβεία & Γλώσσα» brief): the
// Awards tab's two cards, the Premium rule, the "You'd have won" card for the
// skipped player only, and the Golden Boot's scorers with a skipped top
// scorer. Loading, error and data; English and Greek; light and dark at
// 100% and 200%, no "…" on a name, team or number.
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AwardsTab, GOLDEN_BOOT_ICON } from '@/components/competition/tournament/awards-tab';
import { GoldenBootList } from '@/components/competition/tournament/golden-boot-list';
import { flatStyle } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import type { CompetitionAwards } from '@/lib/match/competition-api';

import { CASES, expectNotCut, palette, show } from '../r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
const mockOpenPlayer = jest.fn();
jest.mock('@/components/friends/profile-sheet', () => ({ useOpenPlayer: () => mockOpenPlayer }));
let mockMe: string | null = 'viewer';
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockMe ? { id: mockMe } : null }) }));
let mockAwards: Record<string, unknown>;
const mockReload = jest.fn(() => Promise.resolve());
const mockArgs: unknown[][] = [];
jest.mock('@/lib/match/use-competition', () => ({
  useCompetitionAwards: (...a: unknown[]) => (mockArgs.push(a), { ...mockAwards, reload: mockReload }),
}));

const look = { avatarStyle: null, avatarKitColour: null, avatarNumber: null, avatarIllustration: null };
const scorer = (id: string, name: string, goals: number, rank: number, eligible: boolean, team = 'Kato United') => ({
  ...look,
  profileId: id,
  name,
  teamId: `t-${team}`,
  teamName: team,
  goals,
  matches: 3,
  assists: 1,
  rank,
  eligible,
});

const ELENI = scorer('eleni', 'Eleni Christodoulou', 9, 1, false, 'Paralimni Strikers');
const ANDREAS = scorer('andreas', 'Andreas Georgiou', 7, 2, true);
const MARIA = scorer('maria', 'Maria Ioannou', 5, 3, true, 'Larnaca Lions');

const finished = (over: Partial<CompetitionAwards> = {}): CompetitionAwards => ({
  premiumOnly: true,
  finished: true,
  finishedAt: '2026-12-10T20:00:00Z',
  matchdays: [],
  player: { ...look, profileId: 'maria', name: 'Maria Ioannou', teamId: 't-l', teamName: 'Larnaca Lions', rating: 8.94, matches: 4 },
  playerList: [
    { ...look, profileId: 'eleni', name: 'Eleni Christodoulou', rank: 1, teamId: 't-p', teamName: 'Paralimni Strikers', rating: 9.1, matches: 4, eligible: false },
    { ...look, profileId: 'maria', name: 'Maria Ioannou', rank: 2, teamId: 't-l', teamName: 'Larnaca Lions', rating: 8.94, matches: 4, eligible: true },
  ],
  playerWouldHaveWon: ['eleni'],
  team: null,
  teamSkipped: [],
  goldenBoot: { winners: [ANDREAS], list: [ELENI, ANDREAS, MARIA], wouldHaveWon: ['eleni'] },
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockArgs.length = 0;
  mockMe = 'viewer';
  mockAwards = { status: 'ready', awards: finished() };
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

const tab = (onOpenScorers = jest.fn()) => <AwardsTab tournamentId="T1" onOpenScorers={onOpenScorers} />;

describe('Awards tab', () => {
  it('reads the whole tournament’s awards with its id', async () => {
    await show(tab(), 'light', 1, 1);
    expect(mockArgs[0]).toEqual(['T1', null]);
  });

  it('loading: a skeleton card', async () => {
    mockAwards = { status: 'loading' };
    await show(tab(), 'light', 1, 1);
    expect(screen.getByTestId('tournament-awards-loading')).toBeTruthy();
    expect(screen.queryByTestId('awards-golden-boot')).toBeNull();
  });

  it('error: one line and Try again', async () => {
    mockAwards = { status: 'error', message: 'offline' };
    await show(tab(), 'light', 1, 1);
    expect(screen.getByText('Couldn’t load the awards.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
  });

  it('the Golden Boot and the Star: each winner with team, number and the Premium pill; the rule in two lines', async () => {
    await show(tab(), 'light', 1, 1);
    expect(screen.getByRole('header', { name: 'Tournament awards' })).toBeTruthy();
    const boot = screen.getByTestId('awards-golden-boot');
    expect(boot.props.accessibilityLabel).toBe('Golden Boot: Andreas Georgiou, 7 goals. See the scorers.');
    expect(screen.getByText('GOLDEN BOOT')).toBeTruthy();
    expect(screen.getByTestId('awards-winner-andreas')).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('goals')).toBeTruthy();
    expect(screen.getByTestId('awards-premium-andreas').props.accessibilityLabel).toBe('Premium');
    expect(screen.getByText('PLAYER OF THE TOURNAMENT')).toBeTruthy();
    expect(screen.getByTestId('awards-winner-maria')).toBeTruthy();
    expect(screen.getByText('8.9')).toBeTruthy();
    expect(screen.getByText('rating')).toBeTruthy();
    expect(screen.getByText('Only Premium members win awards.')).toBeTruthy();
    expect(screen.getByText('Everyone sees the results.')).toBeTruthy();
    // The skipped players are never named as winners here.
    expect(screen.queryByTestId('awards-winner-eleni')).toBeNull();
  });

  it('tapping the Golden Boot opens the scorers; the Star’s winner opens her profile', async () => {
    const open = jest.fn();
    await show(tab(open), 'light', 1, 1);
    await fireEvent.press(screen.getByTestId('awards-golden-boot'));
    expect(open).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('link', { name: 'Open Maria Ioannou' }));
    expect(mockOpenPlayer).toHaveBeenCalledWith('maria');
  });

  it('the icon is the one constant (soccerball until the boot icon PR)', () => {
    expect(GOLDEN_BOOT_ICON).toBe('soccerball');
  });

  it('a shared Golden Boot shows both winners', async () => {
    const shared = scorer('nikos', 'Nikos Pavlou', 7, 2, true, 'Limassol Stars');
    mockAwards = { status: 'ready', awards: finished({ goldenBoot: { winners: [ANDREAS, shared], list: [ELENI, ANDREAS, shared], wouldHaveWon: ['eleni'] } }) };
    await show(tab(), 'light', 1, 1);
    expect(screen.getByTestId('awards-winner-andreas')).toBeTruthy();
    expect(screen.getByTestId('awards-winner-nikos')).toBeTruthy();
    expect(screen.getByTestId('awards-golden-boot').props.accessibilityLabel).toBe(
      'Golden Boot: Andreas Georgiou, Nikos Pavlou, 7 goals. See the scorers.',
    );
  });

  it('no eligible winner, or no goals: one muted line instead', async () => {
    mockAwards = { status: 'ready', awards: finished({ player: null, goldenBoot: { winners: [], list: [ELENI], wouldHaveWon: ['eleni'] } }) };
    await show(tab(), 'light', 1, 1);
    expect(screen.getAllByText('No Premium member qualifies yet')).toHaveLength(2);
    expect(screen.getByTestId('awards-golden-boot').props.accessibilityLabel).toBe('Golden Boot. See the scorers.');
    mockAwards = { status: 'ready', awards: finished({ goldenBoot: { winners: [], list: [], wouldHaveWon: [] } }) };
    await show(tab(), 'light', 1, 1);
    expect(screen.getByText('No goals in this tournament yet.')).toBeTruthy();
  });

  it('the skipped player sees "You’d have won" for each award, with Go Premium; nobody else does', async () => {
    mockMe = 'eleni';
    await show(tab(), 'light', 1, 1);
    const boot = screen.getByTestId('awards-would-win-goldenBoot');
    expect(boot).toBeTruthy();
    expect(screen.getByRole('header', { name: 'You’d have won the Golden Boot' })).toBeTruthy();
    expect(screen.getByText('You scored 9 goals, the most in the tournament.')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'You’d have won Player of the tournament' })).toBeTruthy();
    expect(screen.getByText('Your rating was 9.1, the best in the tournament.')).toBeTruthy();
    expect(screen.getAllByText('Awards are for Premium members only.')).toHaveLength(2);
    await fireEvent.press(screen.getByTestId('awards-would-win-goldenBoot-premium'));
    expect(router.push).toHaveBeenCalledWith('/account/premium');

    mockMe = 'andreas';
    await show(tab(), 'light', 1, 1);
    expect(screen.queryByTestId('awards-would-win-goldenBoot')).toBeNull();
    expect(screen.queryByTestId('awards-would-win-player')).toBeNull();
  });

  it('in Greek: the brief’s words, «Αστέρι του τουρνουά», the rating with a comma', async () => {
    await i18n.changeLanguage('el');
    mockMe = 'eleni';
    await show(tab(), 'light', 1, 1);
    expect(screen.getByText('Βραβεία τουρνουά')).toBeTruthy();
    expect(screen.getByText('ΧΡΥΣΟ ΠΑΠΟΥΤΣΙ')).toBeTruthy();
    expect(screen.getByText('ΑΣΤΕΡΙ ΤΟΥ ΤΟΥΡΝΟΥΑ')).toBeTruthy();
    expect(screen.getByText('8,9')).toBeTruthy();
    expect(screen.getByText('βαθμολογία')).toBeTruthy();
    expect(screen.getByText('Μόνο μέλη Premium κερδίζουν βραβεία.')).toBeTruthy();
    expect(screen.getByText('Όλοι βλέπουν τα αποτελέσματα.')).toBeTruthy();
    expect(screen.getByText('Θα κέρδιζες το Χρυσό παπούτσι')).toBeTruthy();
    expect(screen.getByText('Θα κέρδιζες το Αστέρι του τουρνουά')).toBeTruthy();
    expect(screen.getByText('Έβαλες 9 γκολ, τα περισσότερα στο τουρνουά.')).toBeTruthy();
    expect(screen.getByText('Είχες βαθμολογία 9,1, την καλύτερη στο τουρνουά.')).toBeTruthy();
    expect(screen.getAllByText('Γίνε Premium')).toHaveLength(2);
  });

  it.each(CASES)('%s, %s: the cards on their feature colours, nothing cut, the number under the name at 200%%', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(tab(), scheme, slider, phone);
    expect(flatStyle(screen.getByTestId('awards-golden-boot')).backgroundColor).toBe(p.featureLeaguesSoft);
    expect(flatStyle(screen.getByTestId('awards-golden-boot')).borderColor).toBe(p.featureLeaguesLine);
    expect(flatStyle(screen.getByTestId('awards-star')).backgroundColor).toBe(p.featureTeamOfWeekSoft);
    for (const text of ['Andreas Georgiou', 'Kato United', 'Maria Ioannou', 'Larnaca Lions', '7', '8.9']) expectNotCut(text);
    const large = slider * phone > 1;
    expect(flatStyle(screen.getByTestId('awards-winner-andreas')).flexDirection).toBe(large ? 'column' : 'row');
  });
});

describe('Golden Boot scorers', () => {
  const list = () => <GoldenBootList tournamentId="T1" />;

  it('loading, error and no goals', async () => {
    mockAwards = { status: 'loading' };
    await show(list(), 'light', 1, 1);
    expect(screen.getByTestId('golden-boot-loading')).toBeTruthy();
    mockAwards = { status: 'error', message: 'offline' };
    await show(list(), 'light', 1, 1);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(mockReload).toHaveBeenCalled();
    mockAwards = { status: 'ready', awards: finished({ goldenBoot: { winners: [], list: [], wouldHaveWon: [] } }) };
    await show(list(), 'light', 1, 1);
    expect(screen.getByTestId('golden-boot-empty')).toBeTruthy();
  });

  it('ranked rows: the skipped top scorer dimmed with «No Premium», the winner with Wins, the others Premium; the note', async () => {
    await show(list(), 'light', 1, 1);
    expect(screen.getByRole('header', { name: 'Tournament scorers' })).toBeTruthy();
    expect(screen.getByText('The Premium member with most goals wins')).toBeTruthy();
    const rows = screen.getAllByTestId(/^golden-boot-row-/).map((r) => r.props.accessibilityLabel);
    expect(rows).toEqual([
      '1. Eleni Christodoulou, Paralimni Strikers, 9 goals, no Premium',
      '2. Andreas Georgiou, Kato United, 7 goals, wins',
      '3. Maria Ioannou, Larnaca Lions, 5 goals',
    ]);
    expect(flatStyle(screen.getByTestId('golden-boot-row-eleni')).opacity).toBeLessThan(1);
    expect(screen.getByTestId('golden-boot-premium-eleni').props.accessibilityLabel).toBe('No Premium');
    expect(screen.getByTestId('golden-boot-wins-andreas').props.accessibilityLabel).toBe('Wins');
    expect(screen.getByTestId('golden-boot-premium-maria').props.accessibilityLabel).toBe('Premium');
    expect(screen.getByText('Eleni Christodoulou: most goals, without Premium.')).toBeTruthy();
    expect(screen.getByText('The award goes to the next Premium member.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('golden-boot-row-maria'));
    expect(mockOpenPlayer).toHaveBeenCalledWith('maria');
  });

  it('no skipped top scorer: no note', async () => {
    mockAwards = { status: 'ready', awards: finished({ goldenBoot: { winners: [ANDREAS], list: [ANDREAS, MARIA], wouldHaveWon: [] } }) };
    await show(list(), 'light', 1, 1);
    expect(screen.queryByTestId('golden-boot-skipped-note')).toBeNull();
  });

  it('in Greek: «Χωρίς Premium», «Κερδίζει», the header and the two-line note', async () => {
    await i18n.changeLanguage('el');
    await show(list(), 'light', 1, 1);
    expect(screen.getByText('Οι σκόρερ του τουρνουά')).toBeTruthy();
    expect(screen.getByText('Κερδίζει το μέλος Premium με τα περισσότερα γκολ')).toBeTruthy();
    expect(screen.getByTestId('golden-boot-premium-eleni').props.accessibilityLabel).toBe('Χωρίς Premium');
    expect(screen.getByTestId('golden-boot-wins-andreas').props.accessibilityLabel).toBe('Κερδίζει');
    expect(screen.getByText('Eleni Christodoulou: τα περισσότερα γκολ, χωρίς Premium.')).toBeTruthy();
    expect(screen.getByText('Το βραβείο πάει στο επόμενο μέλος Premium.')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: the winner on Leagues Soft and Line, nothing cut, goals under the name at 200%%', async (scheme, _l, slider, phone) => {
    const p = palette(scheme);
    await show(list(), scheme, slider, phone);
    const winner = flatStyle(screen.getByTestId('golden-boot-row-andreas'));
    expect(winner.backgroundColor).toBe(p.featureLeaguesSoft);
    expect(winner.borderColor).toBe(p.featureLeaguesLine);
    for (const text of ['Eleni Christodoulou', 'Paralimni Strikers', 'Andreas Georgiou', '9']) expectNotCut(text);
  });
});
