// N4b-1b: the rest of Account on a Greek phone. The Account menu, Your
// activity (and its Matches, Teams and Streak), Saved searches' title and
// error, and the reading screens' own words (How Futty works, Child safety,
// the Terms screen around its legal text): the Greek words are there, no
// English is left, and nothing is cut, at 100% and 200% (the app's slider
// and the phone's text size), light and dark. English is pinned, word for
// word, by each screen's own tests in tests/account and tests/site.
import '../account/mocks';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, type AlertButton, Share } from 'react-native';

import AccountMenuScreen from '@/app/account/index';
import ActivityScreen from '@/app/account/activity/index';
import MatchesScreen from '@/app/account/activity/matches';
import StreakScreen from '@/app/account/activity/streak';
import TeamsScreen from '@/app/account/activity/teams';
import ChildSafetyScreen from '@/app/account/child-safety';
import HowFuttyWorksScreen from '@/app/account/how-it-works';
import SavedSearchesScreen from '@/app/account/saved-searches';
import TermsOfUseScreen from '@/app/account/terms';
import { i18n } from '@/lib/i18n';
import type { RecentResult } from '@/lib/use-recent-results';
import { englishLeft } from '@/tests/n4b2/english-left';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' }, signOut: jest.fn() }) }));
jest.mock('@/lib/use-messages', () => ({ useUnreadMessages: () => 0 }));
let mockProfile: Record<string, unknown> = { status: 'ready', profile: { username: 'maria', is_premium: false } };
jest.mock('@/lib/use-profile', () => ({ useProfile: () => ({ ...mockProfile, reload: jest.fn() }) }));
jest.mock('@/lib/player-card', () => ({
  fetchMyPlayerCard: () => Promise.resolve({ status: 'ready', card: { username: 'maria', show_qr: true } }),
}));
let mockAdmin = false;
jest.mock('@/lib/match/use-tournament', () => ({ useIsAppAdmin: () => ({ admin: mockAdmin, reload: jest.fn() }) }));
jest.mock('expo-store-review', () => ({ storeUrl: () => 'https://apps.apple.com/app/futty' }));
const mockResetInviteLinks = jest.fn();
jest.mock('@/lib/invite-links', () => ({ resetInviteLinks: () => mockResetInviteLinks() }));

let mockResults: { status: string; results?: RecentResult[] } = { status: 'ready', results: [] };
jest.mock('@/lib/use-recent-results', () => ({
  ...jest.requireActual('@/lib/use-recent-results'),
  useRecentResults: () => ({ ...mockResults, reload: jest.fn() }),
}));
let mockTeams: { status: string; teams?: unknown[] } = { status: 'ready', teams: [] };
jest.mock('@/lib/use-my-teams', () => ({ useMyTeams: () => ({ ...mockTeams, reload: jest.fn() }) }));
// The streak card is N4b-5's (components/stats); only the screen's title is this step's.
jest.mock('@/components/stats/streak-card', () => ({ StreakCard: () => null }));
// The list is N4b-4's (components/booking); only the title and the delete error are this step's.
const mockDelete = jest.fn();
jest.mock('@/lib/saved-searches', () => ({
  fetchSavedSearches: jest.fn(),
  deleteSavedSearch: (...a: unknown[]) => mockDelete(...a),
}));
jest.mock('@/lib/booking-search', () => ({ useLoad: () => ({ state: { status: 'ready' }, reload: jest.fn() }) }));
jest.mock('@/components/booking/saved-searches-list', () => {
  const { Pressable, Text: RNText } = jest.requireActual<typeof import('react-native')>('react-native');
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    SavedSearchesList: ({ error, onDelete }: { error: string | null; onDelete: (id: string) => void }) =>
      createElement(Pressable, { testID: 'delete-one', onPress: () => onDelete('s1') }, error ? createElement(RNText, null, error) : null),
  };
});
let mockLanguage: 'en' | 'el' = 'en';
jest.mock('@/lib/language', () => ({ ...jest.requireActual('@/lib/language'), deviceLanguage: () => mockLanguage }));
let mockRules: Record<string, unknown> = { status: 'loading' };
jest.mock('@/lib/use-rules', () => ({ useRules: () => ({ state: mockRules, reload: jest.fn() }) }));

const screenTitle = () => (globalThis as { mockScreenOptions?: { title?: string } }).mockScreenOptions?.title;

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('el');
  mockLanguage = 'el';
  mockAdmin = false;
  mockProfile = { status: 'ready', profile: { username: 'maria', is_premium: false } };
});
afterEach(async () => {
  await i18n.changeLanguage('en');
  mockLanguage = 'en';
});

