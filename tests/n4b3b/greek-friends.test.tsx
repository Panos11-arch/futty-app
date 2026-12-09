// N4b-3b: friends, Scan and the player's card in Greek: Friends (requests,
// friends, empty), Scan (camera off, a wrong code), a player's link signed
// out, the card's top (position, foot, city and member since in Greek, from
// English saved values), the friend buttons and Add a player (Greek plurals).
// Greek words present, no English of this step left, light and dark, at 100%
// and 200%, names never cut. English is pinned by tests/friends and
// components/friends' own tests.
import { act, fireEvent, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';

import FriendsScreen from '@/app/friends';
import PlayerLinkScreen from '@/app/p/[username]';
import ScanScreen from '@/app/scan';
import { AddPlayerRow } from '@/components/add-player-row';
import { FriendActions } from '@/components/friends/friend-actions';
import { heroFacts, ProfileHero } from '@/components/friends/profile-hero';
import type { FriendRow, FriendStatus, ProfileCard } from '@/lib/friends';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, palette, show } from '@/tests/r4c/scale';

import { englishLeft } from './greek-check';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
const mockTitles: string[] = [];
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      if (options?.title) mockTitles.push(options.title);
      return null;
    },
  },
  useLocalSearchParams: () => ({ username: 'ben' }),
}));
jest.mock('@/lib/invite-links', () => ({ ...jest.requireActual('@/lib/invite-links'), shareFuttyInvite: jest.fn() }));
let mockUser: { id: string } | null = { id: 'me' };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/components/friends/profile-sheet', () => ({
  ...jest.requireActual('@/components/friends/profile-sheet'),
  ProfileSheet: () => null,
}));
type FriendsHook = ReturnType<typeof import('@/lib/use-friends').useFriends>;
let mockFriends: FriendsHook;
jest.mock('@/lib/use-friends', () => ({ ...jest.requireActual('@/lib/use-friends'), useFriends: () => mockFriends }));
let mockPermission: { granted: boolean; status: string; canAskAgain: boolean } | null = null;
let mockScan: ((e: { data: string }) => void) | undefined;
jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [mockPermission, jest.fn()],
  CameraView: (props: { onBarcodeScanned?: (e: { data: string }) => void; children?: ReactNode }) => {
    mockScan = props.onBarcodeScanned;
    return null;
  },
}));
jest.mock('@/lib/teams', () => ({ findProfileByUsername: jest.fn(), inviteTeamMember: jest.fn() }));
jest.mock('@/lib/community', () => ({ searchPlayers: jest.fn(() => Promise.resolve({ data: [], error: null })) }));
jest.mock('@/lib/invite', () => ({ shareTeamInvite: jest.fn() }));

const LONG = 'Αναστασία Χατζηπαναγιώτου-Κωνσταντινίδου';

function row(over: Partial<FriendRow>): FriendRow {
  return {
    kind: 'friend',
    request_id: null,
    profile_id: 'p-ana',
    name: LONG,
    first_name: 'Αναστασία',
    avatar_style: null,
    avatar_kit_colour: null,
    avatar_number: null,
    avatar_illustration: null,
    level: 6.4,
    ...over,
  };
}

function hook(rows: FriendRow[]): FriendsHook {
  return {
    state: { status: 'ready', rows },
    refreshing: false,
    reload: jest.fn(async () => {}),
    refresh: jest.fn(async () => {}),
    accept: jest.fn(async () => ({ error: null, conversationId: 'c1' })),
    decline: jest.fn(async () => null),
  };
}

const CARD: ProfileCard = {
  profile_id: 'p-ben',
  username: 'ben',
  full_name: LONG,
  first_name: 'Αναστασία',
  avatar_style: 'initials',
  avatar_kit_colour: null,
  avatar_number: null,
  avatar_illustration: null,
  level: 6.4,
  position: 'Goalkeeper',
  preferred_foot: 'Left',
  favourite_player: 'Marta',
  member_since: '2026-11-03',
  teams: [],
  team_count: 0,
  show_qr: false,
  friend_status: 'none',
  request_id: null,
  city: 'Paphos',
  can_follow: false,
};

