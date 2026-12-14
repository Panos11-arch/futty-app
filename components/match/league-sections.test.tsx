// R4e (Panos, 4 December): Register new team opens a sheet. Team name first,
// your own teams that can join as suggestions under it, the live "This team
// name already exists." check, and no "Start season" button.
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import fs from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';

import {
  CompetitionJoin,
  suggestOwnTeams,
  TEAM_NAME_ACCENTS,
  TEAM_NAME_LOOKALIKES,
  teamNameKey,
} from '@/components/match/league-sections';
import { flatStyle } from '@/components/ui/test-utils';
import { darkPalette } from '@/constants/futty-theme';
import { i18n } from '@/lib/i18n';
import type { League } from '@/lib/leagues';
import { primeRules, SPEC_RULES } from '@/lib/rules.fixtures';
import type { Team } from '@/lib/teams';
import type { MyTeam } from '@/lib/use-my-teams';

let mockFontScale = 1;
let mockMyTeams: Record<string, unknown> = { status: 'loading' };
let mockTreeTeamIds: string[] = [];
const mockRpc = jest.fn();
const mockPush = jest.fn();

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 375, height: 812, scale: 3, fontScale: mockFontScale }),
}));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/components/add-player-row', () => ({ AddPlayerRow: () => null }));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ ...mockMyTeams, reload: jest.fn() }) }));
let mockProfile: Record<string, unknown> = { status: 'loading' };
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ ...mockProfile, reload: jest.fn() }) }));
jest.mock('@/lib/use-league-teams', () => ({ useLeagueTeams: () => ({ status: 'ready', rows: [], reload: jest.fn() }) }));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: (...a: unknown[]) => mockRpc(...a),
    from: () => {
      const chain = {
        select: () => chain,
        in: () => Promise.resolve({ data: mockTreeTeamIds.map((team_id) => ({ team_id })) }),
      };
      return chain;
    },
  },
}));

const hub: League = {
  id: 'L1',
  name: 'Limassol 5s',
  format: '5-a-side',
  scope: 'Limassol',
  stage: 'signup',
  start_date: null,
  season_weeks: null,
  capacity: 8,
  parent_league_id: null,
};

function team(id: string, name: string, over: Partial<Team> = {}): Team {
  return {
    id,
    name,
    city: 'Limassol',
    created_by: 'me',
    xp: 0,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    goals: 0,
    roster_size: 5,
    substitute_slots: 0,
    created_at: '2026-12-01T10:00:00Z',
    kit_colour: 'kitBlue',
    ...over,
  };
}
const mine = (t: Team, role = 'captain'): MyTeam => ({ team: t, role });

/** check_team_name answers from this map (by trimmed name); others are free. */
let mockTaken: Record<string, string | null> = {};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockFontScale = 1;
  mockTreeTeamIds = [];
  mockTaken = {};
  mockMyTeams = { status: 'ready', teams: [] };
  mockProfile = { status: 'loading' };
  primeRules(SPEC_RULES);
  mockRpc.mockImplementation((fn: string, args: Record<string, unknown>) => {
    if (fn === 'check_team_name') {
      const name = args.p_name as string;
      const taken = name in mockTaken;
      return Promise.resolve({ data: { taken, my_team_id: taken ? mockTaken[name] : null }, error: null });
    }
    if (fn === 'get_team_roster') return Promise.resolve({ data: [], error: null });
    return Promise.resolve({ data: null, error: null });
  });
});
afterEach(() => {
  jest.useRealTimers();
});

async function show(ui: ReactElement = <CompetitionJoin hub={hub} leagues={[]} onChanged={jest.fn()} />, settings: Record<string, unknown> = {}) {
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  await render(
    <TestThemeProvider settings={settings} system={{ fontScale: mockFontScale }}>
      {ui}
    </TestThemeProvider>,
  );
}

async function openSheet() {
  await fireEvent.press(await screen.findByRole('button', { name: 'Register new team' }));
  return screen.getByTestId('sheet');
}

async function typeName(text: string) {
  await fireEvent.changeText(screen.getByLabelText('Team name'), text);
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
}