describe('the Account menu', () => {
  it.each(CASES)('%s, %s: every row in Greek, nothing cut', async (scheme, _label, slider, phoneScale) => {
    mockProfile = { status: 'ready', profile: { username: 'maria', role: 'venue_owner', is_premium: false } };
    mockAdmin = true;
    await show(<AccountMenuScreen />, scheme, slider, phoneScale);
    await act(async () => {});
    const rows = [
      // N11 (re-check 12 December): the same words as the screen's title.
      'Οι κρατήσεις σου',
      'Πληρωμές',
      'Μηνύματα',
      'Αποθηκευμένες αναζητήσεις',
      'Γίνε Premium',
      'Ρυθμίσεις',
      'Βοήθεια',
      'Διαχείριση γηπέδου',
      'Τουρνουά',
      'Έλεγχος περιεχομένου',
      'Περισσότερα',
      'Παίξε',
      'Futty Games',
      'Αναρτήσεις',
      'Κατατάξεις',
      'Σερί',
      'Η δραστηριότητά σου',
      'Επεξεργασία προφίλ',
      'Κοινοποίηση προφίλ',
      'Νέος σύνδεσμος πρόσκλησης',
      'Βαθμολόγησε το Futty',
      'Αποσύνδεση',
    ];
    for (const row of rows) {
      expect(screen.getByText(row)).toBeTruthy();
      expectNotCut(row);
    }
    // Follow Futty is N4's (followFutty.*); its handles are names.
    expect(englishLeft(['Futty Games', 'Futty', 'Premium', 'Instagram', 'Facebook', '@app.futty'])).toEqual([]);
    await screen.unmount();
  });

  it('a Premium player manages Premium, in the same words as everywhere', async () => {
    mockProfile = { status: 'ready', profile: { username: 'maria', is_premium: true } };
    await show(<AccountMenuScreen />, 'light', 1, 1);
    await act(async () => {});
    expect(screen.getByText('Διαχείριση Premium')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('account-premium'));
    expect(router.push).toHaveBeenCalledWith('/account/premium');
    await screen.unmount();
  });

  it('shares the profile in Greek', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await show(<AccountMenuScreen />, 'light', 1, 1);
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('account-share-profile'));
    expect(share).toHaveBeenCalledWith({ message: 'Παίξε μαζί μου στο Futty — βρες με ως @maria.' });
    await screen.unmount();
  });

  it('resets the invite link in Greek: asks, then says it is done or failed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await show(<AccountMenuScreen />, 'light', 1, 1);
    await act(async () => {});
    await fireEvent.press(screen.getByTestId('account-reset-invite-link'));
    const [title, , buttons] = alert.mock.calls[0] as [string, undefined, AlertButton[]];
    expect(title).toBe('Δημιουργία νέου συνδέσμου πρόσκλησης; Οι παλιοί σύνδεσμοι θα σταματήσουν να λειτουργούν.');
    expect(buttons.map((b) => b.text)).toEqual(['Άκυρο', 'Νέος σύνδεσμος']);

    mockResetInviteLinks.mockResolvedValueOnce({ ok: true });
    await act(async () => buttons[1].onPress?.());
    expect(alert).toHaveBeenLastCalledWith('Ο σύνδεσμος πρόσκλησης άλλαξε.');
    mockResetInviteLinks.mockResolvedValueOnce({ error: 'network' });
    await act(async () => buttons[1].onPress?.());
    expect(alert).toHaveBeenLastCalledWith('Ο σύνδεσμος πρόσκλησης δεν άλλαξε. Δοκίμασε ξανά.');
    await screen.unmount();
  });
});

const result: RecentResult = {
  key: 'league:f1',
  kind: 'league',
  homeTeamName: 'Tigers',
  awayTeamName: 'Lions',
  homeScore: 3,
  awayScore: 1,
  playedAt: '2026-11-20T18:00:00Z',
};

