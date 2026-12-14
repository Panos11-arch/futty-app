// N4b-5c: the Team tab, a team's page, the starting level questions and the
// small match parts (balance teams, form chips, the level, the power ranking
// pills, the pitch and the name links) on a Greek phone, light and dark, at
// 100% and 200% (the app's slider and the phone's text size). Team and player
// names are sample data and stay as they are. The season stats, head-to-head,
// recent matches, Follow and Looking for games parts are other parts of this
// step, each with its own Greek test, so they are left out here. English is
// pinned word for word by tests/play/team.test.tsx,
// tests/profile/team-profile.test.tsx and components/match/*.test.tsx.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Modal } from 'react-native';

import TeamProfileScreen from '@/app/team-profile';
import StartingLevelScreen from '@/app/starting-level';
import { TeamContent } from '@/app/(tabs)/team';
import { BalanceTeams } from '@/components/match/balance-teams';
import { FormChips } from '@/components/match/form-chips';
import { PlayerNameLink, TeamNameLink } from '@/components/match/name-links';
import { Pitch } from '@/components/match/pitch';
import { PlayerLevelView } from '@/components/match/player-level';
import { loadWithFile } from '@/components/ui/test-utils';
import { i18n } from '@/lib/i18n';
import { balanceMatchTeams } from '@/lib/match/levels-api';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);

/** The words this part of the step moved (names and other parts' words aside). */
const ENGLISH =
  /\b(Played|Won|Drawn|Lost|Win rate|Pending|Try again|Cancel invite|Open|No city set|Roster|subs|Could not|Couldn[’']t|Hide team|View team|Options for|Leave team|Delete team|Make captain|Remove|Cancel|not on a team|Browse leagues|Missing team|Team not found|Deleted team|Unknown city|tier|Manage team|Record|Form|Season|Recent matches|Leagues|Players|No players|Captain|Player|Substitute|Head-to-head|Power ranking|number|points|Average level|players?|Balance|won|drew|lost|forfeit|No confirmed|Need players|open profile|open team|Set starting level|No level yet|Level|Provisional|Reliability|reliability|provisional|Your level|Your starting level|Step|How long|What is|How often|Where do|How would|Less than|years|Kickabouts|School|Semi-pro|Professional|Rarely|About once|Every week|Several times|Goalkeeper|Defence|Midfield|Attack|Picked|picked|Back|Continue|See my level|Skip for now|Close|Bronze|Silver|Gold|Platinum)\b/;

const g = globalThis as { mockSearchParams?: Record<string, string> };

const team = {
  id: 'tigers',
  name: 'Tigers',
  city: 'Nicosia',
  created_by: 'me',
  xp: 300,
  played: 10,
  won: 5,
  drawn: 2,
  lost: 3,
  goals: 20,
  roster_size: 5,
  substitute_slots: 2,
  created_at: '',
  kit_colour: null,
  deleted_at: null,
};
const mockAnn = { profile_id: 'me', username: 'ann', full_name: 'Ann Georgiou', role: 'captain', avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null };
const mockBea = { profile_id: 'b', username: 'bea', full_name: 'Bea Kyprianou', role: 'substitute', avatar_style: 'initials', avatar_kit_colour: null, avatar_number: null };

let mockMyTeams: Record<string, unknown>;
let mockTeamRow: Record<string, unknown> | null = team;
let mockPower: Record<string, unknown>;
let mockCompetitions: unknown[] = [];

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    Redirect: () => null,
    Stack: { Screen: ({ options }: { options?: { title?: string } }) => {
      const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
      return options?.title ? <Text testID="screen-title">{options.title}</Text> : null;
    } },
    useLocalSearchParams: () => (globalThis as { mockSearchParams?: Record<string, string> }).mockSearchParams ?? {},
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) };
});
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('@/lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => Promise.resolve({ data: mockTeamRow, error: null }),
  };
  return { supabase: { from: () => query } };
});
jest.mock('@/lib/teams', () => ({
  ...jest.requireActual('@/lib/teams'),
  getTeamRoster: () => Promise.resolve({ data: [mockAnn, mockBea], error: null }),
  fetchPendingTeamInvites: () => Promise.resolve([{ invite_id: 'i1', profile_id: 'c', name: 'Cy Lambrou', role: 'player' }]),
  fetchTeamCompetitions: () => Promise.resolve(mockCompetitions),
}));
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => mockMyTeams }));
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ status: 'ready', profile: { username: 'ann' }, reload: jest.fn() }) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));
jest.mock('@/lib/use-premium-player', () => ({ usePremiumPlayer: () => false }));
jest.mock('@/lib/use-friends', () => jest.requireActual('../profile-sheet-mock').useFriendsMock());
jest.mock('@/lib/match/levels-api', () => ({ balanceMatchTeams: jest.fn(), setStartingLevel: jest.fn() }));
jest.mock('@/lib/match/use-profile-matches', () => ({
  useTeamForm: () => ({ status: 'ready', form: ['W', 'L_forfeit', 'D', 'L'], reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-stats', () => ({
  // Bug hunt 12 Dec (bug 6): the Team tab's rings read this too.
  useTeamSeasonStats: () => ({
    status: 'ready',
    stats: { played: 10, won: 5, drawn: 2, lost: 3, win_pct: 50, goals_for: 20, goals_against: 9, clean_sheets: 1, longest_win_run: 2, motm: 0, average_rating: null },
    reload: jest.fn(),
  }),
  useTeamRecentMatches: () => ({ status: 'ready', rows: [], reload: jest.fn() }),
  useTeamPowerRanking: () => mockPower,
}));
// Other parts of this step, each with its own Greek test.
jest.mock('@/components/match/season-stats', () => ({
  SeasonPicker: () => null,
  TeamRecordView: () => null,
  TeamSeasonStatsView: () => null,
}));
jest.mock('@/components/match/head-to-head', () => ({ TeamHeadToHead: () => null }));
jest.mock('@/components/match/recent-matches', () => ({ RecentMatches: () => null }));
jest.mock('@/components/match/follow-button', () => ({ FollowButton: () => null }));
jest.mock('@/components/match/opponent/looking-for-games-section', () => ({ LookingForGamesSection: () => null }));
jest.mock('@/components/ads/ad-banner', () => ({ AdBanner: () => null }));

loadWithFile(Modal);

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});

