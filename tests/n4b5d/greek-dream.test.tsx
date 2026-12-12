// N4b-5d: Dream Team on a Greek phone: the team, the edit screen, the
// share link page, the search sheet, the footballer sheet and the profile's
// row. Greek words present, no English left (footballer names and the
// server's nationalities stay as they are), light and dark, at 100% and
// 200%. English is pinned by tests/dream-team/* and components/dream-team/*.
import { StyleSheet } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';

import DreamTeamScreen from '@/app/dream-team/[format]';
import DreamTeamEditScreen from '@/app/dream-team/edit/[format]';
import DreamTeamLinkScreen from '@/app/p/[username]/dream/[format]';
import { slotA11yLabel } from '@/components/dream-team/dream-slot';
import { DreamTeamsRow } from '@/components/dream-team/dream-teams-row';
import { FootballerSearchSheet } from '@/components/dream-team/footballer-search-sheet';
import { FootballerSheet } from '@/components/dream-team/footballer-sheet';
import type { DreamTeam, Footballer } from '@/lib/dream-teams';
import { i18n } from '@/lib/i18n';
import { CASES, show } from '@/tests/r4c/scale';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual('../r4c/scale').windowDimensionsMock(),
);

const mockTitles: string[] = [];
let mockParams: Record<string, string> = { format: '5' };
let mockUser: { id: string } | null = { id: 'me' };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  Stack: {
    Screen: ({ options }: { options?: { title?: string } }) => {
      if (options?.title) mockTitles.push(options.title);
      return null;
    },
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: jest.fn(),
}));
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { tap: jest.fn(), success: jest.fn(), error: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
let mockState: Record<string, unknown>;
jest.mock('@/lib/use-dream-team', () => ({ useDreamTeam: () => ({ ...mockState, reload: jest.fn() }) }));
jest.mock('@/lib/dream-team-share', () => ({ shareDreamTeam: jest.fn() }));
let mockSearch: { data: Footballer[] | null; error: string | null } = { data: [], error: null };
jest.mock('@/lib/dream-teams', () => ({
  ...jest.requireActual('@/lib/dream-teams'),
  searchFootballers: () => Promise.resolve(mockSearch),
}));

const GREEK = /[Ͱ-Ͽ]/;
const ENGLISH =
  /\b(Dream team|Your \d|a-side|Try again|Team not found|Go back|No team yet|Build team|Share|Edit|Players|Formation|Auto-fill|Save|Sign in|Guess|Pick|Search|Show all|Hide keyboard|No players|Guessed|In team|Nationality|Position|Years active|Replace|Remove|Bench|empty|Dream teams|couldn’t|now|Until|Goalkeeper|Defender|Midfielder|Forward|Spain|Argentina|Brazil)\b/;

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
  return [...out, ...mockTitles];
}

function expectGreekOnly(present: string[]) {
  const all = words();
  for (const word of present) expect({ word, found: all.some((w) => w.includes(word)) }).toEqual({ word, found: true });
  expect(all.some((w) => GREEK.test(w))).toBe(true);
  expect(all.filter((w) => ENGLISH.test(w))).toEqual([]);
}

const valdes: Footballer = {
  id: 'Q1',
  name: 'Víctor Valdés',
  nationality: 'Spain',
  countryCode: 'ES',
  position: 'GK',
  birthYear: 1982,
  activeFrom: 2002,
  activeTo: null,
  shirtColours: [],
};
const team = (over: Partial<DreamTeam> = {}): DreamTeam => ({
  ownerId: 'me',
  ownerName: 'Ann Lee',
  ownerUsername: 'ann',
  mine: true,
  canShareLink: true,
  format: 5,
  formation: '1-2-1',
  updatedAt: '2026-11-28T10:00:00Z',
  players: [{ ...valdes, slot: 'S1' }],
  ...over,
});

beforeEach(async () => {
  mockTitles.length = 0;
  mockParams = { format: '5' };
  mockUser = { id: 'me' };
  mockState = { status: 'ready', team: team() };
  mockSearch = { data: [], error: null };
  await i18n.changeLanguage('el');
});

afterAll(async () => {
  await i18n.changeLanguage('en');
});

