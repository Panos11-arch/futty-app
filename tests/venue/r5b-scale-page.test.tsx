// R5b (Futty Redesign 2): the venue page's Home, Book and Facilities tabs at
// 200% text, from the app's slider and from the phone's own size, in light
// and dark. The venue's name, the times, the pitches and the amounts are
// never cut to one line or "…"; the only sideways lists are the ones meant
// to swipe (the photos, the day strip and the food cards); there is room
// under the last card. Amounts are the fixture's, shown as they come.
import { render, screen } from '@testing-library/react-native';
import { Image } from 'expo-image';

import { loadWithFile } from '@/components/ui/test-utils';
import { VenuePageView, type VenuePageViewProps } from '@/components/venue/venue-page-view';
import { space } from '@/constants/futty-theme';
import type { VenueTab, VenuePageData } from '@/lib/venue-page';

loadWithFile(Image);

let mockFontScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 320, height: 568, scale: 2, fontScale: mockFontScale }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }),
}));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);

const NAME = 'Nuevo Campo Larnaca Seafront Sports Centre';
const PITCH = 'E2E Pitch iOS Indoor Number Two';

const data: VenuePageData = {
  venue: {
    id: 'v1',
    name: NAME,
    city: 'Nicosia (Strovolos)',
    address: '2 Aristidou Street, Latsia',
    google_maps_link: null,
    phone: '+357 22 123456',
    website: 'nuevocampo.example.com',
    instagram: null,
    is_live: true,
  },
  bookable: true,
  cancellation: { fee_cents: 100, free_minutes: 60, refund_cutoff_hours: 6 },
  photos: [{ storage_path: 'V001/a.jpg', pitch_id: null }],
  amenities: [
    { kind: 'parking', note: 'free for players' },
    { kind: 'other', note: 'Physiotherapist on Saturday mornings' },
  ],
  pitches: [
    { id: 'p1', name: PITCH, size: '5-a-side', formats: ['5-a-side'], surface: 'Artificial grass', indoor: true, description: null, is_open: true },
  ],
  prices: [{ format: '5-a-side', hour_cents: 6000 }],
  hours: [{ weekday: 1, opens: '15:00:00', closes: '23:00:00' }],
  offers: [],
  menu: [],
};

function props(tab: VenueTab): VenuePageViewProps {
  return {
    state: { status: 'ready', data, photoUrls: { 'V001/a.jpg': 'https://signed/a' } },
    tab,
    onTabChange: jest.fn(),
    onRetry: jest.fn(),
    onBack: jest.fn(),
    onShare: jest.fn(),
    onDirections: jest.fn(),
    onOpenUrl: jest.fn(),
    home: {
      highlights: {
        status: 'ready',
        data: {
          topPlayers: [{ profileId: 'pl1', name: 'Stavros Charalambous Konstantinou', kit: null, rating: '8.3', matches: 4 }],
          results: [],
        },
      },
      onRetry: jest.fn(),
      onPlayer: jest.fn(),
      onTeam: jest.fn(),
    },
    book: {
      options: { status: 'ready', data: { today: '2026-11-26', window_days: 6, is_premium: false, six_on_five_available: false } },
      formats: { status: 'ready', formats: ['5-a-side'], pitchCount: 1 },
      slots: {
        status: 'ready',
        slots: [
          { start: '18:00', end: '19:00', available: false, priceCents: null },
          { start: '20:00', end: '21:00', available: true, priceCents: 6000 },
        ],
      },
      pitches: {
        status: 'ready',
        data: [{ pitch_ids: ['p1'], label: PITCH, kind: 'pitch', surface: 'Artificial grass', indoor: true, price_cents: 6000 }],
      },
      selection: { day: '2026-11-26', start: '20:00', minutes: 60, format: '5-a-side', playersPerSide: 5 },
      onSelect: jest.fn(),
      pitchKey: null,
      onPitch: jest.fn(),
      onContinue: jest.fn(),
      onRetry: jest.fn(),
      now: new Date('2026-11-26T08:00:00Z'),
    },
  };
}

const LARGEST = [
  ['the slider, light', 2, 1, 'light'],
  ['the slider, dark', 2, 1, 'dark'],
  ['the phone, light', 1, 2, 'light'],
  ['the phone, dark', 1, 2, 'dark'],
] as const;

async function show(tab: VenueTab, slider: number, phone: number, appearance: 'light' | 'dark') {
  mockFontScale = phone;
  const { TestThemeProvider } = jest.requireActual<typeof import('@/lib/theme/theme-provider')>('@/lib/theme/theme-provider');
  return render(
    <TestThemeProvider settings={{ textScale: slider, appearance }} system={{ fontScale: phone }}>
      <VenuePageView {...props(tab)} />
    </TestThemeProvider>,
  );
}

type Host = { type: unknown; props: Record<string, unknown>; children: (Host | string)[] };

function hosts(): Host[] {
  const out: Host[] = [];
  const walk = (el: Host) => {
    out.push(el);
    for (const c of el.children) if (typeof c !== 'string') walk(c);
  };
  walk(screen.root as unknown as Host);
  return out;
}

const MATTERS = new RegExp(`€|\\d{1,2}:\\d{2}|${NAME}|${PITCH}|Stavros|Nicosia|Aristidou`);
/** The lists meant to be swiped sideways. */
const SWIPED = ['venue-gallery', 'venue-days', 'venue-food'];

describe.each(['home', 'book', 'facilities'] as const)('R5b venue page at 200%%: %s', (tab) => {
  it.each(LARGEST)('from %s: nothing cut, only swiped lists sideways, room under the last card', async (_how, slider, phone, appearance) => {
    await show(tab, slider, phone, appearance);
    let checked = 0;
    for (const text of screen.queryAllByText(/./, { includeHiddenElements: true })) {
      const words = [text.props.children].flat(Infinity).filter((c) => typeof c === 'string').join('');
      if (MATTERS.test(words)) {
        checked += 1;
        expect({ words, numberOfLines: text.props.numberOfLines }).toEqual({ words, numberOfLines: undefined });
      }
    }
    expect(checked).toBeGreaterThan(2);

    const sideways = hosts().filter((h) => h.type === 'RCTScrollView' && h.props.horizontal);
    for (const s of sideways) expect(SWIPED).toContain(String(s.props.testID));

    const page = hosts().find((h) => h.props.testID === 'venue-page')!;
    const content = Object.assign({}, ...[page.props.contentContainerStyle].flat(Infinity).filter(Boolean));
    expect(Number(content.paddingBottom)).toBeGreaterThanOrEqual(space.xxl);
  });
});