// R4e (Panos, 5 December): the app folds team names exactly as the server's
// team_name_key does. The pairs are the SQL test's own table, read from it.
const ROOT = path.join(__dirname, '..', '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const SQL_LITERAL = "'((?:[^']|'')*)'";

function sharedPairs() {
  const sql = read('supabase/tests/match-team-names.test.sql');
  const block = sql.slice(sql.indexOf('-- pairs:start'), sql.indexOf('-- pairs:end'));
  const row = new RegExp(`\\(${SQL_LITERAL}, ${SQL_LITERAL}, (true|false)\\)`, 'g');
  return Array.from(block.matchAll(row), (m) => ({
    a: m[1].replace(/''/g, "'"),
    b: m[2].replace(/''/g, "'"),
    same: m[3] === 'true',
  }));
}

describe('teamNameKey', () => {
  const pairs = sharedPairs();

  it('reads the shared pairs from the SQL test', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(20);
    expect(pairs).toContainEqual({ a: 'Café FC', b: 'Cafe FC', same: true });
    expect(pairs).toContainEqual({ a: 'ΑΕΚ', b: 'AEK', same: true });
    expect(pairs).toContainEqual({ a: 'ΝΙΚΗ', b: 'NIKH', same: true });
    expect(pairs).toContainEqual({ a: 'Λατσιά', b: 'Λατσια', same: true });
    expect(pairs).toContainEqual({ a: 'Λατσια FC', b: 'Latsia FC', same: false });
  });

  it.each(sharedPairs())('$a vs $b: same key is $same, as on the server', ({ a, b, same }) => {
    expect(teamNameKey(a) === teamNameKey(b)).toBe(same);
  });

  it('folds in the server order, and λ, σ, γ, π stay Greek', () => {
    expect(teamNameKey('Ά')).toBe('a');
    expect(teamNameKey('\tLatsia\tFC\n')).toBe('latsia fc');
    expect(teamNameKey('Λατσιά')).toBe(teamNameKey('Λατσια'));
    expect(teamNameKey('Αγία Νάπα')).toBe('aγia naπa');
    expect(teamNameKey('Λατσια FC')).toBe('λatσia fc');
  });

  it('uses the migration\'s two tables, letter for letter', () => {
    const dir = path.join(ROOT, 'supabase', 'migrations');
    const file = fs.readdirSync(dir).find((f) => f.endsWith('_match_team_names_and_seasons.sql'));
    const sql = read(`supabase/migrations/${file}`);
    const body = sql.slice(sql.indexOf('function public.team_name_key'), sql.indexOf('comment on function public.team_name_key'));
    // translate's tables: the lines that hold only a quoted string.
    const literals = Array.from(body.matchAll(/^\s*'([^']+)',?\s*$/gm), (m) => m[1]);
    expect(literals).toEqual([...TEAM_NAME_ACCENTS, ...TEAM_NAME_LOOKALIKES]);
  });
});

describe('suggestOwnTeams', () => {
  const teams = [
    mine(team('t1', 'Old Latsia')),
    mine(team('t2', 'Latsia FC')),
    mine(team('t3', 'Kato Lakatamia')),
    mine(team('t4', 'Latsia Stars')),
    mine(team('t5', 'Player Latsia'), 'player'),
  ];

  it('your captained teams whose name contains the text, starts-with first', () => {
    expect(suggestOwnTeams(teams, 'la').map((t) => t.id)).toEqual(['t2', 't4', 't1', 't3']);
    expect(suggestOwnTeams(teams, 'LATSIA').map((t) => t.id)).toEqual(['t2', 't4', 't1']);
  });

  it('matches the way the server folds names: accents and Greek look-alikes', () => {
    const greek = [mine(team('g1', 'ΑΕΚ Λάρνακας')), mine(team('g2', 'Café Kato'))];
    expect(suggestOwnTeams(greek, 'aek').map((t) => t.id)).toEqual(['g1']);
    expect(suggestOwnTeams(greek, 'αεκ λαρνακασ').map((t) => t.id)).toEqual(['g1']);
    expect(suggestOwnTeams(greek, 'cafe').map((t) => t.id)).toEqual(['g2']);
  });

  it('nothing for a blank name; at most 5', () => {
    expect(suggestOwnTeams(teams, '  ')).toEqual([]);
    const many = Array.from({ length: 8 }, (_, i) => mine(team(`m${i}`, `Latsia ${i}`)));
    expect(suggestOwnTeams(many, 'L')).toHaveLength(5);
  });
});

describe('Register new team sheet', () => {
  it('opens a sheet with Team name first; the keyboard waits for a tap', async () => {
    await show();
    const sheet = await openSheet();
    const field = within(sheet).getByLabelText('Team name');
    // Panos, 5 December: focusing on open brought the keyboard up mid-slide
    // and the sheet never arrived. It opens when Team name is tapped.
    expect(field.props.autoFocus).toBeFalsy();
    const texts = within(sheet).getAllByText(/Team name|Squad size|Substitutes|City/).map((t) => t.props.children);
    expect(texts[0]).toBe('Team name');
    expect(within(sheet).getByRole('button', { name: 'Create team' })).toBeDisabled();
    expect(within(sheet).getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('"La" suggests your Latsia teams, starts-with first, at most 5', async () => {
    mockMyTeams = {
      status: 'ready',
      teams: [
        mine(team('t1', 'Old Latsia')),
        mine(team('t2', 'Latsia FC')),
        mine(team('t3', 'Latsia Stars')),
        mine(team('t4', 'North Latsia')),
        mine(team('t5', 'Latsia Rovers')),
        mine(team('t6', 'Latsia United')),
        mine(team('t7', 'Kato Polemidia')),
      ],
    };
    await show();
    await openSheet();
    expect(screen.queryByTestId('register-suggestion-t2')).toBeNull();
    await typeName('La');
    const rows = screen.getAllByTestId(/^register-suggestion-/).map((r) => r.props.testID);
    expect(rows).toEqual([
      'register-suggestion-t2',
      'register-suggestion-t3',
      'register-suggestion-t5',
      'register-suggestion-t6',
      'register-suggestion-t1',
    ]);
    expect(within(screen.getByTestId('register-suggestion-t2')).getByText('Limassol')).toBeTruthy();
  });

  it('picking one closes the sheet and opens its register step', async () => {
    mockMyTeams = { status: 'ready', teams: [mine(team('t2', 'Latsia FC'))] };
    await show();
    await openSheet();
    await typeName('La');
    await fireEvent.press(screen.getByRole('button', { name: 'Finish register Latsia FC' }));
    await act(async () => {
      jest.runAllTimers();
    });
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(mockRpc).toHaveBeenCalledWith('get_team_roster', { p_team_id: 't2' });
    expect(await screen.findByRole('button', { name: 'Register' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Finish later' })).toBeTruthy();
  });

  it('a team of the wrong size, already in this league, or not yours to captain is not suggested', async () => {
    mockTreeTeamIds = ['t-in'];
    mockMyTeams = {
      status: 'ready',
      teams: [
        mine(team('t-ok', 'Latsia FC')),
        mine(team('t-7s', 'Latsia Sevens', { roster_size: 7 })),
        // In this league already. As its captain you'd see "You're already in
        // this league." instead of the button, so here you play for it.
        mine(team('t-in', 'Latsia Already'), 'player'),
        mine(team('t-player', 'Latsia Mates'), 'player'),
      ],
    };
    await show();
    await openSheet();
    await typeName('Latsia');
    expect(screen.getAllByTestId(/^register-suggestion-/).map((r) => r.props.testID)).toEqual(['register-suggestion-t-ok']);
  });

  it('a taken name: the line under the field, and Create team is disabled', async () => {
    mockTaken = { 'Latsia FC': null };
    await show();
    const sheet = await openSheet();
    await typeName('Latsia FC');
    expect(within(sheet).getByText('This team name already exists.')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Create team' })).toBeDisabled();
    await typeName('Latsia FC 2');
    expect(within(sheet).queryByText('This team name already exists.')).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Create team' })).not.toBeDisabled();
  });

  it('your own team with the name: the same line, and you pick it from the list', async () => {
    mockTaken = { 'Latsia FC': 't2' };
    mockMyTeams = { status: 'ready', teams: [mine(team('t2', 'Latsia FC'))] };
    await show();
    await openSheet();
    await typeName('Latsia FC');
    expect(screen.getByText('This team name already exists.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Finish register Latsia FC' })).toBeTruthy();
  });

  it('the server says team_name_taken: the same line, Create disabled until the name changes', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'create_team') return Promise.resolve({ data: null, error: { message: 'team_name_taken' } });
      if (fn === 'check_team_name') return Promise.resolve({ data: { taken: false, my_team_id: null }, error: null });
      return Promise.resolve({ data: null, error: null });
    });
    await show();
    const sheet = await openSheet();
    await typeName('Latsia FC');
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Create team' }));
    expect(within(sheet).getByText('This team name already exists.')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Create team' })).toBeDisabled();
    await typeName('Latsia FC 2');
    expect(within(sheet).queryByText('This team name already exists.')).toBeNull();
  });

  it('Create team makes the team and opens its register step', async () => {
    mockRpc.mockImplementation((fn: string) => {
      if (fn === 'create_team') return Promise.resolve({ data: team('new', 'Brand New FC'), error: null });
      if (fn === 'check_team_name') return Promise.resolve({ data: { taken: false, my_team_id: null }, error: null });
      return Promise.resolve({ data: [], error: null });
    });
    await show();
    await openSheet();
    await typeName('Brand New FC');
    await fireEvent.press(screen.getByRole('button', { name: 'Create team' }));
    expect(mockRpc).toHaveBeenCalledWith('create_team', {
      p_name: 'Brand New FC',
      p_city: 'Limassol',
      p_roster_size: 5,
      p_substitute_slots: 0,
    });
    await act(async () => {
      jest.runAllTimers();
    });
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Register' })).toBeTruthy();
  });

  it('has no Start season button', async () => {
    await show();
    await screen.findByRole('button', { name: 'Register new team' });
    expect(screen.queryByText('Start season')).toBeNull();
  });

  it('at 200% text the names and the line are never cut', async () => {
    mockFontScale = 2;
    mockTaken = { 'Latsia Football Club Of Nicosia': 't2' };
    mockMyTeams = { status: 'ready', teams: [mine(team('t2', 'Latsia Football Club Of Nicosia'))] };
    await show(undefined, { textScale: 2 });
    await openSheet();
    await typeName('Latsia Football Club Of Nicosia');
    const row = screen.getByTestId('register-suggestion-t2');
    expect(within(row).getByText('Latsia Football Club Of Nicosia').props.numberOfLines).toBeUndefined();
    expect(screen.getByText('This team name already exists.').props.numberOfLines).toBeUndefined();
    // At 200% the Finish register pill goes under the name, not beside it.
    expect(flatStyle(row).flexDirection).toBe('column');
  });

  it('dark mode: the sheet and the rows use the dark surfaces', async () => {
    mockMyTeams = { status: 'ready', teams: [mine(team('t2', 'Latsia FC'))] };
    await show(undefined, { appearance: 'dark' });
    await openSheet();
    await typeName('La');
    expect(flatStyle(screen.getByTestId('sheet')).backgroundColor).toBe(darkPalette.surface);
    expect(flatStyle(screen.getByTestId('register-suggestion-t2')).borderColor).toBe(darkPalette.border);
  });
});

// Premium to play (Panos, 7 December): 9 and 11-a-side are "coming soon" by a
// server rule, and every member needs Premium before Register (Anghelo's call:
// Register waits, the list is checked again when a player is added).
describe('Premium to play', () => {
  const FULL = ['cap', 'p2', 'p3', 'p4', 'p5'].map((id, i) => ({
    profile_id: id,
    username: id,
    full_name: id,
    role: i === 0 ? 'captain' : 'player',
    joined_at: '',
  }));
  let basic: { profile_id: string; display_name: string }[] = [];
  beforeEach(() => {
    basic = [];
    const base = mockRpc.getMockImplementation()!;
    mockRpc.mockImplementation((fn: string, args: Record<string, unknown>) => {
      if (fn === 'get_team_roster') return Promise.resolve({ data: FULL, error: null });
      if (fn === 'competition_squad_not_premium') return Promise.resolve({ data: basic, error: null });
      return base(fn, args);
    });
  });

  async function finishRegister() {
    mockMyTeams = { status: 'ready', teams: [mine(team('t2', 'Latsia FC'))] };
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: 'Finish register' }));
    await act(async () => {
      jest.runAllTimers();
    });
  }

  it('9-a-side: "coming soon" while app_rules keeps it closed, open once it opens', async () => {
    await show(<CompetitionJoin hub={{ ...hub, format: '9-a-side' }} leagues={[]} onChanged={jest.fn()} />);
    expect(await screen.findByText('9-a-side leagues are coming soon.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Register new team' })).toBeNull();
  });

  it('FMT: on a Greek phone the closed format reads «9x9» and «11x11», not the stored "9-a-side"', async () => {
    await act(() => i18n.changeLanguage('el'));
    try {
      await show(<CompetitionJoin hub={{ ...hub, format: '9-a-side' }} leagues={[]} onChanged={jest.fn()} />);
      expect(await screen.findByText('Πρωτάθλημα 9x9: έρχεται σύντομα.')).toBeTruthy();
      await show(<CompetitionJoin hub={{ ...hub, format: '11-a-side' }} leagues={[]} onChanged={jest.fn()} />);
      expect(await screen.findByText('Πρωτάθλημα 11x11: έρχεται σύντομα.')).toBeTruthy();
      expect(screen.queryByText(/a-side/)).toBeNull();
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });

  it('9-a-side opens from the setting, not a constant', async () => {
    primeRules({ ...SPEC_RULES, league_9aside_open: true });
    await show(<CompetitionJoin hub={{ ...hub, format: '9-a-side' }} leagues={[]} onChanged={jest.fn()} />);
    expect(await screen.findByRole('button', { name: 'Register new team' })).toBeTruthy();
    expect(screen.queryByText('9-a-side leagues are coming soon.')).toBeNull();
  });

  it('everyone on Premium: Register is on', async () => {
    await finishRegister();
    expect(mockRpc).toHaveBeenCalledWith('competition_squad_not_premium', { p_team_id: 't2' });
    expect(await screen.findByRole('button', { name: 'Register' })).toBeEnabled();
    expect(screen.queryByTestId('register-team-need-premium')).toBeNull();
  });

  it('names who needs Premium and keeps Register off; Go Premium for a Basic captain opens the plans', async () => {
    basic = [
      { profile_id: 'cap', display_name: 'Andreas Captain' },
      { profile_id: 'p3', display_name: 'Basil Basic' },
    ];
    mockProfile = { status: 'ready', profile: { is_premium: false } };
    await finishRegister();
    expect(await screen.findByText('These players need Premium to play: Andreas Captain, Basil Basic')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Register' })).toBeDisabled();
    await fireEvent.press(screen.getByTestId('register-team-go-premium'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/premium-plan', params: { plan: 'personal' } });
  });

  it('a Premium captain sees the names but no Go Premium', async () => {
    basic = [{ profile_id: 'p3', display_name: 'Basil Basic' }];
    mockProfile = { status: 'ready', profile: { is_premium: true } };
    await finishRegister();
    expect(await screen.findByText('These players need Premium to play: Basil Basic')).toBeTruthy();
    expect(screen.queryByTestId('register-team-go-premium')).toBeNull();
  });
});

// City names in Greek (Panos's retest, 14 December): the new town and area
// words (leagues.cities) are no league city. Register new team still offers
// only the four league cities; a suggested team's town pill reads in Greek.
describe('Register new team sheet: cities in Greek', () => {
  afterEach(() => i18n.changeLanguage('en'));

  it('the City chips are still the four league cities; a suggestion’s town pill is Greek', async () => {
    await i18n.changeLanguage('el');
    mockMyTeams = { status: 'ready', teams: [mine(team('t1', 'Latsia FC', { city: 'Nicosia (Lakatamia)' }))] };
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: 'Δήλωσε νέα ομάδα' }));
    const sheet = screen.getByTestId('sheet');
    const chips = ['Λευκωσία', 'Λεμεσός', 'Λάρνακα', 'Πάφος'];
    for (const city of chips) expect(within(sheet).getByRole('button', { name: city })).toBeTruthy();
    for (const town of ['Παραλίμνι', 'Λακατάμια', 'Στρόβολος', 'Γεροσκήπου']) expect(within(sheet).queryByRole('button', { name: town })).toBeNull();
    await fireEvent.changeText(within(sheet).getByLabelText('Όνομα ομάδας'), 'La');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(within(screen.getByTestId('register-suggestion-t1')).getByText('Λευκωσία (Λακατάμια)')).toBeTruthy();
  });
});
