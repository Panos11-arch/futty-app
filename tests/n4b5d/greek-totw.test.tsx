// N4b-5d: Team of the Week, its share sheet, the Player of the week card
// and the ad's label on a Greek phone, light and dark, at 100% and 200%.
// Our own words are Greek. Since N4b-5c, so are the captions, slot names,
// stat lines, week range and Player of the week line from
// lib/match/stats-api.ts; the card artwork comes from lib/match/share-card.ts
// (N4b-5a). English is pinned by components/match/*.test.tsx,
// lib/match/stats-api.test.ts and components/ads/ad-banner.test.tsx.
import { fireEvent, screen } from '@testing-library/react-native';

import { AdBanner } from '@/components/ads/ad-banner';
import { PlayerOfTheWeekCard } from '@/components/match/player-of-the-week-card';
import { noTeamThisWeek, TeamOfTheWeekView } from '@/components/match/team-of-the-week-view';
import { noEligiblePlayer, pitchPlayerLabel } from '@/components/match/totw-pitch';
import { TotwShare } from '@/components/match/totw-share';
import { i18n } from '@/lib/i18n';
import type { TeamOfTheWeek, TeamOfTheWeekPlayer, TeamShape } from '@/lib/match/stats-api';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn(() => Promise.resolve({ data: null, error: null })) } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'pa' } }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/lib/ads', () => ({ ...jest.requireActual('@/lib/ads'), useAdsReady: () => true, isLiveAdsBuild: () => false }));

let mockProfile: Record<string, unknown> = { status: 'ready', profile: { city: 'Limassol', is_premium: false } };
jest.mock('@/lib/use-profile', () => ({ useProfile: () => mockProfile }));
let mockWeeks: Record<string, unknown>;
let mockTeams: Record<string, unknown>;
let mockPlayers: Record<string, unknown>;
jest.mock('@/lib/match/use-stats', () => ({
  useTeamOfTheWeekWeeks: () => mockWeeks,
  useTeamsOfTheWeek: () => mockTeams,
  useTeamOfTheWeekPlayers: () => mockPlayers,
}));
// The share sheet's cards are drawn by components/match/share-card (N4b-5a);
// here only our own words around them.
const mockCardShare = jest.fn();
jest.mock('@/components/match/share-card', () => ({
  TotwPlayerCard: () => null,
  TotwTeamCard: () => null,
  FullSizeCopies: () => null,
  fullSizeWidth: () => 360,
}));
jest.mock('@/components/match/use-card-share', () => ({
  useCardShare: () => ({ share: mockCardShare, busy: null, writeError: null, shareError: null, clearWriteError: jest.fn() }),
}));
jest.mock('@/lib/match/use-share-cards', () => ({ useVenueInstagram: () => null }));
jest.mock('@/lib/match/share-card', () => ({
  totwTeamCardData: () => ({ venueId: null }),
  totwPlayerCardData: () => ({}),
}));

const GREEK = /[Ͱ-Ͽ]/;
/** The words this step moved, and stats-api's (N4b-5c). */
const ENGLISH =
  /\b(Try again|No team|Couldn’t|Previous week|Next week|Player of the week|rating|Share|Get Premium|See plans|See Power|No eligible|Team:|Area:|I made|Advertisement|General|League|non-league games|league games|Goalkeeper|Defence|Midfield|Striker|games?|goals?|assists?|clean sheets?|Nov|\d+-a-side|\d+ [GA])\b/;