beforeEach(() => {
  g.mockSearchParams = { teamId: 'tigers' };
  mockTeamRow = team;
  mockCompetitions = [];
  mockPower = { status: 'ready', rows: [{ format: '5-a-side', rank: 3, points: 1012 }], reload: jest.fn() };
  mockMyTeams = { status: 'ready', teams: [{ team, role: 'captain' }, { team: { ...team, id: 'lions', name: 'Lions' }, role: 'player' }] };
});

describe.each(CASES)('%s, %s', (scheme, _label, slider, phone) => {
  it('the Team tab: rings, roster, invites and the captain tools are Greek', async () => {
    await show(<TeamContent />, scheme, slider, phone);
    await fireEvent.press(await screen.findByRole('button', { name: 'Δες την ομάδα' }));
    expectGreek(ENGLISH, ['Αγώνες', 'Νίκες', 'Ισοπαλίες', 'Ήττες', 'Γκολ', 'Ποσοστό νικών', 'Σύνθεση (5 + 2 αναπληρωματικοί)', 'Κρύψε την ομάδα', 'Αρχηγός', 'Αναπληρωματικός/ή', 'Σε αναμονή', 'Ακύρωση πρόσκλησης: Cy Lambrou', 'Άνοιγμα: Tigers', 'Επιλογές για Bea Kyprianou', 'Αποχώρηση από ομάδα', 'Λευκωσία'], [/^Ann Georgiou$/, /^Bea Kyprianou$/, /^Cy Lambrou$/]);
    // The team chips: the selected one reports selected.
    expect(screen.getByRole('button', { name: 'Tigers', selected: true })).toBeTruthy();
    expectNotCut('Tigers');
    expectNotCut('Bea Kyprianou');
    await fireEvent.press(screen.getByTestId('team-member-actions-b'));
    expectGreek(ENGLISH, ['Κάνε αρχηγό', 'Αφαίρεση']);
    // The rings keep their English testIDs.
    expect(screen.getByTestId('team-stat-Played')).toBeTruthy();
  });

  it('a team page: facts, record, form, leagues, players and the power ranking are Greek', async () => {
    mockCompetitions = [{ league_id: 'l1', name: 'Nicosia Sevens', format: '7-a-side', running: true }];
    await show(<TeamProfileScreen />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByText('Πρωταθλήματα')).toBeTruthy());
    expectGreek(ENGLISH, ['Λευκωσία', 'Κατηγορία: Χρυσό', 'Διαχείριση ομάδας', 'Παίκτες', 'Αρχηγός', 'Αναπληρωματικός/ή', 'Απολογισμός', 'Φόρμα', 'Πρόσφατοι αγώνες', 'Δυναμικότητα 5x5: #3 · 1012 πόντοι', '7x7', 'Φόρμα: νίκη, ήττα άνευ αγώνα, ισοπαλία, ήττα', 'Δυναμικότητα 5x5: θέση 3, 1012 πόντοι', 'Bea Kyprianou, Αναπληρωματικός/ή'], [/^Ann Georgiou$/, /^Bea Kyprianou$/, 'Nicosia Sevens']);
    expectNotCut('Tigers');
    expectNotCut('Nicosia Sevens');
    // Retest 14 December: the power pill names the ranking, so it can't be
    // read as a second level; no caption of its own.
    expect(screen.queryByText('Δυναμικότητα')).toBeNull();
    expectNotCut('Δυναμικότητα 5x5: #3 · 1012 πόντοι');
  });

  it('a team page: one power-ranking point is singular', async () => {
    mockPower = { status: 'ready', rows: [{ format: '5-a-side', rank: 2, points: 1 }], reload: jest.fn() };
    await show(<TeamProfileScreen />, scheme, slider, phone);
    expect(await screen.findByText('Δυναμικότητα 5x5: #2 · 1 πόντος')).toBeTruthy();
    expect(screen.getByLabelText('Δυναμικότητα 5x5: θέση 2, 1 πόντος')).toBeTruthy();
  });

  it('a team page that failed, and a deleted team, are Greek', async () => {
    mockTeamRow = null;
    await show(<TeamProfileScreen />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByText('Η ομάδα δεν βρέθηκε.')).toBeTruthy());
    expectGreek(ENGLISH, ['Δοκίμασε ξανά']);
    await screen.unmount();
    mockTeamRow = { ...team, deleted_at: '2026-12-01T10:00:00Z' };
    mockMyTeams = { status: 'ready', teams: [] };
    await show(<TeamProfileScreen />, scheme, slider, phone);
    await waitFor(() => expect(screen.getByText('Διαγραμμένη ομάδα')).toBeTruthy());
  });

  it('the starting level questions are Greek, and a picked answer reports it', async () => {
    await show(<StartingLevelScreen />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Το επίπεδό σου', 'Βήμα 1 από 5', 'Πόσο καιρό παίζεις ποδόσφαιρο;', 'Λιγότερο από έναν χρόνο', 'Πάνω από 10 χρόνια', 'Συνέχεια', 'Παράλειψη για τώρα']);
    await fireEvent.press(screen.getByTestId('answer-3_10'));
    expectGreek(ENGLISH, ['3 με 10 χρόνια, επιλέχθηκε', 'Επιλέχθηκε']);
    expectNotCut('Πόσο καιρό παίζεις ποδόσφαιρο;');
    await fireEvent.press(screen.getByTestId('starting-level-next'));
    expectGreek(ENGLISH, ['Βήμα 2 από 5', 'Πίσω', 'Σχολικό ή ερασιτεχνικό πρωτάθλημα']);
  });

  it('balance teams, the form chips, the level, the pitch and the name links are Greek', async () => {
    (balanceMatchTeams as jest.Mock).mockResolvedValue({
      result: { sideA: { players: ['a1'], average: 3.47 }, sideB: { players: [], average: null } },
      error: null,
    });
    await show(
      <>
        <BalanceTeams matchId="m1" labels={{ a: 'Σαλιάρες', b: 'Χωρίς σαλιάρες' }} onBalanced={jest.fn()} />
        <FormChips form={['W', 'D', 'L', 'L_forfeit']} />
        <FormChips form={[]} />
        <FormChips form={[]} error onRetry={jest.fn()} />
        <PlayerLevelView state={{ status: 'ready', level: { level: 3.45, provisional: true, reliabilityPct: 15, competitiveMatches: 0, source: 'default' } }} onRetry={jest.fn()} own />
        <PlayerLevelView state={{ status: 'ready', level: null }} onRetry={jest.fn()} />
        <PlayerLevelView state={{ status: 'error', message: 'x' }} onRetry={jest.fn()} />
        <Pitch formation="2-2" names={{ gk: 'Ann Georgiou' }} profileIds={{ gk: 'me' }} />
        <TeamNameLink teamId="t1" name="Tigers" />
        <PlayerNameLink profileId="p1" name="Bea Kyprianou" />
      </>,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Ισορρόπησε τις ομάδες', 'Ν', 'Ι', 'Η', 'Η (άνευ αγώνα)', 'Φόρμα: νίκη, ισοπαλία, ήττα, ήττα άνευ αγώνα', 'Δεν υπάρχουν ακόμα επιβεβαιωμένοι αγώνες', 'Δεν ήταν δυνατή η φόρτωση της φόρμας', 'Επίπεδο', '3,5', 'Προσωρινό', 'Αξιοπιστία 15%', 'Επίπεδο 3,5, προσωρινό, αξιοπιστία 15%', 'Όρισε αρχικό επίπεδο', 'Δεν υπάρχει ακόμα επίπεδο', 'Δεν ήταν δυνατή η φόρτωση του επιπέδου.', 'Χρειάζονται παίκτες', 'Tigers, άνοιγμα ομάδας', 'Bea Kyprianou, άνοιγμα προφίλ'], [/^Ann Georgiou$/, /^Bea Kyprianou$/]);
    expect(words().some((w) => /: Ann Georgiou, άνοιγμα προφίλ$/.test(w))).toBe(true);
    await fireEvent.press(screen.getByTestId('balance-teams-button'));
    await waitFor(() => expect(screen.getByText('Μέσο επίπεδο 3,5')).toBeTruthy());
    expectGreek(ENGLISH, ['Ισορρόπησε ξανά', '1 άτομο', '0 άτομα', 'Χωρίς παίκτες', 'Σαλιάρες, 1 άτομο, Μέσο επίπεδο 3,5']);
  });
});