describe('Your activity', () => {
  it.each(CASES)('%s, %s: the words in Greek, nothing cut', async (scheme, _label, slider, phoneScale) => {
    mockResults = { status: 'ready', results: [] };
    await show(<ActivityScreen />, scheme, slider, phoneScale);
    for (const text of ['Πρόσφατα αποτελέσματα', 'Δεν υπάρχουν αποτελέσματα ακόμα.', 'Αγώνες', 'Ομάδες']) {
      expect(screen.getByText(text)).toBeTruthy();
      expectNotCut(text);
    }
    expect(englishLeft()).toEqual([]);
    await screen.unmount();
  });

  it('the error and its retry in Greek', async () => {
    mockResults = { status: 'error' };
    await show(<ActivityScreen />, 'dark', 2, 1);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των αποτελεσμάτων σου.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await screen.unmount();
  });

  it('results and the two rows, which still open their screens', async () => {
    mockResults = { status: 'ready', results: [result] };
    await show(<ActivityScreen />, 'light', 1, 1);
    // "League" under a result is lib/use-recent-results' word: N4b-5's file.
    expect(englishLeft(['Tigers', 'Lions', 'League'])).toEqual([]);
    await fireEvent.press(screen.getByTestId('activity-matches'));
    expect(router.push).toHaveBeenCalledWith('/account/activity/matches');
    await fireEvent.press(screen.getByTestId('activity-teams'));
    expect(router.push).toHaveBeenCalledWith('/account/activity/teams');
    await screen.unmount();
  });
});

