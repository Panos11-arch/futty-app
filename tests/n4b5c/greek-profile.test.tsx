// N4b-5c: the Profile tab's parts, another player's match sections, the
// streak card and badges, the Leagues Matches tab and its filter, and Played
// venues on a Greek phone, light and dark, at 100% and 200% (the app's slider
// and the phone's text size). Names, venues and teams are sample data and
// stay as they are. English is pinned word for word by each part's own test
// (components/match/*.test.tsx, components/stats/*.test.tsx).
import { fireEvent, screen } from '@testing-library/react-native';

import { FollowButton } from '@/components/match/follow-button';
import { MatchesFilterSheet } from '@/components/match/matches-filter-sheet';
import { MatchesTab } from '@/components/match/matches-tab';
import { HeroBack } from '@/components/match/night-header';
import { PlayerMatchSections } from '@/components/match/player-match-sections';
import { ProfileMyTeams } from '@/components/match/profile-my-teams';
import { ProfilePeoplePlaces } from '@/components/match/profile-people-places';
import { ProfileRecentGames } from '@/components/match/profile-recent-games';
import { ProfileSeasonCard } from '@/components/match/profile-season-card';
import { ProfileTop } from '@/components/match/profile-top';
import { RecentMatches } from '@/components/match/recent-matches';
import { TeammatesList } from '@/components/match/teammates-list';
import { VenuesList } from '@/components/match/venues-list';
import { StreakBadgesView } from '@/components/stats/streak-badges';
import { StreakCardView } from '@/components/stats/streak-card';
import { i18n } from '@/lib/i18n';
import type { PlayerLevel } from '@/lib/match/levels';
import type { MyTeam } from '@/lib/use-my-teams';
import type { Profile } from '@/lib/use-profile';

