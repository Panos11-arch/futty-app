// N4b-0: components/ui's own words in Greek on a Greek phone (shared folder,
// Panos's OK): status pills, the Total line and its amount, the icon-only
// buttons' VoiceOver words, Close, Loading, Clear search and flags. Light and
// dark, at 100% and 200% from the slider and from the phone: no "…".
import { act, screen } from '@testing-library/react-native';

import { Flag } from '@/components/ui/flag';
import { LINE_ICONS, LineIconButton, type LineIconName } from '@/components/ui/line-icon-button';
import { PriceBreakdown } from '@/components/ui/price-breakdown';
import { Sheet } from '@/components/ui/sheet';
import { SkeletonBlock, SkeletonText } from '@/components/ui/skeleton';
import { StatusPill, type Status } from '@/components/ui/status-pill';
import { StickyActionBar } from '@/components/ui/sticky-action-bar';
import { TextField } from '@/components/ui/text-field';
import { i18n } from '@/lib/i18n';
import { CASES, expectNotCut, show } from '@/tests/r4c/scale';

jest.mock('@/components/ui/icon-symbol', () =>
  jest.requireActual<typeof import('@/components/ui/test-utils')>('@/components/ui/test-utils').iconSymbolMock(),
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () =>
  jest.requireActual<typeof import('@/tests/r4c/scale')>('@/tests/r4c/scale').windowDimensionsMock(),
);

const NBSP = '\u00A0';

beforeEach(async () => {
  await act(() => i18n.changeLanguage('el'));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage('en'));
});

const STATUSES: [Status, string][] = [
  ['paid', 'Πληρώθηκε'],
  ['cash', 'Μετρητά'],
  ['unpaid', 'Απλήρωτο'],
  ['debt', 'Οφειλή'],
  ['confirmed', 'Επιβεβαιώθηκε'],
  ['pending', 'Σε αναμονή'],
  ['held', 'Σε δέσμευση'],
  ['charged', 'Χρεώθηκε'],
  ['released', 'Αποδεσμεύτηκε'],
  ['refunded', 'Επιστράφηκε'],
];

describe.each(CASES)('%s, %s', (scheme, _label, slider, phoneScale) => {
  it('status pills say their status in Greek, whole', async () => {
    for (const [status, word] of STATUSES) {
      const view = await show(<StatusPill status={status} testID={`pill-${status}`} />, scheme, slider, phoneScale);
      expect(screen.getByText(word)).toBeTruthy();
      expect(screen.getByLabelText(word)).toBeTruthy();
      expectNotCut(word);
      await view.unmount();
    }
  });

  it('the Total line and its amount, the Greek way', async () => {
    await show(<PriceBreakdown lines={[{ label: 'x', cents: 645 }]} totalCents={123450} />, scheme, slider, phoneScale);
    expect(screen.getByText('Σύνολο')).toBeTruthy();
    expect(screen.getByText(`1.234,50${NBSP}€`)).toBeTruthy();
    expectNotCut(`1.234,50${NBSP}€`);
  });
});

describe('Greek words for screen readers and the Total', () => {
  it('every icon-only button names itself in Greek', async () => {
    const words: Record<LineIconName, string> = {
      filter: 'Φίλτρο',
      bell: 'Ειδοποιήσεις',
      star: 'Αγαπημένο',
      search: 'Αναζήτηση',
      chevronLeft: 'Πίσω',
      chevronRight: 'Επόμενο',
      chevronUp: 'Δες λιγότερα',
      chevronDown: 'Δες περισσότερα',
      play: 'Παίξε',
      trophy: 'Τρόπαια',
      share: 'Κοινοποίηση',
      settings: 'Ρυθμίσεις',
    };
    for (const icon of Object.keys(LINE_ICONS) as LineIconName[]) {
      const view = await show(<LineIconButton icon={icon} onPress={jest.fn()} />, 'light', 1, 1);
      expect(screen.getByRole('button', { name: words[icon] })).toBeTruthy();
      await view.unmount();
    }
  });

  it('a screen’s own words still win', async () => {
    await show(<LineIconButton icon="star" accessibilityLabel="Ακολούθησε" onPress={jest.fn()} />, 'light', 1, 1);
    expect(screen.getByRole('button', { name: 'Ακολούθησε' })).toBeTruthy();
  });

  it('the sticky bar: Σύνολο and the amount; a screen’s own label wins', async () => {
    const view = await show(<StickyActionBar totalCents={645} actionLabel="Πληρωμή" onPress={jest.fn()} />, 'dark', 1, 1);
    expect(screen.getByText('Σύνολο')).toBeTruthy();
    expect(screen.getByText(`6,45${NBSP}€`)).toBeTruthy();
    await view.rerender(<StickyActionBar totalCents={645} totalLabel="Μερίδιο" actionLabel="Πληρωμή" onPress={jest.fn()} />);
    expect(screen.queryByText('Σύνολο')).toBeNull();
  });

  it('Loading, in Greek', async () => {
    await show(
      <>
        <SkeletonBlock width={10} height={10} />
        <SkeletonText />
      </>,
      'light',
      1,
      1,
    );
    expect(screen.getAllByLabelText('Φόρτωση')).toHaveLength(2);
  });

  it('Clear search, in Greek', async () => {
    await show(<TextField variant="search" label="Αναζήτηση" value="Στα" onChangeText={() => {}} />, 'light', 1, 1);
    expect(screen.getByRole('button', { name: 'Καθαρισμός αναζήτησης' })).toBeTruthy();
  });

  it('Close, in Greek', async () => {
    await show(
      <Sheet visible onClose={jest.fn()} title="Τίτλος">
        <></>
      </Sheet>,
      'light',
      1,
      1,
    );
    expect(screen.getAllByLabelText('Κλείσιμο').length).toBeGreaterThan(0);
  });

  it('flags: the country in Greek, or Άγνωστη χώρα', async () => {
    const view = await show(<Flag code="ENG" size={24} />, 'light', 1, 1);
    expect(screen.getByLabelText('Σημαία: Αγγλία')).toBeTruthy();
    await view.rerender(<Flag code="ZZ" size={24} />);
    expect(screen.getByLabelText('Άγνωστη χώρα')).toBeTruthy();
  });
});