describe.each(CASES)('Dream Team in Greek, %s, %s', (scheme, _label, slider, phone) => {
  it('your team: the title, Share and Edit', async () => {
    await show(<DreamTeamScreen />, scheme, slider, phone);
    expect(mockTitles).toContain('Η ομάδα σου 5x5');
    expectGreekOnly(['Η ομάδα σου 5x5', 'Κοινοποίηση', 'Επεξεργασία']);
  });

  it('someone else’s team is titled with their first name, never translated', async () => {
    mockState = { status: 'ready', team: team({ mine: false }) };
    await show(<DreamTeamScreen />, scheme, slider, phone);
    expectGreekOnly(['Ann: ομάδα 5x5']);
  });

  it('no team yet, and a team that isn’t there', async () => {
    mockState = { status: 'ready', team: team({ formation: null, players: [] }) };
    await show(<DreamTeamScreen />, scheme, slider, phone);
    expectGreekOnly(['Δεν υπάρχει ομάδα ακόμα', 'Φτιάξε ομάδα']);
    mockState = { status: 'missing' };
    await show(<DreamTeamScreen />, scheme, slider, phone);
    expectGreekOnly(['Η ομάδα δεν βρέθηκε', 'Πήγαινε πίσω']);
  });

  it('the edit screen: players, formation, auto-fill, save and the empty spots’ codes', async () => {
    await show(<DreamTeamEditScreen />, scheme, slider, phone);
    await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 320, height: 0 } } });
    expectGreekOnly(['Σύνθεση', 'Αυτόματη συμπλήρωση', 'Αποθήκευση', 'Άμυνα: κενό']);
    expect(screen.getByLabelText('Σύστημα')).toBeTruthy();
  });

  // Android bug hunt 12 Dec (bug 18): the pitch's empty slots read Greek's
  // short forms. On the 11-a-side pitch at every size, each fits its name
  // slot (about 0.62 em a letter, at the size the phone draws it): no «…».
  it('11-a-side: every empty slot reads «ΤΕΡ», «ΑΜΥ», «ΚΕΝ» or «ΕΠΙ», and fits', async () => {
    mockParams = { format: '11' };
    mockState = { status: 'ready', team: team({ format: 11, formation: '4-4-2', players: [] }) };
    await show(<DreamTeamEditScreen />, scheme, slider, phone);
    await fireEvent(screen.getByTestId('dream-team-board'), 'layout', { nativeEvent: { layout: { width: 320, height: 0 } } });
    const codes = screen.getAllByText(/^(ΤΕΡ|ΑΜΥ|ΚΕΝ|ΕΠΙ)$/);
    expect(codes).toHaveLength(11);
    expect(screen.queryAllByText(/^(GK|DEF|MID|FWD)$/)).toHaveLength(0);
    for (const code of codes) {
      const style = StyleSheet.flatten(code.props.style);
      // The app's slider is already in the style; the phone's size scales it again.
      const drawn = Number(style.fontSize) * Math.min(phone, code.props.maxFontSizeMultiplier ?? phone);
      expect(String(code.props.children).length * drawn * 0.62).toBeLessThanOrEqual(Number(style.maxWidth));
      expect(code.props.ellipsizeMode).not.toBe('tail');
    }
    expect(screen.getAllByLabelText(/^(Τέρμα|Άμυνα|Κέντρο|Επίθεση): κενό$/)).toHaveLength(11);
  });

  it('the share link page asks a signed-out player to sign in', async () => {
    mockUser = null;
    mockParams = { username: 'ann', format: '5' };
    await show(<DreamTeamLinkScreen />, scheme, slider, phone);
    expectGreekOnly(['Συνδέσου για να δεις αυτή την ομάδα.', 'Σύνδεση']);
  });

  it('the search sheet: title, search, positions, nothing found', async () => {
    await show(
      <FootballerSearchSheet visible position="MID" inTeam={[]} onPick={jest.fn()} onClose={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreekOnly(['Διάλεξε για Κέντρο', 'Αναζήτηση', 'Δείξε όλες τις θέσεις']);
    expect(screen.getByLabelText('Αναζήτηση ονόματος')).toBeTruthy();
    expect(await screen.findByText('Δεν βρέθηκε κανένα όνομα')).toBeTruthy();
  });

  it('the search sheet: a row already in the team, and Pick', async () => {
    mockSearch = { data: [valdes], error: null };
    await show(
      <FootballerSearchSheet visible position={null} inTeam={['Q1']} onPick={jest.fn()} onClose={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expect(await screen.findByText('Víctor Valdés')).toBeTruthy();
    expectGreekOnly(['Διάλεξε αλλαγή', 'Στην ομάδα', 'Διάλεξε', 'Τέρμα', '2002–σήμερα']);
    expect(screen.getByLabelText('Víctor Valdés, Ισπανία · Τέρμα · 2002–σήμερα · Στην ομάδα')).toBeTruthy();
  });

  it('the search sheet: countries named in Greek from their codes (WORDS-GREEK-GAMES)', async () => {
    const original = Intl.DisplayNames;
    // @ts-expect-error: removed for this test, as on a phone that lacks it (Hermes on Android).
    delete Intl.DisplayNames;
    try {
      mockSearch = {
        data: [
          { ...valdes, id: 'Q2', name: 'Lionel Messi', nationality: 'Argentina', countryCode: 'AR', position: 'FWD' },
          { ...valdes, id: 'Q3', name: 'Ronaldinho', nationality: 'Brazil', countryCode: 'BR', position: 'MID' },
        ],
        error: null,
      };
      await show(<FootballerSearchSheet visible position={null} inTeam={[]} onPick={jest.fn()} onClose={jest.fn()} />, scheme, slider, phone);
      expect(await screen.findByText('Lionel Messi')).toBeTruthy();
      expectGreekOnly(['Αργεντινή', 'Βραζιλία']);
    } finally {
      Object.defineProperty(Intl, 'DisplayNames', { value: original, configurable: true, writable: true });
    }
  });

  it('the footballer sheet: facts in Greek, Replace and Remove, the flag by nationality', async () => {
    await show(<FootballerSheet footballer={valdes} onClose={jest.fn()} onReplace={jest.fn()} onRemove={jest.fn()} />, scheme, slider, phone);
    expectGreekOnly(['Εθνικότητα', 'Θέση', 'Τέρμα', 'Χρόνια καριέρας', 'Αντικατάσταση', 'Αφαίρεση']);
    expect(screen.getByLabelText('Εθνικότητα: Ισπανία')).toBeTruthy();
  });

  it('the profile’s row: heading, each format, and the error', async () => {
    await show(
      <DreamTeamsRow state={{ status: 'ready', summary: [{ format: 5, saved: true, formation: '1-2-1', starters: 5 }] }} own onRetry={jest.fn()} />,
      scheme,
      slider,
      phone,
    );
    expectGreekOnly(['Ομάδες των ονείρων']);
    for (const n of [5, 6, 7, 9, 11]) expect(screen.getByLabelText(`Ομάδα των ονείρων ${n}x${n}`)).toBeTruthy();
    await show(<DreamTeamsRow state={{ status: 'error', message: 'x' }} own onRetry={jest.fn()} />, scheme, slider, phone);
    expectGreekOnly(['Δεν ήταν δυνατή η φόρτωση των ομάδων των ονείρων σου.', 'Δοκίμασε ξανά']);
  });
});

describe('Dream Team words follow a language change', () => {
  it('a slot’s VoiceOver label', async () => {
    expect(slotA11yLabel(null, undefined)).toBe('Πάγκος: κενό');
    expect(slotA11yLabel('FWD', valdes)).toBe('Επίθεση: Víctor Valdés');
    await i18n.changeLanguage('en');
    expect(slotA11yLabel(null, undefined)).toBe('Bench: empty');
  });

  it('the search sheet’s Guess title on a game', async () => {
    await show(
      <FootballerSearchSheet variant="guess" visible position={null} inTeam={[]} onPick={jest.fn()} onClose={jest.fn()} />,
      'light',
      1,
      1,
    );
    expect(screen.getAllByText('Μάντεψε').length).toBeGreaterThan(0);
  });
});