import { CASES, expectNotCut, show } from '../r4c/scale';
import { expectGreek, words } from './words';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('../r4c/scale')>('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-svg/css', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { LocalSvg: (props: object) => <View {...props} /> };
});
jest.mock('@/components/community/new-team-sheet', () => ({ NewTeamSheet: () => null }));
jest.mock('@react-native-community/datetimepicker', () => ({ __esModule: true, default: () => null, DateTimePickerAndroid: { open: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

let mockDay: Record<string, unknown> = { status: 'ready', fixtures: [] };
jest.mock('@/lib/match/use-day-fixtures', () => ({
  useDayFixtures: () => ({ ...mockDay, reload: jest.fn(), refresh: jest.fn(), refreshing: false }),
}));
jest.mock('@/lib/match/use-profile-matches', () => ({
  usePlayerForm: () => ({ status: 'ready', form: [], reload: jest.fn() }),
  usePlayerRecentMatches: () => ({ status: 'ready', rows: [], reload: jest.fn() }),
  useMyTeammates: () => ({ status: 'ready', teammates: [], reload: jest.fn() }),
}));
jest.mock('@/lib/match/use-stats', () => ({
  usePlayerSeasonStats: () => ({ status: 'loading', reload: jest.fn() }),
}));

/** The English words this step moved out of these parts. */
const ENGLISH =
  /\b(Set starting level|No level yet|Level|Provisional|provisional|Edit avatar|Add my area|My card|Edit profile|Share|followers?|following|this month|My teams|New team|No team yet|couldn’t load|Couldn’t load|Could not load|Try again|Captain|Recent games|All games|Rating|Open|This season|All formats|change format|Games|Goals|Assists|Avg rating|Wins|MOTM|TOTW|Showed up|Format|Top teammates|Played venues|games?( together)?|Play a confirmed match|Following|Follow|notifications about|No confirmed matches|Streak|streak badges?|Weeks in a row|Best|weeks?|in a row|earned|Go Premium|Filter|Previous day|Next day|pick a day|Pick a day|No matches|Show next day|Show matches|Clear|All|City|Recent|Most played|Least played|Sort venues|Form|Recent matches|Season|View leaderboards|Back to)\b/;

const level = (over: Partial<PlayerLevel> = {}): PlayerLevel => ({
  level: 6.4,
  provisional: true,
  reliabilityPct: 60,
  competitiveMatches: 12,
  source: 'questionnaire',
  ...over,
});

const profile = { id: 'me', full_name: 'Μαρία Γεωργίου', username: 'maria', city: null, position: 'Midfielder', preferred_foot: 'Right' } as unknown as Profile;

const badges = [
  { badge: 'bronze' as const, label: 'Bronze', weeks: 3, earned: true, awardedAt: '2026-11-01' },
  { badge: 'silver' as const, label: 'Silver', weeks: 6, earned: false, awardedAt: null },
];

beforeAll(async () => {
  await i18n.changeLanguage('el');
});
afterAll(async () => {
  await i18n.changeLanguage('en');
});
beforeEach(() => {
  mockDay = { status: 'ready', fixtures: [] };
});

describe.each(CASES)('Greek profile parts, %s at %s', (scheme, _label, slider, phone) => {
  it('the Profile top: level, facts, follows and actions', async () => {
    await show(
      <ProfileTop
        profile={profile}
        summary={{ status: 'ready', summary: { followers: 1, following: 96, level: 6.4, provisional: true, levelChangeMonth: 0.2 } }}
        level={{ status: 'ready', level: level() }}
        canShare
        onShare={jest.fn()}
        onMyCard={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Επίπεδο 6,4', 'Προσωρινό', 'από 10,0 · ▲0,2 αυτόν τον μήνα', 'Κέντρο', 'Δεξί πόδι', 'Ακόλουθοι: 1', 'Ακολουθεί: 96', 'Πρόσθεσε την περιοχή μου', 'Η κάρτα μου', 'Επεξεργασία προφίλ', 'Κοινοποίηση', 'Επεξεργασία άβαταρ']);
    expect(words()).toContain('Επίπεδο 6,4, προσωρινό, από 10,0 · άνοδος 0,2 αυτόν τον μήνα');
    expectNotCut('Επίπεδο 6,4');
  });

  it('the Profile top with no level offers the starting level', async () => {
    await show(
      <ProfileTop profile={profile} summary={{ status: 'loading' }} level={{ status: 'ready', level: null }} canShare={false} onShare={jest.fn()} onMyCard={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Δεν υπάρχει επίπεδο ακόμα', 'Όρισε αρχικό επίπεδο']);
  });

  it('This season: the rings and the format picker', async () => {
    await show(
      <ProfileSeasonCard
        state={{ status: 'ready', season: { formats: ['5-a-side'], games: 24, wins: 14, goals: 19, assists: 11, motm: 4, avgRating: 7.25, totw: 3, showedUpPct: 92 } }}
        format={null}
        formats={['5-a-side']}
        onFormat={jest.fn()}
        onRetry={jest.fn()}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Αυτή η σεζόν', 'Όλες οι μορφές', 'Όλες οι μορφές, άλλαξε μορφή', 'Αγώνες', 'Γκολ', 'Ασίστ', 'Μέση βαθμολογία', 'Νίκες', 'Αστέρι του αγώνα', 'Ομάδα της εβδομάδας', 'Παρουσία']);
    await fireEvent.press(screen.getByTestId('profile-season-format'));
    expectGreek(ENGLISH, ['Μορφή', '5x5']);
    expect(screen.getByTestId('profile-season-format-all').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('This season after an error', async () => {
    await show(<ProfileSeasonCard state={{ status: 'error', message: 'x' }} format={null} formats={[]} onFormat={jest.fn()} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση αυτής της σεζόν.', 'Δοκίμασε ξανά']);
  });

  it('My teams: the rows, a role and the new team pill', async () => {
    const teams = [
      { team: { id: 't1', name: 'Λεμεσός Λύκοι', city: 'Limassol' }, role: 'captain' },
      { team: { id: 't2', name: 'Nuevo Campo FC', city: null }, role: 'player' },
    ] as unknown as MyTeam[];
    await show(<ProfileMyTeams state={{ status: 'ready', teams }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Οι ομάδες μου', 'Νέα ομάδα', 'Αρχηγός', 'Μέλος', 'Λεμεσός Λύκοι, Αρχηγός · Λεμεσός'], ['Nuevo Campo FC']);
    // The team name keeps its one line (numberOfLines 1, unchanged since S8): not this step's to change.
  });

  it('My teams: empty and after an error', async () => {
    await show(<ProfileMyTeams state={{ status: 'ready', teams: [] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν υπάρχει ομάδα ακόμα', 'Νέα ομάδα']);
    await show(<ProfileMyTeams state={{ status: 'error', message: 'x' }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των ομάδων σου.']);
  });

  it('Recent games: a row and its words', async () => {
    const game = {
      match_id: 'm1',
      kickoff_at: '2026-11-21T18:00:00Z',
      venue_id: 'v1',
      venue_name: 'Nuevo Campo',
      format: '5-a-side',
      label: 'Λύκοι',
      opponent_label: 'Αετοί',
      team_id: 't1',
      opponent_team_id: null,
      goals_for: 4,
      goals_against: 1,
      result: 'W' as const,
      goals: 2,
      assists: 1,
      rating: 8.4,
    };
    await show(<ProfileRecentGames state={{ status: 'ready', games: [game] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Πρόσφατοι αγώνες', 'Όλοι οι αγώνες', '2 Γκ · 1 Ασ', 'Βαθμολογία 8,4', 'Άνοιξε: Λύκοι'], ['Nuevo Campo · Σαβ']);
    expectNotCut('Λύκοι');
    await show(<ProfileRecentGames state={{ status: 'error', message: 'x' }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των πρόσφατων αγώνων.']);
  });

  it('Top teammates and Played venues rows', async () => {
    await show(
      <ProfilePeoplePlaces
        teammates={{ status: 'ready', teammates: [{ teammate_profile_id: 'p1', name: 'Ελένη', matches_together: 1, last_played_at: null, kit: null }] }}
        venues={{ status: 'ready', venues: [{ venue_id: 'v1', name: 'Nuevo Campo', city: 'Limassol', games: 9, last_played_at: null }] }}
      />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Κορυφαίοι συμπαίκτες', 'Γήπεδα που έπαιξες', 'Ελένη · 1 αγώνας', 'Nuevo Campo · 9 αγώνες']);
  });

  it('the teammates list: rows, empty and an error', async () => {
    await show(
      <TeammatesList state={{ status: 'ready', teammates: [{ teammate_profile_id: 'p1', name: 'Ελένη', matches_together: 3, last_played_at: null, kit: null }] }} onRetry={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['3 αγώνες μαζί']);
    expectNotCut('Ελένη');
    await show(<TeammatesList state={{ status: 'ready', teammates: [] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Παίξε έναν επιβεβαιωμένο αγώνα για να δεις συμπαίκτες']);
    await show(<TeammatesList state={{ status: 'error' }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των συμπαικτών σου.']);
  });

  it('Follow and Following, with what each does', async () => {
    const follows = (on: boolean) => ({ status: 'ready', isFollowing: () => on, toggle: jest.fn() }) as never;
    await show(<FollowButton targetType="team" targetId="t1" name="Λύκοι" follows={follows(false)} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Ακολούθησε']);
    expect(screen.getByTestId('follow-button').props.accessibilityHint).toBe('Λάβε ειδοποιήσεις για Λύκοι');
    await show(<FollowButton targetType="team" targetId="t1" name="Λύκοι" follows={follows(true)} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Ακολουθείς']);
    expect(screen.getByTestId('follow-button').props.accessibilityHint).toBe('Σταματούν οι ειδοποιήσεις για Λύκοι');
  });

  it('recent matches: empty and an error', async () => {
    await show(<RecentMatches state={{ status: 'ready', rows: [] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν υπάρχουν επιβεβαιωμένοι αγώνες ακόμα']);
    await show(<RecentMatches state={{ status: 'error' }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των πρόσφατων αγώνων.']);
  });

  it('the Streak card: figures, badges and Go Premium', async () => {
    await show(
      <StreakCardView state={{ status: 'ready', streak: { current: 1, best: 6, isPremium: false, badges } }} onRetry={jest.fn()} onGoPremium={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, [
      'Σερί',
      'Εβδομάδες στη σειρά',
      'Καλύτερο',
      'Χάλκινο',
      'Ασημένιο',
      'Εβδομάδες στη σειρά 1 εβδομάδα',
      'Καλύτερο 6 εβδομάδες',
      'Χάλκινο σήμα σερί, κερδισμένο, έγχρωμο με Premium',
      'Ασημένιο σήμα σερί, 6 εβδομάδες στη σειρά',
      'Γίνε Premium για να ξεκλειδώσεις τα σήματα σερί',
    ]);
    await show(<StreakCardView state={{ status: 'error', message: 'x' }} onRetry={jest.fn()} onGoPremium={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση του σερί σου.']);
  });

  it('another player’s streak badges', async () => {
    await show(<StreakBadgesView badges={{ inColour: true, badges: [{ badge: 'gold', label: 'Gold', weeks: 10, awardedAt: '2026-11-01' }] }} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Σήματα σερί', 'Χρυσό', 'Χρυσό σήμα σερί, κερδισμένο']);
  });

  it('the Matches tab: toolbar and an empty day', async () => {
    await show(<MatchesTab today="2026-12-09" myTeamIds={new Set()} pinnedKeys={new Set()} names={new Map()} cities={[]} onTogglePin={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Φίλτρο', 'Προηγούμενη μέρα', 'Επόμενη μέρα', 'Δεν υπάρχουν αγώνες', 'Δείξε την επόμενη μέρα']);
    expect(words().some((w) => w.endsWith(', διάλεξε μέρα'))).toBe(true);
  });

  it('the Matches tab after an error', async () => {
    mockDay = { status: 'error', message: 'x' };
    await show(<MatchesTab today="2026-12-09" myTeamIds={new Set()} pinnedKeys={new Set()} names={new Map()} cities={[]} onTogglePin={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των αγώνων.', 'Δοκίμασε ξανά']);
  });

  it('the Matches filter: format and city chips, selected ones filled', async () => {
    await show(
      <MatchesFilterSheet visible value={{ format: '5-a-side', scope: null }} cities={[{ scope: 'limassol', label: 'Λεμεσός' }]} onApply={jest.fn()} onClose={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreek(ENGLISH, ['Φίλτρο', 'Μορφή', 'Πόλη', 'Όλες', '5x5', 'Λεμεσός', 'Δείξε αγώνες', 'Καθαρισμός']);
    expect(screen.getByTestId('matches-filter-format-5-a-side').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('matches-filter-city-all').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('Played venues: sort, rows, empty and an error', async () => {
    const venues = [{ venue_id: 'v1', name: 'Nuevo Campo', city: 'Larnaca', games: 1, last_played_at: null }];
    await show(<VenuesList state={{ status: 'ready', venues }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Πρόσφατα', 'Πιο συχνά', 'Πιο σπάνια', 'Ταξινόμηση γηπέδων', 'Λάρνακα · 1 αγώνας']);
    expectNotCut('Nuevo Campo');
    await show(<VenuesList state={{ status: 'ready', venues: [] }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Παίξε έναν επιβεβαιωμένο αγώνα για να δεις τα γήπεδά σου']);
    await show(<VenuesList state={{ status: 'error' }} onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreek(ENGLISH, ['Δεν ήταν δυνατή η φόρτωση των γηπέδων σου.']);
  });

  it('a player’s match sections: their headings', async () => {
    await show(<PlayerMatchSections profileId="p1" own />, scheme, slider, phone);
    const mine = /\b(Form|Recent matches|View leaderboards|Top teammates)\b/;
    expectGreek(mine, ['Φόρμα', 'Πρόσφατοι αγώνες', 'Σεζόν', 'Δες τις κατατάξεις', 'Κορυφαίοι συμπαίκτες']);
  });

  it('the night hero’s back pill', async () => {
    await show(<HeroBack label="Πρωταθλήματα" onPress={jest.fn()} testID="back" />, scheme, slider, phone);
    expect(screen.getByTestId('back').props.accessibilityLabel).toBe('Πίσω: Πρωταθλήματα');
  });
});