beforeEach(async () => {
  jest.clearAllMocks();
  await i18n.changeLanguage('el');
  mockUser = { id: 'me' };
  mockTitles.length = 0;
  mockFriends = hook([row({ kind: 'request', request_id: 'r1', profile_id: 'p-cara', level: null }), row({})]);
  mockPermission = { granted: true, status: 'granted', canAskAgain: true };
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe('Friends in Greek', () => {
  it('requests and friends, with counts; Accept, Decline and Message', async () => {
    await show(<FriendsScreen />, 'light', 1, 1);
    expect(mockTitles).toContain('Φίλοι');
    expect(screen.getByText('Αιτήματα · 1')).toBeTruthy();
    expect(screen.getByText('Φίλοι · 1')).toBeTruthy();
    // The first section's pill is the filled one (a heading, not a control).
    expect(StyleSheet.flatten(screen.getByTestId('friends-section-requests').props.style).backgroundColor).toBe(palette('light').selectedFill);
    expect(StyleSheet.flatten(screen.getByTestId('friends-section-friends').props.style).backgroundColor).not.toBe(palette('light').selectedFill);
    expect(screen.getByText('Αποδοχή')).toBeTruthy();
    expect(screen.getByText('Απόρριψη')).toBeTruthy();
    expect(screen.getByTestId('friends-message-p-ana').props.accessibilityLabel).toBe('Μήνυμα: Αναστασία');
    expect(screen.getByTestId('friends-open-p-ana').props.accessibilityLabel).toMatch(/^Αναστασία .+, Επίπεδο 6[,.]4$/);
    expect(englishLeft()).toEqual([]);
  });

  it('empty: one Greek line, Scan a card and Invite friends', async () => {
    mockFriends = hook([]);
    await show(<FriendsScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν έχεις φίλους ακόμα.')).toBeTruthy();
    expect(screen.getByText('Σάρωσε κάρτα')).toBeTruthy();
    expect(screen.getByText('Κάλεσε φίλους')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('error: the Greek line and Try again', async () => {
    mockFriends = { ...hook([]), state: { status: 'error', message: 'Δεν ήταν δυνατή η φόρτωση των φίλων.' } };
    await show(<FriendsScreen />, 'light', 1, 1);
    expect(screen.getByText('Δεν ήταν δυνατή η φόρτωση των φίλων.')).toBeTruthy();
    expect(screen.getByText('Δοκίμασε ξανά')).toBeTruthy();
  });

  it.each(CASES)('%s, %s: names wrap, never cut', async (scheme, _l, slider, phone) => {
    await show(<FriendsScreen />, scheme, slider, phone);
    expectNotCut(LONG);
    expect(englishLeft()).toEqual([]);
  });
});

describe('Scan in Greek', () => {
  it('camera off: the Greek line and Open settings', async () => {
    mockPermission = { granted: false, status: 'denied', canAskAgain: false };
    await show(<ScanScreen />, 'light', 1, 1);
    expect(mockTitles).toContain('Σάρωση');
    expect(screen.getByText('Η κάμερα είναι κλειστή για το Futty. Επίτρεψέ την στις Ρυθμίσεις.')).toBeTruthy();
    expect(screen.getByText('Άνοιξε ρυθμίσεις')).toBeTruthy();
    expect(screen.getByText('Άκυρο')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('not asked yet: Allow camera', async () => {
    mockPermission = { granted: false, status: 'undetermined', canAskAgain: true };
    await show(<ScanScreen />, 'light', 1, 1);
    expect(screen.getByText('Επίτρεψε κάμερα')).toBeTruthy();
  });

  it('a code that is not a card: the Greek line and Scan again', async () => {
    await show(<ScanScreen />, 'light', 1, 1);
    expect(screen.getByTestId('scan-camera').props.accessibilityLabel).toBe('Κάμερα. Στρέψε την σε κάρτα Futty.');
    await fireEvent(screen.getByTestId('scan-camera'), 'layout', { nativeEvent: { layout: { width: 300, height: 300 } } });
    const scan = mockScan;
    expect(scan).toBeDefined();
    await act(async () => scan!({ data: 'https://example.com/x' }));
    expect(screen.getByText('Δεν είναι κάρτα Futty. Σάρωσε άλλον κωδικό.')).toBeTruthy();
    expect(screen.getByText('Σάρωσε ξανά')).toBeTruthy();
  });
});

describe('a player link in Greek', () => {
  it('signed out: one Greek line and Sign in', async () => {
    mockUser = null;
    await show(<PlayerLinkScreen />, 'light', 1, 1);
    expect(screen.getByText('Συνδέσου για να δεις αυτό το προφίλ.')).toBeTruthy();
    expect(screen.getByText('Σύνδεση')).toBeTruthy();
  });
});

describe('the card top in Greek', () => {
  it('position, foot, city and member since in Greek, from the English values', () => {
    expect(heroFacts(CARD).map((f) => [f.label ?? null, f.value])).toEqual([
      [null, '@ben'],
      [null, 'Πάφος'],
      [null, 'Τέρμα'],
      ['Δυνατό πόδι', 'Αριστερό'],
      ['Αγαπημένο ίνδαλμα', 'Marta'],
      ['Μέλος από', 'Νοέμβριο 2026'],
      [null, expect.stringMatching(/^Επίπεδο 6[,.]4$/)],
    ]);
  });

  it.each(CASES)('%s, %s: the name and every fact never cut; VoiceOver in Greek', async (scheme, _l, slider, phone) => {
    await show(<ProfileHero card={CARD} onOpenProfile={jest.fn()} />, scheme, slider, phone);
    expectNotCut(LONG);
    expectNotCut('Νοέμβριο 2026');
    expect(screen.getByTestId('profile-card-open-profile').props.accessibilityLabel).toBe(`${LONG}, άνοιγμα προφίλ`);
    expect(screen.getByTestId('profile-card-fact-since').props.accessibilityLabel).toBe('Μέλος από, Νοέμβριο 2026');
    expect(englishLeft()).toEqual([]);
  });
});

describe('the friend buttons in Greek', () => {
  async function draw(status: FriendStatus) {
    await show(<FriendActions card={{ ...CARD, friend_status: status, request_id: 'r1' }} onCard={jest.fn()} onLeave={jest.fn()} />, 'light', 1, 1);
  }

  it.each([
    ['none', ['Αίτημα φιλίας']],
    ['requested', ['Στάλθηκε αίτημα']],
    ['incoming', ['Αποδοχή', 'Απόρριψη']],
    ['friends', ['Φίλοι', 'Μήνυμα: Αναστασία']],
  ] as const)('%s', async (status, words) => {
    await draw(status);
    for (const word of words) expect(screen.getByText(word)).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });

  it('Friends, then the Greek Unfriend and Keep friend', async () => {
    await draw('friends');
    expect(screen.getByTestId('profile-sheet-friend').props.accessibilityHint).toBe('Δείχνει την αφαίρεση από φίλους');
    await fireEvent.press(screen.getByTestId('profile-sheet-friend'));
    expect(screen.getByText('Αφαίρεση από φίλους')).toBeTruthy();
    expect(screen.getByText('Κράτα τη φιλία')).toBeTruthy();
  });
});

describe('Add a player in Greek', () => {
  it.each([
    ['player', 1, 'Πρόσθεσε μέλος (1 θέση ακόμα)'],
    ['player', 3, 'Πρόσθεσε μέλος (3 θέσεις ακόμα)'],
    ['substitute', 1, 'Πρόσθεσε αναπληρωματικό/ή (1 θέση ακόμα)'],
    ['substitute', 2, 'Πρόσθεσε αναπληρωματικό/ή (2 θέσεις ακόμα)'],
  ] as const)('%s, %i left: "%s"', async (role, remaining, label) => {
    await show(
      <AddPlayerRow teamId="t1" teamName="Λιοντάρια" inviterUsername="me" role={role} remaining={remaining} onAdded={jest.fn()} />,
      'light',
      1,
      1,
    );
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByPlaceholderText('Όνομα χρήστη')).toBeTruthy();
    expect(screen.getByText('Πρόσκληση')).toBeTruthy();
    expect(englishLeft()).toEqual([]);
  });
});