type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] | null };
function words(): string[] {
  const out: string[] = [];
  const walk = (n: Node | Node[] | string | null) => {
    if (!n) return;
    if (typeof n === 'string') return void out.push(n);
    if (Array.isArray(n)) return n.forEach(walk);
    for (const prop of ['accessibilityLabel', 'accessibilityHint', 'placeholder']) {
      if (typeof n.props[prop] === 'string') out.push(n.props[prop] as string);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON() as Node | Node[] | null);
  return out;
}

function expectGreek(present: string[]) {
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  expect(all.filter((w) => ENGLISH.test(w))).toEqual([]);
}

const team = (over: Partial<TeamOfTheWeek> = {}): TeamOfTheWeek => ({
  id: 'lim',
  week_start: '2026-11-16',
  kind: 'general',
  area: 'city',
  area_key: 'limassol',
  area_name: 'Limassol',
  league_id: null,
  format: '7-a-side',
  matches: 9,
  ...over,
});
const shape: TeamShape = { format: '7-a-side', keepers: 1, defenders: 2, midfielders: 3, strikers: 1 };
const potw: TeamOfTheWeekPlayer = {
  profile_id: 'pa',
  name: 'Panos Alepis',
  slot: 'fwd',
  sort: 1,
  games: 2,
  goals: 4,
  assists: 1,
  clean_sheets: 0,
  average_rating: 8.9,
  player_of_the_week: true,
};

beforeEach(async () => {
  mockProfile = { status: 'ready', profile: { city: 'Limassol', is_premium: false } };
  mockWeeks = { status: 'ready', weeks: ['2026-11-16', '2026-11-09'], reload: jest.fn() };
  mockTeams = { status: 'ready', teams: [team()], reload: jest.fn() };
  mockPlayers = { status: 'ready', players: [potw], shape, reload: jest.fn() };
  mockCardShare.mockClear();
  await i18n.changeLanguage('el');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

const view = () => <TeamOfTheWeekView format="7-a-side" onSeePowerRanking={jest.fn()} />;

describe.each(CASES)('Team of the Week in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('the week, the pickers, the pitch, the Player of the week and the Premium banner', async () => {
    await show(view(), scheme, slider, phone);
    expectGreek(['Απόκτησε Premium για να μπεις', 'Δες τα πακέτα', 'Αστέρι της εβδομάδας', 'Καμία διαθέσιμη επιλογή', 'Κοινοποίηση']);
    expect(screen.getByLabelText('Προηγούμενη εβδομάδα')).toBeTruthy();
    expect(screen.getByLabelText('Επόμενη εβδομάδα')).toBeTruthy();
    expect(screen.getByLabelText('Περιοχή: Λεμεσός')).toBeTruthy();
    expect(screen.getByText('Panos Alepis')).toBeTruthy();
    // N4b-5c: stats-api's week range, caption, kind, slot names and stat line.
    expectGreek(['16–22 Νοε', '7x7', 'αγώνες εκτός πρωταθλήματος', 'Γενική', 'Επίθεση', '4 Γκ · 1 Ασ', 'Τέρμα', 'Άμυνα', 'Κέντρο']);
  });

  it('the area in Greek: All Cyprus, a season, a division and a city; a typed name stays (WORDS-GREEK-GAMES)', async () => {
    const areas: [Partial<TeamOfTheWeek>, string][] = [
      [{ area: 'all', area_key: '', area_name: 'All Cyprus' }, 'Όλη η Κύπρος'],
      [{ kind: 'league', area: 'league', area_key: 'l1', league_id: 'l1', area_name: 'Season 1' }, 'Σεζόν 1'],
      [{ kind: 'league', area: 'league', area_key: 'l2', league_id: 'l2', area_name: 'Division 2' }, 'Κατηγορία 2'],
      [{ area: 'city', area_key: 'limassol', area_name: 'Limassol' }, 'Λεμεσός'],
      [{ kind: 'league', area: 'league', area_key: 'l3', league_id: 'l3', area_name: 'Kamares Winter League' }, 'Kamares Winter League'],
    ];
    for (const [over, shown] of areas) {
      mockTeams = { status: 'ready', teams: [team(over)], reload: jest.fn() };
      await show(view(), scheme, slider, phone);
      expect(screen.getByLabelText(`Περιοχή: ${shown}`)).toBeTruthy();
      expect(screen.getByTestId('totw-area')).toHaveTextContent(shown);
    }
  });

  it('errors and empty weeks', async () => {
    mockWeeks = { status: 'error', message: 'x', reload: jest.fn() };
    await show(view(), scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση της ομάδας της εβδομάδας.', 'Δοκίμασε ξανά']);
    mockWeeks = { status: 'ready', weeks: [], reload: jest.fn() };
    await show(view(), scheme, slider, phone);
    expectGreek(['Δεν υπάρχει ομάδα ακόμα', 'Δες τη Δυναμικότητα']);
    mockWeeks = { status: 'ready', weeks: ['2026-11-16'], reload: jest.fn() };
    mockPlayers = { status: 'error', message: 'x', reload: jest.fn() };
    await show(view(), scheme, slider, phone);
    expectGreek(['Δεν ήταν δυνατή η φόρτωση αυτής της ομάδας.']);
    mockPlayers = { status: 'ready', players: [], shape: null, reload: jest.fn() };
    await show(view(), scheme, slider, phone);
    expectGreek(['Καμία ομάδα εκείνη την εβδομάδα']);
  });

  it('the share sheet: title, each card’s button and its spoken title', async () => {
    await show(<TotwShare team={team()} players={[potw]} />, scheme, slider, phone);
    await fireEvent.press(screen.getByTestId('totw-share'));
    expectGreek(['Κοινοποίηση κάρτας', 'Κοινοποίησε την επιλογή μου', 'Κοινοποίησε την ομάδα', 'Μπήκα στην ομάδα της εβδομάδας', 'Ομάδα της εβδομάδας']);
    await fireEvent.press(screen.getByTestId('share-totw-team'));
    expect(mockCardShare).toHaveBeenCalledWith('team', null, 'futty-totw-team-lim.png', 'Ομάδα της εβδομάδας');
  });

  it('the Player of the week card', async () => {
    await show(<PlayerOfTheWeekCard player={potw} />, scheme, slider, phone);
    expectGreek(['Αστέρι της εβδομάδας', 'Panos Alepis', '2 αγώνες · 4 γκολ, 1 ασίστ']);
    expect(words().some((w) => w.startsWith('Αστέρι της εβδομάδας: Panos Alepis, ') && w.endsWith(', βαθμολογία 8,9'))).toBe(true);
  });

  it('the ad’s label (the ad itself is the network’s)', async () => {
    await show(<AdBanner testID="games-ad" />, scheme, slider, phone);
    expect(screen.getByLabelText('Διαφήμιση')).toBeTruthy();
  });
});

describe('Team of the Week words follow a language change', () => {
  it('reads the empty lines and the pitch label when shown', async () => {
    expect(noTeamThisWeek()).toBe('Καμία ομάδα εκείνη την εβδομάδα');
    expect(noEligiblePlayer()).toBe('Καμία διαθέσιμη επιλογή');
    expect(pitchPlayerLabel(potw)).toContain('βαθμολογία 8,9');
    expect(pitchPlayerLabel(potw)).toContain('Αστέρι της εβδομάδας');
    await i18n.changeLanguage('en');
    expect(noTeamThisWeek()).toBe('No team that week');
    expect(noEligiblePlayer()).toBe('No eligible player');
    expect(pitchPlayerLabel(potw)).toContain('rating 8.9');
  });
});