describe('Matches', () => {
  it.each(CASES)('%s, %s: empty, in Greek', async (scheme, _label, slider, phoneScale) => {
    mockResults = { status: 'ready', results: [] };
    await show(<MatchesScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Δεν έχουν καταγραφεί αγώνες ακόμα.')).toBeTruthy();
    expectNotCut('Δεν έχουν καταγραφεί αγώνες ακόμα.');
    await screen.unmount();
  });

  it('the error in Greek', async () => {
    mockResults = { status: 'error' };
    await show(<MatchesScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των αγώνων σου.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await screen.unmount();
  });
});

const team = (id: string, name: string, city: string | null) => ({
  id,
  name,
  city,
  played: 12,
  won: 7,
  drawn: 2,
  lost: 3,
});

describe('Teams', () => {
  it.each(CASES)('%s, %s: roles, cities and records in Greek, nothing cut', async (scheme, _label, slider, phoneScale) => {
    mockTeams = {
      status: 'ready',
      teams: [
        // Cities as stored, in English (city names in Greek, 14 December).
        { team: team('t1', 'Ομόνοια Λεμεσού Βετεράνοι', 'Limassol'), role: 'captain' },
        { team: team('t2', 'Πράσινοι', null), role: 'substitute' },
        { team: team('t3', 'Λευκωσία United', 'Nicosia (Lakatamia)'), role: 'player' },
      ],
    };
    await show(<TeamsScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Αρχηγός · Λεμεσός')).toBeTruthy();
    expect(screen.getByText('Αναπληρωματικός/ή')).toBeTruthy();
    expect(screen.getByText('Μέλος · Λευκωσία (Λακατάμια)')).toBeTruthy();
    expect(screen.getAllByText('12Α 7Ν 2Ι 3Η')).toHaveLength(3);
    // VoiceOver reads the record in full words.
    expect(
      screen.getByLabelText('Ομόνοια Λεμεσού Βετεράνοι, Αρχηγός, Λεμεσός, αγώνες 12, νίκες 7, ισοπαλίες 2, ήττες 3'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Πράσινοι, Αναπληρωματικός/ή, αγώνες 12, νίκες 7, ισοπαλίες 2, ήττες 3')).toBeTruthy();
    expect(screen.getByLabelText('Λευκωσία United, Μέλος, Λευκωσία (Λακατάμια), αγώνες 12, νίκες 7, ισοπαλίες 2, ήττες 3')).toBeTruthy();
    // Neutral roles only: no «Παίκτης» on this screen (Greek review, 8 December).
    expect(screen.queryByText(/Παίκτης/)).toBeNull();
    expect(screen.queryByLabelText(/Παίκτης/)).toBeNull();
    for (const text of ['Ομόνοια Λεμεσού Βετεράνοι', 'Αρχηγός · Λεμεσός', 'Αναπληρωματικός/ή', 'Μέλος · Λευκωσία (Λακατάμια)']) expectNotCut(text);
    expect(englishLeft(['United'])).toEqual([]);
    await fireEvent.press(screen.getByText('Πράσινοι'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/(tabs)/team', params: { teamId: 't2' } });
    await screen.unmount();
  });

  it('empty and error in Greek', async () => {
    mockTeams = { status: 'ready', teams: [] };
    await show(<TeamsScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν είσαι ακόμα σε ομάδα.')).toBeTruthy();
    await screen.unmount();
    mockTeams = { status: 'error' };
    await show(<TeamsScreen />, 'dark', 1, 2);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των ομάδων σου.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
    await screen.unmount();
  });

  it('Substitute names both forms (Αναπληρωματικός/ή), never the masculine alone', () => {
    // «Στον πάγκο» is P2's word for the bench, so not used here (Greek review, 8 December).
    expect(i18n.t('account.activity.substitute')).toBe('Αναπληρωματικός/ή');
    expect(i18n.t('account.activity.substitute')).not.toMatch(/ός$/);
  });
});

describe('Streak and Saved searches', () => {
  it('Streak: the title in Greek', async () => {
    await show(<StreakScreen />, 'light', 1, 1);
    expect(screenTitle()).toBe('Σερί');
    await screen.unmount();
  });

  it('Saved searches: the title and a failed delete in Greek', async () => {
    mockDelete.mockRejectedValueOnce('offline');
    await show(<SavedSearchesScreen />, 'light', 1, 1);
    expect(screenTitle()).toBe('Αποθηκευμένες αναζητήσεις');
    await fireEvent.press(screen.getByTestId('delete-one'));
    expect(screen.getByText('Η αναζήτηση δεν διαγράφηκε. Δοκίμασε ξανά.')).toBeTruthy();
    await screen.unmount();
  });
});

describe('the reading screens', () => {
  it.each(CASES)('%s, %s: How Futty works in Greek, the buttons named as on the real buttons', async (scheme, _label, slider, phoneScale) => {
    await show(<HowFuttyWorksScreen />, scheme, slider, phoneScale);
    for (const heading of ['1. Κλείσε γήπεδο', '2. Συμπλήρωσε τον αγώνα', '3. Πρωταθλήματα', '4. Στατιστικά και Premium']) {
      expect(screen.getByText(heading)).toBeTruthy();
      expectNotCut(heading);
    }
    expect(
      screen.getByText(/^Πάτησε «Κλείσε γήπεδο» στην Αρχική, διάλεξε ώρα και γήπεδο και μετά «Συνέχεια» και «Πληρωμή»\./),
    ).toBeTruthy();
    // The tab's name in quotes, and a line open to everyone, not «οποιοσδήποτε» (Greek review, 8 December).
    expect(screen.getByText(/^Δήλωσε την ομάδα σου από τα «Πρωταθλήματα» στην Αρχική\./)).toBeTruthy();
    expect(screen.getByText('Χρειάζεσαι παίκτες; Δημοσίευσέ το από την κράτησή σου και μπορούν να μπουν όλοι.')).toBeTruthy();
    expect(englishLeft(['Futty', 'Premium'])).toEqual([]);
    await screen.unmount();
  });

  it('Child safety: the title in Greek; the email subject stays English for support', async () => {
    await show(<ChildSafetyScreen />, 'light', 1, 1);
    expect(screenTitle()).toBe('Ασφάλεια παιδιών');
    await screen.unmount();
  });

  it.each(CASES)('%s, %s: the Terms screen’s own words in Greek, beside the Greek terms', async (scheme, _label, slider, phoneScale) => {
    mockRules = { status: 'error' };
    await show(<TermsOfUseScreen />, scheme, slider, phoneScale);
    expect(screen.getByText('Τελευταία ενημέρωση: Δεκέμβριος 2026')).toBeTruthy();
    expect(screen.getByText('Αυτοί οι όροι διέπουν τη χρήση του Futty. Δημιουργώντας λογαριασμό, τους αποδέχεστε.')).toBeTruthy();
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των όρων κρατήσεων και πληρωμών. Ελέγξτε τη σύνδεσή σας και δοκιμάστε ξανά.')).toBeTruthy();
    expect(screen.getByText('Δοκιμάστε ξανά')).toBeTruthy();
    expect(screen.getByText('Επικοινωνία')).toBeTruthy();
    expectNotCut('Τελευταία ενημέρωση: Δεκέμβριος 2026');
    expect(englishLeft(['Futty', 'support@futty.app'])).toEqual([]);
    await screen.unmount();
  });

  it('the Terms screen’s words follow the legal text’s language, not only the app’s', async () => {
    await i18n.changeLanguage('en');
    mockLanguage = 'el';
    mockRules = { status: 'loading' };
    await show(<TermsOfUseScreen />, 'light', 1, 1);
    expect(screen.getByText('Τελευταία ενημέρωση: Δεκέμβριος 2026')).toBeTruthy();
    expect(screen.queryByText(/Last updated/)).toBeNull();
    await screen.unmount();
  });
});

